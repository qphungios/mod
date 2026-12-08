/* Thiết kế riêng cho trang phục (02/12/2026, bản 278) — dùng chung cho Mod lẻ (/items) và Studio (/studio).
   User: "của ken thay đổi được thiết kế áo… làm lệnh theo yêu cầu người dùng muốn thay đổi gì tuỳ theo sở thích", "vắt kiệt mod được gì
   thì làm mới sáng tạo nhất". Hộp này sửa ẢNH TEXTURE (ảnh trải UV) của một món:
     - Đổi màu nhanh: thanh trượt màu / độ đậm / sáng / tương phản + bộ màu sẵn, tính ngay trên trình duyệt (không cần AI).
     - Tự thiết kế: tải ảnh gốc PNG -> web soạn lệnh AI theo ý người dùng -> nhập ảnh đã sửa. Ảnh AI trả về khác cỡ nhưng đúng tỉ lệ
       thì web tự thu về đúng cỡ gốc (AI hay trả 1024x1024 cho ảnh 512x512).
   Kết quả = dataURL đúng kích thước ảnh gốc; máy chủ chỉ lấy MÀU của ảnh này, kênh alpha giữ của ảnh gốc.
   MSFF.texDesign.open({ title, part, name, loadOriginal, current, onDone }) ; MSFF.texDesign.prompt({ part, wish, style, w, h }). */
(function () {
  const { $, $$, esc, toast, modal } = MSFF;
  const PARTS = {
    top: "chiếc áo", bottom: "chiếc quần", hair: "bộ tóc / mũ", shoe: "đôi giày", face: "mặt nạ / phụ kiện mặt", facepaint: "hình vẽ trên mặt",
    bag: "chiếc ba lô", gloo: "bức tường bom keo (keo băng)", other: "món trang phục",
  };
  const STYLES = [["Tự do", ""], ["Anime", "phong cách anime, nét sắc, màu rực"], ["Cyberpunk", "cyberpunk, đường neon phát sáng trên nền tối"],
    ["Hoàng kim", "tông vàng kim sang trọng, chi tiết kim loại vẽ tay"], ["Lửa", "hoạ tiết ngọn lửa, tông đỏ cam trên nền đen"],
    ["Băng", "hoạ tiết băng tuyết, tông xanh lạnh và trắng"], ["Galaxy", "hoạ tiết dải ngân hà, tím xanh, nhiều sao"],
    ["Rồng", "hoa văn rồng phương Đông chạy dọc thân"], ["Rằn ri", "hoạ tiết rằn ri quân đội"], ["Tối giản", "tối giản, hai màu đen trắng, ít chi tiết"],
    ["Dễ thương", "phong cách dễ thương, màu pastel"], ["Kim loại", "giáp kim loại vẽ tay, tông thép xám"]];
  const WISHES = ["đổi sang tông đen đỏ", "thêm hoạ tiết rồng vàng", "thêm tên mình ở ngực: …", "làm phát sáng viền neon xanh",
    "in ảnh mình gửi kèm lên mặt trước", "đổi số thành …", "giữ nguyên logo và số cũ"];
  // bộ màu sẵn: tint = phủ một màu (giữ sáng tối của ảnh gốc), còn lại chỉnh trên màu gốc
  const PRESETS = [["Gốc", {}], ["Đen huyền", { sat: 12, light: 48, contrast: 118 }], ["Trắng tuyết", { sat: 8, light: 150, contrast: 88 }],
    ["Đỏ rực", { tint: [0, 0.85] }], ["Vàng kim", { tint: [44, 0.82], light: 110 }], ["Tím neon", { tint: [282, 0.9], contrast: 110 }],
    ["Xanh băng", { tint: [195, 0.75], light: 110 }], ["Xanh lá", { tint: [115, 0.8] }], ["Hồng", { tint: [328, 0.8], light: 106 }],
    ["Đảo màu", { invert: true }]];
  const DEF = { hue: 0, sat: 100, light: 100, contrast: 100, invert: false, tint: null };
  const MAX_SEND = 700000;   // ký tự base64 một ảnh gửi lên (máy chủ nhận tối đa ~900 KB)

  /* Lệnh AI. Sửa 03/12/2026 theo file user ALOK_FFVN_IOS_515194 (áo in hình, "trong trận áo bị chói sáng trắng quá"):
     - ảnh gốc của game vẽ TỐI (áo trắng England: vùng trắng 150–197 / 255) vì trong trận game chiếu sáng thêm; AI trả về trắng 206–240
       -> chói. Thêm luật độ sáng + luật vẽ phẳng (AI hay thêm bóng, nếp vải nổi).
     - lệnh cũ không nói "sửa trên chính ảnh này": ChatGPT lần đầu trả một ảnh quảng cáo áo (mockup) -> nói rõ trả về MỘT ảnh texture.
     - người dùng hay gửi kèm hình muốn in -> nói ảnh nào là texture, ảnh nào là hình in.
     - AI không trả đúng 512×512 (trả 1024 / 1254): chỉ cần đúng tỉ lệ, web tự thu về đúng cỡ.
     Sửa 03/12/2026 lần 2 theo file ALOK_FFVN_IOS_E63F73 (áo giáp Starsoul, mong muốn chỉ là "ghép ảnh tôi lên áo"): AI vẽ lại CẢ
     áo (ngực xanh -> đen, khăn choàng đen vàng -> xanh, nền giữa các mảng -> tím nhạt) và đặt hình vào mảng TO NHẤT là khăn
     choàng quấn quanh cổ -> trong trận hình gập quanh cổ áo. Thêm: chỉ sửa điều được yêu cầu, hình in đặt ở mảng ngực / lưng.
     User cùng ngày: "tạo ảnh ra không bị nhựa nhựa bóng loáng" -> luật chất liệu lì; hai phong cách có chữ "bóng / phản chiếu" đổi lời. */
  /* Luật riêng từng loại món (03/12/2026, user: "nâng cấp tạo prompt tạo mod toàn diện"): một câu, nói điều AI hay làm hỏng ở loại đó. */
  const PART_RULES = {
    top: "Giữ cổ áo, viền tay, đường may và nếp vải VẼ SẴN của ảnh gốc để áo vẫn có khối; mặt trước và mặt sau là hai mảng riêng, hình nào ở mặt nào thì làm đúng như mình nói.",
    bottom: "Giữ cạp quần, túi, đường may và nếp vải vẽ sẵn của ảnh gốc; hai ống quần sửa cùng một kiểu.",
    hair: "Giữ hướng sợi tóc và các mảng sáng tối của tóc, chỉ đổi màu / highlight / hoạ tiết phụ kiện; vùng đen quanh tóc là phần trong suốt, giữ nguyên đen.",
    shoe: "Hai chiếc giày nằm ở các mảng đối xứng: sửa cả hai giống nhau; giữ đế, dây, đường may như ảnh gốc.",
    face: "Giữ đúng vị trí lỗ mắt, miệng, quai và đường viền của mặt nạ / phụ kiện.",
    facepaint: "Hình vẽ nằm đúng vị trí trên khuôn mặt như ảnh gốc; vùng không có hình vẽ giữ nguyên màu nền của ảnh gốc.",
    bag: "Giữ quai, khoá kéo, túi phụ và đường may như ảnh gốc.",
    gloo: "Ảnh gốc có thể chứa hai nửa tường (mặt trước và mặt sau) hoặc một nửa dùng lặp lại: sửa đúng nửa mình nói, giữ khung viền, đá, các khối nổi như ảnh gốc.",
  };
  /** bright: ảnh gốc của món vốn sáng (áo trắng…) -> thêm câu nhắc; ALOK_FFVN_IOS_77F10F: ảnh AI đã tối hơn gốc (p95 183 so với 197)
   *  mà trong trận vẫn thấy sáng, vì món trắng dưới ánh sáng trong trận là vậy. */
  function prompt({ part = "other", wish = "", style = "", w = 512, h = 512, bright = false } = {}) {
    const what = PARTS[part] || PARTS.other;
    const ask = String(wish || "").trim().replace(/\s+/g, " ").replace(/[.\s]+$/, "");
    const ratio = w === h ? "vuông tỉ lệ 1:1" : `tỉ lệ ${w}:${h}`;
    const photo = /ảnh|hình|photo|logo|chân dung/i.test(ask);
    return [`Ảnh ĐẦU TIÊN mình gửi là ảnh texture (ảnh trải UV) của ${what} trong game Free Fire. Hãy chỉnh sửa trực tiếp trên chính ảnh đó và trả về đúng MỘT ảnh texture đã sửa (không vẽ ảnh quảng cáo, không dựng mẫu 3D, không vẽ người mặc).`,
      ask ? `Mình muốn: ${ask}.` : "Mình muốn: (viết điều bạn muốn ở ô phía trên)",
      "Nếu mình gửi kèm ảnh khác thì đó là hình cần in lên: giữ đúng hình đó, không vẽ lại thành hình khác, không kéo méo.",
      photo ? "Hình in có người thì giữ nguyên khuôn mặt và tỉ lệ, không vẽ lại mặt; hình in cũng phải hạ sáng cho cùng tông với món (không để da và nền của hình sáng hơn phần còn lại)." : "",
      photo ? `Đặt hình trọn trong MỘT mảng lớn và phẳng${part === "top" ? " của thân áo (mảng ngực hoặc mảng lưng; không đặt lên mảng cổ áo, khăn choàng, vai hay tay)" : ""}, hình đứng thẳng, không cắt làm đôi, không lặp lại ở mảng khác.` : "",
      style ? `Phong cách: ${style}.` : "",
      "Yêu cầu bắt buộc:",
      "- Chỉ sửa đúng điều mình yêu cầu. Chỗ nào mình không nhắc tới thì giữ y như ảnh gốc: màu, hoạ tiết, chất liệu của từng mảng.",
      `- Ảnh trả về ${ratio} như ảnh gốc ${w}×${h} px (lớn hơn cũng được, miễn đúng tỉ lệ; không cắt, không thêm lề).`,
      "- Giữ nguyên bố cục trải UV: từng mảng nằm đúng vị trí, đúng hình dạng, đúng đường viền như ảnh gốc; không xoay, lật, dời, phóng to hay thu nhỏ mảng nào.",
      "- Chỉ thay màu sắc, hoạ tiết, hình in BÊN TRONG từng mảng. Nền tối giữa các mảng và vùng màu da giữ nguyên như ảnh gốc.",
      "- Hình in, chữ, số đặt gọn trong một mảng, cách mép mảng một khoảng, không tràn sang mảng khác.",
      "- Độ sáng: game tự chiếu sáng thêm nên KHÔNG dùng màu trắng tinh hay màu quá sáng. Màu trắng hãy vẽ thành xám nhạt (khoảng 70% độ sáng, cỡ #B8B8B8); vùng sáng nhất không sáng hơn vùng sáng nhất của ảnh gốc, độ đậm nhạt chung giống ảnh gốc.",
      bright ? "- Món này vốn màu sáng nên trong trận sẽ càng sáng: phần nền của món giữ xám như ảnh gốc hoặc tối hơn một chút, tuyệt đối không làm trắng thêm." : "",
      PART_RULES[part] ? `- ${PART_RULES[part]}` : "",
      "- Vẽ phẳng như ảnh gốc: không thêm bóng đổ, ánh sáng chiếu, vệt loá, nếp vải nổi hay hiệu ứng 3D.",
      "- Chất liệu: bề mặt LÌ (matte) như tranh vẽ tay của game, vải ra vải, da ra da, kim loại vẽ bằng mảng màu. Không làm bóng loáng như nhựa, cao su, sơn bóng hay kính; không thêm vệt sáng trắng, không chuyển màu mượt kiểu ảnh 3D render.",
      "- Không thêm viền, khung, chữ ký, logo lạ hay watermark.",
      "- Xuất ảnh PNG."].filter(Boolean).join("\n");
  }

  /* Giảm chói (03/12/2026, ALOK_FFVN_IOS_515194). Quét 1000 ảnh màu gốc của kho (Top / Bottom / Hair / Shoe / Accessory): độ sáng
     p95 của một ảnh có trung vị 138, 90% món ≤ 189, 95% món ≤ 209; ảnh AI của user p95 = 229 (gốc 197) -> trong trận trắng loá.
     Ảnh thiết kế có p95 vượt max(GLARE_CAP, p95 ảnh gốc) thì nhân đều cả ảnh một hệ số < 1 (giữ màu và tương phản, chỉ hạ sáng).
     Làm trên trình duyệt để người dùng THẤY đúng ảnh sẽ vào file và tắt được. */
  const GLARE_CAP = 195;
  /* Mức Mạnh (03/12/2026, ALOK_FFVN_IOS_77F10F "nó vẫn chói, hay do áo này áo trắng"): ảnh thiết kế đã TỐI hơn ảnh gốc (p95 183 so với
     197), trên ảnh chụp trong trận phần trắng của áo ~200–212 / 255 (không cháy) nhưng phòng tập tối (trần 114–150) nên áo trắng vẫn
     nổi nhất khung hình -> món trắng của chính game cũng vậy. Ai muốn dịu hơn đồ gốc thì chọn Mạnh: p95 về 160, bất kể ảnh gốc. */
  const GLARE_STRONG = 160;
  const BRIGHT_ITEM = 185;       // p95 ảnh gốc từ mức này = món màu sáng (áo trắng England 197) -> nhắc người dùng + thêm câu trong lệnh AI
  const guardLevel = (v) => (v === false || v === 0 ? 0 : v === 2 ? 2 : 1);   // thiết kế lưu từ bản 279: true / false
  function lumP95(img) {
    const d = img.data, hist = new Uint32Array(256);
    for (let i = 0; i < d.length; i += 4) hist[(d[i] * 0.2126 + d[i + 1] * 0.7152 + d[i + 2] * 0.0722) | 0]++;
    let left = (d.length / 4) * 0.05;
    for (let v = 255; v > 0; v--) { left -= hist[v]; if (left <= 0) return v; }
    return 0;
  }
  /** -> { img, gain }: ảnh đã hạ sáng (hoặc chính ảnh vào khi không cần), gain = hệ số đã nhân. */
  function tame(img, cap) {
    const p = lumP95(img);
    if (p <= cap + 2) return { img, gain: 1 };
    const gain = cap / p, out = new ImageData(img.width, img.height), a = img.data, b = out.data;
    for (let i = 0; i < a.length; i += 4) { b[i] = a[i] * gain; b[i + 1] = a[i + 1] * gain; b[i + 2] = a[i + 2] * gain; b[i + 3] = 255; }
    return { img: out, gain };
  }

  /* Vá viền (03/12/2026, ALOK_FFVN_IOS_B2D568: "tôi chỉ ghép ảnh vào mà sao cái áo lỗi luôn, nó làm viền cái dư ra"). Áo BRjersey hồng,
     người dùng nhờ AI in hình + tên + số: AI vẽ LẠI bố cục (hai thân áo ngắn hơn gốc ~7%, hàng mảng dưới thành hình khác có khối đen)
     -> chỗ ảnh gốc là vải hồng thì ảnh AI là nền đen -> trong trận gấu áo và tay áo có viền / mảng đen.
     Cách bắt (không cần lưới 3D): nền của ảnh = vùng tối NỐI VỚI MÉP ảnh. `spill` = nền của ảnh gốc mà AI vẽ sáng lên (AI vẽ ra ngoài
     mảng) -> thước đo lệch bố cục; `hole` = mảng sáng của ảnh gốc mà AI để thành nền tối. Đo: ảnh gốc so với chính nó 0% / 0%; file
     B2D568 spill 9,5% diện tích, hole 16% diện tích mảng. Ảnh gốc không có nền tối (áo England) thì không đo được -> không làm gì.
     CHỈ vá khi spill ≥ EDGE_SPILL: ảnh giữ đúng bố cục thì viền đen sát mép mảng là hoạ tiết người dùng muốn (cổ áo, bo tay đen),
     không được xoá. Vá = lấp `hole` bằng màu AI gần nhất không phải nền (lan từ mép vào). Hình vẽ tối KHÔNG nối với nền (số, chữ) giữ nguyên. */
  const EDGE_T = 20, EDGE_TA = 40, EDGE_GAP = 40;   // nền gốc < T; nền AI < TA (AI vẽ "đen" 20–40); mảng gốc / phần AI vẽ ra nền > T + GAP
  const EDGE_SPILL = 0.03, EDGE_MIN = 0.003, EDGE_MAX = 0.35;
  function borderMask(dark, w, h) {                  // phần của `dark` nối với mép ảnh (4 hướng)
    const out = new Uint8Array(w * h), stack = new Int32Array(w * h);
    let n = 0;
    const push = (i) => { if (dark[i] && !out[i]) { out[i] = 1; stack[n++] = i; } };
    for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
    while (n) {
      const i = stack[--n], x = i % w;
      if (x > 0) push(i - 1);
      if (x < w - 1) push(i + 1);
      if (i >= w) push(i - w);
      if (i < w * (h - 1)) push(i + w);
    }
    return out;
  }
  /** -> { hole, bgA, holeFrac (trên diện tích mảng), spillFrac (trên cả ảnh), drift, mendable } */
  function layoutDrift(orig, img) {
    const w = orig.width, h = orig.height, n = w * h, a = orig.data, b = img.data;
    const lo = new Uint8Array(n), la = new Uint8Array(n), dO = new Uint8Array(n), dA = new Uint8Array(n);
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      lo[i] = a[j] * 0.2126 + a[j + 1] * 0.7152 + a[j + 2] * 0.0722; la[i] = b[j] * 0.2126 + b[j + 1] * 0.7152 + b[j + 2] * 0.0722;
      dO[i] = lo[i] < EDGE_T ? 1 : 0; dA[i] = la[i] < EDGE_TA ? 1 : 0;
    }
    const bgO = borderMask(dO, w, h), bgA = borderMask(dA, w, h), hole = new Uint8Array(n);
    let isl = 0, holes = 0, spill = 0;
    for (let i = 0; i < n; i++) {
      if (bgO[i]) { if (la[i] > EDGE_T + EDGE_GAP) spill++; }
      else if (lo[i] > EDGE_T + EDGE_GAP) { isl++; if (bgA[i]) { hole[i] = 1; holes++; } }
    }
    // Nở vùng lấp 2 điểm vào viền răng cưa tối của AI (giữa nền AI và phần nó vẽ): không thì màu lấp lấy từ chính viền tối đó -> sọc đen.
    for (let pass = 0; pass < 2 && holes; pass++) {
      const add = [];
      for (let i = 0; i < n; i++) {
        if (hole[i] || bgO[i] || la[i] > EDGE_T + EDGE_GAP || lo[i] <= EDGE_T + EDGE_GAP) continue;
        const x = i % w;
        if ((x > 0 && hole[i - 1]) || (x < w - 1 && hole[i + 1]) || (i >= w && hole[i - w]) || (i < n - w && hole[i + w])) add.push(i);
      }
      for (const i of add) hole[i] = 1;
    }
    const holeFrac = isl ? holes / isl : 0, spillFrac = spill / n, drift = spillFrac >= EDGE_SPILL;
    return { hole, bgA, holeFrac, spillFrac, drift, mendable: drift && holeFrac >= EDGE_MIN && holeFrac <= EDGE_MAX };
  }
  function mendEdges(orig, img, d) {
    const w = img.width, h = img.height, n = w * h, out = new ImageData(new Uint8ClampedArray(img.data), w, h), p = out.data, o = orig.data;
    const { hole, bgA } = d, done = new Uint8Array(n), q = new Int32Array(n);
    let head = 0, tail = 0;
    for (let i = 0; i < n; i++) {                    // nguồn: điểm AI không phải nền, kề một điểm cần lấp
      if (bgA[i] || hole[i]) continue;               // (vùng lấp đã nở ra ngoài bgA nên phải xét cả hole)
      const x = i % w;
      if ((x > 0 && hole[i - 1]) || (x < w - 1 && hole[i + 1]) || (i >= w && hole[i - w]) || (i < n - w && hole[i + w])) q[tail++] = i;
    }
    const take = (j, i) => {
      if (!hole[j] || done[j]) return;
      done[j] = 1; p[j * 4] = p[i * 4]; p[j * 4 + 1] = p[i * 4 + 1]; p[j * 4 + 2] = p[i * 4 + 2]; q[tail++] = j;
    };
    while (head < tail) {
      const i = q[head++], x = i % w;
      if (x > 0) take(i - 1, i);
      if (x < w - 1) take(i + 1, i);
      if (i >= w) take(i - w, i);
      if (i < n - w) take(i + w, i);
    }
    for (let i = 0; i < n; i++) if (hole[i] && !done[i]) { p[i * 4] = o[i * 4]; p[i * 4 + 1] = o[i * 4 + 1]; p[i * 4 + 2] = o[i * 4 + 2]; }   // không lan tới: lấy ảnh gốc
    return out;
  }

  // ---- chỉnh màu: RGB -> HSL -> RGB trên toàn ảnh
  function adjust(src, p) {
    const out = new ImageData(src.width, src.height), a = src.data, b = out.data;
    const hueShift = (p.hue || 0) / 360, sat = (p.sat ?? 100) / 100, light = (p.light ?? 100) / 100, con = (p.contrast ?? 100) / 100;
    const tint = p.tint ? [((p.tint[0] % 360) + 360) % 360 / 360, p.tint[1]] : null;
    for (let i = 0; i < a.length; i += 4) {
      let r = a[i] / 255, g = a[i + 1] / 255, bl = a[i + 2] / 255;
      if (p.invert) { r = 1 - r; g = 1 - g; bl = 1 - bl; }
      const mx = Math.max(r, g, bl), mn = Math.min(r, g, bl), d = mx - mn;
      let h = 0, s = 0, l = (mx + mn) / 2;
      if (d > 1e-6) {
        s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
        h = mx === r ? ((g - bl) / d + (g < bl ? 6 : 0)) : mx === g ? ((bl - r) / d + 2) : ((r - g) / d + 4);
        h /= 6;
      }
      if (tint) { h = tint[0]; s = tint[1] * (0.35 + 0.65 * Math.min(1, s * 1.6 + 0.25)); }
      h = (h + hueShift + 1) % 1; s = Math.min(1, s * sat); l = Math.min(1, l * light);
      let R = l, G = l, B = l;
      if (s > 1e-6) {
        const q = l < 0.5 ? l * (1 + s) : l + s - l * s, pp = 2 * l - q;
        const f = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? pp + (q - pp) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? pp + (q - pp) * (2 / 3 - t) * 6 : pp; };
        R = f(h + 1 / 3); G = f(h); B = f(h - 1 / 3);
      }
      b[i] = Math.max(0, Math.min(255, ((R - 0.5) * con + 0.5) * 255));
      b[i + 1] = Math.max(0, Math.min(255, ((G - 0.5) * con + 0.5) * 255));
      b[i + 2] = Math.max(0, Math.min(255, ((B - 0.5) * con + 0.5) * 255));
      b[i + 3] = 255;
    }
    return out;
  }
  const isDefault = (p) => !p.hue && (p.sat ?? 100) === 100 && (p.light ?? 100) === 100 && (p.contrast ?? 100) === 100 && !p.invert && !p.tint;

  function loadImage(src) {
    return new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => no(new Error("ảnh hỏng")); im.src = src; });
  }
  function toImageData(img, w, h) {
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const g = c.getContext("2d", { willReadFrequently: true }); g.imageSmoothingQuality = "high";
    g.fillStyle = "#000"; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h);
    return g.getImageData(0, 0, w, h);
  }
  /** Ảnh gửi máy chủ: PNG nếu vừa, không thì WebP / JPEG chất lượng cao (máy chủ chỉ lấy màu, alpha giữ của ảnh gốc). */
  function encodeForSend(canvas) {
    for (const [type, q] of [["image/png"], ["image/webp", 0.95], ["image/jpeg", 0.92], ["image/jpeg", 0.85]]) {
      const d = canvas.toDataURL(type, q);
      if (d.startsWith(`data:${type}`) && d.length <= MAX_SEND) return d;
    }
    return "";
  }

  /* ---- Dán ảnh (04/12/2026). Báo lỗi DIMITRI_FFVN_IOS_F41CE4 ("chỉ muốn ghép ảnh sau lưng mà AI sửa cả áo"), ALOK_FFVN_IOS_E63F73,
     ALOK_FFVN_IOS_B2D568: nhờ AI vẽ lại cả ảnh UV thì đổi hoạ tiết, lệch bố cục, dải đen ở gấu. Chế độ này KHÔNG dùng AI, chạy hết trên
     trình duyệt: lấy lưới UV của mảnh (/api/design/mesh, engine texdesign.mesh_payload, chỉ đọc), mỗi điểm ảnh màu (texel) biết vị trí
     3D của nó trên món -> chiếu hình người dùng thẳng từ trước / sau / hai bên xuống (như máy chiếu). Chỉ texel LỘ RA ở hướng nhìn
     (z-buffer) và quay mặt về phía đó mới nhận hình -> hình nằm trọn trên mảng đã chọn, chạy liền qua đường nối UV, phần còn lại
     của món giữ nguyên từng điểm ảnh, bố cục UV không bao giờ đổi. Không có lưới (món lạ / Mod lẻ không tìm được slot) -> dán
     trên ảnh phẳng, chỉ trong vùng không phải nền tối nối mép ảnh (borderMask). Đo 04/12 (48 áo kho): tách mảng chỉ từ ảnh 2D
     được 17 / 48 áo vì ảnh UV xếp khít -> không dùng làm đường chính. */
  const PASTE_R = 400;            // cạnh khung xem trước (điểm ảnh canvas)
  const ARM_X = 0.16;             // |x| > ARM_X = tay (nửa bề ngang thân người FF 0,15–0,17)
  const VIS_EPS = 0.02;           // texel coi là lộ ra nếu sâu hơn mặt gần nhất không quá 2 cm
  const MAX_LAYERS = 4;
  const FILL_FA = 0.02;           // "Phủ kín mặt": texel quay về phía người xem hơn mức này nhận đủ hình
  const PASTE_3D = { top: 1, bottom: 1, bag: 1, gloo: 1, other: 1 };   // loại món có hướng trước / sau rõ ràng
  // gloo (04/12/2026): lưới Unity thường của tường keo (engine itemdesign._graph_uv_mesh): khung Unity (x, y lên, z trước),
  // UV có thể LẶP (uvr), dấu chiều quấn tam giác lấy từ pháp tuyến của mesh (wind) thay cho ước lượng theo trục thân người.
  // khung chuẩn của lưới (engine _canon_frame): p = [x, up, fwd]; trái nhân vật = -x, fwd > 0 = mặt trước.
  // sx = toạ độ ngang trên màn hình (phải người xem = dương), depth lớn = gần người xem, ax = trục pháp tuyến để xét quay mặt.
  // dir: dấu của trục pháp tuyến khi mặt quay VỀ PHÍA người xem
  const VIEWS = {
    front: { sx: (x, u, f) => -x, d: (x, u, f) => f, ax: 2, dir: 1 },
    back: { sx: (x) => x, d: (x, u, f) => -f, ax: 2, dir: -1 },
    left: { sx: (x, u, f) => -f, d: (x) => -x, ax: 0, dir: -1, side: (x) => x < -ARM_X },    // đứng bên trái nhân vật: mặt trước ở tay trái người xem
    right: { sx: (x, u, f) => f, d: (x) => x, ax: 0, dir: 1, side: (x) => x > ARM_X },
  };
  const VIEW_LABEL = { front: "Ngực", back: "Lưng", left: "Tay trái", right: "Tay phải", flat: "Ảnh phẳng" };
  const VIEW_LABEL_2 = { front: "Mặt trước", back: "Mặt sau", flat: "Ảnh phẳng" };

  function b64buf(s) { const bin = atob(String(s || "")), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; }
  /** payload engine -> { n, pos: Float32 [x,up,fwd]*n, uv: Float32 [u, v_ảnh (0 = mép TRÊN)]*n, tri } */
  function decodeMesh(m) {
    if (!m || m.v !== 1 || !m.n || !m.t) return null;
    const p16 = new Int16Array(b64buf(m.pos)), u16 = new Uint16Array(b64buf(m.uv));
    const tri = m.i32 ? new Uint32Array(b64buf(m.tri)) : new Uint16Array(b64buf(m.tri));
    if (p16.length !== m.n * 3 || u16.length !== m.n * 2 || tri.length !== m.t * 3) return null;
    const pos = new Float32Array(m.n * 3), uv = new Float32Array(m.n * 2);
    const [lo, sp] = Array.isArray(m.uvr) ? m.uvr : [0, 1];     // UV lặp (tường keo): u16 = (u - lo) / sp
    for (let i = 0; i < p16.length; i++) pos[i] = p16[i] / m.q;
    for (let i = 0; i < m.n; i++) { uv[i * 2] = u16[i * 2] / 65535 * sp + lo; uv[i * 2 + 1] = 1 - (u16[i * 2 + 1] / 65535 * sp + lo); }
    return { n: m.n, t: m.t, pos, uv, tri, wind: m.wind === 1 || m.wind === -1 ? m.wind : 0 };
  }
  /** Quét tam giác trong khung ảnh: cb(x, y, l0, l1, l2) cho mọi tâm điểm ảnh nằm trong tam giác (a, b, c theo điểm ảnh). */
  function scanTri(ax, ay, bx, by, cx, cy, W, H, cb) {
    const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(den) < 1e-9) return;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx)));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)));
    for (let y = y0; y <= y1; y++) {
      const py = y + 0.5;
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        const l0 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / den;
        if (l0 < -1e-4) continue;
        const l1 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / den;
        if (l1 < -1e-4) continue;
        const l2 = 1 - l0 - l1;
        if (l2 < -1e-4) continue;
        cb(x, y, l0, l1, l2);
      }
    }
  }
  /** Bản đồ texel: mỗi điểm ảnh màu -> vị trí 3D + pháp tuyến mặt (tối đa 2 mặt: tay áo hai bên hay dùng CHUNG một vùng ảnh). */
  function texelMap(M, W, H) {
    const n = W * H, P = [new Float32Array(n * 3), new Float32Array(n * 3)], N = [new Float32Array(n * 3), new Float32Array(n * 3)], cov = new Uint8Array(n);
    const { pos, uv, tri } = M, ratio = [];
    // Chiều quấn tam giác: pháp tuyến (b-a)×(c-a) chỉ RA NGOÀI hay VÀO TRONG tuỳ lưới. Đo trên cả lưới: cộng diện tích × (pháp tuyến ·
    // hướng từ trục đứng của thân ra tâm tam giác) -> dấu chung. Cần để loại mặt quay VÀO (lớp lót áo choàng nằm sát mặt ngoài < 2 cm
    // lọt qua z-buffer; thử 04/12 top_executioner: hình bị chép ngược sang vùng ảnh của lớp lót).
    let fMean = 0, out = 0;
    for (let i = 0; i < M.n; i++) fMean += pos[i * 3 + 2] / M.n;
    for (let t = 0; t < tri.length; t += 3) {
      const a = tri[t], b = tri[t + 1], c = tri[t + 2];
      const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2], bx = pos[b * 3], by = pos[b * 3 + 1], bz = pos[b * 3 + 2], cx = pos[c * 3], cy = pos[c * 3 + 1], cz = pos[c * 3 + 2];
      const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const area = Math.hypot(nx, ny, nz);
      if (area < 1e-12) continue;
      out += nx * (ax + bx + cx) / 3 + nz * ((az + bz + cz) / 3 - fMean);   // = diện tích × (n̂ · hướng ra ngoài)
      nx /= area; ny /= area; nz /= area;
      const pa = [uv[a * 2] * W, uv[a * 2 + 1] * H], pb = [uv[b * 2] * W, uv[b * 2 + 1] * H], pc = [uv[c * 2] * W, uv[c * 2 + 1] * H];
      const uvArea = Math.abs((pb[0] - pa[0]) * (pc[1] - pa[1]) - (pc[0] - pa[0]) * (pb[1] - pa[1]));
      if (uvArea > 1e-6) ratio.push(Math.sqrt(uvArea / area));
      scanTri(pa[0], pa[1], pb[0], pb[1], pc[0], pc[1], W, H, (x, y, l0, l1, l2) => {
        const i = y * W + x, X = l0 * ax + l1 * bx + l2 * cx, U = l0 * ay + l1 * by + l2 * cy, F = l0 * az + l1 * bz + l2 * cz;
        let k = cov[i];
        if (k === 1) {                                 // mặt thứ hai dùng chung vùng ảnh (cách mặt đầu > 1 cm)
          const P0 = P[0];
          if (Math.hypot(P0[i * 3] - X, P0[i * 3 + 1] - U, P0[i * 3 + 2] - F) < 0.01) return;
        } else if (k >= 2) return;
        P[k][i * 3] = X; P[k][i * 3 + 1] = U; P[k][i * 3 + 2] = F;
        N[k][i * 3] = nx; N[k][i * 3 + 1] = ny; N[k][i * 3 + 2] = nz;
        cov[i] = k + 1;
      });
    }
    ratio.sort((x, y) => x - y);
    // density: điểm ảnh màu / đơn vị dài; wind: nhân vào pháp tuyến để nó chỉ ra ngoài
    return { W, H, P, N, cov, wind: M.wind || (out < 0 ? -1 : 1), density: ratio.length ? ratio[ratio.length >> 1] : W };
  }
  /** Dựng một hướng nhìn: chiếu trực giao, z-buffer PASTE_R², mỗi điểm khung xem -> toạ độ ảnh màu (để vẽ xem trước). */
  function viewOf(M, key) {
    const V = VIEWS[key], R = PASTE_R, { pos, uv, tri, n } = M;
    const sx = new Float32Array(n), sy = new Float32Array(n), dz = new Float32Array(n);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const x = pos[i * 3], u = pos[i * 3 + 1], f = pos[i * 3 + 2];
      sx[i] = V.sx(x, u, f); sy[i] = u; dz[i] = V.d(x, u, f);
      if (V.side && !V.side(x)) continue;              // khung tay: chỉ ôm phần tay
      x0 = Math.min(x0, sx[i]); x1 = Math.max(x1, sx[i]); y0 = Math.min(y0, u); y1 = Math.max(y1, u);
    }
    if (!(x1 > x0)) return null;
    const span = Math.max(x1 - x0, y1 - y0) * 1.1, scale = R / span, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const zb = new Float32Array(R * R).fill(-Infinity), tu = new Float32Array(R * R), tv = new Float32Array(R * R), ok = new Uint8Array(R * R);
    const X = (i) => (sx[i] - cx) * scale + R / 2, Y = (i) => R / 2 - (sy[i] - cy) * scale;
    for (let t = 0; t < tri.length; t += 3) {
      const a = tri[t], b = tri[t + 1], c = tri[t + 2];
      scanTri(X(a), Y(a), X(b), Y(b), X(c), Y(c), R, R, (x, y, l0, l1, l2) => {
        const j = y * R + x, d = l0 * dz[a] + l1 * dz[b] + l2 * dz[c];
        if (d <= zb[j]) return;
        zb[j] = d; tu[j] = l0 * uv[a * 2] + l1 * uv[b * 2] + l2 * uv[c * 2]; tv[j] = l0 * uv[a * 2 + 1] + l1 * uv[b * 2 + 1] + l2 * uv[c * 2 + 1];
        ok[j] = !V.side || V.side(l0 * pos[a * 3] + l1 * pos[b * 3] + l2 * pos[c * 3]) ? 2 : 1;   // 1 = có mặt nhưng không dán được (tô mờ)
      });
    }
    return { key, cx, cy, scale, zb, tu, tv, ok };
  }
  /* ---- Xem 3D xoay được (04/12/2026, user: "cải tiến hơn src đó", src nguyenphu-store user đã mua lại): lưới của món + ảnh màu ĐANG
     thiết kế, cập nhật ngay khi kéo màu / dán ảnh. three.js r180 (MIT) để ở /vendor/three, chỉ tải khi hộp có hình 3D. Khung chuẩn
     (x, up, fwd) -> three (-x, up, fwd): camera ở +z thấy mặt trước với phải người xem = -x, khớp VIEWS.front (đã đối chiếu trong game). */
  const ORBIT_YAW = { front: 0, back: Math.PI, left: -Math.PI / 2, right: Math.PI / 2 };
  let threeP = null;
  const loadThree = () => (threeP ||= import("/vendor/three/three.module.min.js"));
  // đèn / pháp tuyến dùng chung các khung Xem 3D (05/12, stage3d.js); lỗi nạp -> null, dùng đèn cũ
  let stageP = null;
  // 06/12 tối: v=4 (v=3 từng lên web với stage3d cũ qua tab Make, trình duyệt giữ 30 ngày; xem outfit3d.js STAGE_URL)
  const loadStage = () => (stageP ||= import("/js/stage3d.js?v=4").catch(() => { stageP = null; return null; }));
  async function makeOrbit(canvas, M, { repeat = false } = {}) {
    const [THREE, S3] = await Promise.all([loadThree(), loadStage()]);
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(28, 1, 0.01, 200);
    const pos = new Float32Array(M.n * 3);
    for (let i = 0; i < M.n; i++) { pos[i * 3] = -M.pos[i * 3]; pos[i * 3 + 1] = M.pos[i * 3 + 1]; pos[i * 3 + 2] = M.pos[i * 3 + 2]; }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(M.uv, 2));      // v = 0 ở mép TRÊN ảnh -> texture flipY = false
    geo.setIndex(new THREE.BufferAttribute(M.tri, 1));
    geo.computeBoundingBox();
    const c = new THREE.Vector3(); geo.boundingBox.getCenter(c); geo.translate(-c.x, -c.y, -c.z);
    if (S3) geo.setAttribute("normal", new THREE.BufferAttribute(S3.weldNormals(geo.attributes.position.array, M.tri), 3));   // mượt qua đường nối UV
    else geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const tc = document.createElement("canvas"), tctx = tc.getContext("2d");
    const tex = new THREE.CanvasTexture(tc);
    tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const mat = S3 ? new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.82, metalness: 0 })
      : new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide });
    const model = new THREE.Mesh(geo, mat), pivot = new THREE.Group();
    pivot.add(model); scene.add(pivot);
    const R = geo.boundingSphere.radius || 1, fit = R / Math.sin((cam.fov * Math.PI / 180) / 2);
    if (S3) {
      // 05/12: đèn cũ (nền 0,85 + đèn 0,55) theo thang trước three r155 chỉ ra ~45% độ sáng ảnh -> màu thiết kế trông tối hơn thật.
      // Đèn stage3d (cùng Studio / Súng) + tone mapping Neutral: mặt trước ~1,2 x ảnh như game chiếu sáng thêm ở sảnh.
      renderer.toneMapping = THREE.NeutralToneMapping;
      S3.studioLights(THREE, renderer, scene, { size: R });
    } else {
      // ánh sáng dịu, gần màu ảnh: nền 0,85 + một đèn theo camera (mặt đang nhìn sáng hơn chút) + đèn ngược nhẹ cho viền
      scene.add(new THREE.AmbientLight(0xffffff, 0.85));
      const key = new THREE.DirectionalLight(0xffffff, 0.55); key.position.set(-0.6, 0.8, 1); cam.add(key);
      const rim = new THREE.DirectionalLight(0xbfd4ff, 0.25); rim.position.set(0.7, 0.3, -1); cam.add(rim);
    }
    scene.add(cam);
    const S = { yaw: 0, pitch: 0.06, zoom: 1, to: null, raf: 0, dead: false };
    const ro = new ResizeObserver(() => req());
    ro.observe(canvas);
    function draw() {
      S.raf = 0;
      if (S.dead) return;
      if (!canvas.isConnected) return dispose();
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      const sz = renderer.getSize(new THREE.Vector2());
      if (sz.x !== w || sz.y !== h) renderer.setSize(w, h, false);
      if (S.to) {                                     // xoay mượt tới hướng đã chọn
        const k = 0.22, dy = Math.atan2(Math.sin(S.to.yaw - S.yaw), Math.cos(S.to.yaw - S.yaw));
        S.yaw += dy * k; S.pitch += (S.to.pitch - S.pitch) * k;
        if (Math.abs(dy) < 0.002 && Math.abs(S.to.pitch - S.pitch) < 0.002) { S.yaw = S.to.yaw; S.pitch = S.to.pitch; S.to = null; } else req();
      }
      cam.aspect = w / h; cam.updateProjectionMatrix();
      const d = fit * Math.max(1, 0.85 / cam.aspect) / S.zoom;
      cam.position.set(0, 0, d); cam.lookAt(0, 0, 0);
      pivot.rotation.set(S.pitch, S.yaw, 0, "XYZ");
      renderer.render(scene, cam);
    }
    function req() { if (!S.raf && !S.dead) S.raf = requestAnimationFrame(draw); }
    function dispose() {
      if (S.dead) return;
      S.dead = true; ro.disconnect(); cancelAnimationFrame(S.raf);
      geo.dispose(); mat.dispose(); tex.dispose(); renderer.dispose();
    }
    // kéo một ngón / chuột = xoay; chụm hai ngón hoặc lăn chuột = phóng; bấm đúp = về hướng đang chọn
    const ptr = new Map();
    let pinch = 0, home = "front";
    canvas.addEventListener("pointerdown", (e) => { canvas.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]); pinch = 0; S.to = null; e.preventDefault(); });
    canvas.addEventListener("pointermove", (e) => {
      if (!ptr.has(e.pointerId)) return;
      const [px, py] = ptr.get(e.pointerId);
      ptr.set(e.pointerId, [e.clientX, e.clientY]);
      if (ptr.size === 1) { S.yaw += (e.clientX - px) * 0.01; S.pitch = Math.max(-1.2, Math.min(1.2, S.pitch + (e.clientY - py) * 0.008)); }
      else if (ptr.size === 2) {
        const [a, b] = [...ptr.values()], dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (pinch) S.zoom = Math.max(0.6, Math.min(3, S.zoom * dist / pinch));
        pinch = dist;
      }
      req();
    });
    const up = (e) => { ptr.delete(e.pointerId); pinch = 0; };
    canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up); canvas.addEventListener("lostpointercapture", up);
    // điện thoại hay thu hồi WebGL khi chuyển app: three.js tự dựng lại, chỉ cần nạp lại ảnh + vẽ lại
    canvas.addEventListener("webglcontextrestored", () => { tex.needsUpdate = true; req(); });
    canvas.addEventListener("wheel", (e) => { e.preventDefault(); S.zoom = Math.max(0.6, Math.min(3, S.zoom * Math.exp(-e.deltaY * 0.0015))); req(); }, { passive: false });
    canvas.addEventListener("dblclick", () => { face(home); S.zoom = 1; });
    function face(k, instant = false) {
      home = k;
      const to = { yaw: ORBIT_YAW[k] ?? 0, pitch: 0.06 };
      if (instant) { S.yaw = to.yaw; S.pitch = to.pitch; S.to = null; } else S.to = to;
      req();
    }
    function setImage(img) {
      if (S.dead || !img) return;
      if (tc.width !== img.width || tc.height !== img.height) { tc.width = img.width; tc.height = img.height; }
      tctx.putImageData(img, 0, 0);
      tex.needsUpdate = true; req();
    }
    return { face, setImage, dispose, req };
  }
  const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  /** Texel nhận hình ở một hướng nhìn: chỉ texel lộ ra (z-buffer) + quay mặt về phía người xem (mờ dần ở cạnh). */
  function viewTexels(T, view) {
    const V = VIEWS[view.key], R = PASTE_R, n = T.W * T.H;
    const idx = [], xs = [], ys = [], ws = [], fas = [], body = [], shared = [];
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < T.cov[i]; k++) {
        const P = T.P[k], x = P[i * 3], u = P[i * 3 + 1], f = P[i * 3 + 2];
        if (V.side && !V.side(x)) continue;
        const s = V.sx(x, u, f), d = V.d(x, u, f);
        const px = Math.floor((s - view.cx) * view.scale + R / 2), py = Math.floor(R / 2 - (u - view.cy) * view.scale);
        if (px < 0 || py < 0 || px >= R || py >= R) continue;
        const z = view.zb[py * R + px];
        if (!(z > -Infinity) || d < z - VIS_EPS) continue;
        // fa = mức quay mặt về phía người xem. Dán thường: mờ dần ở mép (w); "Phủ kín mặt" (04/12/2026, user: "ảnh lấp luôn đầy đủ
        // full mỗi mặt của bom keo"): mọi texel lộ ra và quay về phía người xem (fa > FILL_FA) nhận đủ hình, kể cả chỗ cong ở mép tường.
        const fa = T.wind * V.dir * T.N[k][i * 3 + V.ax];
        if (fa <= FILL_FA) continue;
        idx.push(i); xs.push(s); ys.push(u); ws.push(smooth(0.18, 0.5, fa)); fas.push(fa); body.push(Math.abs(x) < ARM_X ? 1 : 0); shared.push(T.cov[i] > 1 ? 1 : 0);
        break;
      }
    }
    return { idx: Int32Array.from(idx), sx: Float32Array.from(xs), sy: Float32Array.from(ys), w: Float32Array.from(ws), fa: Float32Array.from(fas), body: Uint8Array.from(body), shared: Uint8Array.from(shared) };
  }
  /** Khung bao vùng nhận hình của một hướng nhìn (để "Phủ kín mặt"): {x0, x1, y0, y1} theo toạ độ màn hình của hướng đó. */
  function viewBox(vt) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let k = 0; k < vt.idx.length; k++) {
      if (vt.fa && vt.fa[k] <= FILL_FA) continue;
      const x = vt.sx[k], y = vt.sy[k];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    return x1 > x0 && y1 > y0 ? { x0, x1, y0, y1 } : null;
  }
  /** Chỗ đặt mặc định: giữa vùng thân (hướng trước / sau) hoặc giữa tay; bề rộng hình ~ nửa vùng đó. */
  function defaultPlace(vt, view, part = "") {
    const pick = (arr, sel) => { const a = []; for (let i = 0; i < arr.length; i++) if (sel(i)) a.push(arr[i]); return a.sort((x, y) => x - y); };
    const torso = (view === "front" || view === "back") && part !== "gloo";   // tường keo không có "thân người" giữa hai tay
    const lit = (i) => !vt.w || vt.w[i] > 0;      // bỏ texel quá nghiêng (chỉ "Phủ kín mặt" mới dùng)
    let sel = (i) => lit(i) && (!torso || vt.body[i]);
    let xs = pick(vt.sx, sel);
    if (xs.length < 50) { sel = lit; xs = pick(vt.sx, sel); }
    if (!xs.length) return null;
    const ys = pick(vt.sy, sel), q = (a, p) => a[Math.min(a.length - 1, Math.floor(p * (a.length - 1)))];
    const wide = q(xs, 0.95) - q(xs, 0.05), tall = q(ys, 0.95) - q(ys, 0.05);
    return { cx: q(xs, 0.5), cy: torso ? (q(ys, 0.25) + q(ys, 0.9)) / 2 : q(ys, 0.5), span: Math.max(wide, torso ? 0 : tall * 0.5) || 0.3 };
  }
  /** Ảnh người dùng -> ImageData giữ alpha (PNG nền trong suốt dán đúng hình), cạnh dài tối đa 1024. */
  async function photoData(file) {
    const url = URL.createObjectURL(file);
    try {
      const im = await loadImage(url), k = Math.min(1, 1024 / Math.max(im.naturalWidth, im.naturalHeight));
      const w = Math.max(1, Math.round(im.naturalWidth * k)), h = Math.max(1, Math.round(im.naturalHeight * k));
      const c = document.createElement("canvas"); c.width = w; c.height = h;
      const g = c.getContext("2d", { willReadFrequently: true }); g.imageSmoothingQuality = "high"; g.drawImage(im, 0, 0, w, h);
      return { data: g.getImageData(0, 0, w, h), canvas: c };
    } finally { URL.revokeObjectURL(url); }
  }
  /** Bản thu nhỏ của hình theo mật độ điểm ảnh màu (khỏi răng cưa khi hình to hơn vùng in) + hệ số giảm chói của riêng hình. */
  function scaledPhoto(L, pxWide, cap) {
    const src = L.photo.data, w = Math.max(8, Math.min(src.width, Math.round(pxWide))), key = `${w}|${cap}`;
    if (L.cache?.key === key) return L.cache;
    const h = Math.max(4, Math.round(w * src.height / src.width));
    let d = src;
    if (w !== src.width) {
      const c = document.createElement("canvas"); c.width = w; c.height = h;
      const g = c.getContext("2d", { willReadFrequently: true }); g.imageSmoothingQuality = "high"; g.drawImage(L.photo.canvas, 0, 0, w, h);
      d = g.getImageData(0, 0, w, h);
    }
    let gain = 1;
    if (cap) {                                       // Giảm chói: hạ riêng hình về ngưỡng (phần còn lại của món giữ nguyên)
      const a = d.data, hist = new Uint32Array(256); let cnt = 0;
      for (let i = 0; i < a.length; i += 4) if (a[i + 3] > 8) { hist[(a[i] * 0.2126 + a[i + 1] * 0.7152 + a[i + 2] * 0.0722) | 0]++; cnt++; }
      let left = cnt * 0.05, p95 = 0;
      for (let v = 255; v > 0; v--) { left -= hist[v]; if (left <= 0) { p95 = v; break; } }
      if (p95 > cap + 2) gain = cap / p95;
    }
    L.cache = { key, d, w: d.width, h: d.height, gain };
    return L.cache;
  }
  /** Ghép các lớp hình lên ảnh màu `base`. ctx = { T (bản đồ texel | null), vts: {view: texels}, flatOk: Uint8 (nền phẳng dán được), cap }.
   *  Trả { img, painted } — painted = số texel nhận hình. Viền 2 điểm quanh mảng (ngoài lưới) nhận màu mép để khỏi lộ vạch ở đường nối. */
  function composePaste(base, layers, ctx) {
    const W = base.width, H = base.height, out = new ImageData(new Uint8ClampedArray(base.data), W, H), o = out.data;
    const alpha = new Float32Array(W * H);
    let painted = 0, shared = 0;                     // shared: texel dùng chung cho 2 mặt của món (tay áo hai bên…) -> hình hiện cả ở mặt kia
    for (const L of layers) {
      if (!L.photo) continue;
      const vt = ctx.vts[L.view];
      if (!vt) continue;
      const density = L.view === "flat" ? H : (ctx.T?.density || W);
      const S = scaledPhoto(L, L.w * density * 1.25, ctx.cap), d = S.d.data, sw = S.w, sh = S.h;
      // L.ar: tỉ lệ cao / rộng tự đặt ("Kéo vừa mặt" giãn hình cho khít khung mặt); không có = tỉ lệ của ảnh
      const hw = L.w / 2, hh = (L.w * (L.ar || sh / sw)) / 2, cs = Math.cos(L.rot), sn = Math.sin(L.rot);
      const fe = Math.max(1.2, 0.015 * Math.min(sw, sh)), gain = S.gain;
      const wt = L.fill && vt.fa ? (k) => (vt.fa[k] > FILL_FA ? 1 : 0) : (k) => vt.w[k];
      for (let k = 0; k < vt.idx.length; k++) {
        const dx = vt.sx[k] - L.cx, dy = vt.sy[k] - L.cy;
        let lx = dx * cs + dy * sn; const ly = -dx * sn + dy * cs;
        if (lx < -hw || lx > hw || ly < -hh || ly > hh) continue;
        if (L.flip) lx = -lx;
        const fu = (lx / hw * 0.5 + 0.5) * sw - 0.5, fv = (0.5 - ly / hh * 0.5) * sh - 0.5;
        const x0 = Math.max(0, Math.min(sw - 1, Math.floor(fu))), y0 = Math.max(0, Math.min(sh - 1, Math.floor(fv)));
        const x1 = Math.min(sw - 1, x0 + 1), y1 = Math.min(sh - 1, y0 + 1), ax = Math.max(0, Math.min(1, fu - x0)), ay = Math.max(0, Math.min(1, fv - y0));
        const i00 = (y0 * sw + x0) * 4, i10 = (y0 * sw + x1) * 4, i01 = (y1 * sw + x0) * 4, i11 = (y1 * sw + x1) * 4;
        const w00 = (1 - ax) * (1 - ay), w10 = ax * (1 - ay), w01 = (1 - ax) * ay, w11 = ax * ay;
        const A = (d[i00 + 3] * w00 + d[i10 + 3] * w10 + d[i01 + 3] * w01 + d[i11 + 3] * w11) / 255;
        const edge = L.fill ? 1 : Math.min(1, (fu + 0.5) / fe, (sw - 0.5 - fu) / fe, (fv + 0.5) / fe, (sh - 0.5 - fv) / fe);
        const a = A * Math.max(0, edge) * wt(k);
        if (a <= 0.004) continue;
        const ti = vt.idx[k], j = ti * 4;
        for (let c = 0; c < 3; c++) {                // màu đã nhân alpha của ảnh -> chia lại (viền hình PNG trong suốt không bị sẫm)
          const pm = d[i00 + c] * d[i00 + 3] * w00 + d[i10 + c] * d[i10 + 3] * w10 + d[i01 + c] * d[i01 + 3] * w01 + d[i11 + c] * d[i11 + 3] * w11;
          const col = A > 0 ? pm / (A * 255) : 0;
          o[j + c] = o[j + c] * (1 - a) + col * gain * a;
        }
        if (alpha[ti] === 0) { painted++; if (vt.shared?.[k] && a > 0.3) shared++; }
        alpha[ti] = Math.max(alpha[ti], a);
      }
    }
    if (ctx.T && painted) {                          // viền ngoài lưới 2 điểm: lấy màu texel đã dán kề bên
      const cov = ctx.T.cov;
      for (let pass = 0; pass < 2; pass++) {
        const add = [];
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          const i = y * W + x;
          if (cov[i] || alpha[i]) continue;
          let best = -1, ba = 0;
          for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) if (j >= 0 && alpha[j] > ba) { ba = alpha[j]; best = j; }
          if (best >= 0) add.push(i, best, ba);
        }
        for (let k = 0; k < add.length; k += 3) {
          const i = add[k], j = add[k + 1], a = add[k + 2];
          for (let c = 0; c < 3; c++) o[i * 4 + c] = o[i * 4 + c] * (1 - a) + o[j * 4 + c] * a;
          alpha[i] = a;
        }
      }
    }
    return { img: out, painted, shared };
  }
  /** Texel dán được ở chế độ ảnh phẳng: có lưới thì phần lưới phủ, không thì mọi chỗ trừ nền tối nối mép ảnh. */
  function flatTexels(img, T) {
    const W = img.width, H = img.height, n = W * H;
    let okMask;
    if (T) okMask = T.cov;
    else {
      const a = img.data, dark = new Uint8Array(n);
      for (let i = 0, j = 0; i < n; i++, j += 4) dark[i] = a[j] * 0.2126 + a[j + 1] * 0.7152 + a[j + 2] * 0.0722 < EDGE_T ? 1 : 0;
      const bg = borderMask(dark, W, H);
      okMask = new Uint8Array(n); for (let i = 0; i < n; i++) okMask[i] = bg[i] ? 0 : 1;
    }
    const idx = [], xs = [], ys = [];
    for (let i = 0; i < n; i++) if (okMask[i]) { idx.push(i); xs.push(((i % W) + 0.5) / H); ys.push(-(Math.floor(i / W) + 0.5) / H); }
    const ws = new Float32Array(idx.length).fill(1);
    return { idx: Int32Array.from(idx), sx: Float32Array.from(xs), sy: Float32Array.from(ys), w: ws, body: new Uint8Array(idx.length).fill(1), ok: okMask };
  }

  /** Mở hộp thiết kế. loadOriginal(): Promise<Blob | string URL> ảnh gốc PNG. current: thiết kế đang dùng (để sửa tiếp). onDone(design | null).
   *  loadMesh(): Promise<payload lưới | null> cho chế độ Dán ảnh (không có = chỉ dán trên ảnh phẳng). */
  async function open({ title = "Thiết kế riêng", part = "other", name = "", loadOriginal, loadMesh = null, current = null, onDone }) {
    const m = modal(`<div class="modal-head"><h3>${esc(title)}</h3><button class="modal-close" data-close>×</button></div>
      <div class="td"><div class="td-view"><div class="td-stage" id="tdStage"><div class="build-spin" role="status" aria-label="Đang tải ảnh gốc"></div></div>
          <div class="segment td-looks hidden" id="tdLooks"></div>
          <p class="tiny muted td-glhint hidden" id="tdGlHint">Kéo để xoay · lăn chuột hoặc chụm hai ngón để phóng to · bấm đúp để về hướng đã chọn</p>
          <p class="tiny muted mt" id="tdInfo">Đang tải ảnh gốc…</p>
          <button type="button" class="btn btn-sm hidden" id="tdCompare">Giữ để xem ảnh gốc</button>
          <div class="td-guard"><b>Giảm chói</b><div class="segment td-guard-seg" id="tdGuard"><button type="button" data-g="0">Tắt</button><button type="button" data-g="1">Vừa</button><button type="button" data-g="2">Mạnh</button></div></div>
          <p class="tiny muted" id="tdGuardNote">Trong trận game chiếu sáng thêm nên ảnh quá sáng sẽ trắng loá. Vừa = sáng ngang đồ gốc của game, Mạnh = dịu hơn đồ gốc.</p>
          <p class="tiny td-drift hidden" id="tdDrift"></p>
          <label class="td-mend hidden" id="tdMendRow"><input type="checkbox" id="tdMend"><span>Vá mảng đen do AI vẽ lệch</span></label></div>
        <div class="td-side">
          <div class="segment td-tabs"><button type="button" class="active" data-tab="mau">Đổi màu</button><button type="button" data-tab="dan">Dán ảnh</button><button type="button" data-tab="ai">Tự thiết kế (AI)</button></div>
          <div id="tdDan" class="stack hidden">
            <div class="td-step"><span class="num">1</span><div><b>Chọn ảnh của bạn</b><small id="tdPhotoNote">PNG nền trong suốt sẽ dán đúng viền hình</small></div>
              <input type="file" id="tdPhotoFile" accept="image/png,image/jpeg,image/webp" class="hidden"><button type="button" class="btn btn-brand btn-sm" id="tdPhotoPick">Thêm ảnh</button></div>
            <div class="td-step col"><div class="row"><span class="num">2</span><div><b>Chọn chỗ dán</b><small id="tdViewNote">Đang tải hình 3D của món…</small></div></div>
              <div class="segment td-views" id="tdViews"></div></div>
            <div class="td-step col" id="tdPEdit"><div class="row"><span class="num">3</span><div><b>Chỉnh trên khung xem trước</b><small>Kéo để dời · lăn chuột hoặc chụm hai ngón để phóng to / thu nhỏ</small></div></div>
              <label class="td-range"><span>Cỡ</span><input type="range" id="tdPSize" min="4" max="250" value="60"></label>
              <label class="td-range"><span>Xoay</span><input type="range" id="tdPRot" min="-180" max="180" value="0"></label>
              <div class="row td-prow"><button type="button" class="btn btn-sm" id="tdPCenter">Đặt giữa</button><button type="button" class="btn btn-sm" id="tdPFill">${part === "gloo" ? "Phủ kín mặt" : "Phủ kín"}</button><button type="button" class="btn btn-sm" id="tdPStretch">${part === "gloo" ? "Kéo vừa mặt" : "Kéo vừa"}</button><button type="button" class="btn btn-sm" id="tdPFlip">Lật ngang</button><button type="button" class="btn btn-sm btn-ghost" id="tdPDel">Bỏ ảnh này</button></div>
              <div class="hs-chips" id="tdLayers"></div></div>
            <p class="tiny muted" id="tdPNote">Chỉ phần hình nằm trên chỗ đã chọn được dán; chỗ khác của món giữ nguyên ảnh gốc, không lệch mảng.</p>
          </div>
          <div id="tdMau" class="stack">
            <div class="hs-chips td-presets" id="tdPresets"></div>
            ${[["hue", "Màu", -180, 180, 0], ["sat", "Độ đậm", 0, 200, 100], ["light", "Sáng", 40, 170, 100], ["contrast", "Tương phản", 50, 160, 100]]
    .map(([k, l, a, b, v]) => `<label class="td-range"><span>${l}</span><input type="range" data-k="${k}" min="${a}" max="${b}" value="${v}"></label>`).join("")}
            <p class="tiny muted">Kéo là thấy ngay. Muốn đổi hẳn hoạ tiết thì sang thẻ Tự thiết kế.</p>
          </div>
          <div id="tdAi" class="stack hidden">
            <div class="td-step"><span class="num">1</span><div><b>Tải ảnh gốc</b><small id="tdSize">PNG</small></div><a class="btn btn-sm" id="tdDown" download>Tải về</a></div>
            <div class="td-step col"><div class="row"><span class="num">2</span><div><b>Sửa ảnh bằng AI hoặc app</b><small>viết ý bạn muốn, web soạn lệnh</small></div></div>
              <textarea class="input" id="tdWish" rows="2" maxlength="300" placeholder="Ví dụ: áo đen viền đỏ, có rồng vàng ở lưng"></textarea>
              <div class="hs-chips" id="tdWishes"></div><div class="hs-chips" id="tdStyles"></div>
              <pre class="hs-prompt" id="tdPrompt"></pre>
              <button type="button" class="btn btn-block" id="tdCopy">Chép lệnh AI</button>
              <p class="tiny muted">Gửi ảnh gốc vừa tải TRƯỚC, rồi tới lệnh (muốn in hình riêng thì gửi thêm hình đó sau ảnh gốc). AI trả ảnh quảng cáo hay lệch mảng thì bảo nó làm lại.</p></div>
            <div class="td-step"><span class="num">3</span><div><b>Nhập ảnh đã sửa</b><small id="tdNeed">đúng kích thước ảnh gốc</small></div>
              <input type="file" id="tdFile" accept="image/png,image/jpeg,image/webp" class="hidden"><button type="button" class="btn btn-brand btn-sm" id="tdPick">Chọn ảnh</button></div>
          </div>
          <div class="row td-foot"><button type="button" class="btn btn-ghost" id="tdReset">Dùng ảnh gốc</button><button type="button" class="btn btn-brand grow" id="tdOk" disabled>Dùng thiết kế này</button></div>
        </div></div>`, { wide: true, onClose: () => st.gl?.dispose() });
    const q = (s) => $(s, m.el);
    const st = { orig: null, base: null, imported: "", p: { ...DEF, ...(current?.params || {}) }, w: 0, h: 0, style: 0, raf: 0, url: "",
      guard: guardLevel(current?.guard), cap: GLARE_CAP, gain: 1, bright: false, drift: null, fix: null, mend: false,
      tab: "mau", layers: [], act: -1, view: "", mesh: undefined, T: null, views: {}, vts: {}, flat: null, painted: 0, out: null,
      look: "", peek: "", meshP: null, gl: undefined };
    const cv = document.createElement("canvas");
    const g = cv.getContext("2d");
    const pv = document.createElement("canvas");          // khung xem trước của Dán ảnh (hình 3D theo hướng nhìn, hoặc ảnh phẳng)
    pv.width = pv.height = PASTE_R; pv.className = "td-pv";
    const pg = pv.getContext("2d");
    const gv = document.createElement("canvas");          // xem 3D xoay được (makeOrbit), có khi máy không có WebGL -> giữ pv
    gv.className = "td-gv hidden";
    gv.setAttribute("aria-label", "Món trên hình 3D. Kéo để xoay, lăn chuột hoặc chụm hai ngón để phóng to.");
    // đang xem bằng 3D xoay: thẻ Dán ảnh khi bấm "Xoay xem 3D", thẻ khác khi chọn một hướng (không phải Ảnh trải)
    const glOn = () => !!st.gl && (st.tab === "dan" ? !!st.peek : !!st.look && st.look !== "flat");
    const pasteCap = () => (st.guard === 0 ? 0 : st.guard === 2 ? GLARE_STRONG : st.cap);
    const paint = (showOrig) => {
      if (!st.base) return;
      if (showOrig) { g.putImageData(st.orig, 0, 0); drawPreview(st.orig, true); st.gl?.setImage(st.orig); return; }
      const src = st.mend && st.fix ? st.fix : st.base;
      let im = isDefault(st.p) ? src : adjust(src, st.p);
      st.gain = 1;
      // giảm chói cả ảnh chỉ khi chính ảnh nền đã đổi (đổi màu / ảnh AI); hình dán giảm chói riêng (composePaste) để phần còn lại giữ gốc
      if (st.guard && (st.imported || !isDefault(st.p))) { const r = tame(im, st.guard === 2 ? GLARE_STRONG : st.cap); im = r.img; st.gain = r.gain; }
      st.painted = 0;
      if (st.layers.some((L) => L.photo)) {
        const r = composePaste(im, st.layers, { T: st.T, vts: st.vts, cap: pasteCap() });
        im = r.img; st.painted = r.painted; st.shared = r.shared;
      }
      st.out = im;
      g.putImageData(im, 0, 0);
      drawPreview(im, false);
      st.gl?.setImage(im);
      pasteNote();
      showInfo();
    };
    // nút / chữ cập nhật ngay; chỉ việc vẽ lại ảnh mới chờ khung hình (tab đang ẩn không có khung hình, nút vẫn phải bấm được)
    const queue = () => { syncUi(); cancelAnimationFrame(st.raf); st.raf = requestAnimationFrame(() => paint(false)); };
    const hasPaste = () => st.layers.some((L) => L.photo);
    const changed = () => !!st.imported || !isDefault(st.p) || hasPaste();
    function showInfo() {
      const dim = (st.gain < 0.985 ? ` · đã giảm sáng ${Math.round((1 - st.gain) * 100)}% cho khỏi chói trong trận` : "") + (st.mend && st.fix ? " · đã vá mảng đen" : "")
        + (hasPaste() ? ` · đã dán ${st.layers.filter((L) => L.photo).length} ảnh` : "");
      q("#tdInfo").textContent = !st.base ? "" : st.imported ? `${name ? name + " · " : ""}đang xem ảnh bạn nhập (${st.w}×${st.h})${dim}` : `${name ? name + " · " : ""}${st.w}×${st.h} px${!isDefault(st.p) ? " · đã đổi màu" : hasPaste() ? "" : " · ảnh gốc"}${dim}`;
    }

    /* ---- Dán ảnh: khung xem trước + kéo / phóng / xoay */
    const viewList = () => {
      if (!st.T || !PASTE_3D[part]) return ["flat"];
      return (part === "top" ? ["front", "back", "left", "right"] : ["front", "back"]).filter((k) => st.views[k]).concat("flat");
    };
    const has3d = () => !!st.T && !!PASTE_3D[part] && Object.keys(st.views).length > 0;
    // Ảnh trải UV của nhiều món KHÔNG xếp như trên món thật (04/12/2026, áo "Anh" top_tshirt_f177471c: góc trên mảng lưng của ảnh nằm ở
    // tay áo) -> có hình 3D thì gọi rõ là "Ảnh trải" và mọi thẻ xem kết quả trên hình 3D.
    const viewName = (k) => (k === "flat" && has3d() ? "Ảnh trải" : (part === "top" ? VIEW_LABEL : VIEW_LABEL_2)[k] || VIEW_LABEL[k]);
    /** Hướng đang HIỆN trên khung xem: thẻ Dán ảnh = chỗ dán (hoặc hướng 3D đang xem thử khi dán trên ảnh trải); thẻ khác = st.look. */
    const shownView = () => (st.tab === "dan" ? (st.view === "flat" && st.peek ? st.peek : st.view) : st.look);
    function showStage() {
      if (!st.orig) return;
      const s = shownView(), gl = glOn(), on3d = !gl && (st.tab === "dan" || (!!s && s !== "flat"));
      cv.classList.toggle("hidden", gl || on3d); pv.classList.toggle("hidden", !on3d); gv.classList.toggle("hidden", !gl);
      q("#tdGlHint").classList.toggle("hidden", !gl);
      const box = q("#tdLooks");
      let opts = null, cur = "";
      if (has3d() && st.gl && st.tab === "dan") {          // Dán ảnh: chỉnh trên khung chiếu <-> xoay 3D xem thử
        opts = [["", st.view === "flat" ? "Chỉnh trên ảnh trải" : "Chỉnh chỗ dán"], ["3d", "Xoay xem 3D"]]; cur = st.peek ? "3d" : "";
      } else if (has3d() && (st.tab !== "dan" || st.view === "flat")) {
        opts = viewList().map((k) => [k, k === "flat" ? "Ảnh trải" : st.gl ? viewName(k) : "Xem " + viewName(k).toLowerCase()]);
        cur = st.tab === "dan" ? st.peek || "flat" : st.look || "flat";
      }
      box.classList.toggle("hidden", !opts);
      if (!opts) return;
      box.innerHTML = opts.map(([k, l]) => `<button type="button" data-k="${k}" class="${k === cur ? "active" : ""}">${esc(l)}</button>`).join("");
      $$("button", box).forEach((b) => b.onclick = () => {
        const k = b.dataset.k;
        if (st.tab === "dan") {
          st.peek = k === "flat" ? "" : k;
          if (st.gl && st.peek) st.gl.face(st.peek === "3d" ? (st.view !== "flat" ? st.view : "front") : st.peek);
        } else {
          st.look = k; st.lookPicked = true;
          if (st.gl && k !== "flat") st.gl.face(k);
        }
        showStage(); queue();
      });
    }
    /** Dựng khung 3D xoay (một lần, sau khi có lưới). Lỗi WebGL / không tải được three.js -> st.gl = null, giữ khung chiếu cũ. */
    async function ensureGl() {
      if (st.gl !== undefined || !st.mesh || !has3d()) return st.gl;
      st.gl = null;
      try {
        let rep = false;
        for (let i = 0; i < st.mesh.uv.length && !rep; i++) rep = st.mesh.uv[i] < -1e-3 || st.mesh.uv[i] > 1.001;   // UV lặp (tường keo)
        st.gl = await makeOrbit(gv, st.mesh, { repeat: rep });
        if (!m.el.isConnected) { st.gl.dispose(); return null; }
        st.gl.setImage(st.out || st.base);
        st.gl.face(st.tab === "dan" ? (st.view && st.view !== "flat" ? st.view : "front") : st.look && st.look !== "flat" ? st.look : "front", true);
      } catch (e) { console.warn("texdesign 3D", e); st.gl = null; }
      return st.gl;
    }
    /** Tải lưới 3D một lần (mọi thẻ dùng để xem kết quả trên món, thẻ Dán ảnh dùng để chiếu hình). */
    function loadMeshOnce() {
      return (st.meshP ||= (async () => {
        let mesh = null;
        try { mesh = loadMesh ? decodeMesh(await loadMesh()) : null; } catch { mesh = null; }
        st.mesh = mesh;
        if (mesh && PASTE_3D[part]) {
          try {
            st.T = texelMap(mesh, st.w, st.h);
            for (const k of part === "top" ? ["front", "back", "left", "right"] : ["front", "back"]) st.views[k] = viewOf(mesh, k);
          } catch { st.T = null; st.views = {}; }
        } else if (mesh) {
          try { st.T = texelMap(mesh, st.w, st.h); } catch { st.T = null; }
        }
      })());
    }
    function ensureView(k) {                       // dựng hướng nhìn + texel nhận hình lần đầu cần tới
      if (st.vts[k]) return true;
      if (k === "flat") {
        st.flat = flatTexels(st.orig, st.T); st.vts.flat = st.flat;
        return true;
      }
      if (!st.views[k] || !st.T) return false;
      st.vts[k] = viewTexels(st.T, st.views[k]);
      return true;
    }
    // flat: toạ độ "màn hình" = điểm ảnh / chiều cao ảnh (sx sang phải, sy lên trên), khung xem ôm cả ảnh
    const flatView = () => { const span = Math.max(st.w, st.h) / st.h; return { key: "flat", cx: st.w / st.h / 2, cy: -0.5, scale: PASTE_R / span }; };
    const curView = () => (st.view === "flat" ? flatView() : st.views[st.view]);
    function drawPreview(tex, orig) {
      const vk = shownView();
      if (glOn() || !vk || (st.tab !== "dan" && vk === "flat")) return;
      const R = PASTE_R, img = pg.createImageData(R, R), o = img.data, t = tex.data, W = tex.width, H = tex.height;
      const dim = st.tab === "dan" && vk === st.view && !orig;   // tô mờ chỗ không dán được: chỉ khi đang chọn chỗ dán
      if (vk === "flat") {
        const V = flatView(), ok = st.flat?.ok;
        for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) {
          const sx = (x + 0.5 - R / 2) / V.scale + V.cx, sy = V.cy - (y + 0.5 - R / 2) / V.scale;
          const tx = Math.floor(sx * H), ty = Math.floor(-sy * H);
          if (tx < 0 || ty < 0 || tx >= W || ty >= H) continue;
          const i = ty * W + tx, j = (y * R + x) * 4, k = ok && !ok[i] && dim ? 0.4 : 1;
          o[j] = t[i * 4] * k; o[j + 1] = t[i * 4 + 1] * k; o[j + 2] = t[i * 4 + 2] * k; o[j + 3] = 255;
        }
      } else {
        const V = st.views[vk];
        if (!V) return;
        for (let j = 0; j < R * R; j++) {
          if (!V.ok[j]) continue;
          const fu = V.tu[j] - Math.floor(V.tu[j]), fv = V.tv[j] - Math.floor(V.tv[j]);   // UV lặp (tường keo)
          const tx = Math.min(W - 1, Math.floor(fu * W)), ty = Math.min(H - 1, Math.floor(fv * H)), i = (ty * W + tx) * 4;
          const k = V.ok[j] === 1 && dim ? 0.4 : 1;             // phần không dán được ở hướng này (thân người khi chọn tay) tô mờ
          o[j * 4] = t[i] * k; o[j * 4 + 1] = t[i + 1] * k; o[j * 4 + 2] = t[i + 2] * k; o[j * 4 + 3] = 255;
        }
      }
      pg.putImageData(img, 0, 0);
      const L = st.layers[st.act];
      if (orig || st.tab !== "dan" || !L?.photo || L.view !== vk) return;
      const V = curView(), hw = L.w / 2, hh = L.w * (L.ar || L.photo.data.height / L.photo.data.width) / 2, cs = Math.cos(L.rot), sn = Math.sin(L.rot);
      const P = (lx, ly) => [(L.cx + lx * cs - ly * sn - V.cx) * V.scale + R / 2, R / 2 - (L.cy + lx * sn + ly * cs - V.cy) * V.scale];
      pg.save(); pg.setLineDash([6, 4]); pg.lineWidth = 1.5; pg.strokeStyle = "rgba(255,255,255,.9)"; pg.shadowColor = "rgba(0,0,0,.8)"; pg.shadowBlur = 2;
      pg.beginPath(); [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].forEach(([a, b], i) => { const [x, y] = P(a, b); i ? pg.lineTo(x, y) : pg.moveTo(x, y); });
      pg.closePath(); pg.stroke(); pg.restore();
    }
    function regionSpan(k) { ensureView(k); return (st.vts[k]._place ||= defaultPlace(st.vts[k], k, part) || { cx: 0, cy: 0, span: 0.3 }); }
    function placeLayer(L, k) {
      const d = regionSpan(k);
      L.view = k; L.cx = d.cx; L.cy = d.cy; L.rot = 0;
      const ar = L.photo.data.height / L.photo.data.width;
      L.w = k === "left" || k === "right" ? Math.min(d.span * 0.9, 0.12 / Math.max(ar, 0.3)) : d.span * 0.6;
      L.base = d.span; L.cache = null; L.fill = false; L.ar = null;
    }
    /** "Phủ kín mặt" / "Kéo vừa mặt" (04/12/2026, user: "ảnh lấp luôn đầy đủ full mỗi mặt của bom keo"): hình ôm trọn khung bao vùng
     *  nhận hình của hướng đang xem; phủ kín giữ tỉ lệ ảnh (cắt bớt phần thừa), kéo vừa giãn ảnh cho khít khung. */
    function fillLayer(L, stretch) {
      const b = viewBox(st.vts[L.view] || {});
      if (!b) return false;
      const bw = (b.x1 - b.x0) * 1.02, bh = (b.y1 - b.y0) * 1.02, ar = L.photo.data.height / L.photo.data.width;
      L.cx = (b.x0 + b.x1) / 2; L.cy = (b.y0 + b.y1) / 2; L.rot = 0; L.fill = true;
      if (stretch) { L.w = bw; L.ar = bh / bw; } else { L.ar = null; L.w = Math.max(bw, bh / ar); }
      return true;
    }
    function setView(k) {
      if (!ensureView(k)) return;
      st.view = k; st.peek = "";
      if (k !== "flat") st.look = k;                 // sang thẻ khác vẫn xem đúng hướng vừa dán
      const L = st.layers[st.act];
      if (L && L.view !== k) placeLayer(L, k);
      syncPaste(); queue();
    }
    function syncPaste() {
      const vs = viewList();
      q("#tdViews").innerHTML = vs.map((k) => `<button type="button" data-v="${k}" class="${k === st.view ? "active" : ""}">${esc(viewName(k))}</button>`).join("");
      $$("#tdViews button", m.el).forEach((b) => b.onclick = () => setView(b.dataset.v));
      const L = st.layers[st.act];
      q("#tdPEdit").classList.toggle("hidden", !L);
      if (L) {
        q("#tdPSize").value = Math.round(L.w / (L.base || 0.3) * 100);
        q("#tdPRot").value = Math.round(-L.rot * 180 / Math.PI);
      }
      q("#tdLayers").innerHTML = st.layers.length > 1 ? st.layers.map((x, i) => `<button type="button" data-i="${i}" class="${i === st.act ? "active" : ""}">Ảnh ${i + 1} · ${esc(viewName(x.view))}</button>`).join("") : "";
      $$("#tdLayers button", m.el).forEach((b) => b.onclick = () => { st.act = Number(b.dataset.i); setView(st.layers[st.act].view); });
      q("#tdPhotoPick").disabled = st.layers.length >= MAX_LAYERS || st.mesh === undefined;
      q("#tdPhotoPick").textContent = st.layers.length ? "Thêm ảnh khác" : "Chọn ảnh";
      if (st.mesh !== undefined) {
        q("#tdViewNote").textContent = st.view === "flat" ? (has3d() ? "Dán thẳng lên ảnh trải của món. Ảnh trải KHÔNG xếp giống trên món thật (một góc của mảng có thể nằm ở tay, vai…): muốn hình nằm đúng chỗ hãy chọn hướng 3D, bấm các nút Xem dưới khung để kiểm."
            : st.T ? "Dán thẳng lên ảnh trải phẳng: chỉ phần có lưới nhận hình." : "Món này chưa xem 3D được: dán thẳng lên ảnh trải phẳng, vùng nền tối không nhận hình.")
          : st.view === "left" || st.view === "right" ? "Nhìn từ bên cạnh: chỉ phần tay nhận hình (phần tô mờ giữ nguyên)."
          : part === "gloo" ? "Hình chiếu thẳng lên tường keo như máy chiếu, chạy liền qua các mảng của tường." : "Hình chiếu thẳng lên món như máy chiếu, chạy liền qua các đường may.";
      }
    }
    function pasteNote() {                         // gọi sau khi ghép (st.painted mới)
      const L = st.layers[st.act];
      q("#tdPNote").textContent = L?.photo && st.painted === 0 ? "Hình đang nằm ngoài món: kéo hình vào giữa hoặc bấm Đặt giữa."
        : st.shared > 0.05 * st.painted && st.shared > 200 ? (part === "gloo" ? "Tường keo này dùng chung một phần ảnh cho mặt trước và mặt sau (hoặc lặp ảnh hai nửa tường): chỗ dùng chung cũng hiện hình ở bên kia. Xem thử mặt kia trước khi dùng."
          : "Một phần hình nằm trên vùng ảnh món này dùng chung cho hai bên (ví dụ hai tay áo): bên kia cũng hiện hình, ngược chiều. Xem thử ở hướng kia trước khi dùng.")
        : "Chỉ phần hình nằm trên chỗ đã chọn được dán; chỗ khác của món giữ nguyên ảnh gốc, không lệch mảng.";
    }
    async function enterPaste() {
      if (!st.orig) return;
      if (st.mesh === undefined) {
        q("#tdViewNote").textContent = "Đang tải hình 3D của món…";
        await loadMeshOnce();
        if (!m.el.isConnected || st.tab !== "dan") return;
      }
      ensureGl().then(() => { if (m.el.isConnected) showStage(); });
      if (st.view) { syncPaste(); showStage(); queue(); return; }
      const vs = viewList();
      setView(st.lookPicked && st.look !== "flat" && vs.includes(st.look) ? st.look : part === "top" && vs.includes("back") ? "back" : vs[0]);
      showStage();
    }
    q("#tdPhotoPick").onclick = () => q("#tdPhotoFile").click();
    q("#tdPhotoFile").onchange = async (e) => {
      const f = e.target.files?.[0]; e.target.value = "";
      if (!f || !st.orig || !st.view) return;
      if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return toast("Chỉ nhận ảnh PNG, JPG hoặc WebP", "danger");
      if (st.layers.length >= MAX_LAYERS) return toast(`Mỗi mảnh dán tối đa ${MAX_LAYERS} ảnh`, "info");
      try {
        const photo = await photoData(f);
        const L = { photo, name: f.name || "ảnh", flip: false, cache: null };
        placeLayer(L, st.view);
        st.layers.push(L); st.act = st.layers.length - 1;
        syncPaste(); queue();
      } catch { toast("Không đọc được ảnh này, hãy thử ảnh khác", "danger", 6000); }
    };
    const act = () => st.layers[st.act];
    q("#tdPSize").oninput = (e) => { const L = act(); if (!L) return; L.w = Math.max(0.01, (L.base || 0.3) * Number(e.target.value) / 100); queue(); };
    q("#tdPRot").oninput = (e) => { const L = act(); if (!L) return; L.rot = -Number(e.target.value) * Math.PI / 180; queue(); };
    q("#tdPCenter").onclick = () => { const L = act(); if (!L) return; const d = regionSpan(L.view); L.cx = d.cx; L.cy = d.cy; syncPaste(); queue(); };
    q("#tdPFlip").onclick = () => { const L = act(); if (!L) return; L.flip = !L.flip; queue(); };
    for (const [id, stretch] of [["#tdPFill", false], ["#tdPStretch", true]]) {
      q(id).onclick = () => { const L = act(); if (!L || !fillLayer(L, stretch)) return; syncPaste(); queue(); };
    }
    q("#tdPDel").onclick = () => { if (st.act < 0) return; st.layers.splice(st.act, 1); st.act = st.layers.length - 1; syncPaste(); queue(); };
    // kéo bằng chuột / một ngón, chụm hai ngón = phóng + xoay, lăn chuột = phóng
    const ptr = new Map();
    let gest = null;
    const toView = (ev) => { const r = pv.getBoundingClientRect(), k = PASTE_R / r.width; return [(ev.clientX - r.left) * k, (ev.clientY - r.top) * k]; };
    pv.addEventListener("pointerdown", (ev) => {
      const L = act(); if (st.tab !== "dan" || !L || L.view !== st.view || shownView() !== L.view) return;
      pv.setPointerCapture(ev.pointerId); ptr.set(ev.pointerId, toView(ev)); gest = null; ev.preventDefault();
    });
    pv.addEventListener("pointermove", (ev) => {
      if (!ptr.has(ev.pointerId)) return;
      const L = act(), V = curView(); if (!L || !V) return;
      const prev = ptr.get(ev.pointerId), cur = toView(ev);
      ptr.set(ev.pointerId, cur);
      if (ptr.size === 1) { L.cx += (cur[0] - prev[0]) / V.scale; L.cy -= (cur[1] - prev[1]) / V.scale; }
      else if (ptr.size === 2) {
        const [a, b] = [...ptr.values()], dist = Math.hypot(b[0] - a[0], b[1] - a[1]), ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
        if (gest) { L.w = Math.max(0.01, L.w * dist / (gest.dist || dist)); L.rot -= ang - gest.ang; }
        gest = { dist, ang };
      }
      syncPaste(); queue();
    });
    const up = (ev) => { ptr.delete(ev.pointerId); gest = null; };
    pv.addEventListener("pointerup", up); pv.addEventListener("pointercancel", up);
    pv.addEventListener("wheel", (ev) => { const L = act(); if (st.tab !== "dan" || !L || L.view !== st.view || shownView() !== L.view) return; ev.preventDefault(); L.w = Math.max(0.01, L.w * Math.exp(-ev.deltaY * 0.0015)); syncPaste(); queue(); }, { passive: false });

    function syncUi() {
      $$(".td-range input[data-k]", m.el).forEach((r) => { r.value = st.p[r.dataset.k] ?? DEF[r.dataset.k]; });
      q("#tdOk").disabled = !st.base || !changed();
      $$("#tdGuard button", m.el).forEach((b) => b.classList.toggle("active", Number(b.dataset.g) === st.guard));
      const d = st.imported ? st.drift : null, warn = !!(d && d.drift);
      q("#tdDrift").classList.toggle("hidden", !warn);
      q("#tdMendRow").classList.toggle("hidden", !(warn && st.fix));
      q("#tdMend").checked = st.mend;
      if (warn) {
        q("#tdDrift").textContent = `Ảnh này vẽ lệch bố cục so với ảnh gốc (khoảng ${Math.max(1, Math.round(d.spillFrac * 100))}% ảnh nằm ra ngoài các mảng): trong game hoạ tiết sẽ lệch chỗ`
          + (st.fix ? ", viền món dễ dính mảng đen. Web đã vá các mảng đen đó; muốn chuẩn hơn hãy bảo AI làm lại và giữ đúng vị trí từng mảng." : ". Hãy bảo AI làm lại và giữ đúng vị trí từng mảng.");
      }
      showInfo();
    }
    $$("#tdGuard button", m.el).forEach((b) => b.onclick = () => { st.guard = Number(b.dataset.g); queue(); });
    q("#tdMend").onchange = (e) => { st.mend = e.target.checked; queue(); };
    q("#tdPresets").innerHTML = PRESETS.map(([n], i) => `<button type="button" data-i="${i}">${esc(n)}</button>`).join("");
    $$("#tdPresets button", m.el).forEach((b) => b.onclick = () => { st.p = { ...DEF, ...PRESETS[Number(b.dataset.i)][1] }; queue(); });
    $$(".td-range input[data-k]", m.el).forEach((r) => r.oninput = () => { st.p[r.dataset.k] = Number(r.value); queue(); });
    $$(".td-tabs button", m.el).forEach((b) => b.onclick = () => {
      $$(".td-tabs button", m.el).forEach((x) => x.classList.toggle("active", x === b));
      st.tab = b.dataset.tab;
      q("#tdMau").classList.toggle("hidden", st.tab !== "mau"); q("#tdAi").classList.toggle("hidden", st.tab !== "ai"); q("#tdDan").classList.toggle("hidden", st.tab !== "dan");
      // khung xem: thẻ Dán ảnh = chỗ dán; hai thẻ kia = hướng 3D đang chọn ở hàng "Xem …" (hoặc ảnh trải)
      if (st.gl && st.tab !== "dan" && st.look && st.look !== "flat") st.gl.face(st.look);
      showStage();
      if (st.tab === "dan") enterPaste(); else queue();
    });
    const cmp = q("#tdCompare");
    const hold = (on) => (e) => { e.preventDefault(); paint(on); };
    cmp.onpointerdown = hold(true); cmp.onpointerup = cmp.onpointerleave = cmp.onpointercancel = hold(false);

    const renderPrompt = () => { q("#tdPrompt").textContent = prompt({ part, wish: q("#tdWish").value, style: STYLES[st.style][1], w: st.w || 512, h: st.h || 512, bright: st.bright }); };
    const renderStyles = () => {
      q("#tdStyles").innerHTML = STYLES.map(([n], i) => `<button type="button" class="${i === st.style ? "active" : ""}" data-i="${i}">${esc(n)}</button>`).join("");
      $$("#tdStyles button", m.el).forEach((b) => b.onclick = () => { st.style = Number(b.dataset.i); renderStyles(); renderPrompt(); });
    };
    q("#tdWishes").innerHTML = WISHES.map((x) => `<button type="button">${esc(x)}</button>`).join("");
    $$("#tdWishes button", m.el).forEach((b) => b.onclick = () => { const t = q("#tdWish"); t.value = (t.value.trim() ? t.value.trim() + ", " : "") + b.textContent; renderPrompt(); t.focus(); });
    q("#tdWish").oninput = renderPrompt;
    q("#tdCopy").onclick = async () => {
      const text = q("#tdPrompt").textContent;
      try { await navigator.clipboard.writeText(text); }
      catch { const t = document.createElement("textarea"); t.value = text; document.body.appendChild(t); t.select(); document.execCommand("copy"); t.remove(); }
      toast("Đã chép lệnh. Gửi lệnh kèm ảnh gốc cho AI.", "success", 4000);
    };
    q("#tdPick").onclick = () => q("#tdFile").click();
    q("#tdFile").onchange = async (e) => {
      const f = e.target.files?.[0]; e.target.value = "";
      if (!f || !st.orig) return;
      if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return toast("Chỉ nhận ảnh PNG, JPG hoặc WebP", "danger");
      const url = URL.createObjectURL(f);
      try {
        const im = await loadImage(url);
        const iw = im.naturalWidth, ih = im.naturalHeight;
        if (Math.abs(iw / ih - st.w / st.h) > 0.02) throw new Error(`Ảnh ${iw}×${ih} sai tỉ lệ. Ảnh gốc là ${st.w}×${st.h}: bảo AI giữ nguyên kích thước rồi nhập lại.`);
        st.base = toImageData(im, st.w, st.h); st.imported = f.name || "ảnh"; st.p = { ...DEF };
        st.drift = layoutDrift(st.orig, st.base);
        st.fix = st.drift.mendable ? mendEdges(st.orig, st.base, st.drift) : null; st.mend = !!st.fix;
        queue();
        if (st.drift.drift) toast(st.fix ? "Ảnh này vẽ lệch bố cục so với ảnh gốc. Web đã vá các mảng đen ở viền, xem ghi chú dưới ảnh." : "Ảnh này vẽ lệch bố cục so với ảnh gốc, xem ghi chú dưới ảnh.", "info", 7000);
        else toast(iw === st.w && ih === st.h ? "Đã nhập ảnh" : `Ảnh ${iw}×${ih} đã được thu về đúng ${st.w}×${st.h}`, "success", 4000);
      } catch (err) { toast(/tỉ lệ/.test(err.message) ? err.message : "Không đọc được ảnh này, hãy thử ảnh khác", "danger", 7000); }
      finally { URL.revokeObjectURL(url); }
    };
    q("#tdReset").onclick = () => { m.close(); onDone && onDone(null); };
    q("#tdOk").onclick = () => {
      paint(false);
      const data = encodeForSend(cv);
      if (!data) return toast("Ảnh quá nặng để gửi, hãy thử ảnh ít chi tiết hơn", "danger");
      m.close();
      // có hình dán thì thiết kế là CẢ ảnh (params null): mở lại sẽ thấy ảnh này làm nền và dán thêm được
      const pasted = hasPaste();
      onDone && onDone({ data, w: st.w, h: st.h, params: st.imported || pasted ? null : { ...st.p }, guard: st.guard, mend: !!(st.mend && st.fix),
        how: pasted ? "dán ảnh" : st.imported ? "ảnh của bạn" : "đổi màu" });
    };
    renderStyles(); renderPrompt();

    try {
      const src = await loadOriginal();
      st.url = typeof src === "string" ? src : URL.createObjectURL(src);
      const im = await loadImage(st.url);
      if (!m.el.isConnected) return;
      st.w = im.naturalWidth; st.h = im.naturalHeight;
      cv.width = st.w; cv.height = st.h;
      st.orig = toImageData(im, st.w, st.h); st.base = st.orig;
      const op = lumP95(st.orig);
      st.cap = Math.max(GLARE_CAP, op);   // món gốc vốn sáng hơn ngưỡng thì cho sáng bằng món gốc
      st.bright = op >= BRIGHT_ITEM;
      if (st.bright) q("#tdGuardNote").textContent = "Món này màu sáng: trong trận game chiếu sáng thêm nên nó luôn sáng hơn ở sảnh, kể cả đồ gốc. Muốn dịu hơn hãy chọn Mạnh, hoặc thiết kế tông màu đậm.";
      if (current?.data && !current.params) {           // sửa tiếp ảnh đã nhập lần trước
        try { st.base = toImageData(await loadImage(current.data), st.w, st.h); st.imported = "ảnh"; } catch { st.base = st.orig; }
      }
      q("#tdStage").innerHTML = ""; q("#tdStage").append(cv, pv, gv);
      showStage();
      q("#tdSize").textContent = `PNG ${st.w}×${st.h}`; q("#tdNeed").textContent = `${st.w}×${st.h} px (khác cỡ nhưng đúng tỉ lệ thì web tự thu)`;
      const a = q("#tdDown"); a.href = st.url; a.download = `${(name || "anh_goc").replace(/[^\p{L}\p{N}]+/gu, "_").slice(0, 40)}_${st.w}x${st.h}.png`;
      cmp.classList.remove("hidden");
      renderPrompt(); paint(false); syncUi();
      if (st.tab === "dan") enterPaste();
      else if (loadMesh && PASTE_3D[part]) {               // tải hình 3D ngay: mọi thẻ xem kết quả trên món thật, không chỉ ảnh trải
        loadMeshOnce().then(async () => {
          if (!m.el.isConnected || !has3d()) return;
          if (!st.look) st.look = st.views.front ? "front" : viewList()[0];
          await ensureGl();
          if (!m.el.isConnected || st.tab === "dan") return;
          showStage(); queue();
        });
      }
    } catch (e) {
      q("#tdStage").innerHTML = `<div class="empty">${esc(e.message || "Không tải được ảnh gốc của món này")}</div>`;
      q("#tdInfo").textContent = "";
    }
  }

  // ---- Studio: thiết kế một món trong kho (API /api/design/*). Món có nhiều mảnh ảnh màu (áo + tay áo…) thì cho chọn mảnh.
  const partOf = (family) => { const f = String(family || "").toLowerCase(); return /top/.test(f) ? "top" : /bottom/.test(f) ? "bottom" : /hair|head|hat/.test(f) ? "hair" : /shoe/.test(f) ? "shoe" : /acc|mask|face/.test(f) ? "face" : /bag/.test(f) ? "bag" : "other"; };
  async function fetchBlob(url) {            // ảnh gốc cần đăng nhập -> không gắn thẳng vào <img src>
    const res = await fetch(url, { headers: MSFF.token ? { Authorization: "Bearer " + MSFF.token } : {}, credentials: "same-origin" });
    if (!res.ok) { let msg = ""; try { msg = (await res.json()).error; } catch { /* không phải JSON */ } throw new Error(msg || "Chưa lấy được ảnh gốc của món này, thử lại sau"); }
    return res.blob();
  }
  const fetchOriginal = (item, file) => fetchBlob(`/api/design/original?item=${encodeURIComponent(item)}&file=${encodeURIComponent(file)}`);
  /** get(file) -> thiết kế đang dùng của mảnh đó (hoặc null); set(file, design | null) khi người dùng chốt / bỏ. design = { item, file, id, data, params, how, w, h }.
   *  via (Mod lẻ, món trong kho game gốc): { pieces(): {name, pieces: [{file, w, h}]}, original(file): Blob, upload(file, image): {id}, mesh?(file): payload | null };
   *  không có = API Studio theo `item`.
   *  part: loại món cho lệnh AI (top / bottom / hair / shoe / face); không có thì suy từ family. */
  async function forItem({ item = "", family = "", part = "", get, set, via = null, self = false }) {
    const io = via || {
      pieces: () => MSFF.api(`/api/design/pieces?item=${encodeURIComponent(item)}`),
      original: (file) => fetchOriginal(item, file),
      upload: (file, image) => MSFF.api("/api/design/upload", { method: "POST", body: { item, file, image } }),
      mesh: (file) => MSFF.api(`/api/design/mesh?item=${encodeURIComponent(item)}&file=${encodeURIComponent(file)}`).then((r) => r.mesh || null),
    };
    let info;
    try { info = await io.pieces(); }
    catch (e) { return toast(e.message, "danger"); }
    const pieces = info.pieces || [];
    if (!pieces.length) return toast("Món này không có ảnh màu riêng để thiết kế", "info", 5000);
    const openPiece = (p, label) => open({
      title: `Thiết kế riêng${info.name ? " · " + info.name : ""}`, part: part || partOf(info.family || family), name: label ? `${info.name} (${label})` : info.name,
      loadOriginal: () => io.original(p.file), loadMesh: io.mesh ? () => io.mesh(p.file) : null, current: get(p.file),
      onDone: async (d) => {
        if (!d) return set(p.file, null);
        try {
          const r = await io.upload(p.file, d.data);
          set(p.file, { ...d, item, file: p.file, id: r.id });
          toast("Đã lưu thiết kế. Bấm Tạo file để ghép.", "success", 5000);
        } catch (e) { toast(e.message || "Chưa lưu được thiết kế, hãy thử lại", "danger", 7000); }
      },
    });
    if (pieces.length === 1) return openPiece(pieces[0], "");
    // Mảnh đầu = mảnh lớn nhất (phần chính của món). Mảnh phụ (lông, kính, phụ kiện đi kèm) có nhân vật không dùng tới:
    // máy chủ báo lại khi tạo file (engine texdesign.unused), nên ở đây nói trước để người dùng sửa mảnh chính trước.
    // bom keo: ảnh `3P_*` là quả keo cầm trên tay, còn lại là tường keo (engine itemdesign._graph_diffuses xếp tường trước)
    const label = (i) => (part === "gloo" ? (/^3p_/i.test(pieces[i].file) ? "Quả keo trên tay" : i === 0 ? "Tường keo" : `Tường keo ${i + 1}`)
      : i === 0 ? "Mảnh chính" : `Mảnh phụ ${i}`);
    const m = modal(`<div class="modal-head"><h3>Chọn mảnh để thiết kế</h3><button class="modal-close" data-close>×</button></div>
      <p class="small muted">${esc(info.name || "Món này")} có ${pieces.length} mảnh ảnh màu. Mỗi mảnh thiết kế riêng, mảnh không sửa giữ ảnh gốc. ${self ? "Chọn mảnh có hình giống món bạn đang mặc trong game (món có bản màu khác thì mỗi bản là một mảnh)."
        : `Mảnh phụ ${via ? "có khi không ghép được vào món đang có" : "có nhân vật không dùng tới"}, nên hãy sửa mảnh chính trước.`}</p>
      <div class="td-pieces">${pieces.map((p, i) => `<button type="button" class="td-piece" data-i="${i}"><span class="td-piece-img" data-i="${i}"></span>
        <b>${label(i)}</b><small>${p.w}×${p.h} px</small>${get(p.file) ? `<span class="td-badge">Đã thiết kế</span>` : ""}</button>`).join("")}</div>`);
    $$(".td-piece", m.el).forEach((b) => b.onclick = () => { const i = Number(b.dataset.i); m.close(); openPiece(pieces[i], label(i).toLowerCase()); });
    pieces.forEach(async (p, i) => {              // ảnh xem trước từng mảnh (để biết mảnh nào là áo, mảnh nào là phụ kiện)
      try {
        const cur = get(p.file);
        const url = cur?.data || URL.createObjectURL(await io.original(p.file));
        const box = $(`.td-piece-img[data-i="${i}"]`, m.el);
        if (box) box.innerHTML = `<img src="${url}" alt="">`;
      } catch { /* không có ảnh xem trước vẫn chọn được */ }
    });
  }

  MSFF.texDesign = { open, forItem, fetchOriginal, fetchBlob, partOf, prompt, adjust, tame, lumP95, layoutDrift, mendEdges, GLARE_CAP, GLARE_STRONG, PART_RULES, PARTS, STYLES, PRESETS,
    paste: { decodeMesh, texelMap, viewOf, viewTexels, defaultPlace, composePaste, flatTexels, VIEWS } };
})();
