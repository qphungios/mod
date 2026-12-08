/* Xem trước 3D xoay được cho súng (/guns) và món Mod lẻ dạng prefab (/items) — 04/12/2026.
   User đưa src nguyenphu-store ("có gì tận dụng sài được thì lụm hết… cải tiến hơn src đó"): ý tưởng xem món trước khi tạo file;
   giao diện + cách lấy hình là của ogbhagwan: engine đọc thẳng bundle gốc của kho đang dùng để ghép (engine/outfit/preview3d.py),
   máy chủ lưu kết quả dùng chung (lib/preview3d.js). three.js r180 (MIT) ở /vendor/three, chỉ tải khi cần.
   Payload: {views: [{label, kind, q, parts: [{n, t, i32, pos, uv, uvr, tri, tex, nrm?}], tex: [{w, h, jpg}]}]} — khung Unity
   (x, y lên, z trước) -> three (-x, y, z), đảo chiều quấn tam giác. Ảnh màu dựng đứng -> flipY mặc định.
   Bản 2 (04/12 tối, "làm bản tốt nhất… mượt trên điện thoại, tải nhanh"): pháp tuyến của game (nrm), chỉ hiện hình khi ảnh đã
   giải mã xong (không loé xám), bóng mềm dưới món, kéo có quán tính, tải three song song với dữ liệu + tải trước khi rê / chạm
   nút, giải phóng hẳn ngữ cảnh WebGL khi đóng (mở / đóng liên tục không cạn ngữ cảnh), mất ngữ cảnh -> lời nhắn.
   Dự phòng: không WebGL / không tải được three / món không đọc được hình -> hiện ảnh món + lời nhắn, không chặn tạo file. */
(function () {
  const { esc, modal } = MSFF;
  let threeP = null;
  const loadThree = () => (threeP ||= import("/vendor/three/three.module.min.js").catch((e) => { threeP = null; throw e; }));
  // đèn / pháp tuyến / chụp ảnh dùng chung với Studio (05/12, stage3d.js). Lỗi nạp -> null, hộp chạy đèn cũ như trước.
  let stageP = null;
  // 06/12 tối: v=4 (v=3 từng lên web với stage3d cũ qua tab Make, trình duyệt giữ 30 ngày; xem outfit3d.js STAGE_URL)
  const loadStage = () => (stageP ||= import("/js/stage3d.js?v=4").catch(() => { stageP = null; return null; }));
  const CACHE_MAX = 16;
  const cache = new Map();                                   // url -> Promise<model | null> (trong phiên trang, LRU nhỏ)
  const coarse = matchMedia("(pointer: coarse)").matches;
  const glOk = (() => {
    let v;
    return () => {
      if (v !== undefined) return v;
      try {
        const c = document.createElement("canvas");
        const g = window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl"));
        v = !!g;
        g?.getExtension("WEBGL_lose_context")?.loseContext();   // chỉ để thử, trả ngữ cảnh ngay
      } catch { v = false; }
      return v;
    };
  })();

  // số bản dữ liệu trong URL: máy chủ trả Cache-Control cho CDN 6 giờ theo URL -> đổi định dạng (PREVIEW3D_VER) thì tăng số này
  const PV = 2;
  // 04/12 tối ("chờ tải model 3d lâu lắm"): gọi KHÔNG kèm Authorization — CDN của Vercel chỉ giữ request không có header đó ->
  // món đã có người xem (hoặc đã dựng sẵn) tải gần như tức thì, không gọi hàm. Dữ liệu xem 3D là công khai.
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
  function fetchModel(url) {
    url += (url.includes("?") ? "&" : "?") + "pv=" + PV;
    if (cache.has(url)) { const p = cache.get(url); cache.delete(url); cache.set(url, p); return p; }
    const p = getPublic(url).then((r) => r?.model || null).catch((e) => {
      cache.delete(url);                                     // lỗi mạng / máy chủ bận -> lần sau thử lại
      throw e;
    });
    cache.set(url, p);
    while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
    return p;
  }

  // ---- Hiệu ứng (04/12 đêm): dữ liệu ở route riêng (`.../gunvfx`, `.../itemvfx`), tải SAU khi hình đã hiện -> không làm chậm
  // lượt xem; trình phát public/js/vfx3d.js chỉ nạp khi món có hiệu ứng. Lỗi ở đây không ảnh hưởng hình.
  const FV = 3;                                               // số bản dữ liệu hiệu ứng trong URL (lib/preview3d.js VFX3D_VER)
  const VFX_JS = "/js/vfx3d.js?v=6";
  const vfxCache = new Map();
  let vfxLib = null;
  const vfxUrlOf = (url) => { const u = String(url || "").replace(/\/api\/preview3d\/(gun|item)\?/, "/api/preview3d/$1vfx?"); return u !== url ? u : ""; };
  function fetchVfx(url) {
    url += "&fv=" + FV;
    if (vfxCache.has(url)) return vfxCache.get(url);
    // extra = góc "Có hiệu ứng" của món Mod lẻ (hình + hiệu ứng của prefab xem trước), khi các góc thường không có hạt nào
    const p = getPublic(url, 60000).then((r) => (r?.vfx?.views?.some(Boolean) || r?.vfx?.extra?.length ? r.vfx : null)).catch((e) => { vfxCache.delete(url); throw e; });
    vfxCache.set(url, p);
    while (vfxCache.size > CACHE_MAX) vfxCache.delete(vfxCache.keys().next().value);
    return p;
  }
  const loadVfxLib = () => (vfxLib ||= new Promise((ok, bad) => {
    if (MSFF.vfx3d) return ok();
    const s = document.createElement("script");
    s.src = VFX_JS; s.onload = () => (MSFF.vfx3d ? ok() : bad(new Error("vfx3d"))); s.onerror = () => bad(new Error("vfx3d"));
    document.head.appendChild(s);
  }).catch((e) => { vfxLib = null; throw e; }));

  const b64 = (s) => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; };

  /** Bóng mềm dưới món (một mặt phẳng ảnh gradient tròn, không tính bóng thật -> nhẹ cho điện thoại). */
  let shadowTex = null;
  function shadowTexture(THREE) {
    if (shadowTex) return shadowTex;
    const c = document.createElement("canvas"); c.width = c.height = 128;
    const g = c.getContext("2d"), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, "rgba(0,0,0,0.42)"); gr.addColorStop(0.55, "rgba(0,0,0,0.16)"); gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    shadowTex = new THREE.CanvasTexture(c);
    return shadowTex;
  }

  /** Một góc nhìn -> THREE.Group (các phần + ảnh). `ready` = ảnh đã giải mã (hoặc hỏng, vẫn hiện màu xám). */
  function buildView(THREE, view, renderer, onTex, S3 = null) {
    const group = new THREE.Group(), trash = [];
    const waits = [];
    const texs = (view.tex || []).map((t) => {
      const tex = new THREE.Texture();
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;           // UV lặp (bom keo, hòm, xe)
      tex.anisotropy = Math.min(coarse ? 4 : 8, renderer.capabilities.getMaxAnisotropy());
      const img = new Image();
      // chờ `load` (KHÔNG dùng img.decode(): ảnh data: ngoài DOM có lúc treo mãi ở Chromium, thử 04/12), tối đa 4 s rồi vẫn hiện
      const loaded = new Promise((ok) => { img.onload = () => { tex.image = img; tex.needsUpdate = true; onTex?.(); ok(); }; img.onerror = () => ok(); });
      img.src = "data:image/jpeg;base64," + t.jpg;
      waits.push(Promise.race([loaded, new Promise((ok) => setTimeout(ok, 4000))]));
      trash.push(tex);
      return tex;
    });
    const q = view.q || 1;
    for (const p of view.parts || []) {
      const raw = new Int16Array(b64(p.pos)), n = p.n;
      const pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { pos[i * 3] = -raw[i * 3] / q; pos[i * 3 + 1] = raw[i * 3 + 1] / q; pos[i * 3 + 2] = raw[i * 3 + 2] / q; }
      const ru = new Uint16Array(b64(p.uv)), uv = new Float32Array(n * 2);
      const [lo, span] = p.uvr || [0, 1];
      for (let i = 0; i < n * 2; i++) uv[i] = ru[i] / 65535 * span + lo;
      const tri = p.i32 ? new Uint32Array(b64(p.tri)) : new Uint16Array(b64(p.tri));
      for (let i = 0; i + 2 < tri.length; i += 3) { const t = tri[i + 1]; tri[i + 1] = tri[i + 2]; tri[i + 2] = t; }   // x -> -x đảo chiều quấn
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      geo.setIndex(new THREE.BufferAttribute(tri, 1));
      if (p.nrm) {                                            // pháp tuyến của game (bản 2): giữ cạnh cứng / mềm như trong game
        const rn = new Int8Array(b64(p.nrm)), nm = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) { nm[i * 3] = -rn[i * 3] / 127; nm[i * 3 + 1] = rn[i * 3 + 1] / 127; nm[i * 3 + 2] = rn[i * 3 + 2] / 127; }
        geo.setAttribute("normal", new THREE.BufferAttribute(nm, 3));
      } else if (S3) geo.setAttribute("normal", new THREE.BufferAttribute(S3.weldNormals(pos, tri), 3));   // mượt qua đường nối UV
      else geo.computeVertexNormals();
      const map = texs[p.tex] || null;
      // 05/12: vật liệu Standard nhám + đèn stage3d (đèn cũ thang trước r155 làm món tối đục); không có stage3d -> Lambert như cũ
      const mat = S3 ? new THREE.MeshStandardMaterial({ map, color: map ? 0xffffff : 0x9a9aa1, side: THREE.DoubleSide, roughness: 0.72, metalness: 0.05 })
        : new THREE.MeshLambertMaterial({ map, color: map ? 0xffffff : 0x9a9aa1, side: THREE.DoubleSide });
      group.add(new THREE.Mesh(geo, mat));
      trash.push(geo, mat);
    }
    const box = new THREE.Box3().setFromObject(group), c = new THREE.Vector3(), size = new THREE.Vector3();
    box.getCenter(c); box.getSize(size);
    group.position.sub(c);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const radius = sphere.radius || 1;
    // bóng: nằm ngang dưới đáy món, rộng theo bề ngang lớn nhất
    const sw = Math.max(size.x, size.z, radius * 0.6) * 1.25;
    const sgeo = new THREE.PlaneGeometry(sw, sw), smat = new THREE.MeshBasicMaterial({ map: shadowTexture(THREE), transparent: true, depthWrite: false, toneMapped: false });
    const shadow = new THREE.Mesh(sgeo, smat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = -size.y / 2 - radius * 0.04;
    shadow.renderOrder = -1;
    trash.push(sgeo, smat);
    const root = new THREE.Group();
    root.add(group, shadow);
    // inner = nhóm chứa lưới (đã dời tâm): hiệu ứng (vfx3d.js) đặt vào đây để cùng khung toạ độ với model
    return { group: root, inner: group, shadow, radius, floorY: shadow.position.y, ready: Promise.all(waits), dispose: () => trash.forEach((x) => x.dispose()) };
  }

  /** Khung xoay: kéo = xoay (có quán tính), chụm hai ngón / lăn chuột = phóng, bấm đúp = về góc đầu. Tự xoay tới khi người dùng chạm. */
  async function makeStage(THREE, canvas, model, opts = {}) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    // điện thoại: 1,75 đủ nét, nhẹ hơn 3x của màn hình retina
    renderer.setPixelRatio(Math.min(coarse ? 1.75 : 2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 1, 0.005, 500);
    const S3 = opts.S3 || null;
    let lit = null;
    if (S3) {
      // 05/12: đèn theo thang vật lý của three r155+ (stage3d.studioLights) + tone mapping Neutral; đèn đặt trong scene theo cỡ món
      renderer.toneMapping = THREE.NeutralToneMapping;
      lit = S3.studioLights(THREE, renderer, scene, { size: 1 });
    } else {
      // ảnh màu của game vẽ tối, trong game được chiếu thêm (CLAUDE.md bản 279) -> nền sáng hơn hộp Thiết kế một chút
      scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 0.75));
      scene.add(new THREE.AmbientLight(0xffffff, 0.45));
      const key = new THREE.DirectionalLight(0xffffff, 0.9); key.position.set(-0.6, 0.9, 1); cam.add(key);
      const rim = new THREE.DirectionalLight(0xbfd4ff, 0.35); rim.position.set(0.8, 0.3, -1); cam.add(rim);
    }
    scene.add(cam);
    const pivot = new THREE.Group(); scene.add(pivot);
    // cảnh xung quanh (05/12 tối, stage3d.backdrop): nền + sàn + ánh sáng môi trường, dùng chung lựa chọn với Studio. Lỗi -> nền CSS như cũ.
    let bd = null;
    if (S3?.backdrop) {
      try { bd = S3.backdrop(THREE, renderer, scene, { theme: S3.savedScene(), lit, coarse }); pivot.add(bd.deco); }
      catch (e) { console.warn("view3d: cảnh", e); bd = null; }
    }
    // sàn gương (06/12, stage3d.mirror): bản soi của món + hiệu ứng dưới sàn; máy chậm tự tắt
    const mir = bd && S3?.mirror ? S3.mirror(THREE, renderer, scene, { bd, lit }) : null;
    const rend = () => (mir && S.cur ? mir.render(cam, { target: S.cur.inner, fy: S.cur.floorY, hide: [S.cur.shadow] }) : renderer.render(scene, cam));
    const perf = { n: 0, s: 0 };
    const HOME = { yaw: -0.55, pitch: 0.22 };
    const S = { yaw: HOME.yaw, pitch: HOME.pitch, zoom: 1, vy: 0, vp: 0, spin: !matchMedia("(prefers-reduced-motion: reduce)").matches,
      raf: 0, dead: false, cur: null, last: 0, fit: 1, drag: false, tok: 0, view: 0, vfx: null, fx: null,
      fxOn: !matchMedia("(prefers-reduced-motion: reduce)").matches };
    // Hiệu ứng (04/12 đêm, public/js/vfx3d.js): payload theo TỪNG góc nhìn (views[i] đi với model.views[i], null = không có).
    // Đang chạy hiệu ứng thì vẽ liên tục; tắt / không có thì khung chỉ vẽ khi xoay như trước.
    function clearFx() { if (S.fx) { S.fx.dispose(); S.fx = null; } }
    function applyFx() {
      clearFx();
      const p = S.fxOn && S.cur && S.vfx?.[S.view];
      if (p && MSFF.vfx3d) {
        try {
          const fx = MSFF.vfx3d.build(THREE, p, { onTex: () => req() });
          if (fx.count) { S.cur.inner.add(fx.group); S.fx = fx; } else fx.dispose();
        } catch (e) { console.warn("vfx3d", e); }
      }
      opts.onFx?.(!!S.fx, !!S.vfx?.[S.view]);
      S.last = 0; req();
    }
    const ro = new ResizeObserver(() => req());
    ro.observe(canvas);
    const onLost = (e) => { e.preventDefault(); if (!S.dead) opts.onLost?.(); };
    canvas.addEventListener("webglcontextlost", onLost);
    /** Đổi góc nhìn: dựng xong + ảnh giải mã xong mới thay (không loé hình xám / trống). */
    async function show(i) {
      const v = model.views[i];
      if (!v) return;
      const tok = ++S.tok;
      const next = buildView(THREE, v, renderer, () => req(), S3);   // ảnh tới muộn (quá 4 s) -> vẽ lại
      await next.ready;
      if (S.dead || tok !== S.tok) { next.dispose(); return; }
      clearFx();
      if (S.cur) { pivot.remove(S.cur.group); S.cur.dispose(); }
      S.cur = next; S.view = i;
      pivot.add(next.group);
      S.fit = next.radius / Math.sin((cam.fov * Math.PI / 180) / 2);
      lit?.place(next.radius);
      bd?.place({ y: next.floorY, r: next.radius * 1.15, h: next.radius * 1.7 });
      S.yaw = HOME.yaw; S.pitch = HOME.pitch; S.zoom = 1; S.vy = S.vp = 0;
      // mở màn (06/12): lần hiện đầu "bật đèn" + máy quay lướt vào
      if (!S.shown) { S.shown = true; if (!matchMedia("(prefers-reduced-motion: reduce)").matches) S.intro = performance.now(); }
      applyFx();
    }
    function draw(t) {
      S.raf = 0;
      if (S.dead) return;
      if (!canvas.isConnected) return dispose();
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      const sz = renderer.getSize(new THREE.Vector2());
      if (sz.x !== w || sz.y !== h) renderer.setSize(w, h, false);
      const dt = S.last ? Math.min(0.05, (t - S.last) / 1000) : 0;
      S.last = t;
      let moving = !!(bd && bd.lively());
      const now = performance.now();
      if (S.rec) { const k = Math.min(1, (now - S.rec.t0) / (S.rec.T * 1000)); S.yaw = S.rec.y0 + k * Math.PI * 2; moving = true; }
      else if (S.spin) { S.yaw += dt * 0.5; moving = true; }
      let ik = 1;
      if (S.intro) { const k = Math.min(1, (now - S.intro) / 1100); ik = 1 - Math.pow(1 - k, 3); if (k >= 1) S.intro = 0; moving = true; }
      if (S3) renderer.toneMappingExposure = 0.18 + 0.82 * ik;
      if (!S.drag && (Math.abs(S.vy) > 1e-4 || Math.abs(S.vp) > 1e-4)) {          // quán tính sau khi thả tay
        S.yaw += S.vy; S.pitch = Math.max(-1.3, Math.min(1.3, S.pitch + S.vp));
        const k = Math.pow(0.0025, dt || 0.016);                                   // ~ giảm 92% mỗi 0,4 s
        S.vy *= k; S.vp *= k; moving = true;
      }
      cam.aspect = w / h; cam.updateProjectionMatrix();
      cam.near = S.fit * 0.01; cam.far = S.fit * 20;
      // 0,85: món dài (súng, tường keo) hiếm khi chĩa thẳng vào camera -> to hơn khung cầu bao một chút
      const d = S.fit * Math.max(0.85, 0.9 / cam.aspect) / (S.zoom * (0.84 + 0.16 * ik));
      cam.position.set(0, 0, d); cam.lookAt(0, 0, 0);
      pivot.rotation.set(S.pitch, S.yaw - (1 - ik) * 0.6, 0, "XYZ");
      bd?.frame({ pitch: S.pitch, yaw: S.yaw, aspect: w / h, dt, cam });
      if (S.fx) {
        try { S.fx.update(dt, cam); moving = true; }
        catch (e) { console.warn("vfx3d", e); clearFx(); opts.onFx?.(false, false); }
      }
      rend();
      S3?.recFrame?.(canvas);
      if (moving) req();
      else S.last = 0;
      // máy chậm (khung trung bình > 30 ms khi đang chạy): tắt sàn gương
      if (moving && dt && dt < 0.049 && mir?.on && !S.rec && !document.hidden) {
        perf.n++; perf.s += dt;
        if (perf.n >= 45) { if (perf.s / perf.n > 0.045) mir.setOn(false); perf.n = 0; perf.s = 0; }
      }
    }
    function req() { if (!S.raf && !S.dead) S.raf = requestAnimationFrame(draw); }
    function dispose() {
      if (S.dead) return;
      S.dead = true; ro.disconnect(); cancelAnimationFrame(S.raf);
      canvas.removeEventListener("webglcontextlost", onLost);
      clearFx();
      S.cur?.dispose();
      bd?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();                     // trả ngữ cảnh WebGL ngay (trình duyệt giới hạn ~16 ngữ cảnh)
    }
    const stop = () => { if (S.spin) { S.spin = false; opts.onSpin?.(false); } };
    const ptr = new Map();
    let pinch = 0, lastMove = 0;
    canvas.addEventListener("pointerdown", (e) => {
      if (S.rec) return;                                                             // đang quay video: giữ đường xoay
      canvas.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]); pinch = 0;
      S.drag = true; S.vy = S.vp = 0; S.intro = 0; stop(); e.preventDefault();
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!ptr.has(e.pointerId)) return;
      const [px, py] = ptr.get(e.pointerId);
      ptr.set(e.pointerId, [e.clientX, e.clientY]);
      if (ptr.size === 1) {
        const dy = (e.clientX - px) * 0.01, dp = (e.clientY - py) * 0.008;
        S.yaw += dy; S.pitch = Math.max(-1.3, Math.min(1.3, S.pitch + dp));
        S.vy = dy * 0.9; S.vp = dp * 0.9; lastMove = performance.now();
      } else if (ptr.size === 2) {
        const [a, b] = [...ptr.values()], dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (pinch) S.zoom = Math.max(0.5, Math.min(4, S.zoom * dist / pinch));
        pinch = dist; S.vy = S.vp = 0;
      }
      req();
    });
    const up = (e) => {
      ptr.delete(e.pointerId); pinch = 0;
      if (!ptr.size) {
        S.drag = false;
        if (performance.now() - lastMove > 80) S.vy = S.vp = 0;                   // giữ yên rồi thả -> không trôi
        req();
      }
    };
    canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("wheel", (e) => { e.preventDefault(); stop(); S.zoom = Math.max(0.5, Math.min(4, S.zoom * Math.exp(-e.deltaY * 0.0015))); req(); }, { passive: false });
    const home = () => { S.yaw = HOME.yaw; S.pitch = HOME.pitch; S.zoom = 1; S.vy = S.vp = 0; req(); };
    canvas.addEventListener("dblclick", home);
    canvas.addEventListener("keydown", (e) => {                                    // bàn phím: mũi tên xoay, +/- phóng
      const k = e.key;
      if (k === "ArrowLeft" || k === "ArrowRight") { S.yaw += k === "ArrowLeft" ? -0.2 : 0.2; }
      else if (k === "ArrowUp" || k === "ArrowDown") { S.pitch = Math.max(-1.3, Math.min(1.3, S.pitch + (k === "ArrowUp" ? -0.15 : 0.15))); }
      else if (k === "+" || k === "=") S.zoom = Math.min(4, S.zoom * 1.15);
      else if (k === "-") S.zoom = Math.max(0.5, S.zoom / 1.15);
      else if (k === "0") return home();
      else return;
      e.preventDefault(); stop(); req();
    });
    await show(0);
    return {
      show, dispose, req, home,
      /** PNG khung đang xem (05/12); null khi không có stage3d */
      snap: S3 ? () => S3.snapshot(renderer, () => { scene.updateMatrixWorld(); rend(); }, { bg: !bd }) : null,
      canvas,
      /** quay video (06/12): xoay đều đúng một vòng trong T giây */
      recStart(T) { S.spin = false; S.vy = S.vp = 0; S.rec = { t0: performance.now(), T, y0: S.yaw }; S.last = 0; req(); },
      recStop() { S.rec = null; req(); },
      hasScene: () => !!bd,
      setScene(id) { if (!bd) return null; const i = bd.set(id); req(); return i; },
      spin(on) { S.spin = !!on; S.last = 0; req(); },
      get spinning() { return S.spin; },
      /** views = mảng payload hiệu ứng theo góc nhìn (engine vfxview). Gọi sau khi vfx3d.js đã nạp. */
      setVfx(views) { S.vfx = views || null; applyFx(); },
      fx(on) { S.fxOn = !!on; applyFx(); },
      get fxOn() { return S.fxOn; },
    };
  }

  /**
   * Mở hộp xem 3D. o = {title, sub, icon (ảnh món, dự phòng), url (API trả {model})}.
   * Lỗi WebGL / three / lưới -> hộp vẫn mở, hiện ảnh món + lời nhắn.
   */
  function open(o) {
    let stage = null, slowT = 0, ovl = null;
    const m = modal(`<div class="modal-head"><h3>${esc(o.title || "Xem 3D")}</h3><button class="modal-close" data-close>×</button></div>
      ${o.sub ? `<p class="muted small v3d-sub">${esc(o.sub)}</p>` : ""}
      <div class="v3d-stage" data-st="load">
        <canvas class="v3d-cv" tabindex="0" aria-label="Hình 3D của món. Kéo hoặc dùng phím mũi tên để xoay"></canvas>
        <div class="v3d-msg">${o.icon ? `<img src="${esc(o.icon)}" alt="" data-miss>` : ""}<p><span class="spin"></span> <span class="v3d-txt">Đang tải hình 3D…</span></p></div>
      </div>
      <div class="v3d-bar">
        <div class="v3d-views seg" role="tablist"></div>
        <span class="v3d-gap"></span>
        <button class="btn btn-sm v3d-fxb" type="button" hidden aria-pressed="true">Tắt hiệu ứng</button>
        <button class="btn btn-sm v3d-spin" type="button" hidden>Dừng xoay</button>
        <button class="btn btn-sm v3d-home" type="button" hidden>Về góc đầu</button>
      </div>
      <p class="tiny faint v3d-hint">Kéo để xoay · ${coarse ? "chụm hai ngón" : "lăn chuột"} để phóng to · bấm đúp để về góc đầu. <span class="v3d-note">Hình lấy từ dữ liệu game.</span></p>`,
      { wide: true, onClose: () => { clearTimeout(slowT); ovl?.dispose(); ovl = null; stage?.dispose(); } });
    const el = m.el, box = el.querySelector(".v3d-stage"), msg = el.querySelector(".v3d-msg");
    const say = (t) => { const s = msg.querySelector(".v3d-txt"); if (s) s.textContent = t; };
    const fail = (text) => {
      clearTimeout(slowT);
      box.dataset.st = "fail";
      msg.querySelector("p").textContent = text;
      el.querySelector(".v3d-hint")?.remove();
      el.querySelectorAll(".v3d-spin, .v3d-home, .v3d-fxb").forEach((b) => { b.hidden = true; });
      box.classList.remove("v3d-fx");
      el.querySelector(".v3d-views").innerHTML = "";
    };
    if (!glOk()) { fail("Máy hoặc trình duyệt này không hỗ trợ xem 3D. Bạn vẫn tạo file bình thường."); return m; }
    // món xem lần đầu: máy chủ đọc dữ liệu game (vài giây tới ~20 giây); lần sau lấy bản đã lưu, gần như tức thì
    slowT = setTimeout(() => say("Món này xem lần đầu, đang đọc dữ liệu game (khoảng 10–20 giây)…"), 3500);
    const threeReady = loadThree();                     // tải song song với dữ liệu món
    threeReady.catch(() => {});
    fetchModel(o.url).then(async (model) => {
      if (!el.isConnected) return;
      clearTimeout(slowT);
      if (!model?.views?.length) return fail("Món này chưa xem 3D được. Bạn vẫn tạo file bình thường.");
      say("Đang dựng hình…");
      const spinBtn = el.querySelector(".v3d-spin"), homeBtn = el.querySelector(".v3d-home"), fxBtn = el.querySelector(".v3d-fxb");
      let hasVfx = false;
      const views = model.views.slice();                // bản riêng của hộp này: góc "Có hiệu ứng" nối thêm sau (model nằm trong cache)
      try {
        const [THREE, S3] = await Promise.all([threeReady, loadStage()]);
        if (!el.isConnected) return;
        stage = await makeStage(THREE, el.querySelector(".v3d-cv"), { views }, {
          S3,
          onSpin: (on) => { spinBtn.textContent = on ? "Dừng xoay" : "Tự xoay"; },
          // on = hiệu ứng đang chạy ở góc này; has = góc này có hiệu ứng (nút chỉ hiện khi có). Nền tối để màu cộng nổi lên.
          onFx: (on, has) => {
            box.classList.toggle("v3d-fx", on);
            fxBtn.hidden = !(hasVfx && has);
            fxBtn.textContent = on ? "Tắt hiệu ứng" : "Bật hiệu ứng";
            fxBtn.setAttribute("aria-pressed", String(on));
          },
          onLost: () => { ovl?.dispose(); ovl = null; stage?.dispose(); fail("Máy tạm dừng hình 3D để tiết kiệm bộ nhớ. Đóng rồi mở lại để xem tiếp."); },
        });
      } catch (e) {
        console.warn("view3d", e);
        return fail("Không dựng được hình 3D trên máy này. Bạn vẫn tạo file bình thường.");
      }
      if (!el.isConnected) { stage.dispose(); return; }
      box.dataset.st = "ok";
      // chụp ảnh / quay video 360° (06/12): nút nổi trên khung (cả khi toàn màn hình) + hộp xem lại có Lưu / Chia sẻ
      let busy = false;
      const fname = () => `ogbhagwan_3d_${Date.now().toString(36)}`;
      const shoot = async () => {
        if (busy || !stage?.snap) return;
        busy = true;
        try { const S3 = await loadStage(); const b = await stage.snap(); S3?.showResult ? S3.showResult(b, fname() + ".png", { kind: "image" }) : S3?.saveBlob(b, fname() + ".png"); }
        catch (e) { console.warn("view3d: chụp ảnh", e); }
        finally { busy = false; }
      };
      const film = async () => {
        if (busy || !stage?.canvas) return;
        busy = true;
        try {
          const S3 = await loadStage();
          const r = await S3.record(stage.canvas, { ovl, seconds: 8, name: fname(), onStart: (T) => stage?.recStart(T), onStop: () => stage?.recStop() });
          if (r && el.isConnected) S3.showResult(r.blob, r.name, { kind: "video" }); else if (!r) MSFF.toast?.("Chưa quay được video trên máy này. Bạn thử lại, hoặc dùng nút Chụp ảnh.", "warn", 5000);
        } catch (e) { console.warn("view3d: quay video", e); stage?.recStop(); MSFF.toast?.("Chưa quay được video trên máy này. Bạn thử lại, hoặc dùng nút Chụp ảnh.", "warn", 5000); }
        finally { busy = false; }
      };
      if (stage.hasScene?.()) {
        loadStage().then((S3) => {
          if (!S3?.overlay || ovl || !el.isConnected) return;
          const tools = [{ icon: "shot", title: "Chụp ảnh (PNG nét cao)", on: shoot }];
          if (S3.canRecord?.()) tools.push({ icon: "rec", title: "Quay video 360°", on: film });
          ovl = S3.overlay(box, { scene: S3.savedScene(), onScene: (id) => stage?.setScene(id), onResize: () => stage?.req(), tools,
            hint: coarse ? "Kéo để xoay · chụm hai ngón để phóng" : "Kéo để xoay · lăn chuột để phóng" });
        });
      }
      spinBtn.hidden = homeBtn.hidden = false;
      spinBtn.textContent = stage.spinning ? "Dừng xoay" : "Tự xoay";
      spinBtn.onclick = () => { stage.spin(!stage.spinning); spinBtn.textContent = stage.spinning ? "Dừng xoay" : "Tự xoay"; };
      homeBtn.onclick = () => stage.home();
      fxBtn.onclick = () => stage.fx(!stage.fxOn);
      // hiệu ứng: tải sau khi hình đã hiện; không có / lỗi thì hộp vẫn như cũ
      const vurl = o.vfx === false ? "" : (o.vfxUrl || vfxUrlOf(o.url));
      if (vurl) {
        // lần gọi đầu hỏng (hàm nguội 502, quá lượt 429, mạng chập chờn) -> thử lại MỘT lần sau 2,5 s, không thì món có hiệu
        // ứng trông như không có (04/12 đêm, user báo UMP Chim Ưng Bình Minh)
        fetchVfx(vurl).catch(() => new Promise((ok) => setTimeout(ok, 2500)).then(() => (el.isConnected ? fetchVfx(vurl) : null))).then(async (vfx) => {
          if (!vfx || !el.isConnected) return;
          await loadVfxLib();
          if (!el.isConnected || !stage) return;
          hasVfx = true;
          const note = el.querySelector(".v3d-note");
          if (note) note.textContent = "Hình lấy từ dữ liệu game; hiệu ứng là bản mô phỏng trên web, trong game có thể khác đôi chút.";
          const fxViews = (vfx.views || []).slice(0, model.views.length);
          while (fxViews.length < model.views.length) fxViews.push(null);
          for (const x of vfx.extra || []) if (x?.model?.parts?.length && x.vfx) { views.push(x.model); fxViews.push(x.vfx); }
          stage.setVfx(fxViews);
          if (views.length > model.views.length) tabs();
        }).catch((e) => console.warn("view3d vfx", e.message));
      }
      const seg = el.querySelector(".v3d-views");
      let curView = 0;
      function tabs() {
        if (views.length < 2) return;
        seg.innerHTML = views.map((v, i) => `<button type="button" role="tab" aria-selected="${i === curView}" data-i="${i}" class="${i === curView ? "active" : ""}">${esc(v.label || `Góc ${i + 1}`)}</button>`).join("");
        seg.querySelectorAll("button").forEach((b) => b.onclick = () => {
          seg.querySelectorAll("button").forEach((x) => { x.classList.toggle("active", x === b); x.setAttribute("aria-selected", String(x === b)); });
          curView = Number(b.dataset.i);
          stage.show(curView);
        });
      }
      tabs();
    }).catch((e) => {
      console.warn("view3d", e.message);
      if (el.isConnected) fail(e.status === 404 ? `${e.message || "Món này chưa xem 3D được"}. Bạn vẫn tạo file bình thường.` : "Chưa tải được hình 3D, thử lại sau ít phút. Bạn vẫn tạo file bình thường.");
    });
    return m;
  }

  /** Nút "Xem 3D" nhỏ (hàng lựa chọn của /guns, /items). */
  const button = (attrs = "") => `<button class="v3d-btn" type="button" title="Xoay xem món này trong 3D" ${attrs}>Xem 3D</button>`;

  // rê chuột / chạm vào nút -> tải trước three.js (~720 KB, trình duyệt giữ cache) để hộp mở nhanh hơn
  const warm = (e) => { if (e.target?.closest?.(".v3d-btn") && glOk()) loadThree().catch(() => {}); };
  document.addEventListener("pointerover", warm, { passive: true });
  document.addEventListener("touchstart", warm, { passive: true });
  document.addEventListener("focusin", warm);

  MSFF.view3d = { open, button, supported: glOk };
})();
