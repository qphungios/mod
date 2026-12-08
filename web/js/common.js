/* Dùng chung: theme, API, đăng nhập (Firebase email/mật khẩu + Google, hoặc local dev), khung sidebar/topbar, toast, modal. */
(function () {
  // Sáng / tối (04/12/2026): theo chế độ của máy (đổi ngay khi máy đổi) cho tới khi người dùng tự bấm "Chế độ tối" -> lưu
  // THEME_KEY. Trước đây lần đầu vào web đã lưu luôn chế độ của máy nên sau đó không theo máy nữa. Khớp public/js/theme.js.
  const THEME_KEY = "msff_theme_pick";
  const bootT0 = performance.now();
  let bootHeld = false;
  const root = document.documentElement;
  const cleanPath = location.pathname.replace(/\.html$/, "");
  const skinFFEmbed = new URLSearchParams(location.search).get("client") === "skinff";
  if (skinFFEmbed) document.body.classList.add("skinff-embed");
  const lsTheme = () => { try { const v = localStorage.getItem(THEME_KEY); return v === "light" || v === "dark" ? v : null; } catch { return null; } };
  const sysLight = matchMedia("(prefers-color-scheme: light)");
  /** save = người dùng tự chọn (công tắc "Chế độ tối" / app gửi theme) -> nhớ, thôi theo máy. */
  function applyTheme(t, save = false) {
    root.setAttribute("data-theme", t);
    if (save) { try { localStorage.setItem(THEME_KEY, t); } catch { /* chế độ riêng tư */ } }
  }
  const appTheme = skinFFEmbed ? new URLSearchParams(location.search).get("theme") : null;
  if (appTheme === "light" || appTheme === "dark") applyTheme(appTheme, true);
  else applyTheme(lsTheme() || (sysLight.matches ? "light" : "dark"));
  let paintThemeSeg = () => {};   // gán khi dựng menu bên (renderShell)
  sysLight.addEventListener?.("change", (e) => { if (!lsTheme()) applyTheme(e.matches ? "light" : "dark"); });

  // CSS của chuông thông báo (04/12/2026): nạp từ đây để không phải sửa thẻ <link> của từng trang
  if (!document.querySelector('link[href^="/css/notify.css"]')) {
    const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "/css/notify.css?v=4"; document.head.appendChild(l);
  }
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  /** Thông báo đầu trang: giữ nguyên chữ admin gõ, riêng http(s), t.me/… và t.me/… thành link bấm được. */
  function announcementHtml(raw) {
    const s = String(raw || "");
    const re = /https?:\/\/[^\s<>"']+|(?:t\.me|zalo\.me)\/[A-Za-z0-9_+/-]+/gi;
    const bare = /^(?:t\.me|zalo\.me)\//i;
    let out = "", last = 0, m;
    while ((m = re.exec(s))) {
      const start = m.index;
      if (bare.test(m[0]) && start > 0 && /[\w./]/.test(s[start - 1])) continue;
      const url = m[0].replace(/[.,;:!?)]+$/g, "");
      if (!url || /^(?:t\.me|zalo\.me)\/$/i.test(url)) continue;
      const href = /^https?:\/\//i.test(url) ? url : `https://${url}`;
      out += `${esc(s.slice(last, start))}<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>`;
      last = start + url.length;
      re.lastIndex = last;
    }
    return out + esc(s.slice(last));
  }
  const fmtBytes = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : n >= 1024 ? Math.round(n / 1024) + " KB" : (n || 0) + " B");
  const fmtTime = (iso) => { try { return new Date(iso).toLocaleString("vi-VN", { hour12: false }); } catch { return iso || ""; } };
  const fmtVnd = (n) => (Number(n) || 0).toLocaleString("vi-VN") + "đ";

  // ---------- toast / modal
  let toastBox;
  function toast(msg, kind = "", ms = 3200) {
    if (!toastBox) { toastBox = document.createElement("div"); toastBox.className = "toasts"; document.body.appendChild(toastBox); }
    const t = document.createElement("div"); t.className = "toast " + kind; t.textContent = msg; toastBox.appendChild(t);
    setTimeout(() => { t.style.opacity = "0"; t.style.transition = "opacity .3s"; setTimeout(() => t.remove(), 300); }, ms);
  }
  function modal(html, { wide = false, onClose } = {}) {
    const m = document.createElement("div"); m.className = "modal open";
    m.innerHTML = `<div class="modal-box${wide ? " wide" : ""}">${html}</div>`;
    const close = () => { m.remove(); onClose && onClose(); };
    m.addEventListener("click", (e) => { if (e.target === m) close(); });
    m.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", close));
    document.body.appendChild(m);
    return { el: m, close };
  }
  function confirmBox(text, okLabel = "Đồng ý") {
    return new Promise((res) => {
      const m = modal(`<div class="modal-head"><h3>Xác nhận</h3><button class="modal-close" data-close>×</button></div>
        <p>${esc(text)}</p><div class="row mt" style="justify-content:flex-end"><button class="btn" data-close>Huỷ</button><button class="btn btn-primary" id="_ok">${esc(okLabel)}</button></div>`,
        { onClose: () => res(false) });
      $("#_ok", m.el).onclick = () => { m.el.remove(); res(true); };
    });
  }

  // ---------- API
  let token = null;
  async function api(path, { method = "GET", body, raw, headers = {}, timeout = 300000, retryBusy = 0, onBusy } = {}) {
    const once = async () => {
      const h = { ...headers };
      if (token) h.Authorization = "Bearer " + token;
      let payload = body;
      if (body !== undefined && !raw) { h["Content-Type"] = "application/json"; payload = JSON.stringify(body); }
      const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), timeout);
      let res;
      try { res = await fetch(path, { method, headers: h, body: payload, credentials: "same-origin", signal: ctl.signal }); }
      catch (e) { clearTimeout(tm); throw new Error(e.name === "AbortError" ? "Hết thời gian chờ máy chủ" : "Không kết nối được máy chủ"); }
      clearTimeout(tm);
      let data = null;
      const text = await res.text();
      try { data = text ? JSON.parse(text) : null; } catch { data = { error: text.slice(0, 200) }; }
      if (!res.ok) {
        // cookie cổng chống bot hết hạn/bị xoá -> mở lại xác minh Turnstile rồi người dùng thao tác lại
        if (res.status === 403 && data?.extra?.needVerify && window.MSFF_GATE) window.MSFF_GATE.show();
        const err = new Error(data?.error || `Lỗi ${res.status}`); err.status = res.status; err.extra = data?.extra; throw err;
      }
      return data;
    };
    for (let i = 0; ; i++) {
      try { return await once(); }
      catch (e) {
        // Máy đang ghép file khác: giữ ô chờ và gọi lại. Không ném ra để trang hiện toast đỏ.
        if (!e.extra?.busy || i >= retryBusy) throw e;
        if (typeof onBusy === "function") onBusy(i + 1);
      }
    }
  }

  // ---------- config + auth
  let config = null, user = null, authMode = "local", fbAuth = null;
  let pendingBridgeCode = null, bridgeExchange = null;

  // Native bắt deep link skinff://studio-auth?code=... rồi gọi:
  //   window.SkinFFAuth.complete(code)
  // Có thêm event để host WebView có thể dispatch CustomEvent("skinff-auth", {detail:{code}}).
  async function completeBridgeAuth(code) {
    const clean = String(code || "").trim();
    if (!clean) throw new Error("Thiếu mã đăng nhập từ SkinFF");
    pendingBridgeCode = clean;
    if (!config || (authMode === "firebase" && !fbAuth)) return;
    if (bridgeExchange) return bridgeExchange;
    bridgeExchange = (async () => {
      const r = await api("/api/app/auth/exchange", { method: "POST", body: { code: pendingBridgeCode } });
      pendingBridgeCode = null;
      if (r.customToken) {
        if (!fbAuth) throw new Error("Firebase chưa sẵn sàng");
        await fbAuth.signInWithCustomToken(r.customToken);
      } else if (r.devToken) {
        token = r.devToken;
        localStorage.setItem("msff_dev_token", token);
        await refreshMe();
      } else throw new Error("Máy chủ không trả phiên đăng nhập");
    })();
    try { await bridgeExchange; }
    catch (e) { toast(e.message, "danger", 6000); throw e; }
    finally { bridgeExchange = null; }
  }
  window.SkinFFAuth = { complete: completeBridgeAuth };
  window.addEventListener("skinff-auth", (e) => completeBridgeAuth(e.detail?.code || e.detail).catch(() => {}));
  if (skinFFEmbed) {
    const q = new URLSearchParams(location.search);
    const initialCode = q.get("code") || q.get("authCode") || q.get("handoff");
    if (initialCode) {
      pendingBridgeCode = initialCode;
      q.delete("code"); q.delete("authCode"); q.delete("handoff");
      history.replaceState(null, "", `${location.pathname}?${q.toString()}${location.hash}`);
    }
  }

  // Chế độ redirect dùng Firebase Auth redirect, không dùng OAuth implicit/id_token trong URL.
  function loginGoogleRedirect() {
    const provider = new firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    return fbAuth.signInWithRedirect(provider);
  }
  const listeners = new Set();
  const onUser = (fn) => { listeners.add(fn); if (config) fn(user); };
  const emit = () => listeners.forEach((fn) => { try { fn(user); } catch (e) { console.error(e); } });

  async function loadScript(src) {
    return new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = () => rej(new Error("không tải được " + src)); document.head.appendChild(s); });
  }

  async function refreshMe() {
    if (!token) { user = null; emit(); return null; }
    try { const r = await api("/api/me"); user = r.user; user.earn = r.earn; }
    catch (e) { if (e.status === 401) { token = null; user = null; } else if (e.status === 403) { user = { banned: true, name: "Tài khoản bị khoá", coins: 0 }; toast(e.message, "danger"); } }
    emit();
    return user;
  }

  async function initAuth() {
    authMode = config.authMode;
    if (authMode === "firebase" && config.firebase) {
      await loadScript("https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js");
      await loadScript("https://www.gstatic.com/firebasejs/10.14.1/firebase-auth-compat.js");
      firebase.initializeApp(config.firebase);
      fbAuth = firebase.auth();
      fbAuth.languageCode = "vi";
      await new Promise((res) => {
        fbAuth.onAuthStateChanged(async (u) => {
          token = u ? await u.getIdToken() : null;
          await refreshMe();
          res();
        });
      });
      if (pendingBridgeCode) await completeBridgeAuth(pendingBridgeCode);
      setInterval(async () => { if (fbAuth.currentUser) token = await fbAuth.currentUser.getIdToken(); }, 20 * 60 * 1000);
      if (!fbAuth.currentUser) preloadGis();   // tải sẵn script GIS để popup mở ngay trong cử chỉ bấm nút (không bị chặn popup)
    } else {
      token = localStorage.getItem("msff_dev_token") || null;
      await refreshMe();
      if (pendingBridgeCode) await completeBridgeAuth(pendingBridgeCode);
    }
  }

  const AUTH_MSG = {
    "auth/invalid-email": "Email không hợp lệ", "auth/user-not-found": "Không tìm thấy tài khoản với email này", "auth/wrong-password": "Sai mật khẩu",
    "auth/invalid-credential": "Email hoặc mật khẩu không đúng", "auth/invalid-login-credentials": "Email hoặc mật khẩu không đúng",
    "auth/email-already-in-use": "Email này đã có tài khoản, hãy đăng nhập", "auth/weak-password": "Mật khẩu cần ít nhất 6 ký tự",
    "auth/too-many-requests": "Thử quá nhiều lần, đợi một lát rồi thử lại", "auth/network-request-failed": "Lỗi mạng, kiểm tra kết nối",
    "auth/operation-not-allowed": "Cách đăng nhập này chưa được bật, hãy dùng Google", "auth/popup-closed-by-user": "", "auth/cancelled-popup-request": "",
    "auth/unauthorized-domain": "Tên miền này chưa được cho phép đăng nhập", "auth/user-disabled": "Tài khoản đã bị khoá",
  };
  const authError = (e) => (e && e.code in AUTH_MSG ? AUTH_MSG[e.code] : (e?.message || String(e)));

  /** Chuyển sang trang đăng nhập (giữ đường dẫn để quay lại). */
  function login() {
    if (skinFFEmbed) {
      const url = "/studio-auth";
      if (window.SkinFFBridge && typeof window.SkinFFBridge.openExternal === "function") {
        window.SkinFFBridge.openExternal(url);
      } else {
        location.href = url;
      }
      return;
    }
    if (location.pathname.replace(/\.html$/, "") === "/login") return;
    const next = location.pathname + location.search + location.hash;
    location.href = "/login" + (next && next !== "/" ? "?next=" + encodeURIComponent(next) : "");
  }
  // Đăng nhập Google qua Google Identity Services: popup mở THẲNG accounts.google.com (không qua trang trung gian
  // /__/auth/handler của Firebase), lấy access token rồi đưa cho Firebase. Trả "ok" | "cancel" | "fail" (fail -> dùng popup Firebase).
  let gisReady = null;
  function preloadGis() {
    if (!config?.googleClientId || gisReady) return;
    gisReady = loadScript("https://accounts.google.com/gsi/client").catch(() => { gisReady = null; });
  }
  async function loginGoogleGis() {
    if (!config?.googleClientId) return "fail";
    try { await (gisReady || (preloadGis(), gisReady)); } catch { return "fail"; }
    if (!window.google?.accounts?.oauth2) return "fail";
    return new Promise((res) => {
      let done = false; const finish = (v) => { if (!done) { done = true; res(v); } };
      try {
        const tc = google.accounts.oauth2.initTokenClient({
          client_id: config.googleClientId, scope: "openid email profile", prompt: "select_account",
          callback: async (r) => {
            if (!r || !r.access_token) return finish("fail");
            try { await fbAuth.signInWithCredential(firebase.auth.GoogleAuthProvider.credential(null, r.access_token)); finish("ok"); }
            catch (e) { console.warn("GIS -> Firebase lỗi", e); finish("fail"); }
          },
          error_callback: (e) => finish(e && e.type === "popup_closed" ? "cancel" : "fail"),
        });
        tc.requestAccessToken();
      } catch (e) { console.warn("GIS lỗi", e); finish("fail"); }
    });
  }
  async function loginGoogle() {
    if (authMode !== "firebase") return loginDev("google@local");
    // Trang handoff cho SkinFF không dùng OAuth implicit redirect (id_token trong URL);
    // luôn dùng GIS/Firebase, rồi chỉ đưa mã handoff ngẫu nhiên vào deep link.
    const appAuthPage = location.pathname.replace(/\.html$/, "") === "/studio-auth";
    if (!appAuthPage && config.googleClientId && config.googleLoginMode === "redirect") return loginGoogleRedirect();
    const gis = await loginGoogleGis();
    if (gis !== "fail") return;            // ok hoặc người dùng tự đóng popup
    const provider = new firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    try { await fbAuth.signInWithPopup(provider); }
    catch (e) {
      if (e.code === "auth/popup-blocked" || e.code === "auth/operation-not-supported-in-this-environment") return fbAuth.signInWithRedirect(provider);
      const msg = authError(e); if (msg) throw new Error(msg);
    }
  }
  async function loginEmail(email, password) {
    if (authMode !== "firebase") return loginDev(email);
    try { await fbAuth.signInWithEmailAndPassword(email.trim(), password); }
    catch (e) { throw new Error(authError(e)); }
  }
  async function registerEmail(name, email, password) {
    if (authMode !== "firebase") return loginDev(email);
    try {
      const cred = await fbAuth.createUserWithEmailAndPassword(email.trim(), password);
      if (name.trim()) { await cred.user.updateProfile({ displayName: name.trim() }); token = await cred.user.getIdToken(true); await refreshMe(); }
      // tài khoản email/mật khẩu phải xác minh email mới kiếm xu được (chống spam acc) -> gửi thư ngay
      try { await cred.user.sendEmailVerification(); } catch { /* không chặn đăng ký */ }
    } catch (e) { throw new Error(authError(e)); }
  }
  /** Gửi lại thư xác minh email (trang Kiếm xu). Sau khi bấm link trong thư, đăng nhập lại để token có email_verified. */
  async function sendVerifyEmail() {
    if (authMode !== "firebase" || !fbAuth?.currentUser) throw new Error("Hãy đăng nhập lại");
    try { await fbAuth.currentUser.sendEmailVerification(); } catch (e) { throw new Error(authError(e)); }
  }
  async function resetPassword(email) {
    if (authMode !== "firebase") throw new Error("Chế độ local không có đặt lại mật khẩu");
    try { await fbAuth.sendPasswordResetEmail(email.trim()); }
    catch (e) { throw new Error(authError(e)); }
  }
  async function loginDev(name) {
    const v = String(name || "tester").trim().replace(/[^\w@.-]/g, "_") || "tester";
    token = "dev:" + v; localStorage.setItem("msff_dev_token", token); await refreshMe();
  }
  async function logout() {
    if (authMode === "firebase" && fbAuth) await fbAuth.signOut();
    localStorage.removeItem("msff_dev_token"); token = null; user = null; emit();
  }

  // ---------- khung: sidebar + topbar
  const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const I = {
    home: svg(`<path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z"/>`),
    shop: svg(`<path d="M6.5 8h11l-.8 11.2a1 1 0 0 1-1 .8H8.3a1 1 0 0 1-1-.8z"/><path d="M9 8V6.8A3 3 0 0 1 12 4a3 3 0 0 1 3 2.8V8"/>`),
    studio: svg(`<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z"/><path d="m12 12-8-4.5M12 12l8-4.5M12 12v9"/>`),
    coin: `<img class="coin-ic" src="/img/coin.svg?v=1" alt="">`,
    bank: svg(`<path d="M4 10 12 4l8 6"/><path d="M6 10v7M10 10v7M14 10v7M18 10v7M4 17h16"/>`),
    hist: svg(`<path d="M8 7h8M8 12h8M8 17h5"/><path d="M7 3h8l4 4v14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/>`),
    cart: svg(`<path d="M14 3H7a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5"/>`),
    chat: svg(`<path d="M21 12a8 8 0 0 1-11.5 7.2L4 20.5l1.2-4.2A8 8 0 1 1 21 12z"/>`),
    clip: svg(`<rect x="3.5" y="6.5" width="12" height="11" rx="2"/><path d="m15.5 10 5-2.5v9l-5-2.5"/>`),
    play: svg(`<circle cx="12" cy="12" r="8.5"/><path d="M10.2 8.6v6.8l5.4-3.4z"/>`),
    send: svg(`<path d="M20.5 4 3.5 10.8l6 2.2 2.2 6z"/><path d="m9.5 13 4.5-4"/>`),
  };
  // Mục "Cách cài" ở menu bên (02/12/2026, user yêu cầu): video hướng dẫn cài theo nền tảng, link lấy từ cấu hình
  // site.guideVideo (Admin → Cấu hình). Nền tảng nào chưa có link thì không hiện dòng đó. Dùng chung cho nút "Cách cài" ở File đã tạo.
  const guideLink = (platform) => {
    const g = config?.site?.guideVideo;
    const v = g && typeof g === "object" ? (platform === "ios" ? g.ios : g.android) : g;
    const s = String(v || "").trim();
    return /^https:\/\//i.test(s) ? s : "";
  };
  const guideMenu = () => {
    const links = [["android", "Cài trên Android"], ["ios", "Cài trên iOS"]].map(([p, l]) => [guideLink(p), l, I.play]).filter(([h]) => h);
    return links.length ? [["Cách cài", links]] : [];
  };
  const MENU = [
    ["Menu chính", [["/", "Trang chủ", I.home], ["/studio", "Tạo mod skin", I.studio], ["https://t.me/khatri_ashok04", "Liên hệ ASHOK", I.chat],
      // 04/12/2026 (user yêu cầu): kênh Telegram thông báo, nằm ngay dưới Liên hệ Telegram.
      ["https://t.me/ogios1", "Kênh tele", I.send]]],
    ["Của tôi", [["/builds", "File đã tạo", I.cart], ]],
  ];
  const here = () => (location.pathname.replace(/\.html$/, "").replace(/\/index$/, "/") || "/");
  const shellHref = (href) => {
    if (!skinFFEmbed || /^https?:/i.test(href)) return href;
    const url = new URL(href, location.origin);
    url.searchParams.set("client", "skinff");
    return url.pathname + url.search + url.hash;
  };
  function renderShell() {
    const top = $("#topbar"); if (!top) return;
    document.body.classList.add("app");
    document.body.classList.toggle("skinff-embed", skinFFEmbed);
    const cur = here();
    document.body.classList.add("page-" + (cur === "/" ? "home" : cur.slice(1).replace(/\W+/g, "-")));
    const menu = [MENU[0], ...guideMenu(), ...MENU.slice(1)];   // "Cách cài" ngay dưới Menu chính
    const menuHashes = new Set(menu.flatMap(([, links]) => links.map(([h]) => h)).filter((h) => h.includes("#")));
    const createRoutes = new Set(["/studio", "/guns", "/items", "/anims", "/macdinh", "/hoso"]);
    const isActive = (h) => { const [p, hash] = h.split("#"); if (p === "/studio" && createRoutes.has(cur)) return true; if (p !== cur) return false; if (hash) return location.hash === "#" + hash; return !menuHashes.has(cur + location.hash); };
    const side = document.createElement("aside"); side.className = "side"; side.id = "side";
    side.innerHTML = `<a class="brand" href="${esc(shellHref("/"))}"><span class="logo">M</span><span>${esc(config.site.siteName)}<small>${esc(config.site.tagline)}</small></span></a>
      ${menu.map(([sec, links]) => `<div class="sec">${sec}</div>${links.map(([h, l, ic]) => {
        const ext = /^https?:/i.test(h);
        return `<a href="${esc(shellHref(h))}" data-route="${esc(h)}" ${ext && !skinFFEmbed ? 'target="_blank" rel="noopener"' : ""} class="${!ext && isActive(h) ? "active" : ""}"><span class="ic">${ic}</span>${esc(l)}</a>`;
      }).join("")}`).join("")}
      <div class="sec">Công cụ</div><label class="side-theme" for="themeSel"><span class="ic">${MOON_IC}</span><span class="side-theme-l">Giao diện</span>
        <span class="theme-sel"><select id="themeSel" aria-label="Giao diện">${[["system", "Hệ thống"], ["light", "Sáng"], ["dark", "Tối"]]
          .map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></span></label>`;
    // 04/12/2026 (user): nút sáng / tối chuyển từ thanh trên vào menu để thanh trên đủ chỗ cho tên web + chuông; chọn Sáng / Tối /
    // Hệ thống (mặc định Hệ thống = theo máy, đổi ngay khi máy đổi; Sáng / Tối thì nhớ lựa chọn). Ô chọn (select) nằm bên phải chữ
    // "Giao diện" cho gọn (user, thay hàng 3 nút); điện thoại mở bảng chọn gốc của máy.
    const themeSel = $("#themeSel", side);
    paintThemeSeg = () => { themeSel.value = lsTheme() || "system"; };
    themeSel.addEventListener("change", () => {
      const v = themeSel.value;
      if (v === "system") { try { localStorage.removeItem(THEME_KEY); } catch { /* bỏ qua */ } applyTheme(sysLight.matches ? "light" : "dark"); }
      else applyTheme(v, true);
      paintThemeSeg();
    });
    paintThemeSeg();
    const scrim = document.createElement("div"); scrim.className = "side-scrim";
    document.body.prepend(scrim); document.body.prepend(side);
    const closeSide = () => document.body.classList.remove("side-open");
    scrim.onclick = closeSide; side.addEventListener("click", (e) => { if (e.target.closest("a")) closeSide(); });

    top.innerHTML = `<div class="topbar-in">
      <button class="icon-btn menu-btn" id="menuBtn" aria-label="Menu"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
      <a class="brand mobile" href="${esc(shellHref("/"))}"><span class="logo">M</span><span>${esc(config.site.siteName)}</span></a>
      <span class="spacer"></span>
      <button class="ntf-btn" id="ntfBtn" type="button" title="Thông báo" aria-label="Thông báo" aria-haspopup="dialog" aria-expanded="false">${NTF_IC.bell}<span class="ntf-count" id="ntfCount" hidden></span></button>
      <span id="userBox" class="row" style="flex-wrap:nowrap;gap:8px"></span>
    </div>`;
    $("#ntfBtn").onclick = () => ntf.toggle();
    ntf.render();
    $("#menuBtn").onclick = () => document.body.classList.toggle("side-open");
    const onScroll = () => top.classList.toggle("is-stuck", window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("hashchange", () => $$("#side a[data-route]").forEach((a) => a.classList.toggle("active", isActive(a.dataset.route))));
    onUser(renderUserBox);
    onUser((u) => ntf.onUserChange(u));
  }
  // ---------- chuông thông báo (04/12/2026, user: "icon thông báo… đừng tăng chi phí server")
  // Nguồn: thông báo chung = config.site.notices (/api/config, đã tải sẵn, CDN); thông báo riêng = user.inbox (/api/me, doc user
  // đã đọc sẵn). Không gọi API riêng, không hỏi lại định kỳ. Đã xem tới đâu lưu ở localStorage (không ghi server).
  const NTF_IC = {
    bell: svg(`<path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 2H4.5z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>`),
    update: svg(`<path d="M12 3.5 14.2 9l5.8.4-4.5 3.7 1.4 5.7L12 15.6l-4.9 3.2 1.4-5.7L4 9.4 9.8 9z"/>`),
    report: svg(`<path d="M12 4 21 19.5H3z"/><path d="M12 10v4.2M12 17.2v.1"/>`),
    ok: svg(`<circle cx="12" cy="12" r="8.5"/><path d="m8.3 12.3 2.4 2.4 5-5.2"/>`),
    coins: svg(`<ellipse cx="12" cy="7.5" rx="7" ry="3"/><path d="M5 7.5v4.5c0 1.7 3.1 3 7 3s7-1.3 7-3V7.5"/><path d="M5 12v4.5c0 1.7 3.1 3 7 3s7-1.3 7-3V12"/>`),
    info: svg(`<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8v.1"/>`),
  };
  const ntf = (() => {
    const K_UPD = "msff_ntf_upd", K_ME = (uid) => "msff_ntf_me_" + uid, K_TOAST = (uid) => "msff_ntf_toast_" + uid;
    const FIRST_WINDOW = 7 * 86400_000;   // lần đầu vào web: chỉ thông báo chung trong 7 ngày gần đây tính là mới
    let tab = "all", panel = null, scrim = null, snapshot = null;
    const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
    const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* chế độ riêng tư: bỏ qua */ } };
    const t = (iso) => Date.parse(iso) || 0;
    const notices = () => (Array.isArray(config?.site?.notices) ? config.site.notices : []);
    const inbox = () => (user && Array.isArray(user.inbox) ? user.inbox : []);
    function seenUpd() {
      const v = lsGet(K_UPD);
      if (v !== null) return Number(v) || 0;
      return Date.now() - FIRST_WINDOW;
    }
    // Tài khoản mới mở chuông lần đầu: inbox của họ đều là việc thật (báo lỗi, nạp xu) -> chưa xem thì tính là mới.
    const seenMe = () => (user?.uid ? Number(lsGet(K_ME(user.uid))) || 0 : 0);
    function items() {
      const su = seenUpd(), sm = seenMe();
      const mine = inbox().map((x) => ({ ...x, src: "me", isNew: t(x.at) > sm }));
      const upd = notices().map((x) => ({ ...x, src: "upd", isNew: t(x.at) > su }));
      return { mine, upd, all: [...mine, ...upd].sort((a, b) => t(b.at) - t(a.at)) };
    }
    const unread = () => { const s = items(); return { me: s.mine.filter((x) => x.isNew).length, upd: s.upd.filter((x) => x.isNew).length }; };
    function ago(iso) {
      const d = Date.now() - t(iso);
      if (d < 60_000) return "vừa xong";
      if (d < 3600_000) return Math.floor(d / 60_000) + " phút trước";
      if (d < 86400_000) return Math.floor(d / 3600_000) + " giờ trước";
      if (d < 7 * 86400_000) return Math.floor(d / 86400_000) + " ngày trước";
      return fmtTime(iso).split(" ").slice(-1)[0] || fmtTime(iso);
    }
    function icon(x) {
      if (x.src === "upd") return `<span class="ntf-ic k-update">${NTF_IC.update}</span>`;
      if (x.kind === "report") { const ok = /xác nhận/i.test(x.title); return `<span class="ntf-ic k-report${ok ? " ok" : ""}">${ok ? NTF_IC.ok : NTF_IC.report}</span>`; }
      if (x.kind === "coins" || x.kind === "refund") return `<span class="ntf-ic k-coins">${NTF_IC.coins}</span>`;
      return `<span class="ntf-ic">${NTF_IC.info}</span>`;
    }
    function row(x) {
      const ext = /^https?:/i.test(x.link || "");
      const inner = `${icon(x)}<span class="ntf-body"><div class="ntf-title">${esc(x.title)}</div>${x.text ? `<div class="ntf-text">${esc(x.text)}</div>` : ""}<div class="ntf-time">${esc(ago(x.at))}${x.src === "upd" ? " · Cập nhật web" : ""}</div></span>`;
      const cls = `ntf-item${x.isNew ? " is-new" : ""}`;
      return x.link ? `<a class="${cls}" href="${esc(ext ? x.link : shellHref(x.link))}"${ext && !skinFFEmbed ? ' target="_blank" rel="noopener noreferrer"' : ""}>${inner}</a>` : `<div class="${cls}">${inner}</div>`;
    }
    function listHtml() {
      const s = snapshot || items();
      const rows = tab === "me" ? s.mine : tab === "upd" ? s.upd : s.all;
      if (tab === "me" && !user) return `<div class="ntf-empty">${NTF_IC.bell}Đăng nhập để nhận phản hồi báo lỗi, xu nạp và xu hoàn.<br><button class="btn btn-primary btn-sm" type="button" data-ntf-login>Đăng nhập</button></div>`;
      if (!rows.length) return `<div class="ntf-empty">${NTF_IC.bell}${tab === "upd" ? "Chưa có cập nhật nào." : "Chưa có thông báo nào."}</div>`;
      return rows.map(row).join("");
    }
    function paint() {
      if (!panel) return;
      const s = snapshot || items();
      const n = { all: s.all.filter((x) => x.isNew).length, me: s.mine.filter((x) => x.isNew).length, upd: s.upd.filter((x) => x.isNew).length };
      panel.querySelector(".ntf-tabs").innerHTML = [["all", "Tất cả"], ["me", "Của bạn"], ["upd", "Cập nhật"]]
        .map(([k, l]) => `<button type="button" class="ntf-tab${tab === k ? " on" : ""}" data-ntf-tab="${k}">${l}${n[k] ? `<i>${n[k] > 9 ? "9+" : n[k]}</i>` : ""}</button>`).join("");
      panel.querySelector(".ntf-list").innerHTML = listHtml();
    }
    function markSeen() {
      const s = items();
      const maxUpd = Math.max(0, ...s.upd.map((x) => t(x.at)));
      if (maxUpd > seenUpd() || lsGet(K_UPD) === null) lsSet(K_UPD, String(Math.max(maxUpd, Date.now() - FIRST_WINDOW)));
      if (user?.uid) { const maxMe = Math.max(0, ...s.mine.map((x) => t(x.at))); if (maxMe > seenMe()) lsSet(K_ME(user.uid), String(maxMe)); }
      render();
    }
    function open() {
      if (panel) return;
      snapshot = items();   // giữ chấm "mới" trong lúc bảng đang mở, đánh dấu đã xem ngay
      $$(".toast").forEach((x) => { if (x.textContent.endsWith("Bấm chuông để xem.")) x.remove(); });   // toast nhắc chuông đè đầu bảng
      const u = unread();
      tab = u.me ? "me" : "all";
      scrim = document.createElement("div"); scrim.className = "ntf-scrim"; scrim.onclick = close;
      panel = document.createElement("div"); panel.className = "ntf-panel"; panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", "Thông báo");
      panel.innerHTML = `<div class="ntf-head"><h3>Thông báo</h3><button type="button" class="ntf-x" data-ntf-close aria-label="Đóng">×</button></div><div class="ntf-tabs"></div><div class="ntf-list"></div>`;
      panel.addEventListener("click", (e) => {
        const tb = e.target.closest("[data-ntf-tab]");
        if (tb) { tab = tb.dataset.ntfTab; paint(); return; }
        if (e.target.closest("[data-ntf-close]")) { close(); return; }
        if (e.target.closest("[data-ntf-login]")) { close(); login(); return; }
        if (e.target.closest("a.ntf-item")) close();
      });
      document.body.append(scrim, panel);
      if (matchMedia("(max-width:560px)").matches) document.body.classList.add("ntf-lock");   // điện thoại: tấm dưới, khoá cuộn trang sau
      paint();
      markSeen();
      $("#ntfBtn")?.setAttribute("aria-expanded", "true");
      document.addEventListener("keydown", onKey);
    }
    function close() {
      if (!panel) return;
      panel.remove(); scrim?.remove(); panel = scrim = snapshot = null;
      document.body.classList.remove("ntf-lock");
      $("#ntfBtn")?.setAttribute("aria-expanded", "false");
      document.removeEventListener("keydown", onKey);
    }
    const onKey = (e) => { if (e.key === "Escape") close(); };
    function render() {
      const c = $("#ntfCount"); if (!c) return;
      const u = unread(), n = u.me + u.upd;
      c.hidden = !n; c.textContent = n > 9 ? "9+" : String(n);
      const b = $("#ntfBtn");
      if (b) b.title = n ? `Thông báo (${n} mới)` : "Thông báo";
      if (panel) { snapshot = snapshot || items(); paint(); }
    }
    // Thông báo riêng mới (báo lỗi được trả lời, nạp xu…): rung chuông + một toast, mỗi mục chỉ một lần.
    function onUserChange(u) {
      render();
      if (!u?.uid || panel) return;
      const lastToast = Number(lsGet(K_TOAST(u.uid))) || 0, sm = seenMe();
      const fresh = inbox().filter((x) => t(x.at) > Math.max(sm, lastToast));
      if (!fresh.length) return;
      lsSet(K_TOAST(u.uid), String(Math.max(...fresh.map((x) => t(x.at)))));
      const b = $("#ntfBtn");
      if (b) { b.classList.remove("is-ring"); void b.offsetWidth; b.classList.add("is-ring"); }
      toast(fresh.length > 1 ? `Bạn có ${fresh.length} thông báo mới. Bấm chuông để xem.` : `${fresh[0].title}. Bấm chuông để xem.`, fresh[0].kind === "report" ? "warn" : "ok", 5200);
    }
    return { render, open, close, toggle: () => (panel ? close() : open()), onUserChange };
  })();
  const MOON_IC = svg(`<path d="M20.5 13.2A8.5 8.5 0 1 1 10.8 3.5a6.6 6.6 0 0 0 9.7 9.7z"/>`);
  function themeIcon() {
    return root.getAttribute("data-theme") === "light"
      ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>`
      : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>`;
  }
  const userIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>`;
  function renderUserBox(u) {
    const box = $("#userBox"); if (!box) return;
    if (!u) {
      box.innerHTML = `<button class="btn btn-primary btn-sm" id="loginBtn">Đăng nhập</button>${skinFFEmbed ? "" : `<a class="icon-btn" href="/login" title="Đăng nhập" aria-label="Đăng nhập">${userIcon}</a>`}`;
      $("#loginBtn").onclick = login; return;
    }
    const accountHref = shellHref("/account");
    box.innerHTML = `<a class="coins" href="${esc(accountHref)}" title="Xu của bạn">${u.coins}</a>
      <a href="${esc(accountHref)}" title="${esc(u.name || "")}">${u.photo ? `<img class="avatar" src="${esc(u.photo)}" alt="" referrerpolicy="no-referrer">` : `<span class="avatar">${esc((u.name || u.email || "?")[0].toUpperCase())}</span>`}</a>`;
  }

  function holdBoot() { bootHeld = true; }
  function finishBoot() {
    if (document.body.dataset.booted) return;
    document.body.dataset.booted = "1";
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const wait = reduce ? 0 : Math.max(0, 480 - (performance.now() - bootT0));
    setTimeout(() => {
      document.body.classList.add("is-in");
      const el = document.getElementById("boot");
      if (!el) return;
      el.classList.add("is-out");
      setTimeout(() => el.remove(), reduce ? 0 : 640);
    }, wait);
  }
  setTimeout(() => { if (!bootHeld) finishBoot(); }, 80);
  setTimeout(() => finishBoot(), 8000);

  let webSeen = "";
  function showWebUpdate() {
    if (document.getElementById("webUpdate")) return;
    const bar = document.createElement("div");
    bar.id = "webUpdate";
    bar.className = "notice";
    bar.style.cssText = "position:sticky;top:0;z-index:80;border-radius:0;text-align:center";
    bar.innerHTML = `Web vừa có bản mới. Hãy tải lại trang rồi tạo file mới. Nút Tải lại trong File đã tạo chỉ tải đúng file cũ. <button class="btn btn-sm" type="button" id="webUpdateBtn">Tải lại trang</button>`;
    document.body.prepend(bar);
    $("#webUpdateBtn").onclick = () => location.reload();
  }
  async function watchWeb() {
    try {
      const res = await fetch("/js/webver.js?t=" + Date.now(), { cache: "no-store" });
      if (!res.ok) return;
      const m = (await res.text()).match(/MSFF_WEB="([^"]*)"/);
      const v = m ? m[1] : "";
      if (!v) return;
      if (!webSeen) { webSeen = v; return; }
      if (v !== webSeen) showWebUpdate();
    } catch { /* mất mạng thì thôi */ }
  }
  watchWeb();
  setInterval(watchWeb, 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) watchWeb(); });

  // Lớp video khi mở web: che cả trang. Chỉ tắt khi bấm mở video. Link mới (id khác) thì hiện lại.
  function showWatchCard(site) {
    const w = site?.watch;
    const path = location.pathname.replace(/\.html$/, "").replace(/\/+$/, "") || "/";
    if (!w?.on || !w.url || !w.id) return;
    if (path === "/admin" || path === "/studio-auth") return;
    const seenKey = "msff_watch";
    try { if (localStorage.getItem(seenKey) === w.id) return; } catch { /* storage bị chặn thì vẫn hiện */ }
    if (document.getElementById("watchGate")) return;
    const el = document.createElement("div");
    el.id = "watchGate";
    el.className = "watch-gate";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-labelledby", "watchTitle");
    const text = w.text ? `<p class="watch-text">${esc(w.text)}</p>` : "";
    el.innerHTML = `<div class="watch-card">
      <span class="watch-mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M9 7.2v9.6L16.8 12 9 7.2z"/></svg></span>
      <p class="watch-kicker">Mới</p>
      <h2 id="watchTitle">${esc(w.title)}</h2>
      ${text}
      <a class="btn btn-brand" id="watchGo" href="${esc(w.url)}" target="_blank" rel="noopener noreferrer">Xem video</a>
    </div>`;
    const close = () => {
      document.removeEventListener("keydown", onKey, true);
      document.body.classList.remove("watch-lock");
      el.remove();
    };
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return; }
      if (e.key === "Tab") { e.preventDefault(); $("#watchGo", el)?.focus(); }
    };
    document.body.classList.add("watch-lock");
    document.body.appendChild(el);
    document.addEventListener("keydown", onKey, true);
    $("#watchGo", el).focus();
    el.addEventListener("click", (e) => { if (e.target === el) e.preventDefault(); });
    $("#watchGo", el).addEventListener("click", (e) => {
      try { localStorage.setItem(seenKey, w.id); } catch { /* vẫn mở link */ }
      if (skinFFEmbed && window.SkinFFBridge && typeof window.SkinFFBridge.openExternal === "function") {
        e.preventDefault();
        window.SkinFFBridge.openExternal(w.url);
      }
      close();
    });
  }

  async function boot() {
    holdBoot();
    try {
      try { config = await api("/api/config"); }
      catch (e) { document.body.innerHTML = `<div class="empty">Không tải được cấu hình máy chủ: ${esc(e.message)}</div>`; throw e; }
      document.title = document.title.replace("OGBHAGWAN", config.site.siteName);
      renderShell();
      const ann = $("#announcement");
      if (ann && config.site.announcement) { ann.innerHTML = announcementHtml(config.site.announcement); ann.classList.remove("hidden"); }
      showWatchCard(config.site);
      await initAuth();
      return config;
    } finally { finishBoot(); }
  }

  function requireLogin() {
    if (user) return true;
    toast("Hãy đăng nhập trước", "");
    login();
    return false;
  }

  // Sau khi đăng nhập trong app, xin bằng chứng key mới từ native đúng một lần trong phiên WebView.
  // Server vẫn là lớp quyết định cuối: một grant chỉ nhận một lần, tài khoản bị khoá thiết bị và cooldown 72 giờ.
  let appRewardRequested = false;
  const APP_REWARD_SESSION_KEY = "skinff_reward_requested_v1";
  window.MSFF_APP = window.MSFF_APP || {};
  let appResumeSync = null;
  let lastAppResumeSyncAt = 0;
  async function syncAfterExternalWeb() {
    if (!skinFFEmbed || !user || appResumeSync) return;
    const now = Date.now();
    if (now - lastAppResumeSyncAt < 1000) return;
    lastAppResumeSyncAt = now;
    const coinsBefore = Number(user.coins) || 0;
    appResumeSync = (async () => {
      if (authMode === "firebase" && fbAuth?.currentUser) {
        token = await fbAuth.currentUser.getIdToken();
      }
      const updated = await refreshMe();
      const coinsAfter = Number(updated?.coins) || 0;
      if (updated && coinsAfter !== coinsBefore) {
        toast(`Đã cập nhật: ${coinsAfter} xu`, "success", 4500);
      }
    })()
      .catch((e) => console.warn("SkinFF resume sync:", e))
      .finally(() => { appResumeSync = null; });
    await appResumeSync;
  }
  window.MSFF_APP.onAppResume = () => setTimeout(syncAfterExternalWeb, 150);

  // ---------- SkinFF app: cài file vừa tạo thẳng vào game bằng bộ cài của app (ticket ký, không lộ URL R2)
  const canAppInstall = () => skinFFEmbed && !!window.SkinFFBridge && typeof window.SkinFFBridge.installTicket === "function";
  async function appInstall(buildId, edition, btn) {
    if (!canAppInstall() || !buildId) return false;
    const label = btn ? btn.textContent : "";
    if (btn) { btn.disabled = true; btn.textContent = "Đang chuẩn bị…"; }
    try {
      const out = await api("/api/app/install-ticket", { method: "POST", body: { buildId, edition } });
      window.SkinFFBridge.installTicket(out.ticket);
      toast("Đang chuyển file sang bộ cài SkinFF…", "", 4500);
      return true;
    } catch (e) {
      toast(e.message, "danger", 6000);
      if (btn) { btn.disabled = false; btn.textContent = label; }
      return false;
    }
  }
  /** Trong app: thay hộp "Tải file" bằng hộp "Cài ngay". Trả false nếu không chạy trong app. */
  function appInstallResult(r, edition, what = "file") {
    if (!canAppInstall() || !r?.buildId) return false;
    const box = modal(`<div class="modal-head"><h3>File đã sẵn sàng</h3><button class="modal-close" data-close>×</button></div>
      <p>Đã tạo xong <b>${esc(r.filename)}</b>${r.names?.length ? ` (${r.names.map(esc).join(", ")})` : ""}. Bấm <b>Cài ngay</b> để app tự bung ${esc(what)} vào game.</p>
      <p class="tiny faint mt">Chưa bật Shizuku? Bấm Cài sau, bật xong vào <b>File đã tạo</b> cài lại, không mất thêm xu.</p>
      <div class="row mt" style="justify-content:flex-end"><button class="btn" id="_appLater">Cài sau</button><button class="btn btn-brand" id="_appNow">Cài ngay</button></div>`);
    $("#_appLater", box.el).onclick = () => { box.close(); toast("File được giữ trong mục File đã tạo", "", 4500); };
    $("#_appNow", box.el).onclick = async (e) => { if (await appInstall(r.buildId, edition, e.currentTarget)) box.close(); };
    return true;
  }
  if (!window.MSFF_APP.onInstallResult) {
    window.MSFF_APP.onInstallResult = (raw) => {
      let result = raw;
      try { if (typeof raw === "string") result = JSON.parse(raw); } catch { result = null; }
      if (result?.ok) toast(result.message || "Cài mod thành công", "success", 5000);
      else toast((result?.message || "Chưa cài được") + ". Vào File đã tạo để cài lại.", "danger", 7000);
    };
  }
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) window.MSFF_APP.onAppResume();
  });
  window.MSFF_APP.onRewardProof = async (raw) => {
    let result = raw;
    try { if (typeof raw === "string") result = JSON.parse(raw); } catch { return; }
    if (!result?.proof || !skinFFEmbed || !user) return;
    try {
      const reward = await api("/api/app/key-bonus", {
        method: "POST",
        body: { proof: result.proof },
      });
      if (reward?.granted) {
        await refreshMe();
        toast(`Bạn được tặng ${reward.amount || 3} xu từ key mới`, "success", 5000);
      }
    } catch (e) {
      // Không hiện lỗi cho trường hợp bình thường: key cũ, đã nhận, cooldown hoặc sai thiết bị.
      if (![401, 403, 409, 429].includes(e?.status)) console.warn("SkinFF key bonus:", e);
    }
  };
  onUser((u) => {
    if (!skinFFEmbed || !u || appRewardRequested) return;
    if (sessionStorage.getItem(APP_REWARD_SESSION_KEY) === "1") return;
    if (!window.SkinFFBridge || typeof window.SkinFFBridge.requestRewardProof !== "function") return;
    appRewardRequested = true;
    sessionStorage.setItem(APP_REWARD_SESSION_KEY, "1");
    try { window.SkinFFBridge.requestRewardProof(); }
    catch (e) { console.warn("SkinFF reward bridge:", e); }
  });

  // Trong app, các trang nội dung giữ trong WebView; đăng nhập/kiếm xu/nạp xu chạy ở
  // trình duyệt ngoài để Google và các bước vượt link hoạt động đúng.
  document.addEventListener("click", (e) => {
    if (!skinFFEmbed) return;
    const a = e.target.closest("a[href]");
    if (!a || a.hasAttribute("download")) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin) return;
    const path = url.pathname.replace(/\/+$/, "") || "/";
    if (path === "/login" || path === "/studio-auth") {
      e.preventDefault();
      login();
      return;
    }
    if (path === "/earn" || path === "/topup") {
      if (!window.SkinFFBridge || typeof window.SkinFFBridge.openExternal !== "function") return;
      e.preventDefault();
      window.SkinFFBridge.openExternal(`${path}`);
      return;
    }
    const internal = new Set(["/", "/studio", "/guns", "/items", "/anims", "/macdinh", "/hoso", "/shop", "/builds", "/ledger", "/account", "/promo"]);
    if (!internal.has(path) || url.searchParams.get("client") === "skinff") return;
    e.preventDefault();
    url.searchParams.set("client", "skinff");
    location.href = url.pathname + url.search + url.hash;
  });

  // ---------- giọng nói nhân vật: giải mã file âm thanh người dùng -> mono -> MP3 (lamejs) vừa slot VO_ của bundle.
  // Slot voice trong bundle chỉ ~8–10 KB nên thời lượng cho phép ≈ cap/1000 giây (8 kbps). Nén ở trình duyệt để máy chủ
  // không cần ffmpeg và người dùng biết ngay có vừa hay không.
  const voice = {
    // Giới hạn giây do admin đặt (cfg.site.voice.maxSeconds, mặc định 2 — KEN MOD Z dùng ~1,3 s); studio gán sau khi tải config.
    limit: 2,
    /** Thời lượng tối đa = min(giới hạn giây, giới hạn byte của slot ở 8 kbps). 8020 B -> 7.7 s nhưng limit 2 s -> 2 s. */
    maxSeconds(cap) {
      const byBytes = Math.max(0.5, Math.floor(((cap || 8000) - 250) / 1000 * 10) / 10);
      return Math.min(byBytes, voice.limit || byBytes);
    },
    async decode(file) {
      if (file.size > 40 * 1024 * 1024) throw new Error("File quá lớn (tối đa 40 MB)");
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) throw new Error("Trình duyệt không hỗ trợ đọc âm thanh");
      const ctx = new AC();
      try {
        const buf = await ctx.decodeAudioData(await file.arrayBuffer());
        return buf;
      } catch { throw new Error("Không đọc được file âm thanh này. Hãy dùng MP3/WAV/M4A/OGG."); }
      finally { ctx.close?.(); }
    },
    /** Cắt [start, start+seconds] rồi trộn mono + resample về 16 kHz. */
    async toMono16k(buf, start = 0, seconds = null) {
      const sr = 16000;
      const dur = Math.min(seconds ?? buf.duration - start, buf.duration - start);
      const frames = Math.max(1, Math.ceil(dur * sr));
      const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      const off = new OAC(1, frames, sr);
      const src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination);
      src.start(0, start, dur);
      const out = await off.startRendering();
      return out.getChannelData(0);
    },
    /** PCM float mono 16 kHz -> Uint8Array MP3 ≤ cap byte (thử 32/24/16/8 kbps). Trả {mp3, kbps, seconds}. */
    async encode(pcm, cap) {
      if (!window.lamejs) await loadScript("/js/vendor/lame.min.js");
      const sr = 16000, seconds = pcm.length / sr;
      // chuẩn hoá âm lượng (peak -1 dB) để giọng nhỏ không bị chìm
      let peak = 0; for (let i = 0; i < pcm.length; i++) { const v = Math.abs(pcm[i]); if (v > peak) peak = v; }
      const gain = peak > 0 ? Math.min(0.89 / peak, 8) : 1;
      const i16 = new Int16Array(pcm.length);
      for (let i = 0; i < pcm.length; i++) { const v = Math.max(-1, Math.min(1, pcm[i] * gain)); i16[i] = v < 0 ? v * 32768 : v * 32767; }
      for (const kbps of [32, 24, 16, 8]) {
        if (kbps * 125 * seconds > cap * 1.05 + 400) continue;   // chắc chắn không vừa -> bỏ qua
        const enc = new lamejs.Mp3Encoder(1, sr, kbps); const parts = []; let n = 0;
        for (let i = 0; i < i16.length; i += 1152) { const c = enc.encodeBuffer(i16.subarray(i, i + 1152)); if (c.length) { parts.push(c); n += c.length; } }
        const f = enc.flush(); if (f.length) { parts.push(f); n += f.length; }
        if (n > cap) continue;
        const mp3 = new Uint8Array(n); let o = 0; for (const p of parts) { mp3.set(p, o); o += p.length; }
        return { mp3, kbps, seconds };
      }
      throw new Error(`Đoạn ${seconds.toFixed(1)} giây dài quá slot giọng nói (tối đa ${voice.maxSeconds(cap)} giây)`);
    },
    b64(u8) { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); },
    fmtSec(s) { return `${(Math.round(s * 10) / 10).toFixed(1)} giây`; },
  };

  /* Ảnh icon không tải được (03/12/2026). Trước đây các trang gắn `onerror="this.remove()"` ngay trên thẻ <img>, nhưng CSP của web
     (`script-src 'self'`, không có 'unsafe-inline') chặn mọi lệnh nội tuyến -> icon hỏng vẫn nằm đó (ô vỡ ảnh) và console đầy lỗi CSP.
     Giờ thẻ ảnh chỉ đánh dấu `data-miss`; một bộ nghe chung ở đây (sự kiện `error` không nổi bọt -> phải nghe ở pha capture):
     có `data-fb` thì thử ảnh dự phòng một lần, hết thì gỡ thẻ. */
  document.addEventListener("error", (e) => {
    const im = e.target;
    if (!(im instanceof HTMLImageElement) || !im.hasAttribute("data-miss")) return;
    const fb = im.dataset.fb;
    if (fb) { im.dataset.fb = ""; im.src = fb; } else im.remove();
  }, true);

  function downloadGeneratedFile(result) {
    if (!result || !result.url || !result.filename) return;
    const a = document.createElement("a");
    a.href = result.url;
    a.download = result.filename;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  window.MSFF = { $, $$, esc, fmtBytes, fmtTime, fmtVnd, toast, modal, confirmBox, api, boot, holdBoot, finishBoot, onUser, login, loginGoogle, loginEmail, registerEmail, resetPassword, sendVerifyEmail, logout, requireLogin, refreshMe, loadScript, voice,
    skinFFEmbed, appInstall, appInstallResult, guideLink, downloadGeneratedFile,
    get config() { return config; }, get user() { return user; }, get token() { return token; }, get authMode() { return authMode; } };
})();
