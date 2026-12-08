/* stage3d.mjs — phần dựng cảnh dùng chung cho mọi khung Xem 3D (Studio cả bộ, Súng / Mod lẻ, Hoạt ảnh, hộp Thiết kế).
   05/12/2026. Học cách làm từ trình xem fishmodz (user gửi src để tham khảo; không chép mã, chỉ lấy ý):
   - three.js r155+ tính đèn theo vật lý: Lambert = màu / pi -> cường độ đèn phải gấp ~pi lần thang cũ, không thì đồ tối đục.
   - đèn trời (hemisphere) + đèn chính có bóng + đèn viền sau + đèn bù trước; tone mapping Neutral nén chỗ quá sáng không đổi màu.
   - pháp tuyến: lưới game tách đỉnh ở đường nối UV -> computeVertexNormals cho vệt sáng / tối dọc mép mảnh. `weldNormals` gộp
     các đỉnh trùng vị trí có hướng mặt gần nhau (< 60 độ), cạnh gắt hơn giữ nguyên (đồ cứng, giáp).
   Không đụng tới hiệu ứng (shader gốc của game, RawShaderMaterial không qua tone mapping).

   BẢN 3 (06/12/2026, user gửi ảnh Studio: "xóa cái đĩa tròn tròn này đi không cần thiết đâu, thấy không có đĩa tôi thấy đẹp hơn và nâng
   cấp mô hình xem này lên một tầm cao mới đẹp hơn vip hơn nhiều thứ hay ho hơn"; skinff.top / fishmodz.top bắt đăng nhập mới xem 3D
   nên học lại từ bản src đã lưu `D:\_ffz\ext\` — fishmodz có "nền 3D", mình làm bằng shader để mở tức thì trên điện thoại):
   - BỎ mọi đĩa / vòng sáng / bục / lưới tròn dưới chân. Sàn giờ là MẶT GƯƠNG LIỀN NỀN: sàn tô đúng màu của nền ở từng điểm ảnh (cùng hàm
     `sky()` với nền) nên không có mép, chỉ thấy bóng phản chiếu của món mờ dần ra xa (`mirror`: vẽ bản soi ngược của món dưới sàn rồi
     phủ sàn lên, chung đèn / tone mapping / shader hiệu ứng của game -> hiệu ứng cũng soi xuống sàn).
   - 9 cảnh: Tối, Sáng, Sân khấu, Neon, Hoàng hôn + Giáng sinh (tuyết rơi, cực quang, đèn nhoè), Vũ trụ (tinh vân), Anh đào (cánh hoa
     rơi), Hoả ngục (tàn lửa bay); chân trời khớp góc nhìn thật (tan(pitch) / tan(fov/2)), nền lệch nhẹ theo góc xoay (thị sai).
   - Quay video 360 độ (`record`, MediaRecorder, mp4 khi máy hỗ trợ, không thì webm) + hộp xem lại có Lưu / Chia sẻ (`showResult`).
   - Bộ chọn cảnh gọn (một nút, bấm mở bảng), gợi ý thao tác lần đầu. */

/** Đèn kiểu chụp ảnh sản phẩm. `size` = cỡ vật (chiều cao / bán kính trong không gian xem) để đặt đèn + khung bóng.
 *  Trả { key, hemi, rim, fill, setShadow(on), shadowOn(), place(size) }. */
export function studioLights(THREE, renderer, scene, { shadow = false, size = 1, coarse = false } = {}) {
  const hemi = new THREE.HemisphereLight(0xffffff, 0x8c8478, 2.0);
  const key = new THREE.DirectionalLight(0xffffff, 2.8);
  const fill = new THREE.DirectionalLight(0xfff4e8, 0.6);
  const rim = new THREE.DirectionalLight(0xdfe8ff, 2.0);
  scene.add(hemi, key, fill, rim, key.target, fill.target, rim.target);
  let on = false;
  function place(s) {
    s = s > 0 ? s : 1;
    key.position.set(-1.3, 2.2, 2.4).multiplyScalar(s);
    fill.position.set(0.9, 0.5, 3).multiplyScalar(s);
    rim.position.set(1.8, 1.6, -2.4).multiplyScalar(s);
    const c = key.shadow.camera, b = 1.15 * s;
    c.left = -b; c.right = b; c.top = b; c.bottom = -b; c.near = 0.2 * s; c.far = 7 * s; c.updateProjectionMatrix();
    key.shadow.bias = -0.0004; key.shadow.normalBias = 0.012 * s;
  }
  function setShadow(v) {
    v = !!v && !!shadow;
    if (v === on) return;
    on = v;
    renderer.shadowMap.enabled = true;
    key.castShadow = v;                      // đổi số đèn có bóng -> three tự dịch lại shader
  }
  if (shadow) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    key.shadow.mapSize.set(coarse ? 512 : 1024, coarse ? 512 : 1024);
    key.shadow.radius = 3;
  }
  place(size);
  setShadow(shadow);
  return { key, hemi, rim, fill, place, setShadow, shadowOn: () => on };
}

/** Mặt sàn hứng bóng thật (trong suốt, chỉ hiện chỗ có bóng). */
export function shadowCatcher(THREE, opacity = 0.3) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShadowMaterial({ opacity, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.receiveShadow = true; m.renderOrder = -1;
  m.material.toneMapped = false;
  return m;
}

/** Pháp tuyến mượt qua đường nối UV. pos: Float32Array xyz, tri: chỉ số tam giác. cosMin = cos góc tối đa để gộp (0.5 = 60 độ).
 *  Trả Float32Array cùng cỡ pos. */
export function weldNormals(pos, tri, cosMin = 0.5) {
  const n = pos.length / 3, raw = new Float32Array(n * 3);
  for (let t = 0; t + 2 < tri.length; t += 3) {
    const a = tri[t] * 3, b = tri[t + 1] * 3, c = tri[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;     // độ dài = 2 x diện tích -> trọng số theo diện tích
    for (const k of [a, b, c]) { raw[k] += x; raw[k + 1] += y; raw[k + 2] += z; }
  }
  const unit = new Float32Array(n * 3);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n * 3; i += 3) {
    const l = Math.hypot(raw[i], raw[i + 1], raw[i + 2]);
    if (l > 0) { unit[i] = raw[i] / l; unit[i + 1] = raw[i + 1] / l; unit[i + 2] = raw[i + 2] / l; } else unit[i + 2] = 1;
    for (let k = 0; k < 3; k++) { const v = pos[i + k]; if (v < lo) lo = v; if (v > hi) hi = v; }
  }
  const eps = Math.max(1e-7, (hi - lo) * 2e-5), groups = new Map();
  for (let i = 0; i < n; i++) {
    const k = Math.round(pos[i * 3] / eps) + "," + Math.round(pos[i * 3 + 1] / eps) + "," + Math.round(pos[i * 3 + 2] / eps);
    const g = groups.get(k);
    if (g === undefined) groups.set(k, i); else if (typeof g === "number") groups.set(k, [g, i]); else g.push(i);
  }
  const out = new Float32Array(unit);
  for (const g of groups.values()) {
    if (typeof g === "number") continue;
    for (const i of g) {
      let x = 0, y = 0, z = 0;
      for (const j of g) {
        if (unit[i * 3] * unit[j * 3] + unit[i * 3 + 1] * unit[j * 3 + 1] + unit[i * 3 + 2] * unit[j * 3 + 2] < cosMin) continue;
        x += raw[j * 3]; y += raw[j * 3 + 1]; z += raw[j * 3 + 2];
      }
      const l = Math.hypot(x, y, z);
      if (l > 0) { out[i * 3] = x / l; out[i * 3 + 1] = y / l; out[i * 3 + 2] = z / l; }
    }
  }
  return out;
}

/** Chụp khung đang xem thành PNG (nét gấp `scale` lần, nền tối + chữ OGBHAGWAN nhỏ ở góc). render() = hàm vẽ lại một khung.
 *  Trả Promise<Blob>. */
export async function snapshot(renderer, render, { scale = 2, bg = true, mark = "OGBHAGWAN" } = {}) {
  const cv = renderer.domElement, pr = renderer.getPixelRatio(), w = cv.clientWidth, h = cv.clientHeight;
  const want = Math.min(3, Math.max(pr, (window.devicePixelRatio || 1) * scale), 4096 / Math.max(w, h));
  renderer.setPixelRatio(want); renderer.setSize(w, h, false);
  let url;
  try { render(); url = cv.toDataURL("image/png"); } finally { renderer.setPixelRatio(pr); renderer.setSize(w, h, false); render(); }
  const im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
  const c = document.createElement("canvas"); c.width = im.width; c.height = im.height;
  const g = c.getContext("2d");
  if (bg) {
    const gr = g.createRadialGradient(c.width / 2, c.height * 0.45, 0, c.width / 2, c.height * 0.45, Math.max(c.width, c.height) * 0.75);
    gr.addColorStop(0, "#2a2d34"); gr.addColorStop(1, "#0d0e11");
    g.fillStyle = gr; g.fillRect(0, 0, c.width, c.height);
  }
  g.drawImage(im, 0, 0);
  if (mark) {
    const fs = Math.max(11, Math.round(c.height * 0.022));
    g.font = `600 ${fs}px system-ui, sans-serif`; g.textAlign = "right"; g.textBaseline = "bottom";
    g.fillStyle = "rgba(255,255,255,0.45)"; g.fillText(mark, c.width - fs * 0.8, c.height - fs * 0.6);
  }
  return new Promise((ok) => c.toBlob((b) => ok(b), "image/png"));
}

/** Tải blob về máy. */
export function saveBlob(blob, name) {
  if (!blob) return;
  const a = document.createElement("a"), u = URL.createObjectURL(blob);
  a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 4000);
}

/* ======================================================================================================================
   CẢNH XUNG QUANH. Mọi thứ tự vẽ bằng shader (không ảnh ngoài, không tải thêm byte nào): nền phủ màn hình (chân trời theo góc nhìn,
   quầng sáng sau lưng, sao, tinh vân, cực quang, đèn nhoè, mặt trời), sàn gương liền nền, cột đèn rọi, sương sát đất, hạt bay (bụi /
   tuyết / cánh hoa / tàn lửa / đom đóm) và ánh sáng môi trường (IBL: PMREM của một phòng chụp dựng bằng code) tông theo cảnh. Đèn chính
   giữ màu trắng để màu món không đổi; cảnh chỉ đổi màu đèn viền sau lưng + nền đất của đèn trời. Hiệu ứng (shader game) vẽ như cũ.
   Cảnh chọn lưu ở localStorage `msff_3d_canh`, dùng chung Studio / Súng / Mod lẻ / Hoạt ảnh. */

export const SCENES = [
  { id: "toi", name: "Tối", sw: "radial-gradient(circle at 50% 35%,#4a505c,#14161b 75%)" },
  { id: "sang", name: "Sáng", sw: "radial-gradient(circle at 50% 35%,#ffffff,#c6cad2 80%)" },
  { id: "sankhau", name: "Sân khấu", sw: "radial-gradient(circle at 50% 25%,#a88bff,#1c1238 70%)" },
  { id: "neon", name: "Neon", sw: "linear-gradient(#0a0c2a 42%,#ff4fb8 52%,#24104a 60%,#05050f)" },
  { id: "hoanghon", name: "Hoàng hôn", sw: "linear-gradient(#3a2d6e,#ff9a55 62%,#3a1f18 70%)" },
  { id: "giangsinh", name: "Giáng sinh", sw: "radial-gradient(circle at 30% 70%,#ffd27a 0 7%,transparent 9%),linear-gradient(#0b1733,#2a5a7a 60%,#0e1726)" },
  { id: "vutru", name: "Vũ trụ", sw: "radial-gradient(circle at 35% 40%,#ff58b0,transparent 45%),radial-gradient(circle at 70% 55%,#6b3cff,transparent 50%),#07051a" },
  { id: "anhdao", name: "Anh đào", sw: "radial-gradient(circle at 35% 35%,#ff9fc0 0 10%,transparent 12%),linear-gradient(#ffd6e4,#fff0f4 60%,#ecc9d6)" },
  { id: "hoanguc", name: "Hoả ngục", sw: "radial-gradient(circle at 50% 65%,#ff7a1a,#5a1206 55%,#120303)" },
];
/* Thông số cảnh (màu viết theo sRGB):
   refl = độ soi của sàn gương (0 = sàn mờ), rk = tầm soi (bán kính món), spot / spotA = cột đèn rọi, fog / fogA = sương sát đất,
   pt = hạt bay { m: 0 bụi, 1 tuyết, 2 cánh hoa, 3 tàn lửa, 4 đom đóm / sao trôi; c, c2 màu; n mật độ; add = trộn cộng }, sun 1 mặt trời
   mềm / 2 mặt trời sọc, neb tinh vân, aur cực quang, bok đèn nhoè, grid lưới neon, spark tuyết lấp lánh, pool quầng đèn sân khấu.
   Mức môi trường envI đo 05/12 (quả cầu xám 150): Sáng 0,5 làm đồ sáng thêm ~20 / 255 -> giữ màu món lệch ≤ ~6 so với không cảnh. */
const THEMES = {
  toi: { top: 0x2b3039, mid: 0x1b1e24, bot: 0x0b0c0f, glow: 0x4a5566, glowA: 0.95, refl: 0.34, rk: 2.4,
    spot: 0xffffff, spotA: 0.45, pt: { m: 0, c: 0xd8dde6, n: 0.25, add: 1 },
    env: [0x8e949e, 0x23262c], envI: 0.5, rim: 0xdfe8ff, ground: 0x8c8478, shadow: 0.34, dark: true },
  sang: { top: 0xf6f7f9, mid: 0xe8eaee, bot: 0xc8ccd3, glow: 0xffffff, glowA: 0.5, refl: 0.2, rk: 2.2,
    env: [0xffffff, 0xc4c8cf], envI: 0.12, rim: 0xffffff, ground: 0x9a968e, shadow: 0.4, dark: false },
  sankhau: { top: 0x110b24, mid: 0x1e1342, bot: 0x07050e, glow: 0x7a58e8, glowA: 1.0, refl: 0.42, rk: 2.6,
    spot: 0xc9b6ff, spotA: 1, pool: 0x9a74ff, poolA: 0.07, fog: 0x7a5ae0, fogA: 0.16, stars: 0.5, bok: 0.32, bokA: 0x9a74ff, bokB: 0x3fd2ff,
    pt: { m: 0, c: 0xe2d6ff, n: 1, add: 1 }, env: [0x8d7ccc, 0x17112a], envI: 0.5, rim: 0xc2a8ff, ground: 0x6f6088, shadow: 0.42, dark: true },
  neon: { top: 0x04051a, mid: 0x1a0836, bot: 0x05040e, glow: 0xff3fb4, glowA: 1.0, refl: 0.5, rk: 2.8, grid: 1, c1: 0x35f0ff, c2: 0xff4fbf,
    sun: 2, stars: 0.8, env: [0x6a52b0, 0x120c26], envI: 0.5, rim: 0x8ef4ff, ground: 0x6a5a8a, shadow: 0.36, dark: true },
  hoanghon: { top: 0x2c2563, mid: 0xff9452, bot: 0x2a1812, glow: 0xffc480, glowA: 0.9, refl: 0.3, rk: 2.4, sun: 1, bok: 0.22,
    bokA: 0xffc27a, bokB: 0xff7a4a, pt: { m: 0, c: 0xffe2b8, n: 0.8, add: 1 },
    env: [0xffc08a, 0x3d2a35], envI: 0.25, rim: 0xffb26e, ground: 0x8a6a5a, shadow: 0.38, dark: true },
  giangsinh: { top: 0x081430, mid: 0x1f4466, bot: 0x0b1320, glow: 0x86b8ff, glowA: 0.75, refl: 0.2, rk: 2.2, stars: 0.75,
    aur: 0.85, aurC: 0x3dffb0, bok: 0.5, bokA: 0xffc46b, bokB: 0xff5a5a, spark: 0.9, fog: 0x9fc4ff, fogA: 0.12,
    pt: { m: 1, c: 0xffffff, c2: 0xdfeaff, n: 1.4, add: 0 },
    env: [0xbcd4ff, 0x1a2638], envI: 0.45, rim: 0xbcd8ff, ground: 0x7d8aa0, shadow: 0.36, dark: true },
  vutru: { top: 0x05030f, mid: 0x140b2e, bot: 0x040309, glow: 0x6a5cff, glowA: 0.65, refl: 0.46, rk: 2.6, neb: 1, nebA: 0x6b3cff,
    nebB: 0xff4fa8, stars: 1.0, pt: { m: 4, c: 0xbfd8ff, c2: 0xffc6f0, n: 0.9, add: 1 },
    env: [0x7d6cc8, 0x100a22], envI: 0.45, rim: 0xa7b8ff, ground: 0x6a6090, shadow: 0.38, dark: true },
  anhdao: { top: 0xffd3e2, mid: 0xfff0f4, bot: 0xe9c9d5, glow: 0xffffff, glowA: 0.6, refl: 0.16, rk: 2.2, bok: 0.42, bokA: 0xffa9c6,
    bokB: 0xffffff, pt: { m: 2, c: 0xff8fb6, c2: 0xffd3e1, n: 1.1, add: 0 },
    env: [0xfff0f5, 0xd9b8c4], envI: 0.15, rim: 0xffe0ea, ground: 0xa58c94, shadow: 0.38, dark: false },
  hoanguc: { top: 0x140404, mid: 0x3c0e06, bot: 0x0b0302, glow: 0xff5a1a, glowA: 1.0, refl: 0.3, rk: 2.4, bok: 0.26, bokA: 0xff8a2a,
    bokB: 0xff3d00, fog: 0xff6a2a, fogA: 0.1, pt: { m: 3, c: 0xffc04a, c2: 0xff3d00, n: 1.2, add: 1 },
    env: [0xff9a5a, 0x2a0e08], envI: 0.4, rim: 0xff8a4a, ground: 0x7a4a3a, shadow: 0.4, dark: true },
};
export const sceneId = (x) => (THEMES[x] ? x : "toi");
export function savedScene() { try { return sceneId(localStorage.getItem("msff_3d_canh")); } catch { return "toi"; } }
export function saveScene(id) { try { localStorage.setItem("msff_3d_canh", sceneId(id)); } catch { /* bỏ qua */ } }

const srgb3 = (THREE, h) => new THREE.Vector3(((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255);
const FR = 30;                     // sàn rộng ±30 bán kính món: mép sàn ở sát chân trời, không bao giờ thấy

const NOISE = `
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vn(p); p = p * 2.03 + vec2(17.0, 9.2); a *= 0.5; } return s; }`;
/* Màu nền tại điểm ảnh p (0..1 của khung). Nền và sàn gọi CHUNG hàm này với cùng tham số -> sàn tô đúng màu nền, không có mép. */
const SKY = `
uniform vec3 top, mid, bot, glow, nebA, nebB, aurC, bokA, bokB;
uniform float glowA, hz, asp, t, par, sun, stars, neb, aur, bok;
${NOISE}
vec3 sky(vec2 p){
  float y = p.y, H = clamp(hz, -0.35, 1.35);
  vec3 c = y > H ? mix(mid, top, smoothstep(H, H + 0.75, y)) : mix(bot, mid, pow(smoothstep(H - 0.85, H, y), 1.6));
  vec2 q = vec2((p.x - 0.5) * asp, y), w = vec2(q.x + par, y);
  vec2 g0 = q - vec2(0.0, 0.56);
  c += glow * exp(-dot(g0, g0) * 4.5) * glowA * 0.32;
  c += glow * exp(-pow((y - H) * 16.0, 2.0)) * glowA * 0.12;
  float up = smoothstep(H, H + 0.14, y);
  if (neb > 0.0) {
    float n = fbm(w * 2.2 + vec2(t * 0.01, 0.0)), m = fbm(w * 4.6 + vec2(3.1, -t * 0.008));
    vec3 nc = mix(nebA, nebB, smoothstep(0.3, 0.75, m));
    c += nc * smoothstep(0.38, 0.86, n) * neb * (0.3 + 0.7 * up) * 0.9;
    c *= 1.0 - 0.4 * neb * up * smoothstep(0.52, 0.78, fbm(w * 3.3 + 7.7));
  }
  if (stars > 0.0) {
    vec2 sg = w * 70.0, id = floor(sg); float r = h21(id);
    if (r > 0.972) {
      float d = length(fract(sg) - 0.5), tw = 0.55 + 0.45 * sin(t * 1.7 + r * 80.0);
      c += vec3(1.0) * (1.0 - smoothstep(0.0, 0.16, d)) * stars * tw * up * (r - 0.972) * 36.0;
    }
    vec2 sg2 = w * 150.0 + 11.0, id2 = floor(sg2); float r2 = h21(id2);
    if (r2 > 0.986) c += vec3(0.85, 0.9, 1.0) * (1.0 - smoothstep(0.0, 0.22, length(fract(sg2) - 0.5))) * stars * up * 0.45;
  }
  if (aur > 0.0) {
    float x = w.x * 1.5;
    float k = y - (H + 0.3 + 0.07 * sin(x * 1.7 + t * 0.15) + 0.035 * sin(x * 4.3 - t * 0.22));
    float prof = k >= 0.0 ? exp(-k * 6.0) : exp(-k * k * 600.0);
    // tia dọc mảnh (rèm cực quang) trong một dải rộng lượn chậm
    float ray = pow(0.5 + 0.5 * sin(x * 58.0 + fbm(vec2(x * 3.5, t * 0.09)) * 10.0), 2.0);
    float env = smoothstep(0.25, 0.75, fbm(vec2(x * 1.1 + t * 0.02, 3.7)));
    c += aurC * prof * (0.25 + 0.75 * ray) * env * aur * 0.75 * smoothstep(H + 0.04, H + 0.2, y);
  }
  if (bok > 0.0) {
    for (int L = 0; L < 2; L++) {
      float sc = L == 0 ? 5.0 : 8.5, pf = L == 0 ? 0.6 : 1.0;
      vec2 b = vec2(q.x + par * pf, y - H + 0.05) * sc, id = floor(b);
      float r = h21(id + float(L) * 9.1);
      if (r > 0.64) {
        vec2 cc = id + 0.5 + (vec2(h21(id + 1.3), h21(id + 2.9)) - 0.5) * 0.5;
        float rad = 0.12 + 0.16 * h21(id + 5.1), d = length(b - cc);
        float a = (1.0 - smoothstep(rad * 0.72, rad, d)) * (0.6 + 0.4 * sin(t * 0.7 + r * 50.0));
        // đèn nhoè ở dải trời sát chân trời (phía xa sau lưng), không tràn xuống mặt sàn
        a *= smoothstep(H - 0.05, H + 0.03, y) * (1.0 - smoothstep(H + 0.22, H + 0.5, y));
        c += mix(bokA, bokB, h21(id + 7.7)) * a * bok * (L == 0 ? 0.5 : 0.32);
      }
    }
  }
  if (sun > 0.5) {
    // mặt trời mềm lệch phải (ở giữa thì người đứng che mất); mặt trời sọc neon ở giữa sau lưng như tranh synthwave
    vec2 s = vec2(w.x - (sun < 1.5 ? 0.24 * asp : 0.0), y - (H + 0.1)); float d = length(s), on = step(H, y);
    if (sun < 1.5) {
      c += vec3(1.0, 0.87, 0.64) * ((1.0 - smoothstep(0.078, 0.085, d)) * 0.55 * on + exp(-d * d * 18.0) * 0.32);
    } else {
      float R = 0.15, body = (1.0 - smoothstep(R - 0.006, R, d)) * on, k = clamp(-s.y / R, 0.0, 1.0);
      float cut = s.y < 0.0 ? step(fract(-s.y * 26.0 + t * 0.12), 0.12 + 0.55 * k) : 0.0;
      vec3 sc = mix(vec3(1.0, 0.22, 0.62), vec3(1.0, 0.86, 0.32), smoothstep(-R, R, s.y));
      c = mix(c, sc, body * (1.0 - cut) * 0.92);
      c += sc * exp(-d * d * 10.0) * 0.22;
    }
  }
  vec2 v = p - 0.5; v.x *= asp * 0.75; c *= 1.0 - dot(v, v) * 0.6;
  c += (h21(gl_FragCoord.xy + fract(t)) - 0.5) / 255.0;
  return c;
}`;
const BG_V = `void main(){ gl_Position = vec4(position.xy, 1.0, 1.0); }`;
const BG_F = `uniform vec2 res; ${SKY}
void main(){ gl_FragColor = vec4(sky(gl_FragCoord.xy / res), 1.0); }`;
const FLOOR_V = `varying vec2 vUv; varying vec3 vVP; varying vec3 vN;
void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vVP = mv.xyz; vN = normalize(normalMatrix * vec3(0.0, 0.0, 1.0));
  gl_Position = projectionMatrix * mv; }`;
/* Sàn: màu = màu nền ở đúng điểm ảnh đó (không mép, không đĩa). Độ trong (1 - a) = chỗ lộ bản soi bên dưới: mạnh ở chân, mờ dần theo
   khoảng cách (rk), mạnh hơn khi nhìn xiên (Fresnel). Thêm lưới neon / tuyết lấp lánh / quầng đèn sân khấu tuỳ cảnh. */
const FLOOR_F = `uniform vec2 res; ${SKY}
uniform float R, refl, rk, grid, spark, poolA, hc, fh; uniform vec3 c1, c2, poolC; uniform vec2 ctr, cg;
varying vec2 vUv; varying vec3 vVP; varying vec3 vN;
void main(){
  vec3 c = sky(gl_FragCoord.xy / res);
  vec2 p = (vUv * 2.0 - 1.0) * R;
  vec2 mm = p - ctr, cv = cg - ctr;
  float d = length(mm), D = max(length(cv), 1e-3);
  float ct = clamp(abs(dot(normalize(-vVP), normalize(vN))), 0.0, 1.0), fr = 0.55 + 0.45 * pow(1.0 - ct, 3.0);
  // điểm sàn này soi phần nào của món: tia từ máy quay qua điểm này xuống bản soi chạm trục món ở độ sâu yh (tam giác đồng dạng)
  // -> mờ theo độ cao trên người (chân rõ, lên đầu mờ dần) như sàn bóng thật, không thành vệt tròn
  float s = dot(mm, cv) / D, yh = s > 0.0 ? hc * s / max(D - s, 0.05) : 0.0, q = length(mm - cv / D * s);
  float a = 1.0 - refl * fr * exp(-yh * yh / (fh * fh)) * exp(-q * q / (rk * rk));
  if (poolA > 0.0) c += poolC * exp(-d * d * 0.55) * poolA;
  if (grid > 0.0) {
    vec2 g = p * 1.4, fw = fwidth(g); vec2 l = abs(fract(g - 0.5) - 0.5) / max(fw, vec2(1e-4));
    float line = 1.0 - min(min(l.x, l.y), 1.0), fade = 1.0 - smoothstep(3.0, 16.0, d);
    c += mix(c1, c2, smoothstep(0.0, 9.0, d)) * line * grid * fade * 0.85;
  }
  if (spark > 0.0) {
    vec2 s = p * 24.0, id = floor(s); float r = h21(id + 0.5);
    if (r > 0.93) {
      float tw = pow(0.5 + 0.5 * sin(t * 2.6 + r * 90.0), 6.0);
      c += vec3(1.0) * (1.0 - smoothstep(0.0, 0.35, length(fract(s) - 0.5))) * tw * spark * (1.0 - smoothstep(1.5, 12.0, d));
    }
  }
  gl_FragColor = vec4(c, a);
}`;
const UV_V = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// cột đèn rọi: mờ ở cả hai đầu (đáy không thành vòng tròn trên sàn)
const CONE_F = `
uniform vec3 col; uniform float t, ca;
varying vec2 vUv;
void main(){
  float a = pow(1.0 - vUv.y, 1.4) * 0.16 * ca * (0.9 + 0.1 * sin(t * 1.3 + vUv.x * 40.0));
  a *= smoothstep(0.0, 0.32, vUv.y) * (1.0 - smoothstep(0.75, 1.0, vUv.y));
  gl_FragColor = vec4(col * a, a);
}`;
// sương sát đất: nhiễu trôi chậm, rộng gấp 6 bán kính món, mép tan trong nhiễu
const FOG_F = `uniform vec3 col; uniform float t, fa; varying vec2 vUv; ${NOISE}
void main(){
  vec2 p = vUv * 2.0 - 1.0; float r = length(p);
  float n = fbm(p * 3.0 + vec2(t * 0.03, -t * 0.02)), m = fbm(p * 6.5 - vec2(t * 0.05, t * 0.03) + 4.0);
  float a = smoothstep(0.38, 0.85, n * 0.7 + m * 0.42) * (1.0 - smoothstep(0.25, 1.0, r)) * fa;
  gl_FragColor = vec4(col * a, a);
}`;
// hạt bay. mode: 0 bụi, 1 tuyết, 2 cánh hoa, 3 tàn lửa, 4 đom đóm / sao trôi. Toạ độ gốc: x, z trong đĩa đơn vị, y trong [0, 1]
const PT_V = `
attribute float seed; uniform float t, scr, sz, mode, mx; varying float vA, vR, vS;
void main(){
  vec3 p = position; float s = seed;
  if (mode < 0.5) { p.y = fract(p.y + t * (0.012 + 0.02 * s)); p.x += sin(t * 0.4 + s * 30.0) * 0.04; p.z += cos(t * 0.33 + s * 21.0) * 0.04; }
  else if (mode < 1.5) { p.y = fract(p.y - t * (0.045 + 0.05 * s)); p.x += sin(t * 0.9 + s * 40.0) * 0.05; p.z += cos(t * 0.7 + s * 17.0) * 0.05; }
  else if (mode < 2.5) { p.y = fract(p.y - t * (0.03 + 0.03 * s)); p.x += sin(t * 0.6 + s * 25.0) * 0.1 + sin(t * 0.21 + s * 3.0) * 0.06; p.z += cos(t * 0.5 + s * 13.0) * 0.09; }
  else if (mode < 3.5) { p.y = fract(p.y + t * (0.07 + 0.09 * s)); p.x += sin(t * 2.0 + s * 60.0) * 0.035 * p.y; p.z += cos(t * 1.7 + s * 33.0) * 0.035 * p.y; }
  else { p.x += sin(t * 0.3 + s * 11.0) * 0.12; p.y = clamp(p.y + sin(t * 0.25 + s * 7.0) * 0.08, 0.0, 1.0); p.z += cos(t * 0.27 + s * 5.0) * 0.12; }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(sz * (0.55 + s) * scr / max(0.001, -mv.z), 1.0, mx);
  vA = smoothstep(0.0, 0.12, p.y) * (1.0 - smoothstep(0.82, 1.0, p.y));
  if (mode < 0.5) vA *= 0.45 + 0.55 * (0.5 + 0.5 * sin(t * 2.0 + s * 50.0));
  else if (mode > 2.5 && mode < 3.5) vA *= (1.0 - p.y * 0.85) * (0.6 + 0.4 * sin(t * 9.0 + s * 70.0));
  else if (mode > 3.5) vA *= 0.15 + 0.85 * pow(0.5 + 0.5 * sin(t * 1.6 + s * 40.0), 3.0);
  vR = t * (0.8 + s) + s * 6.28; vS = s;
}`;
const PT_F = `
uniform vec3 col, col2; uniform float mode; varying float vA, vR, vS;
void main(){
  vec2 q = gl_PointCoord - 0.5; float a;
  if (mode > 1.5 && mode < 2.5) {
    float c = cos(vR), s = sin(vR); q = vec2(c * q.x - s * q.y, s * q.x + c * q.y); q.x *= 1.9;
    a = (1.0 - smoothstep(0.3, 0.5, length(q))) * (0.75 + 0.25 * sin(vR * 2.0));
  } else if (mode > 0.5 && mode < 1.5) a = 1.0 - smoothstep(0.15, 0.5, length(q));
  else a = 1.0 - smoothstep(0.0, 0.5, length(q));
  a *= vA;
  gl_FragColor = vec4(mix(col, col2, vS) * a, a);
}`;

/**
 * Cảnh xung quanh. `scene` = scene của khung xem; `lit` = kết quả studioLights (để đổi tông đèn viền). Trả:
 *  - deco: nhóm sàn / đèn rọi / sương / hạt — đặt vào cùng nhóm xoay với món (Studio: pivot), gọi place() để đặt ở chân;
 *  - bg: lưới nền phủ khung (mirror() ẩn ở lượt sau);
 *  - set(id) -> { id, dark, shadow, name }; place({ y, r, h }); frame({ pitch, yaw, aspect, dt, cam }); refl(); dispose().
 * `env: false` tắt ánh sáng môi trường (IBL). `coarse` = điện thoại (ít hạt hơn).
 */
export function backdrop(THREE, renderer, scene, { theme = "toi", lit = null, env = true, coarse = false } = {}) {
  const V = (h) => ({ value: srgb3(THREE, h) });
  const res = new THREE.Vector2(1, 1);
  // tham số nền dùng CHUNG cho nền + sàn (cùng một đối tượng uniform -> luôn khớp nhau)
  const sk = { top: V(0), mid: V(0), bot: V(0), glow: V(0), nebA: V(0), nebB: V(0), aurC: V(0), bokA: V(0), bokB: V(0),
    glowA: { value: 0 }, hz: { value: 0.42 }, asp: { value: 1 }, t: { value: 0 }, par: { value: 0 }, sun: { value: 0 }, stars: { value: 0 },
    neb: { value: 0 }, aur: { value: 0 }, bok: { value: 0 }, res: { value: res } };
  const syncRes = (r) => { r.getDrawingBufferSize(res); };
  const quad = new THREE.PlaneGeometry(2, 2);
  const bg = new THREE.Mesh(quad, new THREE.ShaderMaterial({ uniforms: sk, vertexShader: BG_V, fragmentShader: BG_F, depthTest: false, depthWrite: false, toneMapped: false }));
  bg.frustumCulled = false; bg.renderOrder = -100; bg.name = "x3d-bg";
  bg.onBeforeRender = syncRes;
  scene.add(bg);

  const deco = new THREE.Group(); deco.name = "x3d-deco";
  const flU = { ...sk, R: { value: FR }, refl: { value: 0 }, rk: { value: 2.4 }, grid: { value: 0 }, spark: { value: 0 },
    poolA: { value: 0 }, c1: V(0xffffff), c2: V(0xffffff), poolC: V(0xffffff), ctr: { value: new THREE.Vector2() },
    cg: { value: new THREE.Vector2(0, 8) }, hc: { value: 1 }, fh: { value: 1 } };
  const tmpV = new THREE.Vector3();
  const floor = new THREE.Mesh(quad, new THREE.ShaderMaterial({ uniforms: flU, vertexShader: FLOOR_V, fragmentShader: FLOOR_F, transparent: true,
    depthWrite: false, toneMapped: false }));
  floor.rotation.x = -Math.PI / 2; floor.renderOrder = -4; floor.name = "x3d-floor";
  floor.onBeforeRender = syncRes;
  const coU = { col: V(0xffffff), t: { value: 0 }, ca: { value: 1 } };
  const coneGeo = new THREE.CylinderGeometry(0.16, 0.95, 1, 48, 1, true);
  coneGeo.translate(0, 0.5, 0);
  const cone = new THREE.Mesh(coneGeo, new THREE.ShaderMaterial({ uniforms: coU, vertexShader: UV_V, fragmentShader: CONE_F, transparent: true,
    depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }));
  cone.renderOrder = 50;
  const foU = { col: V(0xffffff), t: { value: 0 }, fa: { value: 0 } };
  const fog = new THREE.Mesh(quad, new THREE.ShaderMaterial({ uniforms: foU, vertexShader: UV_V, fragmentShader: FOG_F, transparent: true,
    depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  fog.rotation.x = -Math.PI / 2; fog.renderOrder = 49;
  const N = coarse ? 140 : 240, dp = new Float32Array(N * 3), ds = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const a = Math.random() * Math.PI * 2, r = 0.2 + Math.sqrt(Math.random()) * 0.95;
    dp[i * 3] = Math.cos(a) * r; dp[i * 3 + 1] = Math.random(); dp[i * 3 + 2] = Math.sin(a) * r; ds[i] = Math.random();
  }
  const dGeo = new THREE.BufferGeometry();
  dGeo.setAttribute("position", new THREE.BufferAttribute(dp, 3)); dGeo.setAttribute("seed", new THREE.BufferAttribute(ds, 1));
  const ptU = { col: V(0xffffff), col2: V(0xffffff), t: { value: 0 }, scr: { value: 400 }, sz: { value: 0.012 }, mode: { value: 0 }, mx: { value: 24 } };
  const pts = new THREE.Points(dGeo, new THREE.ShaderMaterial({ uniforms: ptU, vertexShader: PT_V, fragmentShader: PT_F, transparent: true,
    depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  pts.frustumCulled = false; pts.renderOrder = 51;
  deco.add(floor, cone, fog, pts);

  const envs = new Map();
  let pm = null, cur = null, R0 = 1, H0 = 1;
  function envOf(id, th) {
    if (!env) return null;
    if (envs.has(id)) return envs.get(id);
    let rt = null;
    try {
      pm ||= new THREE.PMREMGenerator(renderer);
      const es = new THREE.Scene(), trash = [];
      const lin = (h) => new THREE.Color().setHex(h);           // setHex: sRGB -> tuyến tính (đúng không gian của PMREM)
      const sg = new THREE.SphereGeometry(10, 32, 16), sm = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false,
        uniforms: { a: { value: lin(th.env[0]) }, b: { value: lin(th.env[1]) } },
        vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: "uniform vec3 a, b; varying vec3 vP; void main(){ gl_FragColor = vec4(mix(b, a, smoothstep(-0.5, 0.7, vP.y)), 1.0); }" });
      es.add(new THREE.Mesh(sg, sm)); trash.push(sg, sm);
      // hộp sáng chính (cùng phía đèn chính) + dải viền phía sau theo tông cảnh -> vật cứng / kim loại có vệt phản chiếu mềm
      const pg = new THREE.PlaneGeometry(5, 3.5);
      const k = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 3.2, 3.2), side: THREE.DoubleSide }));
      k.position.set(-4.2, 5, 6); k.lookAt(0, 0, 0);
      const rc = lin(th.rim).multiplyScalar(2.2);
      const r = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ color: rc, side: THREE.DoubleSide }));
      r.position.set(5.5, 3, -5.5); r.lookAt(0, 0, 0); r.scale.set(0.6, 1.4, 1);
      es.add(k, r); trash.push(pg, k.material, r.material);
      rt = pm.fromScene(es, 0.035);
      trash.forEach((x) => x.dispose());
    } catch (e) { console.warn("stage3d: ánh sáng môi trường", e); rt = null; }
    envs.set(id, rt);
    return rt;
  }
  const hemi0 = lit ? lit.hemi.intensity : 0;
  function placePts() {
    const m = ptU.mode.value, wide = m === 1 || m === 2, k = wide ? 3.4 : m === 4 ? 2.2 : 1.6;
    pts.scale.set(R0 * k, H0 * (wide ? 1.6 : 1.3), R0 * k);
    pts.position.y = wide ? -H0 * 0.05 : 0;
    ptU.sz.value = H0 * (m === 1 ? 0.02 : m === 2 ? 0.032 : m === 3 ? 0.011 : m === 4 ? 0.016 : 0.012);
  }
  function set(id) {
    id = sceneId(id);
    const th = THEMES[id];
    cur = { id, th };
    for (const k of ["top", "mid", "bot", "glow"]) sk[k].value.copy(srgb3(THREE, th[k]));
    sk.glowA.value = th.glowA; sk.sun.value = th.sun || 0; sk.stars.value = th.stars || 0;
    sk.neb.value = th.neb || 0; if (th.neb) { sk.nebA.value.copy(srgb3(THREE, th.nebA)); sk.nebB.value.copy(srgb3(THREE, th.nebB)); }
    sk.aur.value = th.aur || 0; if (th.aur) sk.aurC.value.copy(srgb3(THREE, th.aurC));
    sk.bok.value = th.bok || 0; if (th.bok) { sk.bokA.value.copy(srgb3(THREE, th.bokA)); sk.bokB.value.copy(srgb3(THREE, th.bokB)); }
    flU.refl.value = th.refl || 0; flU.rk.value = th.rk || 2.4;
    flU.grid.value = th.grid || 0; if (th.grid) { flU.c1.value.copy(srgb3(THREE, th.c1)); flU.c2.value.copy(srgb3(THREE, th.c2)); }
    flU.spark.value = th.spark || 0;
    flU.poolA.value = th.poolA || 0; if (th.pool) flU.poolC.value.copy(srgb3(THREE, th.pool));
    cone.visible = !!th.spot; if (th.spot) { coU.col.value.copy(srgb3(THREE, th.spot)); coU.ca.value = th.spotA ?? 1; }
    fog.visible = !!th.fogA; if (th.fogA) { foU.col.value.copy(srgb3(THREE, th.fog)); foU.fa.value = th.fogA; }
    const P = th.pt;
    pts.visible = !!P;
    if (P) {
      ptU.mode.value = P.m; ptU.col.value.copy(srgb3(THREE, P.c)); ptU.col2.value.copy(srgb3(THREE, P.c2 ?? P.c));
      dGeo.setDrawRange(0, Math.max(8, Math.min(N, Math.round(N * (P.n ?? 1) / 1.4))));
      const mat = pts.material;
      // tuyết / cánh hoa trên nền sáng: trộn thường (màu đã nhân alpha); bụi / lửa / đom đóm: trộn cộng
      mat.blending = P.add ? THREE.AdditiveBlending : THREE.NormalBlending; mat.premultipliedAlpha = !P.add; mat.needsUpdate = true;
      placePts();
    }
    if (lit) {
      lit.rim.color.setHex(th.rim);
      lit.hemi.groundColor.setHex(th.ground);
    }
    const rt = envOf(id, th);
    scene.environment = rt ? rt.texture : null;
    // có ánh sáng môi trường thì bớt đèn trời cho tổng độ sáng như cũ (đo quả cầu xám 150: phía đèn ~160, khuất ~130)
    const ei = rt ? th.envI ?? 0.5 : 0;
    if ("environmentIntensity" in scene) scene.environmentIntensity = rt ? ei : 1;
    if (lit) lit.hemi.intensity = hemi0 * (1 - 0.56 * ei);
    return { id, dark: th.dark, shadow: th.shadow, name: SCENES.find((s) => s.id === id)?.name || id };
  }
  /** Đặt sàn ở chân: y = mặt đất, r = bán kính món, h = chiều cao món (đèn rọi + hạt). Toạ độ của nhóm chứa `deco`. */
  function place({ y = 0, r = 1, h = 1 } = {}) {
    deco.position.set(0, y, 0);
    R0 = r > 0 ? r : 1; H0 = h > 0 ? h : 1;
    floor.scale.set(R0 * FR, R0 * FR, 1);
    cone.scale.set(R0 * 0.95, H0 * 1.75, R0 * 0.95);
    fog.scale.set(R0 * 6, R0 * 6, 1); fog.position.y = H0 * 0.012;
    placePts();
  }
  /** Tâm vùng soi trên sàn (toạ độ của nhóm chứa `deco`): món đi lại trên sàn đứng yên (Hoạt ảnh) -> bản soi theo chân. */
  function focus(x = 0, z = 0) { flU.ctr.value.set((x - deco.position.x) / R0, -(z - deco.position.z) / R0); }
  /** Mỗi khung: pitch (rad, > 0 = nhìn từ trên xuống), yaw (rad, góc xoay món -> nền lệch nhẹ), cam để tính chân trời đúng góc nhìn. */
  let yl = null;
  function frame({ pitch = 0, yaw = 0, aspect = 1, dt = 0, cam = null } = {}) {
    const half = cam ? Math.tan((cam.fov * Math.PI / 180) / 2) : 0.27;
    // chân trời thật của mặt sàn: điểm xa vô cùng trên sàn ở tan(pitch) / tan(fov / 2) phía trên tâm khung
    sk.hz.value = Math.max(-0.3, Math.min(1.3, 0.5 + 0.5 * Math.tan(Math.max(-1.4, Math.min(1.4, pitch))) / half));
    sk.asp.value = aspect;
    // thị sai: nền trễ theo góc xoay rồi trôi về giữa (không cộng dồn: xoay mãi không làm số lớn dần, không giật khi qua một vòng)
    if (yl === null || !Number.isFinite(yl)) yl = yaw;
    yl += (yaw - yl) * Math.min(1, (dt || 0) * 2.2);
    sk.par.value = Math.max(-0.2, Math.min(0.2, -(yaw - yl) * 0.3));
    const t = sk.t.value + (dt || 0);
    sk.t.value = coU.t.value = foU.t.value = ptU.t.value = t;
    if (cam) {
      ptU.scr.value = renderer.domElement.height * 0.5 / half;
      // vị trí máy quay trên mặt sàn (đơn vị bán kính món) -> sàn tính được mỗi điểm đang soi phần nào của món
      cam.updateMatrixWorld(); deco.updateWorldMatrix(true, false);
      deco.worldToLocal(tmpV.setFromMatrixPosition(cam.matrixWorld));
      flU.cg.value.set(tmpV.x / R0, -tmpV.z / R0); flU.hc.value = Math.max(0.02, tmpV.y / R0); flU.fh.value = 0.62 * H0 / R0;
    }
    ptU.mx.value = Math.max(16, renderer.getPixelRatio() * 22);
  }
  /** Cảnh có thứ chuyển động liên tục (sao, hạt, sương, cực quang…): khung xem nên vẽ liên tục khi đang mở. */
  const lively = () => !!(cur && (cur.th.pt || cur.th.stars || cur.th.fogA || cur.th.aur || cur.th.neb || cur.th.spark || cur.th.sun === 2 || cur.th.bok));
  function visible(v) { bg.visible = deco.visible = !!v; }
  function dispose() {
    scene.remove(bg); deco.parent?.remove(deco);
    quad.dispose(); bg.material.dispose(); floor.material.dispose(); fog.material.dispose();
    coneGeo.dispose(); cone.material.dispose(); dGeo.dispose(); pts.material.dispose();
    for (const rt of envs.values()) rt?.dispose();
    envs.clear(); pm?.dispose(); pm = null;
    if (scene.environment) scene.environment = null;
  }
  const info = set(theme);
  return { deco, bg, floor, set, place, focus, frame, lively, visible, dispose, refl: () => (cur && bg.visible ? cur.th.refl || 0 : 0),
    get info() { return cur ? { id: cur.id, dark: cur.th.dark, shadow: cur.th.shadow } : info; } };
}

/**
 * Sàn gương (06/12/2026). Vẽ HAI lượt trong cùng khung:
 *  A) nền + bản soi ngược của món qua mặt sàn (lật `target` quanh mặt sàn trong toạ độ của cha nó, lật đèn theo, cắt phần nhô lên
 *     khỏi sàn) — cùng vật liệu / tone mapping / shader hiệu ứng của game nên màu bản soi đúng như món;
 *  B) xoá độ sâu, vẽ sàn (màu nền, trong dần về phía chân) + món thật + cảnh.
 * Không dùng ảnh trung gian (render target) -> không lệch màu, không tốn bộ nhớ. Máy chậm: setOn(false) (khung xem tự tắt trước bóng).
 * render(cam, { target, fy, hide }) : target = nhóm chứa món (cha của nó là nhóm có mặt sàn ở y = fy), hide = vật chỉ vẽ ở lượt B
 * (bóng tròn, mặt hứng bóng…). Trả true nếu đã vẽ có bản soi.
 */
export function mirror(THREE, renderer, scene, { bd = null, lit = null } = {}) {
  let on = true, used = false;
  const clip = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e9);
  const P0 = new THREE.Vector3(), Nn = new THREE.Vector3(), C = new THREE.Vector3(), tv = new THREE.Vector3();
  const LS = lit ? [lit.key, lit.fill, lit.rim].filter(Boolean) : [];
  const keep = LS.map(() => [new THREE.Vector3(), new THREE.Vector3()]), hemiP = new THREE.Vector3();
  const refl = (v) => { const k = tv.copy(v).sub(P0).dot(Nn); v.addScaledVector(Nn, -2 * k); };
  const skels = new Set();
  const syncSkel = (t) => { t.updateMatrixWorld(true); skels.forEach((s) => s.update()); };
  function plain(cam) { renderer.render(scene, cam); return false; }
  function render(cam, { target = null, fy = 0, hide = [] } = {}) {
    const k = on && bd && target && target.parent ? bd.refl() : 0;
    if (!(k > 0.01)) return plain(cam);
    const host = target.parent;
    host.updateWorldMatrix(true, false);
    P0.set(0, fy, 0).applyMatrix4(host.matrixWorld);
    Nn.set(0, 1, 0).transformDirection(host.matrixWorld);
    cam.updateMatrixWorld(); C.setFromMatrixPosition(cam.matrixWorld);
    if (C.sub(P0).dot(Nn) <= 1e-5) return plain(cam);               // camera dưới mặt sàn: không có bản soi
    if (!used) { used = true; renderer.clippingPlanes = [clip]; }   // số mặt cắt cố định 1 -> shader không dịch lại giữa hai lượt
    // ---- lượt A
    const py = target.position.y, sy = target.scale.y, shown = [], rs = [];
    target.position.y = 2 * fy - py; target.scale.y = -sy;
    for (const o of [bd.deco, ...hide]) if (o && o.visible) { o.visible = false; shown.push(o); }
    // bản soi không nhận bóng (bản đồ bóng là của món thật; `receiveShadow` là uniform nên bật / tắt không dịch lại shader)
    target.traverse((o) => { if (o.receiveShadow) { o.receiveShadow = false; rs.push(o); } if (o.isSkinnedMesh && o.skeleton) skels.add(o.skeleton); });
    // three chỉ tính lại ma trận xương MỘT lần mỗi số khung của nó (info.render.frame tăng giữa lúc vẽ) -> hai lần render() liền nhau thì
    // lượt sau có thể dùng xương của lượt trước (06/12: bản soi dùng xương thẳng đứng -> bị mặt cắt xoá sạch). Tự tính lại trước mỗi lượt.
    syncSkel(target);
    LS.forEach((L, i) => { keep[i][0].copy(L.position); keep[i][1].copy(L.target.position); refl(L.position); refl(L.target.position); });
    if (lit?.hemi) { hemiP.copy(lit.hemi.position); const d = lit.hemi.position.dot(Nn); lit.hemi.position.addScaledVector(Nn, -2 * d); }
    clip.normal.copy(Nn).negate(); clip.constant = Nn.dot(P0);
    const au = renderer.shadowMap.autoUpdate, ac = renderer.autoClear;
    renderer.shadowMap.autoUpdate = false; renderer.autoClear = true;
    try { renderer.render(scene, cam); }
    finally {
      target.position.y = py; target.scale.y = sy;
      LS.forEach((L, i) => { L.position.copy(keep[i][0]); L.target.position.copy(keep[i][1]); });
      if (lit?.hemi) lit.hemi.position.copy(hemiP);
      shown.forEach((o) => { o.visible = true; });
      rs.forEach((o) => { o.receiveShadow = true; });
      renderer.shadowMap.autoUpdate = au;
      syncSkel(target);
      skels.clear();
    }
    // ---- lượt B
    clip.constant = 1e9;
    const bv = bd.bg.visible;
    bd.bg.visible = false; renderer.autoClear = false;
    try { renderer.clearDepth(); renderer.render(scene, cam); }
    finally { bd.bg.visible = bv; renderer.autoClear = ac; }
    return true;
  }
  function setOn(v) {
    on = !!v;
    if (!on && used) { renderer.clippingPlanes = []; used = false; }
  }
  return { render, setOn, get on() { return on; } };
}

/* ======================================================================================================================
   QUAY VIDEO 360° + HỘP XEM LẠI (06/12/2026). Khung xem gọi recFrame(canvas) ngay sau mỗi lần vẽ; record() chép khung vào canvas 2D
   (thêm chữ OGBHAGWAN) và ghi bằng MediaRecorder. mp4 (H.264) khi máy hỗ trợ (Safari, Chrome mới) -> đăng TikTok / lưu thư viện
   ảnh được ngay; không thì webm. Đang quay: khung vào chế độ phủ màn hình (dọc trên điện thoại) + nút Dừng. */
const MIMES = ["video/mp4;codecs=avc1.42E01E", "video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
function pickMime() {
  if (typeof MediaRecorder !== "function") return "";
  for (const m of MIMES) { try { if (MediaRecorder.isTypeSupported(m)) return m; } catch { /* bỏ qua */ } }
  return "";
}
export function canRecord() {
  try { return typeof HTMLCanvasElement.prototype.captureStream === "function" && !!pickMime(); } catch { return false; }
}
const RECS = new WeakMap();
/** Gọi ngay sau renderer.render(...) của mỗi khung (cùng lượt JS, khi khung vẽ còn nguyên). */
export function recFrame(canvas) { const r = RECS.get(canvas); if (r) { try { r.frame(); } catch { /* bỏ qua */ } } }
export const recording = (canvas) => RECS.has(canvas);
/**
 * Quay khung `canvas` trong `seconds` giây. ovl = overlay(...) (vào toàn màn hình + nút Dừng); onStart(T) để khung xem tự xoay đúng
 * một vòng; onStop() trả khung về như cũ. Trả Promise<{ blob, name } | null>.
 */
export async function record(canvas, { ovl = null, seconds = 8, name = "ogbhagwan_3d", onStart, onStop, maxSide = 1920 } = {}) {
  if (RECS.has(canvas) || !canRecord()) return null;
  const mime = pickMime();
  const entered = !!ovl && !ovl.full;
  if (entered) ovl.enter();
  // chờ khung đổi cỡ xong (trang bị ẩn thì requestAnimationFrame không chạy -> có hạn chờ)
  await Promise.race([new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))), new Promise((ok) => setTimeout(ok, 500))]);
  await new Promise((ok) => setTimeout(ok, 280));
  const W0 = canvas.width || 2, H0 = canvas.height || 2, k = Math.min(1, maxSide / Math.max(W0, H0));
  const w = Math.max(2, Math.round(W0 * k / 2) * 2), h = Math.max(2, Math.round(H0 * k / 2) * 2);
  const c2 = document.createElement("canvas"); c2.width = w; c2.height = h;
  const g = c2.getContext("2d"), fs = Math.max(12, Math.round(Math.min(w, h) * 0.04));
  g.fillStyle = "#000"; g.fillRect(0, 0, w, h);
  let stream, rec;
  try {
    stream = c2.captureStream(30);
    rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: Math.round(Math.min(14e6, Math.max(3e6, w * h * 30 * 0.12))) });
  } catch (e) {
    console.warn("stage3d: quay video", e);
    try { stream?.getTracks().forEach((t) => t.stop()); } catch { /* bỏ qua */ }
    if (entered) ovl.exit();
    return null;
  }
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  RECS.set(canvas, {
    frame() {
      g.drawImage(canvas, 0, 0, w, h);
      g.font = `700 ${fs}px system-ui, sans-serif`; g.textAlign = "right"; g.textBaseline = "bottom";
      g.fillStyle = "rgba(0,0,0,0.28)"; g.fillText("OGBHAGWAN", w - fs * 0.75 + 1, h - fs * 0.7 + 1);
      g.fillStyle = "rgba(255,255,255,0.72)"; g.fillText("OGBHAGWAN", w - fs * 0.75, h - fs * 0.7);
    },
  });
  let stopNow = null;
  const done = new Promise((ok) => { stopNow = ok; });
  const t0 = performance.now();
  const tick = setInterval(() => {
    const left = seconds - (performance.now() - t0) / 1000;
    ovl?.recState(true, left);
    if (left <= 0) stopNow();
  }, 200);
  ovl?.recState(true, seconds, () => stopNow());
  try { onStart?.(seconds); } catch (e) { console.warn("stage3d: quay video", e); }
  rec.start(400);
  await done;
  clearInterval(tick);
  const blob = await new Promise((ok) => {
    rec.onstop = () => ok(new Blob(chunks, { type: (rec.mimeType || mime || "video/webm").split(";")[0] }));
    try { rec.stop(); } catch { ok(null); }
  });
  RECS.delete(canvas);
  try { stream.getTracks().forEach((t) => t.stop()); } catch { /* bỏ qua */ }
  ovl?.recState(false);
  try { onStop?.(); } catch { /* bỏ qua */ }
  if (entered) ovl.exit();
  if (!blob || !blob.size) return null;
  return { blob, name: `${name}.${/mp4/.test(blob.type) ? "mp4" : "webm"}` };
}

/** Hộp xem lại ảnh / video vừa tạo: Lưu về máy, Chia sẻ (điện thoại: gửi thẳng sang TikTok / Zalo…), Đóng. */
export function showResult(blob, name, { kind = "image" } = {}) {
  if (!blob) return;
  ensureCss();
  const url = URL.createObjectURL(blob);
  const file = (() => { try { return new File([blob], name, { type: blob.type }); } catch { return null; } })();
  const canShare = !!(file && navigator.canShare && (() => { try { return navigator.canShare({ files: [file] }); } catch { return false; } })());
  const box = document.createElement("div");
  box.className = "x3d-res"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-label", kind === "video" ? "Video vừa quay" : "Ảnh vừa chụp");
  box.innerHTML = `<div class="x3d-res-card">
      <div class="x3d-res-media"></div>
      <div class="x3d-res-acts">
        <button type="button" class="x3d-btn x3d-pri" data-a="save">Lưu về máy</button>
        ${canShare ? `<button type="button" class="x3d-btn" data-a="share">Chia sẻ</button>` : ""}
        <button type="button" class="x3d-btn" data-a="close">Đóng</button>
      </div>
      <p class="x3d-res-tip">${kind === "video" ? (/mp4/.test(blob.type) ? "Video MP4, đăng TikTok / Reels được ngay." : "Video WebM. Máy này chưa xuất được MP4; đăng TikTok trên máy tính vẫn được.") : "Ảnh PNG nét cao, có chữ OGBHAGWAN nhỏ ở góc."}</p>
    </div>`;
  const media = box.querySelector(".x3d-res-media");
  if (kind === "video") {
    const v = document.createElement("video");
    v.src = url; v.autoplay = true; v.loop = true; v.muted = true; v.playsInline = true; v.controls = true;
    v.setAttribute("playsinline", ""); media.appendChild(v);
  } else {
    const im = document.createElement("img"); im.src = url; im.alt = "Ảnh khung xem 3D"; media.appendChild(im);
  }
  const close = () => { box.remove(); document.removeEventListener("keydown", onKey, true); setTimeout(() => URL.revokeObjectURL(url), 1000); };
  const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); close(); } };
  document.addEventListener("keydown", onKey, true);
  box.addEventListener("click", async (e) => {
    const a = e.target.closest?.("[data-a]")?.dataset.a;
    if (e.target === box || a === "close") return close();
    if (a === "save") saveBlob(blob, name);
    else if (a === "share") { try { await navigator.share({ files: [file], title: "OGBHAGWAN" }); } catch { /* người dùng huỷ */ } }
  });
  document.body.appendChild(box);
  box.querySelector("[data-a=save]")?.focus();
}

/* ---- Nút chọn cảnh + toàn màn hình + gợi ý thao tác + đang quay (đặt nổi trong khung xem). CSS chèn một lần (CSP cho phép style nội tuyến). */
const X3D_CSS = `
.x3d-ov{position:absolute;top:8px;right:8px;display:flex;gap:6px;align-items:flex-start;z-index:3;pointer-events:auto}
.x3d-ov.x3d-l{left:8px;right:auto}
.x3d-pick{position:relative}
.x3d-cur,.x3d-fs{width:32px;height:32px;padding:0;border:0;border-radius:50%;cursor:pointer;flex:none;display:grid;place-items:center;
  background:rgba(10,12,16,.45);color:#fff;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);box-shadow:0 2px 10px rgba(0,0,0,.25)}
.x3d-cur{padding:4px}
.x3d-cur i{display:block;width:22px;height:22px;border-radius:50%;border:2px solid rgba(255,255,255,.85);box-sizing:border-box}
.x3d-fs svg{width:16px;height:16px}
.x3d-menu{position:absolute;top:38px;right:0;display:grid;grid-template-columns:repeat(3,64px);gap:6px;padding:8px;border-radius:14px;
  background:rgba(14,16,22,.82);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);box-shadow:0 10px 30px rgba(0,0,0,.4);z-index:4}
.x3d-l .x3d-menu{left:0;right:auto}
.x3d-menu[hidden]{display:none}
.x3d-opt{display:flex;flex-direction:column;align-items:center;gap:4px;padding:6px 2px;border:0;border-radius:10px;background:transparent;color:#e8eaf0;
  font:600 10.5px/1.15 system-ui,sans-serif;cursor:pointer;text-align:center}
.x3d-opt i{display:block;width:34px;height:34px;border-radius:50%;border:2px solid rgba(255,255,255,.28);box-sizing:border-box}
.x3d-opt:hover{background:rgba(255,255,255,.08)}
.x3d-opt[aria-pressed="true"] i{border-color:#fff;box-shadow:0 0 0 2px rgba(255,255,255,.35)}
.x3d-cur:focus-visible,.x3d-fs:focus-visible,.x3d-opt:focus-visible,.x3d-btn:focus-visible{outline:2px solid #fff;outline-offset:2px}
.x3d-full{position:fixed!important;inset:0!important;z-index:2147483000!important;width:100vw!important;height:100vh!important;height:100dvh!important;
  max-height:none!important;aspect-ratio:auto!important;border-radius:0!important;margin:0!important}
.x3d-full .x3d-ov{top:max(10px,env(safe-area-inset-top));right:max(10px,env(safe-area-inset-right))}
.x3d-full .x3d-ov.x3d-l{left:max(10px,env(safe-area-inset-left));right:auto}
.x3d-full .x3d-cur,.x3d-full .x3d-fs{width:38px;height:38px}
body.x3d-lock{overflow:hidden}
.x3d-hint{position:absolute;left:50%;bottom:12px;transform:translateX(-50%);z-index:2;padding:6px 12px;border-radius:999px;pointer-events:none;
  background:rgba(10,12,16,.5);color:#fff;font:600 11.5px/1.3 system-ui,sans-serif;white-space:nowrap;backdrop-filter:blur(6px);
  -webkit-backdrop-filter:blur(6px);opacity:0;transition:opacity .5s;max-width:calc(100% - 24px);overflow:hidden;text-overflow:ellipsis}
.x3d-hint.on{opacity:1}
.x3d-hint b{display:inline-block;margin-right:6px;animation:x3dsw 1.6s ease-in-out infinite}
@keyframes x3dsw{0%,100%{transform:translateX(-3px)}50%{transform:translateX(3px)}}
.x3d-recp{position:absolute;top:10px;left:50%;transform:translateX(-50%);z-index:4;display:flex;align-items:center;gap:8px;padding:5px 6px 5px 12px;
  border-radius:999px;background:rgba(10,12,16,.6);color:#fff;font:700 12px/1 system-ui,sans-serif;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}
.x3d-full .x3d-recp{top:max(12px,env(safe-area-inset-top))}
.x3d-recp[hidden]{display:none}
.x3d-recp i{width:9px;height:9px;border-radius:50%;background:#ff3b4f;animation:x3drec 1s steps(2,start) infinite}
@keyframes x3drec{to{visibility:hidden}}
.x3d-recp button{border:0;border-radius:999px;padding:6px 10px;background:#ff3b4f;color:#fff;font:700 11.5px/1 system-ui,sans-serif;cursor:pointer}
.x3d-res{position:fixed;inset:0;z-index:2147483600;display:grid;place-items:center;padding:16px;background:rgba(6,7,10,.72);
  backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
.x3d-res-card{display:flex;flex-direction:column;gap:12px;max-width:min(460px,100%);max-height:100%;padding:14px;border-radius:18px;background:#15171c;
  color:#e9ebf0;box-shadow:0 20px 60px rgba(0,0,0,.5)}
.x3d-res-media{display:grid;place-items:center;min-height:0;overflow:hidden;border-radius:12px;background:#0b0c0f}
.x3d-res-media img,.x3d-res-media video{display:block;max-width:100%;max-height:min(62vh,640px);object-fit:contain}
.x3d-res-acts{display:flex;gap:8px;flex-wrap:wrap}
.x3d-btn{flex:1 1 auto;padding:10px 12px;border:0;border-radius:999px;background:rgba(255,255,255,.1);color:#fff;font:700 13px/1 system-ui,sans-serif;cursor:pointer}
.x3d-btn.x3d-pri{background:#fff;color:#111}
.x3d-res-tip{margin:0;color:#9aa0ab;font:500 12px/1.4 system-ui,sans-serif}
@media (max-width:420px){.x3d-menu{grid-template-columns:repeat(3,58px)}.x3d-opt i{width:30px;height:30px}}`;
function ensureCss() {
  if (document.getElementById("x3d-css3")) return;
  document.getElementById("x3d-css")?.remove();
  const s = document.createElement("style"); s.id = "x3d-css3"; s.textContent = X3D_CSS; document.head.appendChild(s);
}
const ICON_FULL = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>`;
const ICON_EXIT = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>`;
const ICONS = {
  shot: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.4"/></svg>`,
  rec: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4.3" fill="#ff3b4f"/></svg>`,
};
const HINT_KEY = "msff_3d_hint";

/**
 * Gắn thanh nổi vào `stage` (phần tử position:relative chứa canvas): nút chọn cảnh (bấm mở bảng 9 cảnh) + nút toàn màn hình, gợi ý thao
 * tác lần đầu (`hint`), dải "đang quay". onScene(id) khi đổi cảnh; onResize() khi vào / ra toàn màn hình; left = đặt ở góc trái.
 * Trả { setScene(id), enter(), exit(), recState(on, giây còn, onStop), full, dispose() }.
 */
export function overlay(stage, { scene = "toi", onScene, onResize, left = false, hint = "", tools = [] } = {}) {
  ensureCss();
  const ov = document.createElement("div"); ov.className = "x3d-ov" + (left ? " x3d-l" : "");
  ov.innerHTML = `${tools.map((t, i) => `<button type="button" class="x3d-fs x3d-tool" data-t="${i}" title="${t.title}" aria-label="${t.title}">${ICONS[t.icon] || ""}</button>`).join("")}
    <div class="x3d-pick">
      <button type="button" class="x3d-cur" aria-haspopup="true" aria-expanded="false"><i></i></button>
      <div class="x3d-menu" role="group" aria-label="Cảnh nền" hidden>${SCENES.map((s) =>
    `<button type="button" class="x3d-opt" data-s="${s.id}" aria-pressed="false"><i style="background:${s.sw}"></i>${s.name}</button>`).join("")}</div>
    </div>
    <button type="button" class="x3d-fs" title="Toàn màn hình" aria-label="Toàn màn hình">${ICON_FULL}</button>`;
  stage.appendChild(ov);
  const cur = ov.querySelector(".x3d-cur"), menu = ov.querySelector(".x3d-menu"), opts = [...ov.querySelectorAll(".x3d-opt")], fs = ov.querySelector(".x3d-fs:not(.x3d-tool)");
  ov.querySelectorAll(".x3d-tool").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); try { tools[Number(b.dataset.t)]?.on?.(); } catch (x) { console.warn("stage3d", x); } }));
  const recp = document.createElement("div"); recp.className = "x3d-recp"; recp.hidden = true;
  recp.innerHTML = `<i></i><span>Đang quay</span><button type="button">Dừng</button>`;
  stage.appendChild(recp);
  let recStop = null;
  recp.querySelector("button").addEventListener("click", (e) => { e.stopPropagation(); recStop?.(); });
  const mark = (id) => {
    id = sceneId(id);
    const s = SCENES.find((x) => x.id === id);
    opts.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.s === id)));
    cur.querySelector("i").style.background = s.sw;
    cur.title = `Cảnh nền: ${s.name}`; cur.setAttribute("aria-label", cur.title);
  };
  mark(scene);
  const openMenu = (v) => { menu.hidden = !v; cur.setAttribute("aria-expanded", String(v)); };
  cur.addEventListener("click", (e) => { e.stopPropagation(); openMenu(menu.hidden); });
  opts.forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); const id = b.dataset.s; mark(id); saveScene(id); openMenu(false); onScene?.(id); }));
  const onDoc = (e) => { if (!menu.hidden && !ov.contains(e.target)) openMenu(false); };
  document.addEventListener("pointerdown", onDoc, true);
  for (const ev of ["pointerdown", "dblclick", "wheel"]) { ov.addEventListener(ev, (e) => e.stopPropagation(), { passive: true }); recp.addEventListener(ev, (e) => e.stopPropagation(), { passive: true }); }
  // gợi ý thao tác: chỉ lần đầu trên máy này, tắt khi người dùng chạm vào khung hoặc sau 6 giây
  let hintEl = null, hintT = 0;
  const seen = (() => { try { return localStorage.getItem(HINT_KEY) === "1"; } catch { return true; } })();
  const dropHint = () => {
    if (!hintEl) return;
    try { localStorage.setItem(HINT_KEY, "1"); } catch { /* bỏ qua */ }
    const h = hintEl; hintEl = null; clearTimeout(hintT); h.classList.remove("on"); setTimeout(() => h.remove(), 600);
  };
  if (hint && !seen) {
    hintEl = document.createElement("div"); hintEl.className = "x3d-hint";
    hintEl.innerHTML = `<b aria-hidden="true">↔</b>${hint.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]))}`;
    stage.appendChild(hintEl);
    setTimeout(() => hintEl?.classList.add("on"), 60);
    hintT = setTimeout(dropHint, 6500);
    stage.addEventListener("pointerdown", dropHint, { once: true, passive: true });
  }
  let full = false;
  const native = () => document.fullscreenElement === stage || document.webkitFullscreenElement === stage;
  // phủ trang bằng CSS: khung chuyển tạm ra thẳng dưới <body> (đo 05/12: ở Studio một phần tử cha có transform -> position:fixed bám theo
  // phần tử đó, khung nằm lệch ngoài màn hình). Chuyển nút DOM không làm mất ngữ cảnh WebGL; thoát thì trả về đúng chỗ cũ.
  let ph = null;
  const unportal = () => { if (!ph) return; if (ph.isConnected) ph.replaceWith(stage); ph = null; };
  function apply(on) {
    full = on;
    if (on && !native() && !ph && stage.parentNode !== document.body) { ph = document.createComment("x3d"); stage.before(ph); document.body.appendChild(stage); }
    if (!on) unportal();
    stage.classList.toggle("x3d-full", on);
    document.body.classList.toggle("x3d-lock", on);
    fs.innerHTML = on ? ICON_EXIT : ICON_FULL;
    fs.title = on ? "Thoát toàn màn hình" : "Toàn màn hình"; fs.setAttribute("aria-label", fs.title);
    requestAnimationFrame(() => onResize?.());
    setTimeout(() => onResize?.(), 250);
  }
  // màn hình thật (máy tính / Android); iPhone không có -> phóng khung phủ trang bằng CSS (`x3d-full`)
  fs.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (full) {
      if (native()) { try { await (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch { /* bỏ qua */ } }
      apply(false); return;
    }
    const req = stage.requestFullscreen || stage.webkitRequestFullscreen;
    if (req) { try { await req.call(stage, { navigationUI: "hide" }); } catch { /* không cho -> CSS */ } }
    apply(true);
  });
  const onFsChange = () => { if (full && !native() && document.fullscreenElement == null && !document.webkitFullscreenElement && !ph) { /* thoát bằng Esc / nút hệ thống */ apply(false); } };
  // Esc ở chế độ phủ trang: chỉ thoát toàn màn hình, không để hộp thoại phía dưới bắt phím rồi đóng luôn (nghe ở pha capture của window)
  const onKey = (e) => {
    if (e.key !== "Escape") return;
    if (!menu.hidden) { e.preventDefault(); e.stopImmediatePropagation(); openMenu(false); return; }
    if (full && !native()) { e.preventDefault(); e.stopImmediatePropagation(); if (recStop) recStop(); else apply(false); }
  };
  document.addEventListener("fullscreenchange", onFsChange); document.addEventListener("webkitfullscreenchange", onFsChange);
  window.addEventListener("keydown", onKey, true);
  return {
    el: ov,
    setScene: mark,
    get full() { return full; },
    enter() { if (!full) apply(true); },
    exit() { if (full) { if (native()) (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)?.catch?.(() => {}); apply(false); } },
    /** dải "đang quay": on, giây còn lại, onStop (lần đầu) */
    recState(on, left = 0, stop = null) {
      if (stop) recStop = stop;
      recp.hidden = !on; ov.style.visibility = on ? "hidden" : "";
      if (!on) { recStop = null; return; }
      const s = Math.max(0, Math.ceil(left));
      recp.querySelector("span").textContent = `Đang quay · ${s}s`;
    },
    dispose() {
      dropHint();
      if (full) { if (native()) (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)?.catch?.(() => {}); stage.classList.remove("x3d-full"); document.body.classList.remove("x3d-lock"); }
      // khung đang ở dưới <body> mà chỗ cũ đã bị gỡ (đóng hộp thoại) -> gỡ khung luôn, không để mồ côi phủ trang
      if (ph) { if (ph.isConnected) ph.replaceWith(stage); else stage.remove(); ph = null; }
      document.removeEventListener("fullscreenchange", onFsChange); document.removeEventListener("webkitfullscreenchange", onFsChange);
      document.removeEventListener("pointerdown", onDoc, true);
      window.removeEventListener("keydown", onKey, true); ov.remove(); recp.remove();
    },
  };
}
