#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
qphungios — ban sao chay local (local clone server)

Chay:  python3 app.py            -> http://127.0.0.1:8080
       PORT=9000 python3 app.py

Khong can pip install gi ca: chi dung thu vien chuan cua Python 3.9+.
Du lieu (catalog, anh thumb, cau hinh) nam trong data/ va assets/.
"""

import base64
import hashlib
import io
import json
import mimetypes
import os
import re
import secrets
import shutil
import sqlite3
import sys
import threading
import time
import urllib.parse
import urllib.request
import zipfile
from datetime import datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(ROOT, "web")
DATA = os.path.join(ROOT, "data")
CATALOGS = os.path.join(DATA, "catalogs")
THUMBS = os.path.join(ROOT, "assets", "thumbs")
BUILDS = os.path.join(ROOT, "builds")
DB_PATH = os.path.join(DATA, "app.db")
CACHE3D = os.path.join(DATA, "cache3d")
ORIGIN = os.environ.get("MSFF_ORIGIN", "https://modskinff.top").rstrip("/")
CONFIG_PATH = os.path.join(DATA, "config.json")

for d in (BUILDS, DATA, CACHE3D):
    os.makedirs(d, exist_ok=True)

PORT = int(os.environ.get("PORT", "8080"))
HOST = os.environ.get("HOST", "0.0.0.0")

PAGES = {
    "/": "index.html",
    "/studio": "studio.html",
    "/guns": "guns.html",
    "/items": "items.html",
    "/anims": "anims.html",
    "/macdinh": "macdinh.html",
    "/login": "login.html",
    "/studio-auth": "studio-auth.html",
    "/builds": "builds.html",
    "/earn": "earn.html",
    "/topup": "topup.html",
    "/shop": "shop.html",
    "/promo": "promo.html",
    "/ledger": "ledger.html",
    "/hoso": "hoso.html",
    "/account": "account.html",
}

MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".webp": "image/webp",
    ".woff2": "font/woff2",
    ".woff": "font/woff",
    ".ttf": "font/ttf",
    ".mp3": "audio/mpeg",
    ".ogg": "audio/ogg",
    ".wav": "audio/wav",
    ".zip": "application/zip",
    ".txt": "text/plain; charset=utf-8",
    ".md": "text/plain; charset=utf-8",
}

# ---------------------------------------------------------------- config

def load_config():
    with io.open(CONFIG_PATH, encoding="utf-8") as f:
        cfg = json.load(f)
    # local mode: dang nhap bang email/ten, khong dung Firebase / Turnstile
    cfg["authMode"] = "local"
    cfg["turnstileSiteKey"] = ""
    cfg["googleClientId"] = ""
    cfg["firebase"] = None
    site = cfg.setdefault("site", {})
    site.setdefault("buildCost", 0)
    site.setdefault("ingameFistCost", 0)
    site.setdefault("earnLink", 0)
    site.setdefault("earnLinkDailyMax", 10)
    site.setdefault("earnRequireVerified", False)
    site.setdefault("earnStepSeconds", 10)
    site.setdefault("freeRedownloadHours", 24)
    site.setdefault("signupBonus", 0)
    site["engine"] = 1
    cfg.setdefault("catalogRev", 1)
    return cfg


CONFIG = load_config()
CONFIG_LOCK = threading.Lock()


def save_config(cfg):
    tmp = CONFIG_PATH + ".tmp"
    with io.open(tmp, "w", encoding="utf-8") as f:
        json.dump(cfg, f, ensure_ascii=False, indent=2)
    os.replace(tmp, CONFIG_PATH)


# ---------------------------------------------------------------- db

_db_lock = threading.Lock()


def db():
    conn = sqlite3.connect(DB_PATH, timeout=30)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    return conn


def init_db():
    with db() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users(
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              name TEXT UNIQUE NOT NULL,
              email TEXT,
              coins INTEGER NOT NULL DEFAULT 0,
              is_admin INTEGER NOT NULL DEFAULT 0,
              banned INTEGER NOT NULL DEFAULT 0,
              created TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS builds(
              id TEXT PRIMARY KEY,
              user TEXT NOT NULL,
              at TEXT NOT NULL,
              character TEXT,
              edition TEXT,
              platform TEXT,
              kind TEXT,
              outfit TEXT,
              status TEXT DEFAULT 'ok',
              engine INTEGER DEFAULT 1,
              size INTEGER DEFAULT 0,
              filename TEXT,
              path TEXT
            );
            CREATE TABLE IF NOT EXISTS ledger(
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              user TEXT NOT NULL,
              at TEXT NOT NULL,
              delta INTEGER NOT NULL,
              reason TEXT,
              note TEXT
            );
            CREATE TABLE IF NOT EXISTS earn(
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              user TEXT NOT NULL,
              at TEXT NOT NULL,
              ref TEXT
            );
            CREATE TABLE IF NOT EXISTS orders(
              code TEXT PRIMARY KEY,
              user TEXT NOT NULL,
              at TEXT NOT NULL,
              coins INTEGER,
              amount INTEGER,
              status TEXT DEFAULT 'pending'
            );
            """
        )


def now():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def add_ledger(conn, user, delta, reason, note=""):
    conn.execute(
        "INSERT INTO ledger(user,at,delta,reason,note) VALUES(?,?,?,?,?)",
        (user, now(), delta, reason, note),
    )


def get_user(conn, name):
    return conn.execute("SELECT * FROM users WHERE name=?", (name,)).fetchone()


def ensure_user(conn, name):
    row = get_user(conn, name)
    if row:
        return row
    first = conn.execute("SELECT COUNT(*) c FROM users").fetchone()["c"] == 0
    bonus = int(CONFIG["site"].get("signupBonus") or 0)
    conn.execute(
        "INSERT INTO users(name,email,coins,is_admin,created) VALUES(?,?,?,?,?)",
        (name, name if "@" in name else "", bonus, 1 if first else 0, now()),
    )
    if bonus:
        add_ledger(conn, name, bonus, "signup", "thuong dang ky")
    return get_user(conn, name)


def user_payload(row, conn):
    earned_today = conn.execute(
        "SELECT COUNT(*) c FROM earn WHERE user=? AND at>=?",
        (row["name"], datetime.now().strftime("%Y-%m-%d 00:00:00")),
    ).fetchone()["c"]
    daily_max = int(CONFIG["site"].get("earnLinkDailyMax") or 10)
    return {
        "uid": row["id"],
        "name": row["name"],
        "email": row["email"],
        "coins": row["coins"],
        "isAdmin": bool(row["is_admin"]),
        "banned": bool(row["banned"]),
        "verified": True,
        "photo": "",
        "inbox": 0,
        "created": row["created"],
        "earn": {
            "left": max(0, daily_max - earned_today),
            "dailyMax": daily_max,
            "firstBonus": 0,
        },
    }


# ---------------------------------------------------------------- catalog

_catalog_cache = {}
_cache_lock = threading.Lock()


def load_catalog():
    with _cache_lock:
        if "cat" in _catalog_cache:
            return _catalog_cache["cat"]
    with io.open(os.path.join(DATA, "catalog.json"), encoding="utf-8") as f:
        cat = json.load(f)
    for key in ("items", "sets"):
        for it in cat.get(key, []):
            it["thumb"] = "/thumbs/%s.png" % it["id"]
    with _cache_lock:
        _catalog_cache["cat"] = cat
    return cat


def load_snapshot(kind, edition, platform):
    """items / guns / anims / fistdef — da luu san tu trang goc."""
    edition = "ffth" if edition == "ffvn" else (edition or "ffth")
    platform = platform if platform in ("android", "ios") else "android"
    path = os.path.join(CATALOGS, "%s_%s_%s.json" % (kind, edition, platform))
    if not os.path.exists(path):
        path = os.path.join(CATALOGS, "%s_ffth_android.json" % kind)
    if not os.path.exists(path):
        return None
    with io.open(path, encoding="utf-8") as f:
        return json.load(f)


# ---------------------------------------------------------------- build engine

def build_manifest_zip(kind, body, user):
    """Tao file zip tra cho nguoi dung.

    Ghi chu: day la phan 'dong goi' cua ban sao nay. No dong goi dung lua chon
    (manifest + huong dan cai) nhung KHONG tai sinh duoc file mod trong game,
    vi phan do can kho asset goc cua game (bundle Unity) — khong nam tren web.
    Muon cam engine that: sua ham nay hoac them engine.py.
    """
    character = body.get("character") or body.get("cat") or kind
    edition = body.get("edition") or "ffth"
    platform = body.get("platform") or "android"
    picks = body.get("picks") or {}
    if isinstance(picks, dict):
        outfit = []
        for fam, ids in picks.items():
            if isinstance(ids, list):
                outfit.extend(ids)
            elif ids:
                outfit.append(ids)
    elif isinstance(picks, list):
        outfit = picks
    else:
        outfit = []
    if body.get("skin"):
        outfit.append(str(body["skin"]))

    cat = load_catalog()
    names = {}
    for it in cat.get("items", []):
        names[it["id"]] = it.get("name") or it["id"]

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        manifest = {
            "type": kind,
            "character": character,
            "edition": edition,
            "platform": platform,
            "picks": picks,
            "set": body.get("set"),
            "voice": body.get("voice"),
            "baseVfx": body.get("baseVfx"),
            "skipVfx": body.get("skipVfx"),
            "ingameFist": body.get("ingameFist"),
            "user": user,
            "created": now(),
            "items": [{"id": i, "name": names.get(i, i)} for i in outfit],
        }
        z.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2))
        lines = [
            "MOD SKIN FF — FILE MOD",
            "======================",
            "",
            "Nhan vat : %s" % character,
            "Phien ban: %s" % edition,
            "Nen tang : %s" % platform,
            "Tao luc  : %s" % now(),
            "",
            "MON DA CHON",
            "-----------",
        ]
        if outfit:
            for i in outfit:
                lines.append("- %s  (%s)" % (names.get(i, i), i))
        else:
            lines.append("(khong co mon nao)")
        lines += [
            "",
            "CACH CAI",
            "--------",
            "1. Giai nen file zip nay.",
            "2. Chep cac file vao dung thu muc game (xem manifest.json).",
            "3. Mo game, bat Hien thi -> Hoat anh (Full HD) neu file co hieu ung.",
            "",
            "GHI CHU",
            "-------",
            "Ban sao nay dong goi dung lua chon cua ban. Phan tai sinh",
            "asset trong game can kho bundle goc — khong co tren website.",
        ]
        z.writestr("HUONG-DAN.txt", "\n".join(lines))
        z.writestr("README.txt", "\n".join(lines))

    data = buf.getvalue()
    return data, outfit


# ---------------------------------------------------------------- helpers

def json_bytes(obj):
    return json.dumps(obj, ensure_ascii=False).encode("utf-8")


class Handler(BaseHTTPRequestHandler):
    server_version = "OGBHAGWANLocal/1.0"
    protocol_version = "HTTP/1.1"

    # ---- plumbing
    def log_message(self, fmt, *args):
        sys.stderr.write("[%s] %s\n" % (time.strftime("%H:%M:%S"), fmt % args))

    def _send(self, code, body, ctype="application/json; charset=utf-8", extra=None):
        if isinstance(body, (dict, list)):
            body = json_bytes(body)
        elif isinstance(body, str):
            body = body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _file(self, path, ctype=None, cache="public, max-age=3600", download=None):
        if not os.path.isfile(path):
            return self._send(404, {"error": "Khong tim thay"})
        size = os.path.getsize(path)
        ctype = ctype or MIME.get(os.path.splitext(path)[1].lower(), "application/octet-stream")
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(size))
        self.send_header("Cache-Control", cache)
        if download:
            self.send_header(
                "Content-Disposition", 'attachment; filename="%s"' % download.replace('"', "")
            )
        self.end_headers()
        with open(path, "rb") as f:
            shutil.copyfileobj(f, self.wfile)

    def _body(self):
        try:
            n = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            n = 0
        if not n:
            return {}
        raw = self.rfile.read(n)
        try:
            return json.loads(raw.decode("utf-8"))
        except Exception:
            return {}

    def _auth_name(self):
        auth = self.headers.get("Authorization") or ""
        if auth.startswith("Bearer dev:"):
            name = auth[len("Bearer dev:"):].strip()
            name = re.sub(r"[^\w@.\-]", "_", name)[:40]
            return name or "tester"
        return None

    def _user(self):
        name = self._auth_name()
        if not name:
            return None
        with db() as conn:
            conn.execute("BEGIN IMMEDIATE")
            row = ensure_user(conn, name)
        return row

    # ---- routing
    def do_GET(self):
        self.route("GET")

    def do_POST(self):
        self.route("POST")

    def route(self, method):
        parsed = urllib.parse.urlparse(self.path)
        path = urllib.parse.unquote(parsed.path)
        q = urllib.parse.parse_qs(parsed.query)
        try:
            if path.startswith("/api/"):
                return self.api(method, path, q)
            return self.static(path, q)
        except Exception as e:  # noqa
            import traceback

            traceback.print_exc()
            return self._send(500, {"error": "Loi may chu: %s" % e})

    # ---- static
    def static(self, path, q):
        if path in PAGES:
            return self._file(
                os.path.join(WEB, PAGES[path]), "text/html; charset=utf-8", cache="no-store"
            )
        if path == "/admin":
            return self._file(
                os.path.join(WEB, "admin.html"), "text/html; charset=utf-8", cache="no-store"
            )
        if path.startswith("/thumbs/"):
            name = os.path.basename(path)[:-4] if path.endswith(".png") else os.path.basename(path)
            return self._file(
                os.path.join(THUMBS, name + ".png"), "image/png", cache="public, max-age=604800"
            )
        safe = os.path.normpath(path).lstrip("/")
        if safe.startswith(".."):
            return self._send(403, {"error": "Khong duoc phep"})
        full = os.path.join(WEB, safe)
        if os.path.isdir(full):
            full = os.path.join(full, "index.html")
        if os.path.isfile(full):
            return self._file(full)
        # thieu asset (motion / 3D / anh le) -> tra 404 sach de UI tu fallback
        return self._send(404, {"error": "Khong tim thay"})

    # ---- api
    def api(self, method, path, q):
        if path == "/api/config":
            with CONFIG_LOCK:
                cfg = json.loads(json.dumps(CONFIG))
            cfg.setdefault("site", {})["engine"] = 1
            cfg["catalogRev"] = 1
            return self._send(200, cfg)

        if path == "/api/verify":
            if method == "POST":
                return self._send(200, {"ok": True})
            return self._send(200, {"configured": False, "cleared": True})

        if path == "/api/catalog":
            cat = load_catalog()
            character = (q.get("character") or [""])[0]
            if character:
                items = [i for i in cat["items"] if i.get("character") == character]
                sets = [s for s in cat.get("sets", []) if s.get("character") == character]
            else:
                items = cat["items"]
                sets = cat.get("sets", [])
            return self._send(200, {"items": items, "sets": sets, "bases": cat.get("bases", [])})

        # --- sub page catalogs
        m = re.match(r"^/api/(items|guns|anims|fistdef)/catalog$", path)
        if m:
            kind = m.group(1)
            edition = (q.get("edition") or ["ffth"])[0]
            platform = (q.get("platform") or ["android"])[0]
            snap = load_snapshot(kind, edition, platform)
            if snap is None:
                if kind == "anims":
                    return self._send(200, {"kinds": [], "built": now()})
                if kind == "fistdef":
                    return self._send(200, {"skins": [], "built": now()})
                return self._send(200, {"categories": [], "items": [], "built": now()})
            return self._send(200, snap)

        if path == "/api/profile/catalog":
            snap = load_snapshot("profile", "ffth", "android")
            if snap is None:
                p = os.path.join(CATALOGS, "profile.json")
                if os.path.isfile(p):
                    with io.open(p, encoding="utf-8") as f:
                        snap = json.load(f)
            return self._send(200, snap or {"kinds": []})

        # --- 3D / motion: lay tu may chu goc roi cache vao data/cache3d
        if path.startswith(("/api/outfit3d/", "/api/preview3d/", "/api/motion/")):
            if method != "GET":
                return self._send(501, {"error": "Khong ho tro"})
            return self.origin_proxy(self.path)

        if path.startswith("/api/design/"):
            return self._send(
                501,
                {
                    "error": "Ban sao nay khong kem bo thiet ke texture (design) cua ban goc.",
                    "extra": {"noAsset": True},
                },
            )

        if path == "/api/me":
            row = self._user()
            if not row:
                return self._send(401, {"error": "Can dang nhap"})
            if row["banned"]:
                return self._send(403, {"error": "Tai khoan da bi khoa"})
            with db() as conn:
                return self._send(200, {"user": user_payload(row, conn)})

        if path == "/api/me/builds":
            row = self._user()
            if not row:
                return self._send(401, {"error": "Can dang nhap"})
            with db() as conn:
                rows = conn.execute(
                    "SELECT * FROM builds WHERE user=? ORDER BY at DESC LIMIT 100", (row["name"],)
                ).fetchall()
            out = []
            for r in rows:
                out.append(
                    {
                        "id": r["id"],
                        "at": r["at"],
                        "character": r["character"],
                        "edition": r["edition"],
                        "platform": r["platform"],
                        "outfit": json.loads(r["outfit"] or "[]"),
                        "status": r["status"],
                        "engine": r["engine"],
                        "size": r["size"],
                        "filename": r["filename"],
                        "url": "/api/file/%s" % r["id"],
                    }
                )
            return self._send(200, {"rows": out, "engine": 1})

        if path == "/api/me/ledger":
            row = self._user()
            if not row:
                return self._send(401, {"error": "Can dang nhap"})
            with db() as conn:
                rows = conn.execute(
                    "SELECT * FROM ledger WHERE user=? ORDER BY id DESC LIMIT 200", (row["name"],)
                ).fetchall()
            return self._send(
                200,
                {
                    "rows": [
                        {"at": r["at"], "delta": r["delta"], "reason": r["reason"], "note": r["note"]}
                        for r in rows
                    ]
                },
            )

        if path == "/api/me/reports":
            return self._send(200, {"rows": []})

        if path == "/api/earn/start":
            row = self._user()
            if not row:
                return self._send(401, {"error": "Can dang nhap"})
            ref = secrets.token_hex(8)
            return self._send(200, {"ref": ref, "wait": int(CONFIG["site"].get("earnStepSeconds") or 10)})

        if path == "/api/earn/complete":
            row = self._user()
            if not row:
                return self._send(401, {"error": "Can dang nhap"})
            gain = int(CONFIG["site"].get("earnLink") or 4)
            with db() as conn:
                conn.execute("BEGIN IMMEDIATE")
                conn.execute("INSERT INTO earn(user,at,ref) VALUES(?,?,?)", (row["name"], now(), ""))
                conn.execute("UPDATE users SET coins=coins+? WHERE name=?", (gain, row["name"]))
                add_ledger(conn, row["name"], gain, "earn", "vuot link")
            return self._send(200, {"ok": True, "coins": gain})

        if path == "/api/pay/orders":
            row = self._user()
            if not row:
                return self._send(401, {"error": "Can dang nhap"})
            with db() as conn:
                rows = conn.execute(
                    "SELECT * FROM orders WHERE user=? ORDER BY at DESC LIMIT 50", (row["name"],)
                ).fetchall()
            return self._send(
                200,
                {
                    "orders": [
                        {
                            "code": r["code"],
                            "coins": r["coins"],
                            "amount": r["amount"],
                            "status": r["status"],
                            "at": r["at"],
                        }
                        for r in rows
                    ]
                },
            )

        if path == "/api/pay/order" and method == "POST":
            row = self._user()
            if not row:
                return self._send(401, {"error": "Can dang nhap"})
            body = self._body()
            pkg = body.get("pkg") or {}
            code = "MSFF" + secrets.token_hex(4).upper()
            coins = int(pkg.get("coins") or 0)
            amount = int(pkg.get("amount") or 0)
            with db() as conn:
                conn.execute(
                    "INSERT INTO orders(code,user,at,coins,amount) VALUES(?,?,?,?,?)",
                    (code, row["name"], now(), coins, amount),
                )
            return self._send(200, order_payload(code, coins, amount, "pending"))

        m = re.match(r"^/api/pay/order/([A-Za-z0-9]+)$", path)
        if m:
            code = m.group(1)
            with db() as conn:
                r = conn.execute("SELECT * FROM orders WHERE code=?", (code,)).fetchone()
            if not r:
                return self._send(404, {"error": "Khong tim thay don"})
            return self._send(200, order_payload(r["code"], r["coins"], r["amount"], r["status"]))

        if path == "/api/reports/start":
            return self._send(200, {"ok": True, "id": secrets.token_hex(6)})

        # --- build
        if path in (
            "/api/build",
            "/api/items/build",
            "/api/guns/build",
            "/api/anims/build",
            "/api/fistdef/build",
            "/api/profile/build",
        ):
            return self.handle_build(path, method)

        m = re.match(r"^/api/download/([A-Za-z0-9]+)$", path)
        if m:
            return self.download(m.group(1))

        m = re.match(r"^/api/file/([A-Za-z0-9]+)$", path)
        if m:
            with db() as conn:
                r = conn.execute("SELECT * FROM builds WHERE id=?", (m.group(1),)).fetchone()
            if not r or not r["path"] or not os.path.isfile(r["path"]):
                return self._send(404, {"error": "File khong con"})
            return self._file(r["path"], "application/zip", cache="no-store", download=r["filename"])

        # --- app bridge / admin
        if path == "/api/app/auth/handoff":
            return self._send(200, {"code": secrets.token_hex(8)})
        if path == "/api/app/auth/exchange":
            return self._send(400, {"error": "Ban sao local khong dung cau noi app."})
        if path == "/api/app/install-ticket":
            return self._send(501, {"error": "Khong ho tro"})
        if path == "/api/app/key-bonus":
            return self._send(501, {"error": "Khong ho tro"})

        if path == "/api/admin/stats":
            return self.admin_guard(self.admin_stats)
        if path == "/api/admin/users":
            return self.admin_guard(self.admin_users)
        if path == "/api/admin/user":
            return self.admin_guard(self.admin_user)
        if path == "/api/admin/config":
            return self.admin_guard(self.admin_config)
        if path == "/api/admin/builds":
            return self.admin_guard(self.admin_builds)

        return self._send(404, {"error": "Khong co API nay"})

    # ---- build handler
    def handle_build(self, path, method):
        if method != "POST":
            return self._send(405, {"error": "Chi ho tro POST"})
        row = self._user()
        if not row:
            return self._send(401, {"error": "Hay dang nhap"})
        if row["banned"]:
            return self._send(403, {"error": "Tai khoan da bi khoa"})

        body = self._body()
        kind = path.split("/")[2].replace("build", "") or "studio"
        kind = {"studio": "studio", "": "studio"}.get(kind, kind)

        site = CONFIG["site"]
        cost = int(site.get("buildCost", 0) or 0)
        if body.get("ingameFist"):
            cost += int(site.get("ingameFistCost") or 0)
        if kind in ("items", "guns", "anims", "fistdef", "profile"):
            cost = int(site.get("buildCost", 0) or 0)

        with db() as conn:
            conn.execute("BEGIN IMMEDIATE")
            fresh = conn.execute("SELECT * FROM users WHERE name=?", (row["name"],)).fetchone()
            if not fresh["is_admin"] and fresh["coins"] < cost:
                return self._send(
                    400,
                    {
                        "error": "Khong du xu. Ban co %d xu, can %d xu." % (fresh["coins"], cost),
                        "extra": {"needCoins": cost - fresh["coins"]},
                    },
                )
            data, outfit = build_manifest_zip(kind, body, row["name"])
            bid = secrets.token_hex(8)
            ts = datetime.now().strftime("%Y%m%d-%H%M%S")
            char = re.sub(r"[^A-Za-z0-9_\-]", "", str(body.get("character") or body.get("cat") or "mod")) or "mod"
            filename = "OGBHAGWAN_%s_%s.zip" % (char, ts)
            fpath = os.path.join(BUILDS, bid + ".zip")
            with open(fpath, "wb") as f:
                f.write(data)

            if not fresh["is_admin"]:
                conn.execute("UPDATE users SET coins=coins-? WHERE name=?", (cost, row["name"]))
                add_ledger(conn, row["name"], -cost, "build", filename)

            names = []
            cat = load_catalog()
            nmap = {i["id"]: (i.get("name") or i["id"]) for i in cat.get("items", [])}
            for i in outfit:
                names.append(nmap.get(i, i))

            conn.execute(
                """INSERT INTO builds(id,user,at,character,edition,platform,kind,outfit,status,engine,size,filename,path)
                   VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (
                    bid,
                    row["name"],
                    now(),
                    str(body.get("character") or body.get("cat") or ""),
                    str(body.get("edition") or ""),
                    str(body.get("platform") or ""),
                    kind,
                    json.dumps(names, ensure_ascii=False),
                    "ok",
                    1,
                    len(data),
                    filename,
                    fpath,
                ),
            )
            coins_after = conn.execute(
                "SELECT coins FROM users WHERE name=?", (row["name"],)
            ).fetchone()["coins"]

        return self._send(
            200,
            {
                "buildId": bid,
                "filename": filename,
                "size": len(data),
                "coins": coins_after,
                "cost": 0 if row["is_admin"] else cost,
                "url": "/api/file/%s" % bid,
                "voice": (body.get("voice") or {}).get("mode") == "custom" and "custom" or "none",
                "warnings": [],
                "ingameFist": body.get("ingameFist") and {"sound": True},
                "cached": False,
                "engine": 1,
            },
        )

    def origin_proxy(self, path_with_query):
        """Lay du lieu 3D / motion tu may chu goc, cache vao data/cache3d.

        Lan dau can internet; cac lan sau doc tu cache (chay offline duoc).
        Tat: dat bien moi truong MSFF_ORIGIN="" khi chay.
        """
        if not ORIGIN:
            return self._send(501, {"error": "Da tat che do lay du lieu 3D."})
        key = hashlib.sha1(path_with_query.encode("utf-8")).hexdigest()
        cache_path = os.path.join(CACHE3D, key + ".json")
        if os.path.isfile(cache_path) and os.path.getsize(cache_path) > 2:
            with open(cache_path, "rb") as f:
                return self._send(200, f.read())
        url = ORIGIN + path_with_query
        try:
            req = urllib.request.Request(
                url,
                headers={
                    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36",
                    "Referer": ORIGIN + "/studio",
                    "Accept": "application/json,*/*",
                },
            )
            with urllib.request.urlopen(req, timeout=45) as r:
                data = r.read()
            if len(data) > 2:
                with open(cache_path, "wb") as f:
                    f.write(data)
            return self._send(200, data)
        except Exception as e:
            return self._send(
                501,
                {
                    "error": "Khong lay duoc du lieu 3D (can mang lan dau). Chi tiet: %s" % e,
                    "extra": {"noAsset": True},
                },
            )

    def download(self, bid):
        row = self._user()
        if not row:
            return self._send(401, {"error": "Can dang nhap"})
        with db() as conn:
            r = conn.execute("SELECT * FROM builds WHERE id=?", (bid,)).fetchone()
        if not r:
            return self._send(404, {"error": "Khong tim thay file"})
        if r["user"] != row["name"] and not row["is_admin"]:
            return self._send(403, {"error": "Khong phai file cua ban"})
        return self._send(200, {"url": "/api/file/%s" % bid, "filename": r["filename"]})

    # ---- admin
    def admin_guard(self, fn):
        row = self._user()
        if not row:
            return self._send(401, {"error": "Can dang nhap"})
        if not row["is_admin"]:
            return self._send(403, {"error": "Chi admin"})
        return fn(row)

    def admin_stats(self, row):
        with db() as conn:
            users = conn.execute("SELECT COUNT(*) c FROM users").fetchone()["c"]
            builds = conn.execute("SELECT COUNT(*) c FROM builds").fetchone()["c"]
            coins = conn.execute("SELECT COALESCE(SUM(coins),0) c FROM users").fetchone()["c"]
            today = conn.execute(
                "SELECT COUNT(*) c FROM builds WHERE at>=?",
                (datetime.now().strftime("%Y-%m-%d 00:00:00"),),
            ).fetchone()["c"]
        return self._send(
            200, {"users": users, "builds": builds, "coins": coins, "buildsToday": today}
        )

    def admin_users(self, row):
        with db() as conn:
            rows = conn.execute("SELECT * FROM users ORDER BY id DESC LIMIT 500").fetchall()
        return self._send(
            200,
            {
                "users": [
                    {
                        "id": r["id"],
                        "name": r["name"],
                        "coins": r["coins"],
                        "is_admin": bool(r["is_admin"]),
                        "banned": bool(r["banned"]),
                        "created": r["created"],
                    }
                    for r in rows
                ]
            },
        )

    def admin_user(self, row):
        body = self._body()
        name = body.get("name")
        if not name:
            return self._send(400, {"error": "Thieu ten"})
        with db() as conn:
            conn.execute("BEGIN IMMEDIATE")
            t = conn.execute("SELECT * FROM users WHERE name=?", (name,)).fetchone()
            if not t:
                return self._send(404, {"error": "Khong co user"})
            if "coins" in body:
                delta = int(body["coins"]) - t["coins"]
                conn.execute("UPDATE users SET coins=? WHERE name=?", (int(body["coins"]), name))
                if delta:
                    add_ledger(conn, name, delta, "admin", "admin chinh xu")
            if "is_admin" in body:
                conn.execute(
                    "UPDATE users SET is_admin=? WHERE name=?", (1 if body["is_admin"] else 0, name)
                )
            if "banned" in body:
                conn.execute(
                    "UPDATE users SET banned=? WHERE name=?", (1 if body["banned"] else 0, name)
                )
        return self._send(200, {"ok": True})

    def admin_config(self, row):
        if self.command == "GET":
            return self._send(200, CONFIG["site"])
        body = self._body()
        with CONFIG_LOCK:
            for k in ("siteName", "tagline", "announcement", "buildCost", "ingameFistCost",
                      "earnLink", "earnLinkDailyMax", "signupBonus", "freeRedownloadHours"):
                if k in body:
                    CONFIG["site"][k] = body[k]
            save_config(CONFIG)
        return self._send(200, {"ok": True, "site": CONFIG["site"]})

    def admin_builds(self, row):
        with db() as conn:
            rows = conn.execute("SELECT * FROM builds ORDER BY at DESC LIMIT 200").fetchall()
        return self._send(
            200,
            {
                "builds": [
                    {
                        "id": r["id"],
                        "user": r["user"],
                        "at": r["at"],
                        "character": r["character"],
                        "edition": r["edition"],
                        "platform": r["platform"],
                        "kind": r["kind"],
                        "size": r["size"],
                        "filename": r["filename"],
                    }
                    for r in rows
                ]
            },
        )


def order_payload(code, coins, amount, status):
    return {
        "code": code,
        "coins": coins,
        "amount": amount,
        "status": status,
        "qr": "",
        "bank": {
            "bankCode": CONFIG["site"].get("pay", {}).get("bankCode", ""),
            "accountName": CONFIG["site"].get("pay", {}).get("accountName", ""),
            "accountNo": "",
        },
        "expires": (datetime.now() + timedelta(minutes=15)).strftime("%Y-%m-%d %H:%M:%S"),
    }


def main():
    init_db()
    load_catalog()
    srv = ThreadingHTTPServer((HOST, PORT), Handler)
    srv.daemon_threads = True
    print("")
    print("  MOD SKIN FF — local")
    print("  ---------------------------")
    print("  Mo:   http://127.0.0.1:%d" % PORT)
    print("  Admin: http://127.0.0.1:%d/admin" % PORT)
    print("  Dang nhap: nhap email/ten bat ky o /login")
    print("  Ctrl+C de dung")
    print("")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nDa dung.")


if __name__ == "__main__":
    main()
