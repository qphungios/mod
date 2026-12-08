/* Mod skin súng: (1) súng đang có -> (2) skin muốn thành. Bước 2 chọn được loại khác: hình đổi, đạn và động tác giữ của súng đang có. */
(async function () {
  const { $, $$, esc, fmtBytes, toast, modal, api, boot, onUser, requireLogin, refreshMe } = MSFF;
  const cfg = await boot();
  const embedded = MSFF.skinFFEmbed;
  const gcfg = cfg.site.guns || { enabled: true, buildCost: cfg.site.buildCost, soundCost: cfg.site.buildCost };
  const state = {
    edition: localStorage.getItem("msff_ed") || "ffth",
    // iOS: kho ffth_ios (24/10) + ffmax_ios (25/10) -> chọn được cả 2 bản game như Android
    platform: embedded ? "android" : (localStorage.getItem("msff_plat") || "android"),
    // srcAuto: ô "Súng muốn thành" chưa do người dùng chọn -> mặc định Súng độc lạ (05/12/2026, user: "cái này hay mà ít ai để ý")
    gun: localStorage.getItem("msff_gun") || "", srcGun: "", srcAuto: true, step: "to", to: null, from: null, lv: null, review: false,
    sound: localStorage.getItem("msff_gunsnd") !== "off", q: "", cat: null, ready: false,
    // gộp mod: id file súng đã tạo (cùng bản game) để ghép thêm súng này vào; mine = danh sách file súng của user
    merge: "", mine: [], mergeTouched: false,
  };
  const editions = cfg.editions.filter((e) => !e.hidden);
  if (!editions.some((e) => e.key === state.edition)) state.edition = editions[0]?.key || "ffth";
  const edShort = (k) => cfg.editions.find((e) => e.key === k)?.short || k;
  const skinOf = (id) => state.cat?.skins.find((s) => s.id === id) || null;
  // cấp súng nâng cấp: nhãn theo CẤP TRONG GAME ("Lv.3–5"; bundle chỉ có 3–4 model cho 7–8 cấp), catalog cũ chỉ có số
  const LV_RE = /\s*·\s*Lv\.[\d–-]+$/;
  const lvLabel = (s) => s.lvLabel || `Lv.${s.lv}`;
  const lvNums = (s) => (lvLabel(s).match(/\d+/g) || [String(s.lv)]).map(Number);
  const lvRange = (levels) => { const n = levels.flatMap(lvNums); const a = Math.min(...n), b = Math.max(...n); return a === b ? `Lv.${a}` : `Lv.${a}–${b}`; };
  const iosOn = () => state.platform === "ios";
  const crossGuns = () => { const a = skinOf(state.to), b = skinOf(state.from); return !!(a?.gun && b?.gun && a.gun !== b.gun); };
  const soundEligible = () => !crossGuns() && state.edition === "ffmax" && !!state.cat?.sound && !!skinOf(state.from)?.sound;
  const soundOn = () => soundEligible() && state.sound;
  // Cùng cặp súng đã tạo trong hạn tải lại: bật/tắt tiếng không tính lại 2 xu.
  // Đã có bản không tiếng thì thêm tiếng chỉ tính phần chênh. Chưa đăng nhập thì hiện giá đủ.
  function standalonePriors() {
    if (!MSFF.user || !state.to || !state.from) return [];
    return (state.mine || []).filter((b) => {
      if (b.edition !== state.edition || b.platform !== state.platform || b.mergeOf) return false;
      const pairs = b.gunPairs || [];
      return pairs.length === 1 && pairs[0].from === state.from && pairs[0].to === state.to;
    });
  }
  function pairPrice(wantSound) {
    const plain = gcfg.buildCost || 0;
    const snd = gcfg.soundCost || 0;
    const full = wantSound ? snd : plain;
    if (state.merge) return full;
    const priors = standalonePriors();
    if (!priors.length) return full;
    const hadSound = priors.some((b) => (b.gunPairs || []).some((p) => p.sound));
    const hadPlain = priors.some((b) => (b.gunPairs || []).every((p) => !p.sound));
    if (wantSound) {
      if (hadSound) return 0;
      if (hadPlain) return Math.max(0, snd - plain);
    } else if (hadPlain || hadSound) return 0;
    return full;
  }
  const cost = () => soundEligible() ? pairPrice(!!state.sound) : (gcfg.buildCost || 0);
  const costText = () => (cost() ? `${cost()} xu` : "miễn phí");
  const renderCost = () => { const b = $("#costBadge"); if (b) b.textContent = costText(); };

  renderFooter();
  $("#platSel").closest(".field").classList.toggle("hidden", embedded);
  const note = $("#gunNote");
  if (gcfg.note) { note.textContent = gcfg.note; note.classList.remove("hidden"); }
  if (gcfg.enabled === false) { note.textContent = "Mod skin súng đang tạm tắt."; note.classList.remove("hidden"); }

  // ---------- nạp catalog theo bản game
  async function loadCatalog() {
    state.ready = false;
    $("#items").classList.add("is-loading");
    $("#items").innerHTML = Array.from({ length: 8 }, () => `<div class="item skel" aria-hidden="true"><div class="thumb sk"></div><div class="name sk"></div></div>`).join("");
    const r = await api(`/api/guns/catalog?edition=${encodeURIComponent(state.edition)}&platform=${encodeURIComponent(state.platform)}&v=${Number(cfg.catalogRev) || 0}&g=3&ev=${Number(cfg.site.engine) || 0}&n=fav1`);
    state.cat = r;
    if (!r.guns.some((g) => g.key === state.gun && g.code !== "odd")) state.gun = r.guns.find((g) => g.key === "awm")?.key || r.guns.find((g) => g.code !== "odd")?.key || "";
    if (state.srcAuto) state.srcGun = defaultSrcGun();
    else if (state.srcGun && !r.guns.some((g) => g.key === state.srcGun)) state.srcGun = "";
    // lựa chọn cũ không còn ở bản này -> bỏ
    if (state.to && !(skinOf(state.to)?.dst)) state.to = null;
    if (state.from && !(skinOf(state.from)?.src)) state.from = null;
    state.ready = true;
    renderAll();
  }
  // Đề xuất mặc định cho ô "Súng muốn thành": Súng độc lạ nếu bản game / nền tảng này có, không thì cùng loại súng đang có.
  const defaultSrcGun = () => (state.cat?.guns || []).find((g) => g.code === "odd" && g.n > 0)?.key || "";
  function renderAll() { renderSelects(); renderSteps(); renderItems(); renderPicks(); }

  function renderSelects() {
    const opt = (k, label, cur, dis = false) => `<option value="${esc(k)}" ${k === cur ? "selected" : ""} ${dis ? "disabled" : ""}>${esc(label)}</option>`;
    const iosGuns = !!(cfg.site.ios?.enabled && gcfg.ios !== false);
    $("#platSel").innerHTML = (cfg.platforms || [{ key: "android", name: "Android" }, { key: "ios", name: "iOS" }])
      .map((p) => opt(p.key, p.key === "ios" && !iosGuns ? `${p.name} (sắp có)` : p.name, state.platform, p.key === "ios" && !iosGuns)).join("");
    $("#edSel").innerHTML = editions.map((e) => opt(e.key, e.short, state.edition)).join("");
    const groups = {};
    for (const g of state.cat?.guns || []) (groups[g.codeLabel] ||= []).push(g);
    const gunOpts = (cur, hideOdd) => Object.entries(groups).map(([lbl, gs]) => {
      const rows = hideOdd ? gs.filter((g) => g.code !== "odd") : gs;
      if (!rows.length) return "";
      return `<optgroup label="${esc(lbl)}">${rows.map((g) => opt(g.key, `${g.label} (${g.n})`, cur)).join("")}</optgroup>`;
    }).join("");
    $("#gunSel").innerHTML = gunOpts(state.gun, true);
    const srcSel = $("#srcGunSel");
    if (srcSel) srcSel.innerHTML = gunOpts(state.srcGun || state.gun);
  }
  $("#edSel").onchange = (e) => { state.edition = e.target.value; localStorage.setItem("msff_ed", state.edition); loadCatalog(); renderMerge(); };
  $("#platSel").onchange = (e) => {
    state.platform = embedded ? "android" : e.target.value;
    if (!embedded) localStorage.setItem("msff_plat", state.platform);
    loadCatalog(); renderMerge();
  };
  $("#gunSel").onchange = (e) => { state.gun = e.target.value; localStorage.setItem("msff_gun", state.gun); state.srcAuto = true; state.srcGun = defaultSrcGun(); state.to = state.from = null; state.step = "to"; state.q = ""; state.review = false; renderSelects(); renderSteps(); renderItems(); renderPicks(); };
  $("#srcGunSel").onchange = (e) => {
    const next = e.target.value;
    state.srcAuto = false;
    state.srcGun = next === state.gun ? "" : next;
    state.from = null;
    state.q = "";
    state.review = false;
    if (state.srcGun) state.step = "from";
    renderSteps(); renderItems(); renderPicks();
  };
  $$("#steps .step").forEach((b) => b.onclick = () => showList(b.dataset.step));
  $("#changeBtn").onclick = () => showList("from");
  $("#search").oninput = (e) => { state.q = e.target.value; renderItems(); };

  const narrow = () => matchMedia("(max-width:980px)").matches;
  const motion = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
  // Điện thoại: chọn xong bước 2 thì giấu danh sách, kéo phần tạo file lên. Bấm bước hoặc “Đổi lựa chọn” để mở lại.
  function applyReview(scroll) {
    const pair = !!(state.to && state.from && state.to !== state.from);
    if (!pair) state.review = false;
    document.body.classList.toggle("pick-ready", !!(state.review && pair));
    if (scroll && state.review && pair && narrow()) requestAnimationFrame(() => $("#buildBtn")?.scrollIntoView({ behavior: motion(), block: "end" }));
  }
  function showList(step) {
    const was = state.review;
    if (step) state.step = step;
    state.review = false;
    document.body.classList.remove("pick-ready");
    renderSteps(); renderItems(); renderPicks();
    if (was && narrow()) requestAnimationFrame(() => $("#steps")?.scrollIntoView({ behavior: motion(), block: "start" }));
  }
  function renderSteps() {
    const to = skinOf(state.to), from = skinOf(state.from);
    $$("#steps .step").forEach((b) => {
      const k = b.dataset.step;
      b.classList.toggle("active", !state.review && k === state.step);
      b.classList.toggle("done", k === "to" ? !!to : !!from);
    });
    const wantKey = state.srcGun || state.gun;
    const wantLabel = state.cat?.guns?.find((g) => g.key === wantKey)?.label || "";
    const other = !!(state.srcGun && state.srcGun !== state.gun);
    $("#toSub").textContent = to ? to.name : "chọn skin đang dùng trong game";
    $("#fromSub").textContent = from ? from.name : (other ? `chọn skin ${wantLabel}` : "skin muốn nhìn thấy trong game");
    const hint = $("#crossHint");
    if (hint) hint.innerHTML = other
      ? `Đang đổi sang <b>${esc(wantLabel)}</b>. Hình và hiệu ứng là skin ${esc(wantLabel)}. Súng đang có vẫn bắn, nạp đạn và làm động tác của loại đó.`
      : "Muốn đổi sang loại khác thì chọn ở ô <b>Súng muốn thành</b>. Ví dụ đang có UMP, chọn M1887: hình và hiệu ứng là M1887, bắn và nạp đạn vẫn là UMP.";
  }

  // nhóm các cấp súng nâng cấp thành 1 thẻ (chọn cấp bên cột phải); nguồn mặc định = cấp cao nhất.
  // useQuery=false: cả loại súng, để nhãn Yêu thích không đổi khi đang gõ tìm (giống Studio).
  function cards(useQuery = true) {
    const want = state.step;           // "to": skin làm đích (dst) | "from": skin có model làm nguồn (src)
    const gun = want === "to" ? state.gun : (state.srcGun || state.gun);
    const list = (state.cat?.skins || []).filter((s) => s.gun === gun && (want === "to" ? s.dst : s.src));
    const qRaw = useQuery ? state.q.trim().toLowerCase() : "";
    const q = qRaw.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");
    const fold = (s) => (s || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");
    const byBase = new Map();
    for (const s of list) {
      if (q && !fold(s.name).includes(q) && !fold(s.en).includes(q) && !s.id.includes(qRaw)) continue;
      const key = s.evo ? `evo:${s.base}` : s.id;     // "evo:" để không trùng skin thường cùng tên (scar_shark vs scar_shark1..4)
      // Cấp cao nhất thường chỉ làm nguồn (Lv.8). Đếm cả cấp đó cho thẻ, kể cả khi bước "đang có" không hiện cấp đó.
      const linePicks = !s.evo ? (Number(s.picks) || 0) : (state.cat?.skins || []).reduce((n, x) => n + (x.gun === s.gun && x.evo && x.base === s.base ? (Number(x.picks) || 0) : 0), 0);
      const g = byBase.get(key) || { key, name: s.evo ? s.name.replace(LV_RE, "") : s.name, icon: s.icon, rare: s.rare, evo: s.evo, levels: [], sound: false, size: 0, picks: linePicks };
      g.levels.push(s);
      g.sound ||= !!s.sound;
      const sz = want === "to" ? (s.dstOwn || s.dstSize) : (s.srcOwn || s.srcSize);
      if (sz > g.size) g.size = sz;
      if (!g.icon && s.icon) g.icon = s.icon;
      byBase.set(key, g);
    }
    for (const g of byBase.values()) g.levels.sort((a, b) => a.lv - b.lv);
    return [...byBase.values()].sort((a, b) => (b.picks || 0) - (a.picks || 0) || (b.evo - a.evo) || a.name.localeCompare(b.name, "vi"));
  }
  function renderItems() {
    const fav = new Set(cards(false).filter((g) => g.picks > 0).slice(0, 3).map((g) => g.key));
    const list = cards();
    const cur = state.step === "to" ? skinOf(state.to) : skinOf(state.from);
    const curKey = cur ? (cur.evo ? `evo:${cur.base}` : cur.id) : null;
    const wantKey = state.srcGun || state.gun;
    const wantLabel = state.cat?.guns?.find((g) => g.key === wantKey)?.label || "";
    const otherType = state.step === "from" && wantKey !== state.gun;
    $("#listTitle").textContent = state.step === "to" ? "súng bạn ĐANG CÓ trong game" : (otherType ? `skin ${wantLabel} muốn đổi thành` : "skin muốn đổi thành");
    $("#items").innerHTML = list.map((g) => `<div class="item ${g.key === curKey ? "active" : ""}" data-key="${esc(g.key)}" title="${esc(g.levels.map((l) => l.id).join(", "))}">
        <div class="thumb">${g.icon ? `<img loading="lazy" width="256" height="256" src="${esc(g.icon)}" alt="" data-miss>` : `<span class="ph">không ảnh</span>`}
          ${g.evo ? `<span class="vfx" title="Súng nâng cấp: có hiệu ứng trên súng">EVO</span>` : ""}${fav.has(g.key) ? `<span class="rb">Yêu thích</span>` : ""}
          ${(state.step === "to" ? g.levels[0] : g.levels[g.levels.length - 1]).ico ? `<span class="vfx ico" title="Có icon gốc — ô súng trong game đổi theo icon này">ICON</span>` : ""}
          ${g.evo ? `<span class="lv">${esc(lvRange(state.cat.skins.filter((x) => x.evo && x.base === g.levels[0].base)))}</span>` : ""}
          ${g.rare ? `<i class="rare rare-${esc(g.rare)}"></i>` : ""}</div>
        <div class="bar"></div>
        <div class="name">${esc(g.name)}</div>${state.step === "from" && g.sound && state.edition === "ffmax" ? `<div class="snd">🔊 có tiếng trong trận</div>` : ""}${g.size ? `<div class="snd muted" title="${esc(state.step === "to" ? "Dung lượng riêng của súng này trong file gốc." : "Dung lượng riêng của skin muốn thành.")}">${fmtBytes(g.size)}</div>` : ""}
        <span class="tick">✓</span></div>`).join("");
    $("#items").classList.remove("is-loading");
    const empty = $("#itemsEmpty");
    empty.textContent = state.q.trim() ? "Không thấy skin khớp từ khoá này." : "Không có skin nào.";
    empty.classList.toggle("hidden", !!list.length);
    $$("#items .item").forEach((el) => el.onclick = () => {
      const g = list.find((x) => x.key === el.dataset.key);
      const pickId = state.step === "to" ? g.levels[0].id : g.levels[g.levels.length - 1].id;   // đích: cấp thấp nhất (hay sở hữu); nguồn: cấp cao nhất
      const was = state.review;
      if (state.step === "to") {
        state.to = state.to && g.levels.some((l) => l.id === state.to) ? null : pickId;
        if (state.to && !state.from) state.step = "from";
      } else {
        state.from = state.from && g.levels.some((l) => l.id === state.from) ? null : pickId;
        if (state.from === state.to) { state.from = null; toast("Chọn skin khác với súng đang có.", "warn", 4000); }
      }
      const pair = !!(state.to && state.from && state.to !== state.from);
      state.review = state.step === "from" || pair ? pair : state.review;
      if (!pair) state.review = false;
      renderSteps(); renderItems(); renderPicks({ scroll: state.review && !was });
      if (was && !state.review && narrow()) requestAnimationFrame(() => $("#steps")?.scrollIntoView({ behavior: motion(), block: "start" }));
    });
  }

  // ---------- cột phải: 2 dòng chọn (có đổi cấp), tiếng, giá
  function levelSeg(which, s) {
    const all = (state.cat.skins || []).filter((x) => x.base === s.base && x.evo).sort((a, b) => a.lv - b.lv);
    const ok = (x) => (which === "to" ? x.dst : x.src);
    if (all.filter(ok).length < 2) return "";
    // cấp cao nhất (vd Lv.7) thường chỉ có hiệu ứng/xem trước, model trong trận dùng chung cấp dưới -> không làm đích được
    const top = [...all].reverse().find((x) => x.dst);
    return `<div class="lv-seg" data-which="${which}">${all.map((x) => ok(x)
      ? `<button data-id="${esc(x.id)}" class="${x.id === s.id ? "active" : ""}">${esc(lvLabel(x))}</button>`
      : `<button disabled title="${esc(`Cấp này dùng chung model trong trận với ${top ? lvLabel(top) : "cấp dưới"} — đang có súng ${lvLabel(x)} thì chọn ${top ? lvLabel(top) : "cấp dưới"}.`)}">${esc(lvLabel(x))}</button>`).join("")}</div>`;
  }
  function renderPicks(opts) {
    const to = skinOf(state.to), from = skinOf(state.from);
    const row = (lbl, s, which) => s
      ? `<div class="pick">${s.icon ? `<img src="${esc(s.icon)}" alt="" data-miss>` : `<span class="ph"></span>`}
          <div style="min-width:0"><div class="lbl">${lbl}</div><div class="nm">${esc(s.name)}</div>${levelSeg(which, s)}</div>
          ${MSFF.view3d ? MSFF.view3d.button(`data-v3d="${which}"`) : ""}<button class="x" data-which="${which}" title="Bỏ">×</button></div>`
      : `<div class="pick"><span class="ph"></span><div><div class="lbl">${lbl}</div><div class="nm muted">chưa chọn</div></div></div>`;
    $("#pickList").innerHTML = row("1 · Súng đang có", to, "to") + row("2 · Đổi thành", from, "from");
    $$("#pickList .x").forEach((b) => b.onclick = () => { state[b.dataset.which] = null; showList(b.dataset.which); });
    $$("#pickList .lv-seg button").forEach((b) => b.onclick = () => { state[b.closest(".lv-seg").dataset.which] = b.dataset.id; renderSteps(); renderPicks(); });
    // Xem 3D (04/12/2026, public/js/view3d.js): xoay xem súng đang có / skin muốn thành trước khi tạo file; cấp đang chọn của súng nâng cấp
    $$("#pickList [data-v3d]").forEach((b) => b.onclick = () => {
      const s = skinOf(state[b.dataset.v3d]);
      if (s) MSFF.view3d.open({ title: s.name, icon: s.icon, sub: b.dataset.v3d === "to" ? "Súng bạn đang có" : "Skin muốn đổi thành",
        vfx: cfg.site.vfx3d !== false,      // hiệu ứng mô phỏng (vfx3d.js, 04/12 đêm); tắt: cfg.site.vfx3d = false
        url: `/api/preview3d/gun?edition=${encodeURIComponent(state.edition)}&skin=${encodeURIComponent(s.id)}` });
    });
    const warns = [];
    if (to && from && to.id === from.id) warns.push("Hai skin trùng nhau.");
    if (to && from && to.gun && from.gun && to.gun !== from.gun) warns.push(`Khác loại: hình và hiệu ứng là “${from.name}”. “${to.name}” vẫn bắn, nạp đạn và làm động tác của loại đó. Tiếng trong trận giữ nguyên.`);
    if (state.platform !== "ios" && from && !from.ico) warns.push(`“${from.name}” không có icon gốc trong src → ô súng trong game giữ icon cũ. Chỉ skin có nhãn ICON mới đổi icon.`);
    if (from?.evo && from.lv >= 1) warns.push(`Lấy ${lvLabel(from)}: model + hiệu ứng trên súng của cấp này. Lửa nòng / hạ gục / ống ngắm trong trận vẫn theo cấp súng bạn đang sở hữu.`);
    if (to && from && to.dstSize && to.dstSize < 1.5e6 && (from.evo || (from.srcSize && from.srcSize > to.dstSize))) warns.push(`“${to.name}” hơi chật. Hình súng giữ nguyên, họa tiết có thể mờ hơn một chút.`);
    else if (to && from && to.dstSize && to.dstSize < 3.5e6 && (from.evo || from.srcSize > 8e6)) warns.push(`“${to.name}” có thể không chứa hết skin này. Nếu không tạo được, chọn súng đang có khác hoặc cấp thấp hơn.`);
    if (from?.odd && to?.dstOwn && to.dstSize > to.dstOwn * 1.4) warns.push(`“${to.name}” chiếm ${fmtBytes(to.dstOwn)} trong file. Skin nặng có thể được thu bớt chi tiết cho vừa.`);
    $("#warnBox").innerHTML = warns.map((w) => `<div class="notice small">${esc(w)}</div>`).join("");
    renderMerge();
    // tiếng súng trong trận (FF MAX, nguồn có clip tiếng riêng, kho đã có bank Wwise)
    const sf = $("#soundField");
    const canSound = soundEligible();
    sf.classList.toggle("hidden", !canSound);
    if (canSound) {
      const gunLabel = state.cat.guns.find((g) => g.key === state.gun)?.label || "súng loại này";
      const onPrice = pairPrice(true), offPrice = pairPrice(false);
      $$("#soundSeg button").forEach((b) => b.classList.toggle("active", (b.dataset.v === "on") === !!state.sound));
      const pay = state.sound ? onPrice : offPrice;
      const full = state.sound ? (gcfg.soundCost || 0) : (gcfg.buildCost || 0);
      const anim = "Trong game bật Cài đặt → Hiển thị → Hoạt ảnh (Full HD).";
      const priceLine = (n) => n ? `Giá ${n} xu/lần (file thường ${gcfg.buildCost || 0} xu).` : "Lần này không trừ xu.";
      let hint = state.sound
        ? (pay === 0
          ? `Cặp súng này đã có bản tiếng. Bấm Tạo file để lấy lại, không trừ xu. ${anim}`
          : pay < full
            ? `Đã có bản không tiếng. Thêm tiếng trong trận tốn thêm ${pay} xu. ${anim}`
            : `Kèm bundle âm thanh trong trận: mọi ${gunLabel} nổ tiếng của “${from.name.replace(LV_RE, "")}”. ${anim} ${priceLine(pay)}`)
        : (pay === 0
          ? "Cặp súng này đã tạo rồi. Bản không tiếng lấy lại không trừ xu."
          : `Chỉ đổi hình và hiệu ứng. Súng giữ tiếng gốc trong trận. Giá ${gcfg.buildCost ? gcfg.buildCost + " xu" : "miễn phí"}.`);
      if (state.merge && standalonePriors().length) hint += " Chọn “Tạo file mới” ở mục gộp thì bản đã trả không bị tính lại 2 xu.";
      $("#soundHint").textContent = hint;
    }
    renderCost();
    $("#buildBtn").disabled = !(to && from && to.id !== from.id) || cfg.site.maintenance || gcfg.enabled === false || !!state.mergeBlocked;
    $("#buildHint").textContent = cfg.site.maintenance ? "Web đang bảo trì."
      : (iosOn() ? "iOS: dán file bằng Filza vào Documents/contentcache/Optional/ios/gameassetbundles (hướng dẫn trong zip). " : "")
        + `Tải lại file đã tạo miễn phí trong ${cfg.site.freeRedownloadHours} giờ ở mục File đã tạo. File tạo trước bản sửa phải tạo mới, nút Tải lại không đổi.`;
    applyReview(!!opts?.scroll);
  }
  $$("#soundSeg button").forEach((b) => b.onclick = () => { state.sound = b.dataset.v === "on"; localStorage.setItem("msff_gunsnd", state.sound ? "on" : "off"); renderPicks(); });
  $("#clearBtn").onclick = () => { state.to = state.from = null; showList("to"); };

  // ---------- gộp mod: chọn 1 file súng đã tạo (cùng bản game) để ghép thêm súng này vào (zip mới chứa mọi súng)
  async function loadMine() {
    if (!MSFF.user) { state.mine = []; renderMerge(); return; }
    try {
      const r = await api("/api/me/builds");
      state.mine = (r.rows || []).filter((b) => b.kind === "gun" && b.status === "ok" && b.canDownload);
    } catch { state.mine = []; }
    renderMerge();
  }
  // Logic game: nhiều skin súng nằm chung 1 gói dữ liệu (bundle); mod tiếng dùng chung 1 bundle âm thanh. Mỗi file mod
  // ghi đè trọn gói -> 2 file sửa cùng gói thì file dán sau đè file trước (súng của file trước mất mod). Vì vậy: mỗi file
  // = TRỌN BỘ súng muốn dùng cùng lúc; súng mới thì "thêm vào file đã có" (zip mới chứa cả súng cũ), mặc định chọn sẵn.
  const mergeList = () => state.mine.filter((b) => b.edition === state.edition && b.platform === state.platform);
  const pairName = (p) => skinOf(p.to)?.name || p.to;
  // vì sao KHÔNG thêm được vào file b (cùng luật với server planGunBuild) -> chuỗi lý do hoặc ""
  function mergeBlock(b, to, from) {
    const pairs = b.gunPairs || [];
    if (pairs.length >= 12) return "file đã đủ 12 súng";
    for (const p of pairs) {
      if (p.to === to.id) return `“${to.name}” đã có trong file này`;
      if (!to.bundle || p.bundle !== to.bundle) continue;
      if (from && p.from === from.id) return `“${from.name}” đã được dùng cho “${pairName(p)}” cùng gói dữ liệu — mỗi skin nguồn chỉ ghép 1 lần/gói`;
      const pd = skinOf(p.to);
      if (to.evo && pd?.evo && pd.base === to.base) return `“${pairName(p)}” trong file cùng nhóm nâng cấp (chung model) — mỗi nhóm chỉ ghép 1 cấp`;
      if (p.from === to.id) return `“${to.name}” đang là skin nguồn của “${pairName(p)}” trong file`;
    }
    return "";
  }
  // file KHÁC (không gộp vào) cũng sửa gói dữ liệu của súng đích / cũng có bundle tiếng -> dán cả 2 sẽ đè nhau
  function replacedIds(list) {
    const ids = new Set();
    for (const b of list) if (b.mergeOf) ids.add(b.mergeOf);
    return ids;
  }
  function clashFiles(to, list, exceptId) {
    const old = replacedIds(list);
    return list.filter((b) => b.id !== exceptId && !old.has(b.id) && (b.gunPairs || []).some((p) => (to.bundle && p.bundle === to.bundle) || (soundOn() && p.sound)));
  }
  function lostGuns(b, to) {
    return (b.gunPairs || []).filter((p) => (to.bundle && p.bundle === to.bundle) || (soundOn() && p.sound)).map((p) => pairName(p) + (p.sound && soundOn() ? " (tiếng)" : ""));
  }
  function renderMerge() {
    const list = mergeList();
    const f = $("#mergeField");
    state.mergeBlocked = "";
    f.classList.toggle("hidden", !list.length);
    if (!list.length) { state.merge = ""; $("#mergeWarn").innerHTML = ""; return; }
    const to = skinOf(state.to), from = skinOf(state.from);
    if (state.merge && !list.some((b) => b.id === state.merge)) state.merge = "";
    // user chưa tự chọn: mặc định thêm vào file mới nhất còn thêm được (an toàn: không mất súng cũ); hết file -> file mới
    if (!state.mergeTouched) {
      const curOk = state.merge && list.some((b) => b.id === state.merge && !(to && mergeBlock(b, to, from)));
      if (!curOk) state.merge = (list.find((b) => !to || !mergeBlock(b, to, from)) || { id: "" }).id;
    }
    const name = (b) => `${(b.outfit || []).length} súng: ${(b.outfit || []).map((n) => n.split(" → ")[0]).join(", ")}`.slice(0, 80);
    $("#mergeSel").innerHTML = list.slice(0, 20).map((b) => {
      const block = to ? mergeBlock(b, to, from) : "";
      return `<option value="${esc(b.id)}" ${b.id === state.merge ? "selected" : ""} ${block ? "disabled" : ""}>Thêm vào file ${esc(name(b))}${block ? " — không thêm được" : ""}</option>`;
    }).join("") + `<option value="" ${!state.merge ? "selected" : ""}>Tạo file mới, chỉ có súng này</option>`;
    const cur = list.find((b) => b.id === state.merge);
    const block = cur && to ? mergeBlock(cur, to, from) : "";
    const hint = [];
    if (cur) {
      hint.push(block
        ? `Không thêm được vào file này: ${block}. Hãy chọn file khác hoặc “Tạo file mới”.`
        : `Zip mới = ${cur.outfit.length} súng cũ + súng này (${cur.outfit.length + 1} súng, dán 1 lần là đủ, file cũ không cần dán nữa). Giá vẫn tính 1 súng.`);
    } else {
      hint.push("Mỗi lần tạo chỉ ghép 1 súng. Muốn dùng nhiều súng cùng lúc: chọn “Thêm vào file…” để zip mới chứa cả súng cũ.");
    }
    state.mergeBlocked = block;
    $("#mergeHint").textContent = hint.join(" ");
    // cảnh báo đè file: file khác của bạn cũng sửa gói dữ liệu này / cũng có tiếng
    const clash = to && from ? clashFiles(to, list, block ? "" : state.merge) : [];
    const box = (html) => `<div class="notice small mt" style="border-color:#e0a800">⚠ ${html}</div>`;
    let clashHtml = "";
    if (clash.length === 1) {
      const b = clash[0];
      const lost = lostGuns(b, to);
      const canMerge = !mergeBlock(b, to, from);
      clashHtml = box(`File “${esc(b.label)}” của bạn cũng sửa ${soundOn() && lost.some((n) => n.endsWith("(tiếng)")) ? "bundle âm thanh / " : ""}gói dữ liệu chứa “${esc(to.name)}”. Dán cả 2 file thì file dán sau <b>đè</b> file trước — mất mod: ${esc(lost.join(", "))}. ${canMerge ? "Nên chọn “Thêm vào file” đó ở trên để 1 zip có đủ súng." : "Không thêm vào file đó được (" + esc(mergeBlock(b, to, from)) + ") → file mới sẽ thay thế, hãy dán file mới và bỏ file cũ."}`);
    } else if (clash.length > 1) {
      const names = [...new Set(clash.flatMap((b) => lostGuns(b, to)))].filter(Boolean);
      const shown = names.slice(0, 6);
      const extra = names.length > shown.length ? ` và ${names.length - shown.length} súng nữa` : "";
      const soundBit = soundOn() && names.some((n) => n.endsWith("(tiếng)")) ? "bundle âm thanh hoặc " : "";
      const canMerge = clash.some((b) => !mergeBlock(b, to, from));
      clashHtml = box(`Có ${clash.length} file khác cũng sửa ${soundBit}gói dữ liệu chứa “${esc(to.name)}”. Dán nhiều file thì file dán sau <b>đè</b> file trước — mất mod: ${esc(shown.join(", "))}${esc(extra)}. ${canMerge ? "Chọn “Thêm vào file” ở trên để gộp thành 1 zip, rồi chỉ dán file mới." : "Hãy chỉ dán file mới và bỏ các file cũ."}`);
    }
    $("#mergeWarn").innerHTML = clashHtml;
  }
  $("#mergeSel").onchange = (e) => { state.merge = e.target.value; state.mergeTouched = true; renderPicks(); };

  // ---------- build
  $("#buildBtn").onclick = async () => {
    if (!requireLogin()) return;
    const u = MSFF.user, need = cost();
    if (!u.isAdmin && u.coins < need) {
      modal(`<div class="modal-head"><h3>Không đủ xu</h3><button class="modal-close" data-close>×</button></div>
        <p>Bạn có <b>${u.coins}</b> xu, cần <b>${need}</b> xu để tạo file${soundOn() ? " có tiếng súng trong trận" : ""}.</p>
        ${soundOn() && u.coins >= (gcfg.buildCost || 0) ? `<p class="muted small">Tắt “Tiếng súng trong trận” thì chỉ tốn ${gcfg.buildCost || 0} xu.</p>` : ""}
        <div class="row mt"><a class="btn btn-brand" href="/earn">Kiếm xu miễn phí</a><a class="btn" href="/topup">Nạp xu</a></div>`);
      return;
    }
    const btn = $("#buildBtn"); btn.disabled = true; btn.innerHTML = `<span class="spin"></span> Đang tạo…`;
    const m = modal(`<div class="modal-head"><h3>Đang tạo file</h3></div>
      <div class="build-wait"><div class="build-spin" role="status" aria-label="Đang xử lí file"></div>
        <p class="muted small" id="_st">Đang ghép skin súng${soundOn() ? " + vá bank âm thanh" : ""}${state.merge ? " + gộp vào file đã tạo" : ""}… thường 20–90 giây. Máy chủ đang bận thì trang tự chờ.</p></div>`);
    try {
      const r = await api("/api/guns/build", { method: "POST", retryBusy: 3, onBusy: () => { const p = $("#_st", m.el); if (p) p.textContent = "Máy chủ đang ghép file khác. Trang vẫn chờ, không cần bấm lại."; }, body: { edition: state.edition, platform: state.platform, from: state.from, to: state.to, sound: !!soundOn(), mergeId: state.merge || "" } });
      m.close();
      await refreshMe();
      showResult(r);
      loadMine().then(() => { if (state.mine.some((b) => b.id === r.buildId)) { state.merge = r.buildId; renderMerge(); } renderPicks(); });
    } catch (e) {
      m.close();
      if (e.extra?.busy) toast("Máy chủ vẫn đang ghép file khác. Bấm Tạo file thêm lần nữa — không mất xu.", "", 7000);
      else toast(e.message, "danger", 7000);
      if (e.extra?.log) console.warn(e.extra.log);
      refreshMe();
    } finally {
      btn.disabled = false; btn.innerHTML = `Tạo file <span class="badge" id="costBadge" style="background:rgba(255,255,255,.2);color:#fff">${costText()}</span>`;
      renderPicks();
    }
  };

  function showResult(r) {
    if (MSFF.appInstallResult && MSFF.appInstallResult(r, state.edition, "súng")) return;
    MSFF.downloadGeneratedFile(r);
    const g = cfg.site.guideVideo;
    const links = g && typeof g === "object" ? { android: String(g.android || "").trim(), ios: String(g.ios || "").trim() } : { android: String(g || "").trim(), ios: "" };
    const guide = iosOn() ? links.ios : links.android;
    const play = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5-11-6.5z"/></svg>`;
    const paste = iosOn()
      ? `Vào game xem ${r.pairs > 1 ? "các súng này" : "súng này"} trong kho một lần (để game tải dữ liệu súng) → thoát game → dùng <b>Filza</b> dán file vào đúng thư mục <code>Documents/contentcache/Optional/ios/gameassetbundles</code> của Free Fire (xem “Lưu ý khi dán bằng Filza.txt” trong zip) → mở lại game.`
      : `Vào game xem ${r.pairs > 1 ? "các súng này" : "súng này"} trong kho một lần (để game tải dữ liệu súng) → thoát game → dán file theo đúng thư mục trong zip → mở lại game.`;
    const box = modal(`<div class="modal-head"><h3>Xong! File của bạn đã sẵn sàng</h3><button class="modal-close" data-close>×</button></div>
      <div class="kv"><dt>Tên</dt><dd>${esc(r.filename)}</dd><dt>Súng</dt><dd>${(r.names || []).map((n) => `<div>${esc(n)}</div>`).join("")}</dd><dt>Dung lượng</dt><dd>${fmtBytes(r.size)}</dd><dt>Chi phí</dt><dd>Miễn phí</dd>${r.cached ? `<dt></dt><dd class="muted">dùng lại bản đã tạo trước đó</dd>` : ""}</div>
      ${(r.report?.notes || []).map((n) => `<div class="notice small mt" style="border-color:#e0a800">⚠ ${esc(n)}</div>`).join("")}
      <div class="notice small mt">${paste}${(r.files || 0) > 1 ? ` Zip có <b>${r.files} file</b> (${r.pairs > 1 ? `${r.pairs} súng` : "bundle súng"}${r.sound ? " + bundle âm thanh" : ""}), dán hết.` : ""}</div>
      ${r.pairs > 1 ? `<div class="notice small mt">File này đã gộp <b>${r.pairs} súng</b>. Muốn thêm súng nữa: chọn súng tiếp theo, mục “Gộp vào file súng đã tạo” đã trỏ sẵn vào file này.</div>` : `<div class="tiny muted mt">Muốn thêm súng khác vào cùng file (tránh file sau đè file trước)? Chọn súng tiếp theo rồi ở mục “Gộp vào file súng đã tạo” chọn file này.</div>`}
      <a class="btn btn-brand btn-lg btn-block mt" href="${esc(r.url)}" download="${esc(r.filename)}">Tải ${esc(r.filename)}</a>
      <p class="tiny faint mt">Link tải có hạn 10 phút; tải lại miễn phí trong ${cfg.site.freeRedownloadHours} giờ tại <a href="/builds" class="link">File đã tạo</a>.</p>
      ${guide ? `<div class="guide-row mt"><a class="btn guide-video" href="${esc(guide)}" target="_blank" rel="noopener">${play}Video hướng dẫn cài${iosOn() ? " (iOS)" : ""}</a></div>` : ""}`);
    return box;
  }

  function renderFooter() {
    const c = (cfg.site.contacts || []).filter((x) => x.value);
    $("#footer").innerHTML = c.length ? `<span class="row">${c.map((x) => `<a href="${esc(x.value)}" target="_blank" rel="noopener">${esc(x.label)}</a>`).join("")}</span>` : "";
    $("#footer").classList.toggle("hidden", !c.length);
  }

  onUser(() => { renderPicks(); loadMine(); });
  loadCatalog().catch((e) => { $("#items").innerHTML = `<div class="empty">${esc(e.message)}</div>`; $("#items").classList.remove("is-loading"); });
})();
