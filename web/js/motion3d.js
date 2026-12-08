/* Xem trước 3D CÓ CHUYỂN ĐỘNG (04/12/2026): nhân vật FF có xương chạy đúng clip hoạt ảnh của món.
 * Dữ liệu:
 *  - nhân vật mẫu: /motion/rig_<nv>.json (engine/outfit/animpreview.rig_payload, `cli.py motion-rig`): bộ xương thật của game
 *    (tên, cha, vị trí / quaternion cục bộ tư thế bind, inv bind), lưới UMA từng mảnh (int16 không gian bind, X đã chia 2),
 *    pháp tuyến, UV, 4 xương / đỉnh, ảnh màu webp.
 *  - clip: /api/motion/item (engine/outfit/animpreview.clip_payload): quaternion int16 / vị trí float32 theo khung 30 fps của
 *    từng xương; xương không có trong clip giữ tư thế bind. clip.next = đoạn lặp của hành động tách 2 file;
 *    clip.seq = chuỗi đoạn của bộ Hoạt ảnh trong trận (/anims, /api/motion/anim).
 * Không gian: clip + xương cùng không gian Unity (bone_Root xoay -90° X: Z-up -> Y-up, mặt trước +Z). Unity tay trái -> three tay
 * phải: cả bộ xương nằm trong Group scale.x = -1 (lưới để ở gốc cảnh, SkinnedMesh bind ma trận đơn vị). Tam giác UMA quấn ngược
 * chiều kim đồng hồ quanh pháp tuyến lưu; sau khi lật X thành mặt sau -> đảo đỉnh 2 / 3 khi dựng (không thì cả người tối đen).
 * Không có WebGL (hoặc lỗi WebGL): vẽ khung xương 2D bằng canvas thường, cùng phép tính tư thế (posesAt) — không bỏ đường này.
 * API: MSFF.motion3d.open({ title, sub, gender, clip: async () => clipPayload })  (hộp thoại)
 *      MSFF.motion3d.mount(el, { gender, clip }) -> { set(clipLoader, title), dispose() }  (khung nhúng)
 */
(function () {
  const MSFF = (window.MSFF = window.MSFF || {});
  if (MSFF.motion3d) return;
  const RIGS = { male: "/motion/rig_alok.json?v=1", female: "/motion/rig_kapella.json?v=1" };
  const rigP = {};
  const loadRig = (g) => (rigP[g] ||= fetch(RIGS[g]).then((r) => { if (!r.ok) throw new Error("Không tải được nhân vật mẫu"); return r.json(); }));
  let threeP = null;
  const loadThree = () => (threeP ||= import("/vendor/three/three.module.min.js"));
  // tải trước khi người dùng rê / chạm nút Xem 3D (nhân vật mẫu ~0,4–0,6 MB + three.js) -> mở hộp là chạy ngay
  const preload = (g = "male") => { loadRig(g).catch(() => { delete rigP[g]; }); if (webglOk()) loadThree().catch(() => { threeP = null; }); };
  // clip theo URL: một lần tải mỗi trang (đổi Nam / Nữ qua lại, mở lại cùng món không gọi lại server); lỗi thì bỏ để thử lại được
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
  const clipP = new Map();
  const fetchClip = (url, api) => {
    // `api` (bản cũ truyền MSFF.api, kèm Authorization) không dùng nữa: xem getPublic ở trên
    if (!clipP.has(url)) clipP.set(url, getPublic(url).then((r) => r?.clip || null).catch((e) => { clipP.delete(url); throw e; }));
    return clipP.get(url);
  };
  const coarse = () => !!window.matchMedia?.("(pointer: coarse)").matches;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function b64(s, T) {
    const bin = atob(s), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return new T(u.buffer);
  }

  // ---------------------------------------------------------------- clip: giải mã + lấy mẫu (dùng chung WebGL và khung xương 2D)
  // payload -> { segs: [clip...], endless }: chuỗi `seq` (bộ Hoạt ảnh /anims: mở đầu -> lặp -> kết thúc) hoặc clip + `next`
  // (hành động tách 2 file, đoạn lặp chạy mãi). Clip trả về là đoạn đầu, kèm segs / endless.
  function prepClip(c) {
    if (!c) return null;
    const segs = (c.seq ? c.seq : [c, c.next]).filter(Boolean).map(prep1);
    if (!segs.length) return null;
    return Object.assign(segs[0], { segs, endless: !c.seq && segs.length > 1 });
  }
  function prep1(c) {
    const tr = {};
    for (const t of c.tracks || []) {
      const o = {};
      if (t.q) o.q = b64(t.q, Int16Array); else if (t.qc) o.qc = t.qc;
      if (t.t) o.t = b64(t.t, Float32Array); else if (t.tc) o.tc = t.tc;
      if (t.s) o.s = b64(t.s, Float32Array); else if (t.sc) o.sc = t.sc;
      tr[t.n] = o;
    }
    return { name: c.name, len: Math.max(1 / 30, +c.len || 0), fps: +c.fps || 30, nf: +c.nf || 2, loop: !!c.loop, tr };
  }
  // tư thế cục bộ của mọi xương tại t: out.q (n×4), out.t (n×3), out.s (n×3)
  function sampleInto(rig, clip, t, out) {
    const B = rig.skeleton.bones;
    const f = clip ? Math.max(0, Math.min(clip.nf - 1, t * clip.fps)) : 0;
    const f0 = Math.floor(f), f1 = Math.min(clip ? clip.nf - 1 : 0, f0 + 1), w = f - f0;
    for (let i = 0; i < B.length; i++) {
      const b = B[i], k = clip && clip.tr[b.n];
      let qx = b.q[0], qy = b.q[1], qz = b.q[2], qw = b.q[3];
      let tx = b.t[0], ty = b.t[1], tz = b.t[2], sx = 1, sy = 1, sz = 1;
      if (k) {
        if (k.q) {
          const a = k.q, i0 = f0 * 4, i1 = f1 * 4;
          qx = (a[i0] * (1 - w) + a[i1] * w) / 32767; qy = (a[i0 + 1] * (1 - w) + a[i1 + 1] * w) / 32767;
          qz = (a[i0 + 2] * (1 - w) + a[i1 + 2] * w) / 32767; qw = (a[i0 + 3] * (1 - w) + a[i1 + 3] * w) / 32767;
          const n = Math.hypot(qx, qy, qz, qw) || 1; qx /= n; qy /= n; qz /= n; qw /= n;
        } else if (k.qc) [qx, qy, qz, qw] = k.qc;
        if (k.t) { const a = k.t, i0 = f0 * 3, i1 = f1 * 3; tx = a[i0] * (1 - w) + a[i1] * w; ty = a[i0 + 1] * (1 - w) + a[i1 + 1] * w; tz = a[i0 + 2] * (1 - w) + a[i1 + 2] * w; }
        else if (k.tc) [tx, ty, tz] = k.tc;
        if (k.s) { const a = k.s, i0 = f0 * 3, i1 = f1 * 3; sx = a[i0] * (1 - w) + a[i1] * w; sy = a[i0 + 1] * (1 - w) + a[i1 + 1] * w; sz = a[i0 + 2] * (1 - w) + a[i1 + 2] * w; }
        else if (k.sc) [sx, sy, sz] = k.sc;
      }
      out.q[i * 4] = qx; out.q[i * 4 + 1] = qy; out.q[i * 4 + 2] = qz; out.q[i * 4 + 3] = qw;
      out.t[i * 3] = tx; out.t[i * 3 + 1] = ty; out.t[i * 3 + 2] = tz;
      out.s[i * 3] = sx; out.s[i * 3 + 1] = sy; out.s[i * 3 + 2] = sz;
    }
  }
  // Trình phát chuỗi đoạn: mỗi đoạn chạy một lần; đoạn lặp ở giữa chuỗi lặp tới ~LOOP_HOLD giây rồi sang đoạn sau; hết chuỗi dừng
  // 0,8 s rồi chạy lại. `endless` (hành động tách 2 file): đoạn lặp cuối chạy mãi. Clip đơn lặp: lặp mãi.
  const LOOP_HOLD = 2.5, END_HOLD = 0.8;
  function player(clip) {
    const segs = clip ? clip.segs || [clip] : [];
    const P = { clip, cur: segs[0] || null, i: 0, t: 0, done: 0, paused: false, speed: 1 };
    const last = () => P.i === segs.length - 1;
    const forever = () => P.cur.loop && last() && (clip.endless || segs.length === 1);
    P.step = (dt) => {
      if (!P.cur || P.paused) return;
      P.t += dt * P.speed;
      for (let guard = 0; guard < 8; guard++) {
        const len = P.cur.len;
        if (forever()) { P.t %= len; return; }
        if (P.cur.loop) {
          if (P.t < len) return;
          P.t -= len; P.done += len;
          if (P.done < LOOP_HOLD) continue;          // lặp tiếp
        } else {
          const hold = last() ? END_HOLD : 0;
          if (P.t < len + hold) return;
          P.t -= len + hold;
        }
        P.done = 0;
        if (last()) { P.i = 0; P.t = 0; } else P.i++;
        P.cur = segs[P.i];
      }
    };
    P.time = () => Math.min(P.t, P.cur ? P.cur.len : 0);
    P.restart = () => { P.i = 0; P.cur = segs[0] || null; P.t = 0; P.done = 0; };
    const segLen = (s) => (s.loop && !(clip.endless || segs.length === 1) ? Math.max(s.len, Math.ceil(LOOP_HOLD / s.len) * s.len) : s.len);
    P.progress = () => {
      if (!P.cur) return 0;
      const total = segs.reduce((a, s) => a + segLen(s), 0);
      const before = segs.slice(0, P.i).reduce((a, s) => a + segLen(s), 0);
      return Math.min(1, (before + P.done + P.time()) / total);
    };
    return P;
  }

  // ---------------------------------------------------------------- WebGL
  function webglOk() {
    try { const c = document.createElement("canvas"); return !!(window.WebGL2RenderingContext && c.getContext("webgl2")) || !!c.getContext("webgl"); }
    catch { return false; }
  }
  // đèn / pháp tuyến dùng chung các khung Xem 3D (05/12, stage3d.js); lỗi nạp -> null, dùng đèn cũ
  let stageP = null;
  // 06/12 tối: v=4 (v=3 từng lên web với stage3d cũ qua tab Make, trình duyệt giữ 30 ngày; xem outfit3d.js STAGE_URL)
  const loadStage = () => (stageP ||= import("/js/stage3d.js?v=4").catch(() => { stageP = null; return null; }));
  async function makeGl(host, rig) {
    const [T, S3] = await Promise.all([loadThree(), loadStage()]);
    const ren = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false });
    // điện thoại: tối đa 1,5× điểm ảnh (màn 3× vẽ gấp 4 lần điểm ảnh mà mắt không thấy khác, máy nóng + giật)
    ren.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse() ? 1.5 : 2));
    ren.outputColorSpace = T.SRGBColorSpace;
    host.prepend(ren.domElement);
    const scene = new T.Scene();
    const cam = new T.PerspectiveCamera(30, 1, 0.02, 60);
    let lit = null;
    if (S3) {                                   // 05/12: cùng bộ đèn + tone mapping với Studio / Súng / hộp Thiết kế
      ren.toneMapping = T.NeutralToneMapping;
      lit = S3.studioLights(T, ren, scene, { size: 1.1 });
    } else {
      scene.add(new T.HemisphereLight(0xffffff, 0x8a8a90, 1.6));
      const key = new T.DirectionalLight(0xffffff, 2.2); key.position.set(-1.5, 3, 2.5); scene.add(key);
      const rim = new T.DirectionalLight(0xffffff, 1.1); rim.position.set(2, 2, -2.5); scene.add(rim);
    }
    // bóng tròn dưới chân
    const cv = document.createElement("canvas"); cv.width = cv.height = 128;
    const g2 = cv.getContext("2d"), gr = g2.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, "rgba(0,0,0,.45)"); gr.addColorStop(0.55, "rgba(0,0,0,.16)"); gr.addColorStop(1, "rgba(0,0,0,0)");
    g2.fillStyle = gr; g2.fillRect(0, 0, 128, 128);
    const shadow = new T.Mesh(new T.PlaneGeometry(0.9, 0.9), new T.MeshBasicMaterial({ map: new T.CanvasTexture(cv), transparent: true, depthWrite: false, toneMapped: false }));
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.001; scene.add(shadow);
    // cảnh xung quanh (05/12 tối, stage3d.backdrop) — chung lựa chọn với Studio / Súng / Mod lẻ; sàn đứng yên ở gốc, camera quay quanh
    let bd = null, lastR = 0;
    if (S3?.backdrop) {
      try { bd = S3.backdrop(T, ren, scene, { theme: S3.savedScene(), lit, coarse: coarse() }); scene.add(bd.deco); bd.place({ y: 0, r: 0.62, h: 1.0 }); }
      catch (e) { console.warn("[motion3d] cảnh", e); bd = null; }
    }
    // sàn gương (06/12, stage3d.mirror): nhân vật + xương nằm trong `body` để lật soi qua mặt sàn y = 0
    const body = new T.Group(); scene.add(body);
    const mir = bd && S3?.mirror ? S3.mirror(T, ren, scene, { bd, lit }) : null;

    const flip = new T.Group(); flip.scale.x = -1; body.add(flip);
    const B = rig.skeleton.bones;
    const bones = B.map((b) => { const o = new T.Bone(); o.name = b.n; o.position.set(...b.t); o.quaternion.set(...b.q); return o; });
    B.forEach((b, i) => (b.p >= 0 ? bones[b.p] : flip).add(bones[i]));
    const inv = B.map((b) => new T.Matrix4().fromArray(b.ib));
    const skel = new T.Skeleton(bones, inv);
    const loader = new T.TextureLoader();
    const texs = (rig.textures || []).map((u) => { const t = loader.load(u, () => (S.dirty = 1)); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t; });
    const ident = new T.Matrix4();
    const meshes = [];
    for (const p of rig.parts) {
      const geo = new T.BufferGeometry();
      const q = b64(p.pos, Int16Array), pos = new Float32Array(q.length);
      for (let i = 0; i < q.length; i++) pos[i] = q[i] / p.q;
      geo.setAttribute("position", new T.BufferAttribute(pos, 3));
      if (p.nrm) { const n8 = b64(p.nrm, Int8Array), n = new Float32Array(n8.length); for (let i = 0; i < n8.length; i++) n[i] = n8[i] / 127; geo.setAttribute("normal", new T.BufferAttribute(n, 3)); }
      const uq = b64(p.uv, Uint16Array), uv = new Float32Array(uq.length);
      for (let i = 0; i < uq.length; i++) uv[i] = uq[i] / 65535;
      geo.setAttribute("uv", new T.BufferAttribute(uv, 2));
      const bi = b64(p.bi, Uint8Array), bw = b64(p.bw, Uint8Array), sw = new Float32Array(bw.length);
      for (let i = 0; i < bw.length; i++) sw[i] = bw[i] / 255;
      geo.setAttribute("skinIndex", new T.BufferAttribute(new Uint16Array(bi), 4));
      geo.setAttribute("skinWeight", new T.BufferAttribute(sw, 4));
      // Tam giác UMA quấn ngược chiều kim đồng hồ quanh pháp tuyến lưu (đo 11 / 11 mảnh Alok); lật X đảo chiều -> đổi đỉnh 2 / 3.
      const idx = p.i32 ? b64(p.tri, Uint32Array) : b64(p.tri, Uint16Array);
      for (let i = 0; i + 2 < idx.length; i += 3) { const k = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = k; }
      geo.setIndex(new T.BufferAttribute(idx, 1));
      if (!p.nrm) {
        if (S3) geo.setAttribute("normal", new T.BufferAttribute(S3.weldNormals(pos, idx), 3)); else geo.computeVertexNormals();
      }
      const map = p.tex >= 0 ? texs[p.tex] : null;
      const mat = p.kind === "fx"
        ? new T.MeshBasicMaterial({ map, transparent: true, blending: T.AdditiveBlending, depthWrite: false, opacity: 0.7, toneMapped: false })
        : S3 ? new T.MeshStandardMaterial({ map, side: T.DoubleSide, alphaTest: p.kind === "hair" ? 0.45 : 0, color: map ? 0xffffff : 0x999999, roughness: 0.82, metalness: 0 })
        : new T.MeshLambertMaterial({ map, side: T.DoubleSide, alphaTest: p.kind === "hair" ? 0.45 : 0, color: map ? 0xffffff : 0x999999 });
      const m = new T.SkinnedMesh(geo, mat);
      m.bind(skel, ident);
      m.frustumCulled = false;
      body.add(m); meshes.push(m);
    }
    const S = { dirty: 1 };
    let lastView = null;
    const qa = new Float32Array(B.length * 4), ta = new Float32Array(B.length * 3), sa = new Float32Array(B.length * 3);
    const hipsI = B.findIndex((b) => b.n === "bone_Hips");
    const tmp = new T.Vector3();
    return {
      kind: "gl",
      pose(clip, t) {
        sampleInto(rig, clip, t, { q: qa, t: ta, s: sa });
        for (let i = 0; i < bones.length; i++) {
          bones[i].quaternion.set(qa[i * 4], qa[i * 4 + 1], qa[i * 4 + 2], qa[i * 4 + 3]);
          bones[i].position.set(ta[i * 3], ta[i * 3 + 1], ta[i * 3 + 2]);
          bones[i].scale.set(sa[i * 3], sa[i * 3 + 1], sa[i * 3 + 2]);
        }
        scene.updateMatrixWorld(true);
        if (hipsI >= 0) { bones[hipsI].getWorldPosition(tmp); shadow.position.x = tmp.x; shadow.position.z = tmp.z; bd?.focus?.(tmp.x, tmp.z); }
      },
      hips(out) { if (hipsI >= 0) bones[hipsI].getWorldPosition(tmp); else tmp.set(0, 0.5, 0); out[0] = tmp.x; out[1] = tmp.y; out[2] = tmp.z; },
      render(view) {
        lastView = view;
        const w = host.clientWidth || 320, h = host.clientHeight || 320;
        const sz = ren.getSize(new T.Vector2());
        if (sz.x !== w || sz.y !== h) { ren.setSize(w, h, false); cam.aspect = w / Math.max(1, h); cam.updateProjectionMatrix(); }
        const [x, y, z] = view.tgt, c = Math.cos(view.pitch);
        cam.position.set(x + Math.sin(view.yaw) * c * view.dist, y + Math.sin(view.pitch) * view.dist, z + Math.cos(view.yaw) * c * view.dist);
        cam.lookAt(x, y, z);
        if (bd) {
          const now = performance.now(), dt = lastR ? Math.min(0.1, (now - lastR) / 1000) : 0; lastR = now;
          bd.frame({ pitch: view.pitch, yaw: -view.yaw, aspect: w / Math.max(1, h), dt, cam });
        }
        if (mir) mir.render(cam, { target: body, fy: 0, hide: [shadow] }); else ren.render(scene, cam);
        S3?.recFrame?.(ren.domElement);
      },
      el: ren.domElement,
      canvas: ren.domElement,
      snap: S3 ? () => S3.snapshot(ren, () => { if (lastView) { scene.updateMatrixWorld(); if (mir) mir.render(cam, { target: body, fy: 0, hide: [shadow] }); else ren.render(scene, cam); } }, { bg: !bd }) : null,
      hasScene: () => !!bd,
      setScene(id) { return bd ? bd.set(id) : null; },
      dispose() {
        bd?.dispose(); bd = null;
        for (const m of meshes) { m.geometry.dispose(); m.material.dispose(); }
        texs.forEach((t) => t.dispose());
        ren.dispose(); ren.domElement.remove();
      },
    };
  }

  // ---------------------------------------------------------------- dự phòng không WebGL: khung xương 2D
  function makeFlat(host, rig) {
    const cv = document.createElement("canvas"); cv.className = "m3-flat";
    host.prepend(cv);
    const ctx = cv.getContext("2d");
    const B = rig.skeleton.bones, n = B.length;
    const qa = new Float32Array(n * 4), ta = new Float32Array(n * 3), sa = new Float32Array(n * 3);
    const W = new Float64Array(n * 12);          // ma trận thế giới 3x4 (Unity), lật X khi vẽ
    const skip = new Set(B.map((b, i) => (/Weapon|Backpack|Dummy|Finger\d2/.test(b.n) ? i : -1)).filter((i) => i >= 0));
    function world() {
      for (let i = 0; i < n; i++) {
        const x = qa[i * 4], y = qa[i * 4 + 1], z = qa[i * 4 + 2], w = qa[i * 4 + 3];
        const sx = sa[i * 3], sy = sa[i * 3 + 1], sz = sa[i * 3 + 2];
        const L = [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y - z * w) * sy, 2 * (x * z + y * w) * sz, ta[i * 3],
          2 * (x * y + z * w) * sx, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z - x * w) * sz, ta[i * 3 + 1],
          2 * (x * z - y * w) * sx, 2 * (y * z + x * w) * sy, (1 - 2 * (x * x + y * y)) * sz, ta[i * 3 + 2]];
        const p = B[i].p, o = i * 12;
        if (p < 0) { for (let k = 0; k < 12; k++) W[o + k] = L[k]; continue; }
        const P = p * 12;
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < 4; c++) {
            W[o + r * 4 + c] = W[P + r * 4] * L[c] + W[P + r * 4 + 1] * L[4 + c] + W[P + r * 4 + 2] * L[8 + c] + (c === 3 ? W[P + r * 4 + 3] : 0);
          }
        }
      }
    }
    return {
      kind: "flat", el: cv,
      pose(clip, t) { sampleInto(rig, clip, t, { q: qa, t: ta, s: sa }); world(); },
      hips(out) { const i = B.findIndex((b) => b.n === "bone_Hips"); out[0] = -W[i * 12 + 3]; out[1] = W[i * 12 + 7]; out[2] = W[i * 12 + 11]; },
      render(view) {
        const w = host.clientWidth || 320, h = host.clientHeight || 320, dpr = Math.min(window.devicePixelRatio || 1, 2);
        if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
        const cy = Math.cos(view.yaw), sy = Math.sin(view.yaw), cp = Math.cos(view.pitch), sp = Math.sin(view.pitch);
        const k = Math.min(w, h) * 0.95 / view.dist;
        const pr = (i) => {          // toạ độ three (lật X) -> màn hình, xoay theo yaw / pitch quanh tâm nhìn
          let x = -W[i * 12 + 3] - view.tgt[0], y = W[i * 12 + 7] - view.tgt[1], z = W[i * 12 + 11] - view.tgt[2];
          const x1 = x * cy - z * sy, z1 = x * sy + z * cy;
          const y1 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
          return [w / 2 + x1 * k, h / 2 - y1 * k, z2];
        };
        ctx.lineCap = "round"; ctx.strokeStyle = getComputedStyle(cv).color || "#888";
        for (let i = 1; i < n; i++) {
          const p = B[i].p;
          if (p <= 0 || skip.has(i) || skip.has(p) || B[p].n === "Bip01") continue;
          const a = pr(p), b = pr(i);
          ctx.lineWidth = /Head|Spine|Hips|Neck/.test(B[i].n) ? 7 : /Finger/.test(B[i].n) ? 2 : 5;
          ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
        }
        const hd = B.findIndex((b) => b.n === "bone_Head");
        if (hd >= 0) { const c = pr(hd); ctx.beginPath(); ctx.arc(c[0], c[1] - 0.07 * k, 0.075 * k, 0, Math.PI * 2); ctx.lineWidth = 4; ctx.stroke(); }
      },
      dispose() { cv.remove(); },
    };
  }

  // ---------------------------------------------------------------- khung xem (dùng cho hộp thoại và khung nhúng)
  function mount(host, opts = {}) {
    host.classList.add("m3-stage");
    host.innerHTML = `<div class="m3-cap" aria-live="polite"></div>
      <div class="m3-ctl" role="toolbar" aria-label="Điều khiển xem thử">
        <button type="button" data-a="play" title="Dừng" aria-label="Dừng">⏸</button>
        <button type="button" data-a="replay" title="Phát lại từ đầu, về góc nhìn ban đầu" aria-label="Phát lại">⟲</button>
        <button type="button" data-a="speed" title="Tốc độ" aria-label="Tốc độ">1×</button>
      </div><div class="m3-bar"><i></i></div>`;
    const cap = host.querySelector(".m3-cap"), bar = host.querySelector(".m3-bar i");
    const say = (t, small) => { cap.innerHTML = t ? `<b>${esc(t)}</b>${small ? `<small>${esc(small)}</small>` : ""}` : ""; };
    const view = { yaw: 0.35, pitch: 0.08, dist: 2.35, tgt: [0, 0.5, 0] };
    const st = { viewer: null, P: player(null), gender: opts.gender === "female" ? "female" : "male", raf: 0, last: 0, user: false, gone: false, token: 0 };
    let ready = null;
    async function ensure() {
      if (st.viewer) return st.viewer;
      const rig = await loadRig(st.gender);
      if (st.gone) return null;
      let v = null;
      if (webglOk() && !opts.flat) {
        try { v = await makeGl(host, rig); } catch (e) { console.warn("[motion3d] WebGL lỗi, chuyển sang khung xương:", e); v = null; }
      }
      if (!v) { v = makeFlat(host, rig); host.classList.add("m3-noGl"); }
      st.viewer = v;
      orbit(v.el);
      loop();
      // chấm chọn cảnh + toàn màn hình (05/12 tối) ở góc TRÁI (góc phải là nút phát / tốc độ); gắn một lần, đổi nhân vật vẫn dùng tiếp
      if (v.hasScene?.() && !st.ovl) {
        loadStage().then((S3) => {
          if (!S3?.overlay || st.ovl || st.gone) return;
          const tools = [];
          if (st.viewer?.snap) tools.push({ icon: "shot", title: "Chụp ảnh (PNG nét cao)", on: () => shoot() });
          if (st.viewer?.canvas && S3.canRecord?.()) tools.push({ icon: "rec", title: "Quay video (một vòng quanh nhân vật)", on: () => film() });
          st.ovl = S3.overlay(host, { left: true, scene: S3.savedScene(), onScene: (id) => { st.viewer?.setScene?.(id); st.dirty = true; }, onResize: () => { st.dirty = true; }, tools });
        });
      }
      return v;
    }
    function orbit(el) {
      const pts = new Map(); let pd = 0;
      el.addEventListener("pointerdown", (e) => { if (st.rec) return; st.user = true; el.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); });
      el.addEventListener("pointermove", (e) => {
        if (!pts.has(e.pointerId)) return;
        const [x0, y0] = pts.get(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
        if (pts.size === 1) { view.yaw -= (e.clientX - x0) * 0.01; view.pitch = Math.max(-0.3, Math.min(1.3, view.pitch + (e.clientY - y0) * 0.008)); }
        else if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pd) view.dist = Math.max(0.8, Math.min(8, view.dist * pd / d)); pd = d; }
      });
      const up = (e) => { pts.delete(e.pointerId); pd = 0; };
      el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
      el.addEventListener("wheel", (e) => { e.preventDefault(); view.dist = Math.max(0.8, Math.min(8, view.dist * Math.exp(e.deltaY * 0.001))); }, { passive: false });
    }
    // chụp ảnh / quay video (06/12): hộp xem lại có Lưu / Chia sẻ; quay = máy quay đi đúng một vòng quanh nhân vật trong 8 giây
    let busy = false;
    const fname = () => `ogbhagwan_hoatanh_${Date.now().toString(36)}`;
    async function shoot() {
      if (busy || !st.viewer?.snap) return;
      busy = true;
      try { const S3 = await loadStage(); const b = await st.viewer.snap(); S3?.showResult(b, fname() + ".png", { kind: "image" }); }
      catch (e) { console.warn("[motion3d] chụp ảnh", e); }
      finally { busy = false; }
    }
    async function film() {
      if (busy || !st.viewer?.canvas) return;
      busy = true;
      try {
        const S3 = await loadStage();
        const r = await S3.record(st.viewer.canvas, { ovl: st.ovl, seconds: 8, name: fname(),
          onStart: (T) => { st.rec = { t0: performance.now(), T, y0: view.yaw }; st.user = true; st.dirty = true; },
          onStop: () => { st.rec = null; st.dirty = true; } });
        if (r && host.isConnected) S3.showResult(r.blob, r.name, { kind: "video" }); else if (!r) MSFF.toast?.("Chưa quay được video trên máy này. Bạn thử lại, hoặc dùng nút Chụp ảnh.", "warn", 5000);
      } catch (e) { console.warn("[motion3d] quay video", e); st.rec = null; MSFF.toast?.("Chưa quay được video trên máy này. Bạn thử lại, hoặc dùng nút Chụp ảnh.", "warn", 5000); }
      finally { busy = false; }
    }
    const hp = [0, 0.55, 0];
    function loop() {
      const f = (ms) => {
        if (st.gone) return;
        st.raf = requestAnimationFrame(f);
        if (document.hidden || !host.isConnected) return;
        const dt = st.last ? Math.min(0.1, (ms - st.last) / 1000) : 0; st.last = ms;
        const v = st.viewer; if (!v) return;
        if (st.rec) { const k = Math.min(1, (performance.now() - st.rec.t0) / (st.rec.T * 1000)); view.yaw = st.rec.y0 + k * Math.PI * 2; st.dirty = true; }
        // đang dừng + không xoay / đổi cỡ: khỏi vẽ lại (đỡ pin điện thoại)
        const vk = `${view.yaw.toFixed(4)},${view.pitch.toFixed(4)},${view.dist.toFixed(4)},${host.clientWidth}x${host.clientHeight},${st.P.cur ? st.P.cur.name : ""}`;
        if (st.P.paused && vk === st.vk && !st.dirty) return;
        st.vk = vk; st.dirty = false;
        st.P.step(dt);
        v.pose(st.P.cur, st.P.time());
        v.hips(hp);
        const k = Math.min(1, dt * 4);        // camera theo hông, mượt
        view.tgt[0] += (hp[0] - view.tgt[0]) * k; view.tgt[2] += (hp[2] - view.tgt[2]) * k;
        view.tgt[1] += (Math.max(0.35, hp[1]) - 0.08 - view.tgt[1]) * k;     // hạ tâm nhìn: lộ một khoảng sàn gương dưới chân (06/12)
        v.render(view);
        bar.style.width = (st.P.progress() * 100).toFixed(1) + "%";
      };
      st.raf = requestAnimationFrame(f);
    }
    host.querySelector('[data-a="play"]').onclick = (e) => {
      st.P.paused = !st.P.paused;
      e.currentTarget.textContent = st.P.paused ? "▶" : "⏸";
      e.currentTarget.title = st.P.paused ? "Phát tiếp" : "Dừng";
    };
    host.querySelector('[data-a="replay"]').onclick = () => { st.P.restart(); st.dirty = true;Object.assign(view, { yaw: 0.35, pitch: 0.08, dist: 2.35 }); };
    host.querySelector('[data-a="speed"]').onclick = (e) => {
      const S = [1, 0.5, 0.25, 2]; st.P.speed = S[(S.indexOf(st.P.speed) + 1) % S.length];
      e.currentTarget.textContent = st.P.speed + "×";
    };
    // set(loader, title, gender): loader trả clip payload (hoặc null = đứng yên tư thế mẫu)
    async function set(loader, title = "", gender) {
      const tok = ++st.token;
      if (gender && gender !== st.gender) {
        st.gender = gender === "female" ? "female" : "male";
        if (st.viewer) { st.viewer.dispose(); st.viewer = null; cancelAnimationFrame(st.raf); }
      }
      say(title || "Đang tải…", st.viewer ? "Đang tải hoạt ảnh…" : "Đang tải nhân vật mẫu và hoạt ảnh…");
      host.classList.add("m3-busy");
      try {
        ready = ensure();
        const [, raw] = await Promise.all([ready, loader ? loader() : null]);
        if (tok !== st.token || st.gone) return;
        let clip = null;
        try { clip = prepClip(raw); } catch { clip = null; }
        st.P = player(clip); st.dirty = true;
        say(title, st.viewer?.kind === "flat" ? "Máy không bật được 3D: đang xem dạng khung xương" : clip ? "" : "Chưa xem được hoạt ảnh của món này");
      } catch (e) {
        if (tok !== st.token) return;
        st.P = player(null); st.dirty = true;
        say(title || "Không xem được", (e && e.message) || "Chưa xem được hoạt ảnh của món này, thử lại sau");
      } finally {
        if (tok === st.token) host.classList.remove("m3-busy");
      }
    }
    if (opts.clip !== undefined) set(opts.clip, opts.title || "", opts.gender);
    return {
      set,
      dispose() { st.gone = true; cancelAnimationFrame(st.raf); st.ovl?.dispose(); st.ovl = null; st.viewer?.dispose(); st.viewer = null; },
    };
  }

  function open({ title = "", sub = "", gender = "male", clip, genders } = {}) {
    if (!MSFF.modal) return null;
    const gs = genders && genders.length > 1 ? genders : null;
    const m = MSFF.modal(`<div class="modal-head"><h3>${esc(title || "Xem thử")}</h3><button class="modal-close" data-close aria-label="Đóng">×</button></div>
      ${sub ? `<p class="muted small m3-sub">${esc(sub)}</p>` : ""}
      ${gs ? `<div class="m3-gender" role="group" aria-label="Nhân vật">${gs.map((g) => `<button type="button" data-g="${g}" class="${g === gender ? "active" : ""}">${g === "female" ? "Nữ (Kapella)" : "Nam (Alok)"}</button>`).join("")}</div>` : ""}
      <div class="m3-host"></div>
      <p class="muted small m3-note">Kéo để xoay, lăn chuột / chụm hai ngón để phóng to. Nhân vật mẫu chỉ để xem động tác.</p>`,
      { wide: true, onClose: () => v.dispose() });
    const v = mount(m.el.querySelector(".m3-host"), { gender, clip: () => clip(gender), title });
    m.el.querySelectorAll(".m3-gender button").forEach((b) => b.onclick = () => {
      m.el.querySelectorAll(".m3-gender button").forEach((x) => x.classList.toggle("active", x === b));
      v.set(() => clip(b.dataset.g), title, b.dataset.g);
    });
    return m;
  }

  MSFF.motion3d = { open, mount, prepClip, webglOk, player, preload, fetchClip };
})();
