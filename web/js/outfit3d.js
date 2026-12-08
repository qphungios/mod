/* Xem cả bộ đồ 3D ở Studio (04/12/2026). User đưa src web mod khác (nguyenphu-store, user nói đã mua bản quyền): "có gì tận
   dụng sài được thì lụm hết… cải tiến hơn src đó". Nhân vật đang chọn mặc đủ các món đang phối (tóc / mũ, áo, quần, giày, mặt
   nạ…) bằng LƯỚI + ẢNH MÀU THẬT của từng món, xoay / phóng được, đổi món là hình đổi theo. Món chưa chọn = đồ gốc của nhân vật.
   Dữ liệu: engine/outfit/outfitview.py qua /api/design/outfit/item (mỗi món) + /api/design/outfit/base (mỗi nhân vật), đọc một
   lần rồi lưu R2; ở đây chỉ ghép. Thiết kế riêng của món (state.designs) hiện ngay trên hình.
   Khung lưới chuẩn (x, up, fwd) -> three (-x, up, fwd): camera +z thấy mặt trước (cùng quy ước texdesign.js makeOrbit).
   Không có WebGL -> vẽ phần mềm (z-buffer trên canvas 2D), kéo vẫn xoay được. three.js r180 (MIT) ở /vendor/three, chỉ tải khi
   khung đang mở. */
(function () {
  const { api } = MSFF;
  const THREE_URL = "/vendor/three/three.module.min.js";
  let threeP = null;
  const loadThree = () => (threeP ||= import(THREE_URL));
  // đèn / bóng / pháp tuyến / chụp ảnh dùng chung các khung Xem 3D (05/12). Lỗi nạp -> bỏ cache để lần sau thử lại.
  // 06/12 tối: v=4. Số v=3 đã lên web từ tab Make (14:10–16:25) khi stage3d còn bản cũ; trình duyệt giữ file 30 ngày nên khung
  // mới chạy sân khấu cũ (5 chấm cảnh, đĩa tròn, không Chụp / Quay). Đổi nội dung stage3d.js là tăng số, đừng dùng lại số cũ.
  const STAGE_URL = "/js/stage3d.js?v=4";
  let stageP = null;
  const loadStage = () => (stageP ||= import(STAGE_URL).catch((e) => { stageP = null; throw e; }));
  // trình phát hiệu ứng (dùng chung với hộp Xem 3D của Súng / Mod lẻ), chỉ nạp khi bộ đồ có hiệu ứng. Lỗi nạp -> không có hiệu ứng.
  const VFX_JS = "/js/vfx3d.js?v=6";
  let vfxP = null;
  const loadVfx = () => (vfxP ||= new Promise((ok) => {
    if (MSFF.vfx3d) return ok();
    const s = document.createElement("script");
    s.src = VFX_JS; s.onload = () => ok(); s.onerror = () => { vfxP = null; ok(); };
    document.head.appendChild(s);
  }));
  const SW_W = 300, SW_H = 400;            // khung vẽ phần mềm (điểm ảnh)
  const MESH_FAMS = ["Hair", "Head", "Accessory", "Top", "Bottom", "Shoe"];

  function b64buf(s) { const bin = atob(String(s || "")), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; }
  /** payload engine (texdesign.mesh_payload) -> { pos: Float32 three (-x, up, fwd), uv: v = 0 ở mép TRÊN ảnh, tri } */
  function decodeMesh(m) {
    if (!m || m.v !== 1 || !m.n || !m.t) return null;
    const p16 = new Int16Array(b64buf(m.pos)), u16 = new Uint16Array(b64buf(m.uv));
    const tri = m.i32 ? new Uint32Array(b64buf(m.tri)) : new Uint16Array(b64buf(m.tri));
    if (p16.length !== m.n * 3 || u16.length !== m.n * 2 || tri.length !== m.t * 3) return null;
    const pos = new Float32Array(m.n * 3), uv = new Float32Array(m.n * 2);
    for (let i = 0; i < m.n; i++) {
      pos[i * 3] = -p16[i * 3] / m.q; pos[i * 3 + 1] = p16[i * 3 + 1] / m.q; pos[i * 3 + 2] = p16[i * 3 + 2] / m.q;
      uv[i * 2] = u16[i * 2] / 65535; uv[i * 2 + 1] = 1 - u16[i * 2 + 1] / 65535;
    }
    return { n: m.n, pos, uv, tri };
  }
  // tag = mesh.src ("<id>#<sub>" / "base:<slot>"): khoá ghép trọng số xương của /api/outfit3d/skin vào đúng mảnh
  const decodeParts = (parts) => (parts || []).map((p) => ({ ...p, geo: decodeMesh(p.mesh), tag: p.mesh?.src || "", mesh: undefined })).filter((p) => p.geo);

  // ---- dữ liệu (bộ nhớ đệm trong trang; lỗi thì bỏ khỏi đệm để lần sau thử lại)
  const itemCache = new Map(), baseCache = new Map();
  function cached(map, key, make) {
    if (!map.has(key)) map.set(key, make().catch((e) => { map.delete(key); throw e; }));
    return map.get(key);
  }
  // DATA_V = OUTFIT3D_VER của lib/app.js: API trả `max-age=3600`, cùng URL thì trình duyệt giữ bản cũ 1 giờ -> đổi cùng lúc.
  // 5 (04/12 đêm): áo bóng đá đúng lưới, vẽ mặt, da / mặt tự thêm như lúc tạo file, đồ gốc Ryden / Misha, màu da theo nhân vật
  // (04/12 đêm) hiệu ứng / dáng đứng / trọng số xương đi route RIÊNG với số bản XV bên dưới: DATA_V không đổi.
  // 6 (04/12 đêm, ảnh user: gói TV Woman trên Kapella vẽ cả người bằng ảnh da) = OUTFIT3D_WEB_V của lib/outfit3d.js: chỉ món kho
  // nhân vật đổi khoá R2, số này đổi để CDN / trình duyệt bỏ bản cũ.
  // 7 (05/12): mảnh mang `nrm` = ảnh pháp tuyến N của game (nếp vải) = OUTFIT3D_WEB_V "7"
  const DATA_V = "7";   // 4 (04/12 tối): route công khai /api/outfit3d/* (CDN giữ). 3: đồ gốc luôn đọc từ base Android
  // 04/12 tối ("chờ tải model 3d lâu lắm"): gọi KHÔNG kèm Authorization — CDN của Vercel chỉ giữ request không có header đó ->
  // món đã có người xem (hoặc đã dựng sẵn bằng scripts/prewarm3d.mjs) tải gần như tức thì, không gọi hàm. Dữ liệu công khai.
  async function getPublic(url, timeout = 150000) {
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), timeout);
    try {
      const res = await fetch(url, { signal: ctl.signal });
      const data = await res.json().catch(() => null);
      if (!res.ok) { const err = new Error(data?.error || `Lỗi ${res.status}`); err.status = res.status; err.extra = data?.extra; throw err; }
      return data;
    } catch (e) {
      if (e.name === "AbortError") throw new Error("Hết thời gian chờ máy chủ");
      throw e;
    } finally { clearTimeout(tm); }
  }
  const fetchItem = (id) => cached(itemCache, id, async () => {
    const r = await getPublic(`/api/outfit3d/item?item=${encodeURIComponent(id)}&v=${DATA_V}`);
    return { ...r, parts: decodeParts(r.parts) };
  });
  // Trang phục Mod lẻ (05/12, lib/preview3d.js /api/preview3d/wear): món kho game, cùng dạng món Studio. pick.url = URL đó.
  const wearCache = new Map();
  const fetchWear = (url) => cached(wearCache, url, async () => {
    const r = await getPublic(url);
    return { ...r, parts: decodeParts(r.parts) };
  });
  // đồ gốc không phụ thuộc nền tảng (máy chủ luôn đọc base Android) -> URL không kèm platform: Android / iOS dùng chung một bản CDN
  const fetchBase = (character, edition) => cached(baseCache, `${character}|${edition}`, async () => {
    const r = await getPublic(`/api/outfit3d/base?character=${encodeURIComponent(character)}&edition=${encodeURIComponent(edition)}&v=${DATA_V}`);
    const fams = {};
    for (const [f, ps] of Object.entries(r.fams || {})) fams[f] = decodeParts(ps);
    return { ...r, fams };
  });

  // Món web TỰ THÊM lúc tạo file (lib/outfit3d.js outfitAuto): mặt + da mặc định của Alok / Ignis, Da kèm áo (áo Thích khách…).
  // Lỗi mạng -> coi như không có, hình vẫn dựng (thiếu phần tự thêm).
  const autoCache = new Map();
  const fetchAuto = (character) => cached(autoCache, character, () => getPublic(`/api/outfit3d/auto?character=${encodeURIComponent(character)}&v=${DATA_V}`, 20000));
  /* ---- 04/12 đêm (ảnh user, Studio Ignis: "nó không hiện vfx và dáng đứng chuyển động nắm đấm các kiểu luôn"): dữ liệu THÊM,
     chỉ tải khi bộ đồ có các thứ đó. XV = OUTFIT3D_X_VER của lib/outfit3d.js (đổi dạng payload thì tăng cả hai).
       /api/outfit3d/fx?item    hiệu ứng của món Effect / Nắm đấm (vfxview.effect_vfx: hệ hạt + lưới, neo theo TÊN XƯƠNG)
       /api/outfit3d/clip?item  clip Dáng đứng (Idle) / Chuyển động sảnh (Anim) (animpreview.clip_payload, cùng dạng motion3d.js)
       /api/outfit3d/skin       trọng số xương của từng mảnh (outfitview.item_skin / base_skin), khớp theo part.tag + số đỉnh
       /motion/skel_<giới>.json bộ xương FF (file tĩnh, `cli.py motion-rig --skeleton`)
     Lỗi 4xx (món không có phần đó) nhớ là "không có", không hỏi lại; lỗi mạng / 5xx thì lần sau thử lại. */
  const XV = "3";
  const fxCache = new Map(), clipCache = new Map(), skinCache = new Map(), skelCache = new Map();
  const soft = (make) => async () => { try { return await make(); } catch (e) { if (e.status >= 400 && e.status < 500 && e.status !== 429) return null; throw e; } };
  // id bắt đầu bằng "/" = URL hiệu ứng món Mod lẻ treo theo xương (05/12, /api/preview3d/attach: nắm đấm / ba lô), cùng dạng payload
  const isUrl = (id) => typeof id === "string" && id.startsWith("/");
  const fetchFx = (id) => cached(fxCache, id, soft(async () => (await getPublic(isUrl(id) ? id : `/api/outfit3d/fx?item=${encodeURIComponent(id)}&v=${XV}`)).vfx || null));
  const fetchClip = (id, which = "") => cached(clipCache, `${id}|${which}`, soft(async () => {
    // URL (05/12 đêm, Mod lẻ Hành động D4): /api/motion/item -> { clip } kèm `next` = đoạn lặp của hành động tách 2 file
    if (isUrl(id)) {
      const c = (await getPublic(id)).clip, a = prepClip(c);
      if (a && c?.next) a.next = prepClip(c.next);
      return a;
    }
    return prepClip((await getPublic(`/api/outfit3d/clip?item=${encodeURIComponent(id)}${which ? `&which=${which}` : ""}&v=${XV}`)).clip);
  }));
  const fetchSkin = (key, qs) => cached(skinCache, key, soft(async () => decodeSkin(await getPublic(`/api/outfit3d/skin?${qs}&v=${XV}`))));
  // "Đánh thử" nắm đấm: clip khoe đấm ở sảnh của game (dùng chung mọi món Nắm đấm, file tĩnh `cli.py motion-rig --fist`)
  const fistCache = new Map();
  const fetchFistShow = (g) => cached(fistCache, g, async () => {
    const r = await fetch(`/motion/fist_${g === "female" ? "female" : "male"}.json?v=1`);
    if (!r.ok) throw new Error("Không tải được động tác đấm");
    const j = await r.json(), a = prepClip(j.attack);
    if (a) a.ev = (j.attack.ev || []).map(Number).filter(Number.isFinite);
    return a;
  });
  // 05/12 tối (PLAN_XEM_3D B4): chưa chọn Dáng đứng thì nhân vật đứng bằng clip ĐỨNG TAY KHÔNG của game (state Stand_Idle của config
  // Nắm đấm, file tĩnh `cli.py motion-rig --idle`) thay cho tư thế chữ A. Tắt: spec.defIdle = false (Studio: cfg.site.outfit3d.idle = false).
  const idleDefCache = new Map();
  const fetchIdleDef = (g) => cached(idleDefCache, g, async () => {
    const r = await fetch(`/motion/idle_${g === "female" ? "female" : "male"}.json?v=1`);
    if (!r.ok) throw new Error("Không tải được dáng đứng mặc định");
    return prepClip((await r.json()).idle);
  });
  // 05/12 (user: "đấm không có tiếng"): tiếng đấm của từng món Nắm đấm = MP3 tĩnh `cli.py fist-sfx` (clip game FSB5 Vorbis giải mã ở
  // máy). Phát bằng WebAudio, AudioContext tạo / mở trong lượt bấm "Đánh thử" (trình duyệt chặn tiếng không do người dùng bấm).
  const SFX_V = "1";
  let sfxIdx = null, actx = null;
  const sfxBufs = new Map();
  function audioCtx() {
    try {
      actx ||= new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === "suspended") actx.resume().catch(() => {});
    } catch { actx = null; }
    return actx;
  }
  const fetchSfx = (id) => cached(sfxBufs, id, async () => {
    sfxIdx ||= fetch(`/motion/sfx/index.json?v=${SFX_V}`).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
    const idx = await sfxIdx;
    // món Mod lẻ ("game:<skin>"): tiếng của món Studio nhập từ cùng skin game (fist_<skin>_<băm>)
    if (String(id).startsWith("game:")) id = Object.keys(idx).find((k) => k.startsWith(`fist_${id.slice(5)}_`)) || "";
    if (!idx[id] || !audioCtx()) return null;
    const r = await fetch(`/motion/sfx/${encodeURIComponent(id)}.mp3?v=${SFX_V}`);
    if (!r.ok) return null;
    const ab = await r.arrayBuffer();
    return await new Promise((ok, no) => actx.decodeAudioData(ab, ok, no));
  });
  function playSfx(buf, vol = 0.9) {
    if (!buf || !actx) return;
    try {
      const s = actx.createBufferSource(), g = actx.createGain();
      s.buffer = buf; g.gain.value = vol;
      s.connect(g).connect(actx.destination); s.start();
    } catch { /* bỏ qua */ }
  }
  const fetchSkel = (g) => cached(skelCache, g, async () => {
    const r = await fetch(`/motion/skel_${g === "female" ? "female" : "male"}.json?v=1`);
    if (!r.ok) throw new Error("Không tải được bộ xương");
    return r.json();
  });
  /** { names, sk: { tag: { n, bi, bw } }, xb } -> { recs: Map(tag -> { n, names, bi, bw }), xb: Map(crc32 -> { p, m }) } */
  function decodeSkin(r) {
    const recs = new Map(), names = r?.names || [];
    for (const [tag, s] of Object.entries(r?.sk || {})) {
      const bi = new Uint8Array(b64buf(s.bi)), bw = new Uint8Array(b64buf(s.bw));
      if (bi.length === s.n * 4 && bw.length === s.n * 4) recs.set(tag, { n: s.n, names, bi, bw });
    }
    return { recs, xb: new Map(Object.entries(r?.xb || {})), dyn: r?.dyn && Array.isArray(r.dyn.chains) ? r.dyn : null };
  }
  /** gộp `dyn` (chuỗi vật lý xương, outfitview._dyn_of) của nhiều món: xương trùng tên giữ bản đầu, chuỗi trùng gốc bỏ,
      viên nang đánh lại chỉ số */
  function mergeDyn(list) {
    let out = null;
    for (const d of list) {
      if (!d || !d.chains?.length) continue;
      if (!out) out = { bones: [], chains: [], cols: [] };
      const names = new Set(out.bones.map((b) => b.n)), roots = new Set(out.chains.map((c) => c.r)), base = out.cols.length;
      for (const b of d.bones || []) if (!names.has(b.n)) { names.add(b.n); out.bones.push(b); }
      out.cols.push(...(d.cols || []));
      for (const c of d.chains) if (!roots.has(c.r)) { roots.add(c.r); out.chains.push({ ...c, c: (c.c || []).map((i) => i + base) }); }
    }
    return out;
  }
  /** clip của engine -> { len, fps, nf, loop, tr: { tên xương: { q | qc, t | tc, s | sc } } } (q: int16 x 32767, t / s: float32) */
  function prepClip(c) {
    if (!c || !Array.isArray(c.tracks) || !c.tracks.length) return null;
    const tr = {};
    for (const t of c.tracks) {
      const o = {};
      if (t.q) o.q = new Int16Array(b64buf(t.q)); else if (t.qc) o.qc = t.qc;
      if (t.t) o.t = new Float32Array(b64buf(t.t)); else if (t.tc) o.tc = t.tc;
      if (t.s) o.s = new Float32Array(b64buf(t.s)); else if (t.sc) o.sc = t.sc;
      tr[t.n] = o;
    }
    return { name: c.name, len: Math.max(1 / 30, +c.len || 0), fps: +c.fps || 30, nf: Math.max(1, +c.nf || 1), loop: !!c.loop, tr };
  }
  let crcT = null;
  /** CRC32 của tên xương (ASCII) dạng chuỗi số: khoá của `xb` (xương phụ của món chỉ lưu mã băm tên) */
  function crc32(s) {
    if (!crcT) { crcT = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; } }
    let c = 0xFFFFFFFF;
    for (let i = 0; i < s.length; i++) c = crcT[(c ^ s.charCodeAt(i)) & 255] ^ (c >>> 8);
    return String((c ^ 0xFFFFFFFF) >>> 0);
  }

  /** picks người dùng + món tự thêm (auto: true), cùng luật /api/build: da kèm áo trước, rồi mặc định cho mục chưa có món. */
  function withAuto(picks, auto) {
    const out = picks.map((p) => ({ ...p }));
    if (!auto) return out;
    const has = (f) => out.some((p) => p.family === f);
    const blanked = (f) => out.some((p) => (p.blanks || []).includes(f));
    if (!has("Skin")) {
      const sk = out.map((p) => (auto.skins || {})[p.id]).find(Boolean);
      if (sk) out.push({ id: sk, family: "Skin", blanks: [], auto: true });
    }
    for (const [f, id] of Object.entries(auto.defaults || {})) {
      if (!id || has(f) || blanked(f)) continue;
      out.push({ id, family: f, blanks: [], auto: true });
    }
    return out;
  }

  /* Vẽ mặt (mục "Vẽ mặt", món không có lưới): lúc tạo file engine VẼ các lớp lên ảnh mặt của nhân vật (facepaint.apply_facepaint)
     -> ở đây vẽ y vậy lên ảnh của mảnh Head đang hiện. rect / src = [x, y, rộng, cao] theo UV 0..1, gốc DƯỚI-trái; rect rỗng =
     cả ảnh. Trước 04/12 món vẽ mặt làm khung báo "Một món chưa xem 3D được". */
  const paintCache = new Map();
  const fullRect = (a) => (a && a[2] > 0 && a[3] > 0 ? a : [0, 0, 1, 1]);
  function paintFace(src, r, id) {
    return cached(paintCache, `${id}|${src.length}|${src.slice(-48)}`, async () => {
      const host = await loadImg(src);
      const c = document.createElement("canvas");
      c.width = host.naturalWidth; c.height = host.naturalHeight;
      const g = c.getContext("2d");
      g.drawImage(host, 0, 0);
      for (const l of r.paint) {
        const im = await loadImg(r.tex[l.tex]).catch(() => null);
        if (!im) continue;
        const d = fullRect(l.rect), s = fullRect(l.src), W = c.width, H = c.height, w = im.naturalWidth, h = im.naturalHeight;
        g.drawImage(im, s[0] * w, (1 - s[1] - s[3]) * h, s[2] * w, s[3] * h,
          Math.round(d[0] * W), Math.round((1 - d[1] - d[3]) * H), Math.max(1, Math.round(d[2] * W)), Math.max(1, Math.round(d[3] * H)));
      }
      return c.toDataURL("image/png");
    });
  }
  /** ảnh mặt đang hiện (đồ gốc hoặc món Head có lưới) -> ảnh đã vẽ mặt. Trả Map(src gốc -> src đã vẽ), rỗng nếu không có vẽ mặt. */
  async function facePaints(base, picks, items) {
    const out = new Map();
    const fp = picks.map((pk, i) => (pk.family === "Head" && items[i]?.paint?.length ? [pk, items[i]] : null)).filter(Boolean);
    if (!fp.length || !base) return out;
    const heads = new Set();
    for (const p of base.fams.Head || []) if (p.tex !== "skin" && base.tex[p.tex]) heads.add(base.tex[p.tex]);
    picks.forEach((pk, i) => { const r = items[i]; if (pk.family === "Head" && r?.parts?.length) for (const p of r.parts) if (p.tex !== "skin" && r.tex[p.tex]) heads.add(r.tex[p.tex]); });
    for (const src of heads) {
      let cur = src;
      for (const [pk, r] of fp) cur = await paintFace(cur, r, pk.id).catch(() => cur);
      if (cur !== src) out.set(src, cur);
    }
    return out;
  }

  /** Ghép cả bộ: [{ geo, src (ảnh: data URL), cut, key }] + hộp bao thân base (giữ khung hình ổn định khi đổi món).
   *  paints: Map(ảnh mặt gốc -> ảnh đã vẽ mặt) của facePaints, chỉ áp cho mảnh mục Head. */
  function compose(base, picks, items, designs, paints) {
    const hide = new Set(), taken = new Set();
    const face = (f, src) => (f === "Head" && src && paints?.get(src)) || src;
    let skin = base && base.skin != null ? base.tex[base.skin] : null;
    picks.forEach((pk, i) => {
      const r = items[i]; if (!r) return;
      for (const f of pk.blanks || []) hide.add(f);
      if (r.fam === "Skin" && r.skin != null) skin = r.tex[r.skin];
      if (r.parts.length) taken.add(pk.family);
    });
    const out = [];
    // nsrc = ảnh pháp tuyến (N) của game cho mảnh đó (05/12, H6): thiết kế riêng chỉ đổi màu nên vẫn dùng N của món
    const add = (p, src, key, nsrc = null) => { if (src) out.push({ geo: p.geo, src, cut: !!p.cut, key, tag: p.tag, nsrc }); else if (p.tex === "skin") out.push({ geo: p.geo, src: null, cut: false, key, skin: true, tag: p.tag }); };
    const nrmOf = (r, p) => (p.nrm != null && r?.tex?.[p.nrm]) || null;
    if (base) {
      for (const [f, ps] of Object.entries(base.fams)) {
        if (taken.has(f) || hide.has(f)) continue;
        ps.forEach((p, j) => add(p, p.tex === "skin" ? skin : face(f, base.tex[p.tex]), `b:${f}:${j}`, nrmOf(base, p)));
      }
    }
    picks.forEach((pk, i) => {
      const r = items[i]; if (!r || !r.parts.length) return;
      // mục bị món khác (bộ toàn thân / mũ trùm) che thì game cũng làm rỗng -> không vẽ
      if (picks.some((o, k) => k !== i && (o.blanks || []).includes(pk.family))) return;
      const mine = designs.filter((d) => d.item === pk.id && d.data);
      r.parts.forEach((p, j) => {
        let src;
        if (p.tex === "skin") src = skin;
        else {
          const files = (r.files || [])[p.tex] || [];
          const d = mine.find((x) => files.includes(x.file));
          src = d ? d.data : face(pk.family, r.tex[p.tex]);
        }
        add(p, src, `i:${pk.id}:${j}`, p.tex === "skin" ? null : nrmOf(r, p));
      });
    });
    return out;
  }
  function boundsOf(parts) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const p of parts) {
      const a = p.geo.pos;
      for (let i = 0; i < a.length; i += 3) for (let k = 0; k < 3; k++) { const v = a[i + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
    }
    if (!(hi[1] > lo[1])) return null;
    return { c: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2], h: hi[1] - lo[1], w: Math.max(hi[0] - lo[0], hi[2] - lo[2]) };
  }

  // ---- ảnh
  const imgCache = new Map();
  const loadImg = (src) => cached(imgCache, src, () => new Promise((ok, no) => {
    const im = new Image();
    im.onload = () => ok(im); im.onerror = () => no(new Error("ảnh hỏng"));
    im.src = src;
  }));

  /* ---- Bộ vẽ WebGL (three.js) */
  async function makeGl(canvas, view) {
    const [THREE, S3] = await Promise.all([loadThree(), loadStage()]);
    const { studioLights, shadowCatcher, weldNormals } = S3;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    /* Ánh sáng (05/12, học từ trình xem fishmodz): three.js r155+ chia mọi đèn cho pi (BRDF Lambert) -> ambient 0.85 + key 0.6 cũ
       chỉ ra ~45% độ sáng ảnh màu (đồ đục, tối). Ảnh màu của game vẽ tối, game chiếu sáng thêm (§5 bản 279) -> mặt trước nhận
       ~1,25 x ảnh, mặt khuất ~0,5 x; tone mapping Neutral nén phần quá sáng mà không đổi màu. Đèn đặt trong scene (camera đứng yên,
       chỉ `pivot` xoay nên giống đèn chụp ảnh cố định). Bóng đổ thật từ đèn chính (`stage3d` chung với Súng / Mod lẻ). */
    renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1;
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(26, 1, 0.01, 100);
    const pivot = new THREE.Group(), model = new THREE.Group();
    pivot.add(model); scene.add(pivot);
    const coarseDev = matchMedia("(pointer: coarse)").matches;
    const lit = studioLights(THREE, renderer, scene, { shadow: true, size: 1, coarse: coarseDev });
    scene.add(cam);
    /* Sàn + bóng (04/12 khuya, tự vẽ bằng canvas, không dùng ảnh ngoài): đĩa sàn sáng mờ có vòng viền + bóng mềm dưới chân bám
       theo hông khi chuyển động. Cả hai nằm trong `pivot` nên nghiêng / xoay cùng nhân vật. Không tính bóng thật -> nhẹ cho điện thoại. */
    const radialTex = (stops) => {
      const c = document.createElement("canvas"); c.width = c.height = 256;
      const g = c.getContext("2d"), gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
      for (const [o, col] of stops) gr.addColorStop(o, col);
      g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    };
    const floorTex = radialTex([[0, "rgba(255,255,255,0.20)"], [0.55, "rgba(255,255,255,0.08)"], [0.80, "rgba(255,255,255,0.05)"],
      [0.83, "rgba(255,255,255,0.22)"], [0.86, "rgba(255,255,255,0.05)"], [1, "rgba(255,255,255,0)"]]);
    const blobTex = radialTex([[0, "rgba(0,0,0,0.55)"], [0.5, "rgba(0,0,0,0.24)"], [1, "rgba(0,0,0,0)"]]);
    const plane = new THREE.PlaneGeometry(2, 2);
    const floor = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map: floorTex, transparent: true, depthWrite: false }));
    const blob = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false }));
    floor.rotation.x = blob.rotation.x = -Math.PI / 2;
    floor.renderOrder = -3; blob.renderOrder = -2;
    floor.material.toneMapped = blob.material.toneMapped = false;
    const catcher = shadowCatcher(THREE, 0.32);           // bóng thật của đèn chính (người + tay chân in xuống sàn)
    // 06/12 (user: "xóa cái đĩa tròn tròn này đi… không có đĩa tôi thấy đẹp hơn"): đĩa sàn có vòng viền không còn đặt vào khung
    pivot.add(blob, catcher);
    /* Cảnh xung quanh (05/12 tối, stage3d.backdrop): nền vẽ trong WebGL (chân trời theo góc nghiêng, sao, mặt trời), sàn / bục / lưới, đèn rọi +
       bụi sáng, ánh sáng môi trường theo cảnh. Người dùng đổi bằng chấm màu nổi góc khung (stage3d.overlay). Lỗi -> sàn cũ như trước. */
    let bd = null;
    try { if (S3.backdrop) { bd = S3.backdrop(THREE, renderer, scene, { theme: S3.savedScene(), lit, coarse: coarseDev }); pivot.add(bd.deco); } }
    catch (e) { console.warn("outfit3d: cảnh", e); bd = null; }
    if (bd) catcher.material.opacity = bd.info.shadow;
    // sàn gương (06/12, stage3d.mirror): bản soi ngược của nhân vật + hiệu ứng dưới sàn, mờ dần ra xa. Máy chậm tắt trước bóng.
    const mir = bd && S3.mirror ? S3.mirror(THREE, renderer, scene, { bd, lit }) : null;
    let lastFy = 0;
    const rend = () => (mir ? mir.render(cam, { target: model, fy: lastFy, hide: [blob, catcher] }) : renderer.render(scene, cam));
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    try { if (localStorage.getItem("msff_3d_debug") === "1") MSFF._o3dDbg = { bd, mir, renderer, scene, cam, model, pivot, view, THREE, draw: () => { view.raf = 0; draw(); } }; } catch { /* bỏ qua */ }
    // máy chậm (khung hình trung bình > 30 ms lúc đang chạy): tắt bóng thật trước, rồi hạ tỉ lệ điểm ảnh từng bước (tối thiểu 1)
    const perf = { n: 0, s: 0, dpr: Math.min(2, window.devicePixelRatio || 1) };
    const texCache = new Map();
    // vật liệu vải / da: Standard nhám (bóng nhẹ ở đèn viền, như đồ vải của game), không kim loại
    const MAT = { roughness: 0.82, metalness: 0, side: THREE.DoubleSide };
    // da không có ảnh (15 / 41 nhân vật: ảnh da nằm ở file khác của game) -> màu da lấy từ cổ nhân vật (base.skin_rgb, view.skinRgb)
    const skinMat = new THREE.MeshStandardMaterial({ ...MAT, color: 0xc89a7c });
    // ảnh pháp tuyến N: dữ liệu tuyến tính (không sRGB). UV ở đây lật v = 1 - v so với Unity -> kênh xanh đảo dấu (normalScale.y = -1)
    const nrmCache = new Map();
    function nrmTexOf(im) {
      let t = nrmCache.get(im);
      if (!t) {
        t = new THREE.Texture(im);
        t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
        t.needsUpdate = true;
        nrmCache.set(im, t);
      }
      return t;
    }
    function texOf(im) {
      let t = texCache.get(im);
      if (!t) {
        t = new THREE.Texture(im);
        t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
        t.needsUpdate = true;
        texCache.set(im, t);
      }
      return t;
    }
    /* ---- Bộ xương + tư thế + hiệu ứng (04/12 đêm). Khung: lưới của khung xem ở (-x, up, fwd); xương và hiệu ứng tính ở khung
       Unity (x, up, fwd) rồi đặt dưới nhóm `flip` (scale.x = -1). Xương là con PHẲNG của flip, ma trận = ma trận thế giới Unity
       tự tính (W = W cha x TRS cục bộ) -> vừa dùng cho SkinnedMesh (GPU), vừa đưa cho hiệu ứng bám xương.
       Lưới: skin = W x ib x CBIND x đỉnh, CBIND đổi đỉnh (-x, up, fwd) về không gian bind (x, -fwd, up); lúc nghỉ W x ib = phép
       xoay Z-up -> Y-up nên hình trùng lưới tĩnh. Mảnh chưa có trọng số vẽ tĩnh như cũ. */
    const flip = new THREE.Group(); flip.scale.x = -1; model.add(flip);
    const CBIND = new THREE.Matrix4().set(-1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1);
    let rig = null, fxs = [], lastT = 0;
    const anim = { idle: null, act: null, cur: null, t: 0, done: 0, blend: null };
    const BLEND_S = 0.28;                          // giây trộn khi đổi clip
    const blendFrom = () => { anim.blend = rig ? { clip: anim.cur, t: anim.cur ? Math.min(anim.t, anim.cur.len) : 0, k: 1 } : null; };
    const Lm = new THREE.Matrix4(), Vp = new THREE.Vector3(), Qr = new THREE.Quaternion(), Vs = new THREE.Vector3();
    function dropRig() {
      if (!rig) return;
      for (const b of rig.bones) flip.remove(b);
      rig.skeleton.dispose();
      rig = null;
    }
    /** TRS cục bộ của xương b trong clip tại t (null = tư thế nghỉ) -> o = [qx, qy, qz, qw, tx, ty, tz, sx, sy, sz] */
    function sample(clip, t, b, o) {
      o[0] = b.q[0]; o[1] = b.q[1]; o[2] = b.q[2]; o[3] = b.q[3]; o[4] = b.t[0]; o[5] = b.t[1]; o[6] = b.t[2];
      if (b.s) { o[7] = b.s[0]; o[8] = b.s[1]; o[9] = b.s[2]; } else o[7] = o[8] = o[9] = 1;     // xương phụ của món có thể co giãn
      const k = clip && clip.tr[b.n];
      if (!k) return o;
      const f = Math.max(0, Math.min(clip.nf - 1, t * clip.fps)), f0 = Math.floor(f), f1 = Math.min(clip.nf - 1, f0 + 1), w = f - f0;
      if (k.q) {
        const a = k.q, i0 = f0 * 4, i1 = f1 * 4;
        let qx = a[i0] * (1 - w) + a[i1] * w, qy = a[i0 + 1] * (1 - w) + a[i1 + 1] * w, qz = a[i0 + 2] * (1 - w) + a[i1 + 2] * w, qw = a[i0 + 3] * (1 - w) + a[i1 + 3] * w;
        const n = Math.hypot(qx, qy, qz, qw) || 1; qx /= n; qy /= n; qz /= n; qw /= n;
        o[0] = qx; o[1] = qy; o[2] = qz; o[3] = qw;
      } else if (k.qc) { o[0] = k.qc[0]; o[1] = k.qc[1]; o[2] = k.qc[2]; o[3] = k.qc[3]; }
      if (k.t) { const a = k.t, i0 = f0 * 3, i1 = f1 * 3; for (let j = 0; j < 3; j++) o[4 + j] = a[i0 + j] * (1 - w) + a[i1 + j] * w; }
      else if (k.tc) { o[4] = k.tc[0]; o[5] = k.tc[1]; o[6] = k.tc[2]; }
      if (k.s) { const a = k.s, i0 = f0 * 3, i1 = f1 * 3; for (let j = 0; j < 3; j++) o[7 + j] = a[i0 + j] * (1 - w) + a[i1 + j] * w; }
      else if (k.sc) { o[7] = k.sc[0]; o[8] = k.sc[1]; o[9] = k.sc[2]; }
      return o;
    }
    const LA = new Float64Array(10), LB = new Float64Array(10);
    /** tư thế tại t của clip (null = tư thế nghỉ chữ A) -> rig.W + ma trận xương. Đang chuyển clip (anim.blend) thì trộn với tư thế
        cũ theo trọng số giảm dần (nlerp quaternion cùng bán cầu) -> dáng đứng <-> chuyển động không giật. */
    function pose(clip, t) {
      const B = rig.B, W = rig.W, bl = anim.blend && anim.blend.k > 0 ? anim.blend : null;
      for (let i = 0; i < B.length; i++) {
        const b = B[i];
        sample(clip, t, b, LA);
        if (bl) {
          sample(bl.clip, bl.t, b, LB);
          const k = bl.k * bl.k * (3 - 2 * bl.k), s = LA[0] * LB[0] + LA[1] * LB[1] + LA[2] * LB[2] + LA[3] * LB[3] < 0 ? -1 : 1;
          for (let j = 0; j < 4; j++) LA[j] = LA[j] * (1 - k) + LB[j] * s * k;
          const n = Math.hypot(LA[0], LA[1], LA[2], LA[3]) || 1; for (let j = 0; j < 4; j++) LA[j] /= n;
          for (let j = 4; j < 10; j++) LA[j] = LA[j] * (1 - k) + LB[j] * k;
        }
        Lm.compose(Vp.set(LA[4], LA[5], LA[6]), Qr.set(LA[0], LA[1], LA[2], LA[3]), Vs.set(LA[7], LA[8], LA[9]));
        if (b.p >= 0) W[i].multiplyMatrices(W[b.p], Lm); else W[i].copy(Lm);
        rig.bones[i].matrix.copy(W[i]); rig.bones[i].matrixWorldNeedsUpdate = true;
      }
    }
    function setRig(sk) {
      if (rig && rig.src === sk) return;                  // cùng bộ xương: giữ cả xương phụ vật lý đang có (setDyn đổi)
      buildRig(sk, null);
    }
    const dynSig = (d) => (d ? d.bones.map((b) => b.n).join(",") + "|" + d.chains.map((c) => c.r + ":" + c.kind).join(",") : "");
    /** vật lý xương (05/12): xương phụ của các món (chuỗi tóc / tà áo) -> xương THẬT dưới xương FF; đổi thì dựng lại bộ xương */
    function setDyn(dyn) {
      if (!rig) return;
      if (dynSig(dyn) === rig.dynSig) return;
      buildRig(rig.src, dyn);
    }
    function buildRig(sk, dyn) {
      dropFx(); dropRig();
      if (!sk || !Array.isArray(sk.bones) || !sk.bones.length) return;
      const B = sk.bones.slice();
      if (dyn?.bones?.length) {
        const ix = new Map(B.map((b, i) => [b.n, i]));
        for (const x of dyn.bones) {
          const p = ix.get(x.p);
          if (p === undefined || ix.has(x.n) || !Array.isArray(x.ib) || x.ib.length !== 16) continue;
          ix.set(x.n, B.length);
          B.push({ n: x.n, p, t: x.t, q: x.q, s: x.s, ib: x.ib });
        }
      }
      const bones = B.map((b) => { const o = new THREE.Bone(); o.name = b.n; o.matrixAutoUpdate = false; flip.add(o); return o; });
      rig = { src: sk, B, bones, skeleton: new THREE.Skeleton(bones, B.map((b) => new THREE.Matrix4().fromArray(b.ib))),
        idx: new Map(B.map((b, i) => [b.n, i])), W: B.map(() => new THREE.Matrix4()), rest: null, restInv: null, xb: new Map(), hips: -1,
        dyn: null, dynSig: "" };
      rig.hips = rig.idx.has("bone_Hips") ? rig.idx.get("bone_Hips") : -1;
      pose(null, 0);
      rig.rest = rig.W.map((m) => m.clone()); rig.restInv = rig.rest.map((m) => m.clone().invert());
      rig.fallback = rig.idx.get("bone_Spine1") ?? 0;
      if (dyn) {
        rig.dynSig = dynSig(dyn);
        try { rig.dyn = MSFF.dynbone ? MSFF.dynbone.create(THREE, rig, dyn) : null; } catch (e) { rig.dyn = null; console.warn("outfit3d: vật lý xương", e); }
      }
    }
    /** xương phụ của các món (crc32 tên -> { p: xương FF tổ tiên, m: 12 số }): hiệu ứng neo vào xương phụ đặt được chỗ */
    function setXb(map) {
      if (!rig) return;
      rig.xb = new Map();
      for (const [h, x] of map || []) {
        const i = rig.idx.get(x.p), a = x.m;
        if (i === undefined || !Array.isArray(a) || a.length !== 12) continue;
        rig.xb.set(String(h), { i, m: new THREE.Matrix4().set(a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7], a[8], a[9], a[10], a[11], 0, 0, 0, 1) });
      }
    }
    const boneAt = (name) => {
      if (!rig) return null;
      const i = rig.idx.get(name);
      if (i !== undefined) return { i, m: null };
      const h = crc32(name), j = rig.idx.get("x:" + h);      // xương phụ đã thành xương thật (vật lý): hiệu ứng đi theo nó
      if (j !== undefined) return { i: j, m: null };
      return rig.xb.get(h) || null;
    };
    const rigApi = {
      world(name, out) { const b = boneAt(name); if (!b) return false; if (b.m) out.multiplyMatrices(rig.W[b.i], b.m); else out.copy(rig.W[b.i]); return true; },
      rest(name, out) { const b = boneAt(name); if (!b) return false; if (b.m) out.multiplyMatrices(rig.rest[b.i], b.m); else out.copy(rig.rest[b.i]); return true; },
      rel(name, out) { const b = boneAt(name); if (!b) return false; out.multiplyMatrices(rig.W[b.i], rig.restInv[b.i]); return true; },
    };
    function dropFx() { for (const h of fxs) { try { h.dispose(); } catch { /* bỏ qua */ } } fxs = []; }
    /** payloads: [payload của vfxview.effect_vfx]. Trả tên các xương hiệu ứng cần mà bộ xương không có. */
    function setFx(payloads) {
      dropFx();
      const miss = new Set();
      if (!rig || !MSFF.vfx3d) return [];
      for (const p of payloads || []) {
        if (!p) continue;
        try {
          const h = MSFF.vfx3d.build(THREE, p, { rig: rigApi, onTex: req, sync: !!p._sync });
          (h.missing || []).forEach((n) => miss.add(n));
          if (!h.count) { h.dispose(); continue; }
          model.add(h.group); fxs.push(h);
        } catch (e) { console.warn("outfit3d: hiệu ứng", e); }
      }
      // hiệu ứng đồng bộ clip hành động (D4): chạy lại hành động từ đầu cùng lúc với hiệu ứng
      if (fxs.some((h) => h.sync) && anim.act) { blendFrom(); Object.assign(anim, { cur: anim.act, t: 0, done: 0 }); fxRestart(); }
      req();
      return [...miss];
    }
    function fxRestart() { for (const h of fxs) if (h.sync) { try { h.restart(anim.act?.len || 0); } catch (e) { console.warn("outfit3d: hiệu ứng", e); } } }
    /** idle: clip Dáng đứng (lặp), act: clip Chuyển động sảnh (chạy một lượt rồi về dáng đứng, lặp lại). null cả hai = chữ A. */
    function setClips(idle, act) {
      if (anim.idle === idle && anim.act === act) return;
      blendFrom();
      Object.assign(anim, { idle, act, cur: act || idle || null, t: 0, done: 0 });
      if (rig && !anim.cur) { anim.blend = null; pose(null, 0); }
      if (act) fxRestart();
      req();
    }
    /** "Đánh thử" nắm đấm: chạy clip khoe đấm một lượt chèn lên dáng đang có, tới mốc `clip.ev` thì nổ hiệu ứng ở tay đang đấm
        (tay vươn xa hông nhất trên mặt đất), hết clip trộn về dáng cũ. */
    function punch(clip, onHit = null) {
      if (!rig || !clip) return false;
      blendFrom();
      if (anim.over) anim.blend = { clip: anim.over.clip, t: anim.over.t, k: 1 };
      anim.over = { clip, t: 0, i: 0, onHit };
      req();
      return true;
    }
    const HANDS = ["bone_Left_Weapon", "bone_Right_Weapon"];
    function hit() {
      if (!fxs.length || rig.hips < 0) return;
      const h = rig.W[rig.hips].elements;
      let best = null, bd = -1;
      for (const n of HANDS) {
        const i = rig.idx.get(n);
        if (i === undefined) continue;
        const e = rig.W[i].elements, d = Math.hypot(e[12] - h[12], e[14] - h[14]);
        if (d > bd) { bd = d; best = n; }
      }
      let n = 0;
      for (const f of fxs) n += f.burst ? f.burst(best) : 0;
      if (!n) for (const f of fxs) f.burst?.(null, 0.6);
    }
    function stepClip(dt) {
      if (anim.blend) { anim.blend.k -= dt / BLEND_S; if (anim.blend.k <= 0) anim.blend = null; }
      const o = anim.over;
      if (o) {
        o.t += dt;
        const ev = o.clip.ev || [];
        while (o.i < ev.length && o.t >= ev[o.i]) { o.i++; try { hit(); o.onHit?.(); } catch (e) { console.warn("outfit3d: đấm", e); } }
        if (o.t < o.clip.len) { pose(o.clip, o.t); return; }
        anim.over = null;
        anim.blend = { clip: o.clip, t: o.clip.len, k: 1 };
        if (anim.cur) anim.t = 0;
      }
      const c = anim.cur;
      if (!c) { pose(null, 0); return; }
      anim.t += dt;
      if (c === anim.act) {
        if (!anim.idle && c.loop) { if (anim.t >= c.len) { anim.t %= c.len; fxRestart(); } }
        else if (anim.t >= c.len + 0.6) { blendFrom(); anim.t = 0; anim.done = 0; anim.cur = anim.idle || anim.act; if (anim.cur === anim.act) fxRestart(); }
      } else if (anim.t >= c.len) {
        anim.t %= c.len; anim.done += c.len;
        if (anim.act && anim.done >= Math.max(3.5, c.len)) { blendFrom(); anim.cur = anim.act; anim.t = 0; fxRestart(); }
      }
      pose(anim.cur, Math.min(anim.t, anim.cur.len));
    }
    const moving = () => !!rig && (!!anim.cur || !!anim.over || !!anim.blend || fxs.length > 0);

    let lastParts = [], lastImgs = [];
    function skinAttrs(p) {
      const rec = view.posing && rig && p.tag ? view.skins?.get(p.tag) : null;
      if (!rec || rec.n !== p.geo.n) return null;
      if (rec.rig !== rig) {                       // tên xương của món -> chỉ số trong bộ xương đang dùng
        const map = rec.names.map((n) => rig.idx.get(n) ?? rig.fallback), si = new Uint16Array(rec.n * 4), sw = new Float32Array(rec.n * 4);
        for (let i = 0; i < si.length; i++) { si[i] = map[rec.bi[i]] ?? rig.fallback; sw[i] = rec.bw[i] / 255; }
        Object.assign(rec, { rig, si, sw });
      }
      return rec;
    }
    function set(parts, imgs) {
      lastParts = parts; lastImgs = imgs;
      const c = view.skinRgb || [200, 154, 124];
      skinMat.color.setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace);
      for (const m of [...model.children]) {
        if (!m.isMesh || m.userData.o3d !== 1) continue;
        m.geometry.dispose(); if (m.material !== skinMat) m.material.dispose(); model.remove(m);
      }
      parts.forEach((p, i) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(p.geo.pos, 3));
        g.setAttribute("uv", new THREE.BufferAttribute(p.geo.uv, 2));
        g.setIndex(new THREE.BufferAttribute(p.geo.tri, 1));
        // pháp tuyến mượt qua đường nối UV (mỗi mảnh nhớ kết quả: đổi dáng / bật hiệu ứng dựng lại lưới không tính lại)
        let nrm = p.geo.nrmW;
        if (!nrm) { try { nrm = p.geo.nrmW = weldNormals(p.geo.pos, p.geo.tri); } catch { nrm = null; } }
        if (nrm && nrm.length === p.geo.pos.length) g.setAttribute("normal", new THREE.BufferAttribute(nrm, 3)); else g.computeVertexNormals();
        const im = imgs[i];
        const mat = im ? new THREE.MeshStandardMaterial({ ...MAT, map: texOf(im), alphaTest: p.cut ? 0.5 : 0, transparent: false }) : skinMat;
        const sk = skinAttrs(p);
        let mesh;
        if (sk) {
          g.setAttribute("skinIndex", new THREE.BufferAttribute(sk.si, 4));
          g.setAttribute("skinWeight", new THREE.BufferAttribute(sk.sw, 4));
          mesh = new THREE.SkinnedMesh(g, mat);
          mesh.bind(rig.skeleton, CBIND);
          mesh.frustumCulled = false;
        } else mesh = new THREE.Mesh(g, mat);
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.userData.o3d = 1;
        if (p.nsrc && mat !== skinMat && view.nrm !== false) {      // nếp vải: tải sau, hình hiện trước
          loadImg(p.nsrc).then((nim) => {
            if (!mesh.parent || view.dead) return;
            mat.normalMap = nrmTexOf(nim); mat.normalScale.set(1, -1); mat.needsUpdate = true; req();
          }).catch(() => {});
        }
        model.add(mesh);
      });
      req();
    }
    const SZ = new THREE.Vector2();
    function draw() {
      view.raf = 0;
      if (view.dead) return;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) { lastT = 0; return; }
      const sz = renderer.getSize(SZ);
      if (sz.x !== w || sz.y !== h) renderer.setSize(w, h, false);
      const now = performance.now();
      const rec = !!view.rec || !!S3.recording?.(canvas);
      const live = (moving() || rec || !!view.intro || !!(bd && bd.lively())) && !view.hold?.();
      const dt = live && lastT ? Math.min(0.1, (now - lastT) / 1000) : 0;
      lastT = live ? now : 0;
      const rdt = view.lastDraw ? Math.min(0.05, (now - view.lastDraw) / 1000) : 0.016;
      view.lastDraw = now;
      if (view.step() || live) req();
      // quay video (06/12): xoay đúng một vòng trong T giây, đều -> video lặp liền mạch
      if (view.rec) { const k = Math.min(1, (now - view.rec.t0) / (view.rec.T * 1000)); view.yaw = view.rec.y0 + k * Math.PI * 2; }
      // mở màn (06/12): "bật đèn" + máy quay lướt vào khi nhân vật hiện lần đầu
      let ik = 1;
      if (view.intro) { const k = Math.min(1, (now - view.intro) / 1150); ik = 1 - Math.pow(1 - k, 3); if (k >= 1) view.intro = 0; }
      renderer.toneMappingExposure = 0.18 + 0.82 * ik;
      // soi gần (chạm đúp, 06/12): điểm chạm thành tâm xoay + phóng to, chạm đúp lần nữa trở về
      let fa = 0;
      const fz = view.foc;
      if (fz) {
        fz.a += (fz.want - fz.a) * Math.min(1, rdt * 7);
        if (Math.abs(fz.want - fz.a) < 0.003) fz.a = fz.want; else req();
        fa = fz.a * fz.a * (3 - 2 * fz.a);
        if (!fz.want && !fz.a) view.foc = null;
      }
      const f = view.fit;
      cam.aspect = w / h; cam.updateProjectionMatrix();
      const half = Math.tan((cam.fov * Math.PI / 180) / 2);
      // đạo cụ hành động (vịt, cờ, sách… đứng cạnh nhân vật, 05/12 đêm): khung rộng ít nhất 1,1 x chiều cao để màn dọc không cắt mất
      const fw = view.wide ? Math.max(f.w, f.h * 1.1) : f.w;
      // có cảnh (sàn gương): chừa một khoảng sàn dưới chân để thấy bản soi -> nhân vật nhích lên + lùi máy một chút
      const riseY = bd && !view.bare ? f.h * 0.075 : 0;
      const d = Math.max(f.h * (bd ? 0.62 : 0.56) / half, fw * 0.62 / (half * cam.aspect)) / (view.zoom * (0.86 + 0.14 * ik) * (1 + 1.6 * fa));
      cam.position.set(0, 0, d); cam.lookAt(0, 0, 0);
      let ox = 0, oz = 0, want = 0;
      if (rig && (anim.cur || anim.over || anim.blend)) {
        stepClip(dt);
        if (rig.dyn) { try { rig.dyn.step(dt); } catch (e) { rig.dyn = null; console.warn("outfit3d: vật lý xương", e); } }
        // chuyển động "xuất hiện" dời gốc đi xa: giữ hông ở giữa khung theo mặt đất; nhảy cao quá 20% chiều cao thì khung bám theo
        // phần vượt (mượt, sàn đi cùng nhân vật) để không mất đầu / chân khỏi khung
        if (rig.hips >= 0) {
          const a = rig.W[rig.hips].elements, r = rig.rest[rig.hips].elements, dy = a[13] - r[13], lim = f.h * 0.2;
          ox = -(a[12] - r[12]); oz = a[14] - r[14];
          want = dy > lim ? dy - lim : dy < -lim ? dy + lim : 0;
        }
      }
      view.camY = (view.camY || 0) +(want - (view.camY || 0)) * Math.min(1, dt * 6 || (want ? 0 : 1));
      model.position.set(-f.c[0] - ox, -f.c[1] - view.camY + riseY, -f.c[2] - oz);
      if (fa) model.position.lerp(Vf.set(-fz.p[0], -fz.p[1], -fz.p[2]), fa);
      pivot.rotation.set(view.pitch, view.yaw - (1 - ik) * 0.55, 0, "XYZ");
      // sàn ở chân (đáy khung bao, theo vị trí món kể cả khi soi gần), bóng theo vị trí hông trên mặt đất; hông nhấc lên thì bóng nhỏ + nhạt
      const fy = model.position.y + f.c[1] - f.h * 0.504, fr = Math.max(f.w * 0.9, f.h * 0.42);
      lastFy = fy;
      floor.position.set(0, fy, 0); floor.scale.set(fr, fr, 1);
      catcher.position.set(0, fy + f.h * 0.001, 0); catcher.scale.set(fr, fr, 1);
      catcher.visible = !view.bare && lit.shadowOn();
      let bx = 0, bz = 0, lift = 0;
      if (rig && rig.hips >= 0) {
        const a = rig.W[rig.hips].elements, r = rig.rest[rig.hips].elements;
        bx = model.position.x - a[12]; bz = model.position.z + a[14]; lift = Math.max(0, a[13] - r[13]) / (f.h || 1);
      }
      const bs = Math.max(f.w * 0.55, f.h * 0.17) / (1 + lift * 2.5);
      blob.position.set(bx, fy + f.h * 0.002, bz); blob.scale.set(bs, bs, 1);
      blob.material.opacity = Math.max(0.25, 1 - lift * 2) * (lit.shadowOn() ? 0.6 : 1);
      floor.visible = false; blob.visible = !view.bare;
      if (bd) {
        bd.visible(!view.bare);
        bd.place({ y: fy, r: fr, h: f.h });
        bd.deco.position.x = model.position.x + f.c[0]; bd.deco.position.z = model.position.z + f.c[2];
        bd.frame({ pitch: view.pitch, yaw: view.yaw, aspect: w / h, dt, cam });
      }
      // máy chậm: đo khi đang chạy thật (bỏ khung bị trình duyệt dồn / đang quay). Ngưỡng 45 ms (~22 hình/giây): máy khoá 30 hình/giây
      // (iPhone tiết kiệm pin = 33 ms) không bị hạ nhầm. Thứ tự hạ: sàn gương -> bóng thật -> độ nét.
      if (live && dt && dt < 0.09 && !rec && !document.hidden) {
        perf.n++; perf.s += dt;
        if (perf.n >= 45) {
          const avg = perf.s / perf.n; perf.n = 0; perf.s = 0;
          if (avg > 0.045 && mir?.on) mir.setOn(false);
          else if (avg > 0.045 && lit.shadowOn()) lit.setShadow(false);
          else if (avg > 0.045 && perf.dpr > 1) { perf.dpr = Math.max(1, perf.dpr - 0.25); renderer.setPixelRatio(perf.dpr); renderer.setSize(w, h, false); }
        }
      }
      if (fxs.length) {
        scene.updateMatrixWorld();
        for (const h of fxs) { try { h.update(dt, cam); } catch (e) { console.warn("outfit3d: hiệu ứng", e); } }
      }
      rend();
      S3.recFrame?.(canvas);
    }
    const Vf = new THREE.Vector3();
    /** điểm trên món dưới toạ độ màn hình (clientX, clientY) -> toạ độ trong nhóm `model` | null */
    function pick(x, y) {
      const r = canvas.getBoundingClientRect();
      if (!r.width || !r.height) return null;
      ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
      scene.updateMatrixWorld();
      ray.setFromCamera(ndc, cam);
      const ms = model.children.filter((m) => m.isMesh && m.userData.o3d === 1 && m.visible);
      for (const m of ms) if (m.isSkinnedMesh) { m.boundingSphere = null; m.boundingBox = null; }    // lưới đang cử động: tính lại khung bao
      const hit = ray.intersectObjects(ms, false)[0];
      if (!hit) return null;
      const p = model.worldToLocal(hit.point.clone());
      return [p.x, p.y, p.z];
    }
    const req = () => { if (!view.raf && !view.dead) view.raf = requestAnimationFrame(draw); };
    function dispose() {
      set([], []);
      dropFx(); dropRig();
      for (const t of texCache.values()) t.dispose();
      for (const t of nrmCache.values()) t.dispose();
      skinMat.dispose(); plane.dispose(); floorTex.dispose(); blobTex.dispose(); floor.material.dispose(); blob.material.dispose();
      catcher.geometry.dispose(); catcher.material.dispose(); lit.key.shadow.map?.dispose();
      bd?.dispose();
      renderer.dispose();
    }
    const snap = () => S3.snapshot(renderer, () => { scene.updateMatrixWorld(); rend(); }, { bg: !bd });
    // đổi cảnh: nền + sàn + màu đèn viền + ánh sáng môi trường; độ đậm bóng theo cảnh (nền sáng cần bóng đậm hơn)
    const setScene = (id) => { if (!bd) return null; const i = bd.set(id); catcher.material.opacity = i.shadow; req(); return i; };
    const intro = () => { if (!matchMedia("(prefers-reduced-motion: reduce)").matches) { view.intro = performance.now(); req(); } };
    return { kind: "gl", canvas, set, req, dispose, snap, setScene, hasScene: () => !!bd, setRig, setDyn, setXb, setFx, setClips, punch, pick, intro, repaint: () => set(lastParts, lastImgs),
      hasRig: () => !!rig, fxCount: () => fxs.length, dynCount: () => rig?.dyn?.n || 0 };
  }

  /* ---- Bộ vẽ phần mềm (máy không có WebGL): chiếu phối cảnh nhẹ, z-buffer, lấy màu ảnh theo UV, sáng theo hướng mặt. */
  function makeSw(canvas, view) {
    canvas.width = SW_W; canvas.height = SW_H;
    const ctx = canvas.getContext("2d");
    let parts = [], pix = [];
    const pixCache = new Map();
    function pixelsOf(im) {
      if (!im) return null;
      let p = pixCache.get(im);
      if (!p) {
        const c = document.createElement("canvas"); c.width = im.naturalWidth; c.height = im.naturalHeight;
        const g = c.getContext("2d"); g.drawImage(im, 0, 0);
        p = { w: c.width, h: c.height, d: g.getImageData(0, 0, c.width, c.height).data };
        pixCache.set(im, p);
      }
      return p;
    }
    function set(ps, imgs) { parts = ps; pix = imgs.map(pixelsOf); req(); }
    function draw() {
      view.raf = 0;
      if (view.dead) return;
      if (view.step()) req();
      const W = SW_W, H = SW_H, img = ctx.createImageData(W, H), out = img.data, zb = new Float32Array(W * H).fill(-Infinity);
      const f = view.fit, cy = Math.cos(view.yaw), sy = Math.sin(view.yaw), cp = Math.cos(view.pitch), sp = Math.sin(view.pitch);
      const scale = Math.min(H / (f.h * 1.12), W / (f.w * 1.3)) * view.zoom, skinC = view.skinRgb || [200, 154, 124];
      for (let pi = 0; pi < parts.length; pi++) {
        const { pos, uv, tri } = parts[pi].geo, P = pix[pi], cut = parts[pi].cut, n = pos.length / 3;
        const X = new Float32Array(n), Y = new Float32Array(n), Z = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          const x = pos[i * 3] - f.c[0], y = pos[i * 3 + 1] - f.c[1], z = pos[i * 3 + 2] - f.c[2];
          const x1 = x * cy + z * sy, z1 = -x * sy + z * cy;            // quay quanh trục đứng
          const y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;           // ngửa / cúi
          X[i] = W / 2 + x1 * scale; Y[i] = H / 2 - y2 * scale; Z[i] = z2;
        }
        for (let t = 0; t < tri.length; t += 3) {
          const a = tri[t], b = tri[t + 1], c = tri[t + 2];
          const ax = X[a], ay = Y[a], bx = X[b], by = Y[b], cx = X[c], cyy = Y[c];
          const den = (by - cyy) * (ax - cx) + (cx - bx) * (ay - cyy);
          if (Math.abs(den) < 1e-6) continue;
          // sáng theo hướng mặt (lấy trị tuyệt đối: vải hai mặt)
          const ux = bx - ax, uy = by - ay, uz = Z[b] - Z[a], vx = cx - ax, vy = cyy - ay, vz = Z[c] - Z[a];
          const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, nl = Math.hypot(nx, ny, nz) || 1;
          const shade = 0.62 + 0.38 * Math.abs(nz / nl);
          const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx)));
          const y0 = Math.max(0, Math.floor(Math.min(ay, by, cyy))), y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by, cyy)));
          for (let y = y0; y <= y1; y++) {
            const py = y + 0.5;
            for (let x = x0; x <= x1; x++) {
              const px = x + 0.5;
              const l0 = ((by - cyy) * (px - cx) + (cx - bx) * (py - cyy)) / den; if (l0 < 0) continue;
              const l1 = ((cyy - ay) * (px - cx) + (ax - cx) * (py - cyy)) / den; if (l1 < 0) continue;
              const l2 = 1 - l0 - l1; if (l2 < 0) continue;
              const j = y * W + x, z = l0 * Z[a] + l1 * Z[b] + l2 * Z[c];
              if (z <= zb[j]) continue;
              let r = skinC[0], g = skinC[1], bl = skinC[2];
              if (P) {
                let u = l0 * uv[a * 2] + l1 * uv[b * 2] + l2 * uv[c * 2], v = l0 * uv[a * 2 + 1] + l1 * uv[b * 2 + 1] + l2 * uv[c * 2 + 1];
                u -= Math.floor(u); v -= Math.floor(v);
                const k = ((Math.min(P.h - 1, (v * P.h) | 0) * P.w) + Math.min(P.w - 1, (u * P.w) | 0)) * 4;
                if (cut && P.d[k + 3] < 128) continue;
                r = P.d[k]; g = P.d[k + 1]; bl = P.d[k + 2];
              }
              zb[j] = z;
              out[j * 4] = r * shade; out[j * 4 + 1] = g * shade; out[j * 4 + 2] = bl * shade; out[j * 4 + 3] = 255;
            }
          }
        }
      }
      ctx.putImageData(img, 0, 0);
    }
    const req = () => { if (!view.raf && !view.dead) view.raf = requestAnimationFrame(draw); };
    const snap = () => new Promise((ok) => canvas.toBlob((b) => ok(b), "image/png"));
    return { set, req, snap, dispose() { parts = []; pix = []; } };
  }

  function glOk() {
    try { const c = document.createElement("canvas"); return !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl"))); } catch { return false; }
  }

  /** Gắn khung xem vào `host`. Trả { update(spec), pause(), resume() }.
   *  spec = { character, edition, platform, picks: [{ id, family, blanks }], designs: [{ item, file, data }] } */
  function create(host, { onLogin, hint = "Kéo để xoay, lăn chuột / chụm hai ngón để phóng to, chạm đúp để soi gần. Món chưa chọn giữ đồ gốc." } = {}) {
    host.innerHTML = `
      <div class="o3d-stage">
        <canvas class="o3d-cv" aria-label="Bộ đồ 3D, kéo để xoay"></canvas>
        <canvas class="o3d-cv o3d-sw hidden" aria-label="Bộ đồ 3D, kéo để xoay"></canvas>
        <div class="o3d-msg hidden"></div>
      </div>
      <div class="o3d-bar">
        <div class="o3d-views" role="group" aria-label="Hướng nhìn">
          <button type="button" data-v="front" class="active">Trước</button><button type="button" data-v="left">Trái</button>
          <button type="button" data-v="back">Sau</button><button type="button" data-v="right">Phải</button>
        </div>
        <button type="button" class="o3d-spin" title="Tự xoay">Tự xoay</button>
      </div>
      <div class="o3d-bar o3d-extra hidden">
        <button type="button" class="o3d-tg o3d-fxb hidden" title="Hiệu ứng của món và nắm đấm đang chọn">Hiệu ứng</button>
        <button type="button" class="o3d-tg o3d-mob hidden" title="Dáng đứng / chuyển động sảnh đang chọn (chưa chọn: dáng đứng tay không của game), bấm để về tư thế chữ A">Dáng, chuyển động</button>
        <button type="button" class="o3d-tg o3d-pub hidden" title="Nhân vật đấm thử với nắm đấm đang chọn">Đánh thử</button>
      </div>
      <p class="tiny faint o3d-hint"></p>
      <p class="tiny faint o3d-sim hidden">Hiệu ứng, dáng đứng và chuyển động ở đây là bản mô phỏng để xem trước, trong game có thể khác.</p>`;
    const [glCv, swCv] = host.querySelectorAll("canvas"), msg = host.querySelector(".o3d-msg");
    host.querySelector(".o3d-hint").textContent = hint;
    const stage = host.querySelector(".o3d-stage"), extraBar = host.querySelector(".o3d-extra"), simNote = host.querySelector(".o3d-sim");
    const fxBtn = host.querySelector(".o3d-fxb"), moBtn = host.querySelector(".o3d-mob"), pubBtn = host.querySelector(".o3d-pub");
    let wantPunch = false, punchArmed = false;
    const pref = (k) => { try { return localStorage.getItem(k) !== "0"; } catch { return true; } };
    const savePref = (k, v) => { try { localStorage.setItem(k, v ? "1" : "0"); } catch { /* bỏ qua */ } };
    let fxOn = pref("msff_o3d_fx"), moOn = pref("msff_o3d_mo");
    const YAW = { front: 0, back: Math.PI, left: -Math.PI / 2, right: Math.PI / 2 };
    const view = {
      yaw: 0, pitch: 0.05, zoom: 1, to: null, spin: false, raf: 0, dead: false, fit: { c: [0, 0.48, 0], h: 1, w: 0.6 },
      step() {                       // trả true nếu còn chuyển động
        let more = false;
        if (this.to) {
          const k = 0.2, dy = Math.atan2(Math.sin(this.to.yaw - this.yaw), Math.cos(this.to.yaw - this.yaw));
          this.yaw += dy * k; this.pitch += (this.to.pitch - this.pitch) * k;
          if (Math.abs(dy) < 0.002 && Math.abs(this.to.pitch - this.pitch) < 0.002) { this.yaw = this.to.yaw; this.pitch = this.to.pitch; this.to = null; } else more = true;
        }
        if (this.spin && !paused) { this.yaw += 0.012; more = true; }
        return more;
      },
    };
    let painter = null, paused = false, gen = 0, lastSig = "", fitKey = "", painterP = null;
    view.hold = () => paused;          // khung đang ẩn: dừng vòng chuyển động / hiệu ứng
    view.posing = false; view.skins = new Map();
    // chấm chọn cảnh + nút toàn màn hình nổi ở góc khung (05/12 tối), chỉ có ở bộ vẽ WebGL
    let ovl = null;
    function attachOverlay(P) {
      if (!P?.hasScene?.() || ovl) return;
      loadStage().then((S3) => {
        if (ovl || view.dead || !S3.overlay) return;
        const tools = [{ icon: "shot", title: "Chụp ảnh (PNG nét cao)", on: () => shoot() }];
        if (S3.canRecord?.()) tools.push({ icon: "rec", title: "Quay video 360° (dọc, đăng TikTok được)", on: () => film() });
        ovl = S3.overlay(stage, { scene: S3.savedScene(), onScene: (id) => P.setScene(id), onResize: () => P.req(), tools,
          hint: "Kéo để xoay · chạm đúp để soi gần" });
      }).catch(() => {});
    }
    const say = (t, cls = "") => { msg.className = "o3d-msg" + (t ? "" : " hidden") + (cls ? " " + cls : ""); msg.innerHTML = t || ""; };
    async function getPainter() {
      if (painter) return painter;
      painterP ||= (async () => {
        if (glOk()) {
          try { painter = await makeGl(glCv, view); attachOverlay(painter); return painter; } catch (e) { console.warn("outfit3d webgl", e); }
        }
        glCv.classList.add("hidden"); swCv.classList.remove("hidden");
        painter = makeSw(swCv, view);
        return painter;
      })();
      return painterP;
    }
    // điều khiển: kéo = xoay; hai ngón / lăn = phóng; chạm / bấm đúp vào món = soi gần chỗ đó, chạm đúp lần nữa (hoặc vào nền) = về mặt trước
    const ptr = new Map(); let pinch = 0, tap = { t: 0, x: 0, y: 0 }, down = { x: 0, y: 0, m: 0 };
    function dblTap(x, y) {
      if (view.foc && view.foc.want === 1) { view.foc.want = 0; painter?.req(); return; }
      const p = painter?.pick?.(x, y);
      if (p) { view.foc = { p, a: view.foc?.a || 0, want: 1 }; view.spin = false; syncSpin(); }
      else { view.to = { yaw: 0, pitch: 0.05 }; view.zoom = 1; if (view.foc) view.foc.want = 0; }
      painter?.req();
    }
    for (const cv of [glCv, swCv]) {
      cv.addEventListener("pointerdown", (e) => {
        if (view.rec) return;                       // đang quay video: giữ nguyên đường xoay
        try { cv.setPointerCapture(e.pointerId); } catch { /* ngón đã nhấc trước khi bắt kịp */ }
        ptr.set(e.pointerId, [e.clientX, e.clientY]); pinch = 0; view.to = null; view.spin = false; view.intro = 0; syncSpin(); e.preventDefault();
        if (ptr.size === 1) { down = { x: e.clientX, y: e.clientY, m: 0 }; }
      });
      cv.addEventListener("pointermove", (e) => {
        if (!ptr.has(e.pointerId)) return;
        const [px, py] = ptr.get(e.pointerId);
        ptr.set(e.pointerId, [e.clientX, e.clientY]);
        down.m = Math.max(down.m, Math.hypot(e.clientX - down.x, e.clientY - down.y), ptr.size > 1 ? 99 : 0);
        if (ptr.size === 1) { view.yaw += (e.clientX - px) * 0.012; view.pitch = Math.max(-0.9, Math.min(0.9, view.pitch + (e.clientY - py) * 0.008)); }
        else if (ptr.size === 2) {
          const [a, b] = [...ptr.values()], dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (pinch) view.zoom = Math.max(0.7, Math.min(3.5, view.zoom * dist / pinch));
          pinch = dist;
        }
        painter?.req();
      });
      const up = (e) => {
        const had = ptr.delete(e.pointerId); pinch = 0;
        if (!had || ptr.size || e.type !== "pointerup" || down.m > 8) return;
        const now = performance.now();
        if (now - tap.t < 330 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 32) { tap.t = 0; dblTap(e.clientX, e.clientY); }
        else tap = { t: now, x: e.clientX, y: e.clientY };
      };
      cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
      cv.addEventListener("wheel", (e) => { e.preventDefault(); view.zoom = Math.max(0.7, Math.min(3.5, view.zoom * Math.exp(-e.deltaY * 0.0015))); painter?.req(); }, { passive: false });
    }
    const spinBtn = host.querySelector(".o3d-spin");
    const syncSpin = () => spinBtn.classList.toggle("active", view.spin);
    spinBtn.onclick = () => { view.spin = !view.spin; syncSpin(); painter?.req(); };
    // chụp ảnh khung đang xem (05/12): PNG nét gấp đôi màn hình, tên file theo nhân vật. 06/12: nút nổi trên khung + hộp xem lại
    // (Lưu / Chia sẻ). Quay video 360°: khung phủ màn hình, xoay đều đúng một vòng, ghi mp4 / webm (stage3d.record).
    let busy = false;
    const fname = () => `ogbhagwan_${pending?.character || "3d"}_${Date.now().toString(36)}`;
    async function shoot() {
      if (!painter?.snap || busy) return;
      busy = true;
      try {
        const [blob, S3] = await Promise.all([painter.snap(), loadStage()]);
        S3.showResult ? S3.showResult(blob, fname() + ".png", { kind: "image" }) : S3.saveBlob(blob, fname() + ".png");
      } catch (e) { console.warn("outfit3d: chụp ảnh", e); }
      finally { busy = false; }
    }
    async function film() {
      if (!painter?.canvas || busy || paused) return;
      busy = true;
      try {
        const S3 = await loadStage();
        const r = await S3.record(painter.canvas, { ovl, seconds: 8, name: fname(),
          onStart: (T) => { view.spin = false; syncSpin(); view.to = null; if (view.foc) view.foc.want = 0; view.rec = { t0: performance.now(), T, y0: view.yaw }; painter?.req(); },
          onStop: () => { view.rec = null; painter?.req(); } });
        if (r) S3.showResult(r.blob, r.name, { kind: "video" }); else MSFF.toast?.("Chưa quay được video trên máy này. Bạn thử lại, hoặc dùng nút Chụp ảnh.", "warn", 5000);
      } catch (e) { console.warn("outfit3d: quay video", e); view.rec = null; MSFF.toast?.("Chưa quay được video trên máy này. Bạn thử lại, hoặc dùng nút Chụp ảnh.", "warn", 5000); }
      finally { busy = false; }
    }
    host.querySelectorAll(".o3d-views button").forEach((b) => b.onclick = () => {
      host.querySelectorAll(".o3d-views button").forEach((x) => x.classList.toggle("active", x === b));
      view.spin = false; syncSpin();
      view.to = { yaw: YAW[b.dataset.v] || 0, pitch: 0.05 }; painter?.req();
    });

    /* ---- Hiệu ứng + dáng đứng / chuyển động + nắm đấm (04/12 đêm). spec thêm: gender, fx: [id món Effect đi kèm các món đang
       chọn], idle / anim: id món Dáng đứng / Chuyển động sảnh, fist: id món Nắm đấm (hiệu ứng trên hai tay; vài món có dáng riêng).
       Chạy SONG SONG với việc dựng lưới: hình tĩnh hiện trước, hiệu ứng / dáng vào sau. Chỉ có ở bộ vẽ WebGL. Lỗi phần nào bỏ
       phần đó, hình tĩnh vẫn còn. `repaint` = dựng lại lưới (mảnh nhận trọng số xương). */
    const fxList = (spec) => [...new Set([...(spec.fx || []), ...(spec.fist ? [spec.fist] : [])])];
    const hasFxSpec = (spec) => fxList(spec).length > 0 || !!spec.emoteFx;
    function showExtra(spec, P, live) {
      const gl = P?.kind === "gl";
      const hasFx = gl && hasFxSpec(spec), hasMo = gl && !!(spec.idle || spec.anim || live?.mo);
      const hasPub = gl && !!spec.fist;
      fxBtn.classList.toggle("hidden", !hasFx); moBtn.classList.toggle("hidden", !hasMo); pubBtn.classList.toggle("hidden", !hasPub);
      fxBtn.classList.toggle("active", hasFx && fxOn); moBtn.classList.toggle("active", hasMo && moOn);
      extraBar.classList.toggle("hidden", !hasFx && !hasMo && !hasPub);
      simNote.classList.toggle("hidden", !((hasFx && fxOn) || (hasMo && moOn) || hasPub));
      // hạt trộn kiểu cộng không thấy được trên nền sáng -> nền tối khi đang có hiệu ứng (như hộp Xem 3D của Súng / Mod lẻ)
      stage.classList.toggle("o3d-fx", !!live?.fx);
    }
    async function extras(spec, my, picks, repaint) {
      const P = await getPainter();
      if (my !== gen) return;
      showExtra(spec, P, null);
      if (P.kind !== "gl") return;
      try {
        const ids = fxOn ? fxList(spec) : [];
        const efx = fxOn && spec.emoteFx ? spec.emoteFx : null;
        // dáng đứng mặc định chỉ khi MỌI món có lưới lấy được trọng số xương: món Mod lẻ mặc qua URL (pk.url) không có -> mảnh đó sẽ
        // đứng chữ A trong khi người cử động, giữ tư thế chữ A như cũ
        const canDef = spec.defIdle !== false && !picks.some((pk) => pk.url && MESH_FAMS.includes(pk.family));
        const [idleC, actC, fistIdle, fistAct, defIdle, ...fx] = await Promise.all([
          spec.idle ? fetchClip(spec.idle).catch(() => null) : null,
          spec.anim ? fetchClip(spec.anim).catch(() => null) : null,
          spec.fist && !spec.idle && !isUrl(spec.fist) ? fetchClip(spec.fist, "Idle").catch(() => null) : null,
          spec.fist && !spec.anim && !isUrl(spec.fist) ? fetchClip(spec.fist, "Anim").catch(() => null) : null,
          canDef ? fetchIdleDef(spec.gender).catch(() => null) : null,
          ...ids.map((id) => fetchFx(id).catch(() => null)),
          efx ? fetchFx(efx).then((p) => (p ? Object.assign(p, { _sync: true }) : null)).catch(() => null) : null,
        ]);
        if (my !== gen) return;
        if (!spec.fist) punchArmed = false;
        // "Đánh thử" cần lưới đi theo xương -> đã bấm một lần thì giữ chế độ đứng theo xương (kể cả khi không có dáng / tắt dáng)
        const idle = idleC || actC?.next || fistIdle || defIdle, act = actC || fistAct, hasMo = !!(idle || act), posing = (moOn && hasMo) || punchArmed;
        const payloads = fx.filter(Boolean);
        view.wide = payloads.some((p) => p._sync) || !!spec.wide;      // 06/12: Final Shot (hiệu ứng rộng quanh chân) cũng khung rộng
        if (!posing && !payloads.length) {
          const was = view.posing;
          view.posing = false; P.setClips(null, null); P.setFx([]);
          if (was) repaint();
          showExtra(spec, P, { mo: hasMo, fx: 0 });
          return;
        }
        if (!MSFF.vfx3d && payloads.length) await loadVfx();
        const skel = await fetchSkel(spec.gender);
        if (my !== gen) return;
        P.setRig(skel);
        // trọng số xương: đồ gốc + mọi món có lưới. Cần khi đứng theo dáng; hiệu ứng neo vào xương phụ của món cũng cần (xb)
        const loadSkins = async () => {
          const rs = await Promise.all([
            fetchSkin(`b|${spec.character}|${spec.edition}`, `character=${encodeURIComponent(spec.character)}&edition=${encodeURIComponent(spec.edition)}`).catch(() => null),
            ...picks.filter((pk) => MESH_FAMS.includes(pk.family) && !pk.url).map((pk) => fetchSkin(`i|${pk.id}`, `item=${encodeURIComponent(pk.id)}`).catch(() => null)),
          ]);
          const recs = new Map(), xb = new Map(), dyns = [];
          for (const r of rs) {
            if (!r) continue;
            for (const [k, v] of r.recs) recs.set(k, v);
            for (const [k, v] of r.xb) xb.set(k, v);
            if (r.dyn) dyns.push(r.dyn);
          }
          return { recs, xb, dyn: spec.phys === false ? null : mergeDyn(dyns) };
        };
        let sk = posing ? await loadSkins() : null;
        if (my !== gen) return;
        // vật lý xương (05/12): dựng lại bộ xương có xương phụ thật trước khi gắn lưới (repaint bên dưới)
        if (sk) { view.skins = sk.recs; P.setDyn(sk.dyn); P.setXb(sk.xb); }
        view.posing = posing;
        P.setClips(posing && moOn ? idle : null, posing && moOn ? act : null);
        repaint();
        let miss = P.setFx(payloads);
        if (miss.length && !sk) {            // hiệu ứng cần xương phụ của món (tà áo, đuôi…): lấy rồi dựng lại một lần
          sk = await loadSkins();
          if (my !== gen) return;
          P.setXb(sk.xb);
          miss = P.setFx(payloads);
        }
        showExtra(spec, P, { mo: hasMo, fx: P.fxCount() });
        if (wantPunch && spec.fist && view.posing) {
          wantPunch = false;
          const [c, snd] = await Promise.all([fetchFistShow(spec.gender).catch(() => null), fetchSfx(spec.sfx || spec.fist).catch(() => null)]);
          if (my === gen && c) P.punch(c, () => playSfx(snd));
        }
      } catch (e) {
        if (my === gen) console.warn("outfit3d: hiệu ứng / dáng", e);
      }
    }
    fxBtn.onclick = () => { fxOn = !fxOn; savePref("msff_o3d_fx", fxOn); lastSig = ""; if (pending) update(pending); };
    moBtn.onclick = () => { moOn = !moOn; savePref("msff_o3d_mo", moOn); lastSig = ""; if (pending) update(pending); };
    pubBtn.onclick = async () => {
      if (!pending?.fist || painter?.kind !== "gl") return;
      audioCtx();                                   // mở tiếng ngay trong lượt bấm (iOS / Chrome chặn nếu mở sau await)
      if (view.posing && painter.hasRig()) {
        const [c, snd] = await Promise.all([fetchFistShow(pending.gender).catch(() => null), fetchSfx(pending.sfx || pending.fist).catch(() => null)]);
        if (c) painter.punch(c, () => playSfx(snd));
        return;
      }
      punchArmed = true; wantPunch = true; lastSig = ""; update(pending);
    };

    let pending = null;
    async function update(spec) {
      pending = spec;
      if (paused) return;
      const sig = JSON.stringify([spec.character, spec.edition, spec.platform, spec.picks, spec.designs.map((d) => [d.item, d.file, d.data?.length || 0, d.data?.slice(-32)]),
        spec.gender, spec.fx, spec.idle, spec.anim, spec.fist, spec.defIdle, spec.emoteFx, fxOn, moOn]);
      if (sig === lastSig) return;
      lastSig = sig;
      const my = ++gen;
      say(`<span class="o3d-spinner"></span>Đang dựng hình 3D…`);
      try {
        // món web tự thêm lúc tạo file (mặt / da mặc định, da kèm áo) -> hình = file tạo ra. Đồ gốc tải song song.
        fetchBase(spec.character, spec.edition).catch(() => {});
        const auto = await fetchAuto(spec.character).catch(() => null);
        if (my !== gen) return;
        const picks = withAuto(spec.picks, auto);
        // 04/12 tối: vẽ DẦN — nhân vật + đồ gốc hiện ngay khi base về, từng món thay vào khi món đó về (trước: chờ đủ mọi món
        // mới vẽ, một món chậm là cả khung đứng chờ). got[i]: undefined = đang tải, null = lỗi / không có hình.
        const got = picks.map(() => undefined);
        let base = null, queued = false, chain = Promise.resolve();
        const pPainter = getPainter();
        const paint = () => {
          if (queued) return;
          queued = true;
          chain = chain.then(async () => {
            queued = false;
            if (my !== gen || !base) return;
            const P = await pPainter;
            const items = got.map((x) => x || null);
            const paints = await facePaints(base, picks, items).catch(() => null);
            if (my !== gen) return;
            view.skinRgb = Array.isArray(base.skin_rgb) ? base.skin_rgb : null;
            const parts = compose(base, picks, items, spec.designs, paints);
            const imgs = await Promise.all(parts.map((p) => (p.src ? loadImg(p.src).catch(() => null) : null)));
            if (my !== gen) return;
            const fk = spec.character;
            if (fk !== fitKey) {          // khung hình theo thân nhân vật, chỉ đổi khi đổi nhân vật
              const b = boundsOf(parts);
              if (b) {
                const first = !fitKey;
                view.fit = b; fitKey = fk; view.foc = null;
                P.intro?.();
                if (!first) {             // đổi nhân vật: quay lại mặt trước, bỏ phóng to
                  view.yaw = 0; view.pitch = 0.05; view.zoom = 1; view.to = null; view.spin = false; syncSpin();
                  host.querySelectorAll(".o3d-views button").forEach((x) => x.classList.toggle("active", x.dataset.v === "front"));
                }
              }
            }
            P.set(parts, imgs);
            const wait = got.filter((x) => x === undefined).length;
            // thiếu hình = món NGƯỜI DÙNG chọn ở mục có lưới mà không ra mảnh nào; vẽ mặt (paint) đã vẽ lên ảnh mặt -> không tính;
            // món cố ý để trống (`empty`: bộ Yujiro Hanma / Among US dồn cả thân vào món Mặt nạ / Tóc) cũng không tính
            const miss = picks.filter((pk, i) => !pk.auto && got[i] !== undefined && MESH_FAMS.includes(pk.family)
              && (!got[i] || (!got[i].parts.length && !got[i].paint?.length && !got[i].empty)));
            if (wait) say(`<span class="o3d-spinner"></span>Đang tải ${wait === 1 ? "món còn lại" : `${wait} món còn lại`}…`, "o3d-note");
            else if (!parts.length) say("Chưa có hình 3D cho bộ đồ này.");
            else if (miss.length) say(`${miss.length === 1 ? "Một món" : `${miss.length} món`} chưa xem 3D được, hình đang thiếu món đó.`, "o3d-note");
            else say("");
          });
        };
        const jobs = picks.map((pk, i) => (pk.url ? fetchWear(pk.url) : fetchItem(pk.id)).catch(() => null).then((r) => { got[i] = r; paint(); }));
        const extra = extras(spec, my, picks, paint);          // hiệu ứng / dáng đứng: song song, không chặn hình tĩnh
        base = await fetchBase(spec.character, spec.edition);
        paint();
        await Promise.all(jobs);
        await chain;
        await extra;
      } catch (e) {
        if (my !== gen) return;
        lastSig = "";
        if (e.status === 401) {
          say(`Đăng nhập để xem bộ đồ 3D. <button type="button" class="btn btn-sm btn-ghost o3d-login">Đăng nhập</button>`);
          const b = msg.querySelector(".o3d-login"); if (b && onLogin) b.onclick = onLogin;
        } else say(e.status === 503 ? "Xem 3D đang tạm tắt." : "Chưa dựng được hình 3D, thử lại sau.");
      }
    }
    return {
      update,
      pause() { paused = true; },
      resume() { paused = false; if (pending) update(pending); painter?.req(); },
      refresh() { lastSig = ""; if (pending) update(pending); },
      /** khung trong hộp đóng được (Mod lẻ, 05/12): dừng mọi vòng vẽ, giải phóng WebGL. Studio giữ khung suốt trang nên không gọi. */
      dispose() {
        view.dead = true; paused = true; gen++;
        cancelAnimationFrame(view.raf); view.raf = 0;
        ovl?.dispose(); ovl = null;
        const P = painter; painter = null;
        try { P?.dispose(); } catch { /* bỏ qua */ }
        if (P?.kind === "gl") { try { (glCv.getContext("webgl2") || glCv.getContext("webgl"))?.getExtension("WEBGL_lose_context")?.loseContext(); } catch { /* bỏ qua */ } }
        host.innerHTML = "";
      },
    };
  }

  /** Tải trước (rê / chạm nút "Xem 3D", hoặc món vừa chọn khi khung đang đóng): three.js + đồ gốc + các món -> mở khung là có hình. */
  function preload({ character, edition, items = [], wear = [] } = {}) {
    for (const u of wear) fetchWear(u).catch(() => {});
    if (glOk()) loadThree().catch(() => { threeP = null; });
    if (character) { fetchBase(character, edition || "ffth").catch(() => {}); fetchAuto(character).catch(() => {}); }
    for (const id of items) fetchItem(id).catch(() => {});
  }

  MSFF.outfit3d = { create, compose, decodeMesh, preload, withAuto, facePaints };
})();
