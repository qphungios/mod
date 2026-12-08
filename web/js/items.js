/* Mod lẻ: chọn loại item -> (1) item đang có (đích) -> (2) item muốn thành (nguồn, cùng loại) -> tạo file (Android, TH/MAX) */
(async function () {
  const { $, $$, esc, fmtBytes, toast, modal, api, boot, onUser, requireLogin, refreshMe } = MSFF;
  const cfg = await boot();
  const icfg = cfg.site.items || { enabled: true, buildCost: cfg.site.buildCost };
  const state = {
    edition: localStorage.getItem("msff_ed") || "ffth",
    platform: localStorage.getItem("msff_plat") || "android",   // iOS (26/10): kho ffth_ios | ffmax_ios
    cat: localStorage.getItem("msff_icat") || "fist", group: "", step: "to", to: null, from: null, q: "", data: null, ready: false, review: false,
    design: { key: "", pieces: {} },
    merge: "", mine: [], mergeTouched: false, mergeBlocked: "",
    fxOnly: localStorage.getItem("msff_ifx") === "1",      // bước 1: chỉ hiện item đang có CÓ hiệu ứng/âm thanh riêng
  };
  const editions = cfg.editions.filter((e) => !e.hidden);
  if (!editions.some((e) => e.key === state.edition)) state.edition = editions[0]?.key || "ffth";
  const GROUP_LABEL = { vehicle: "Loại xe", gender: "Giới tính nhân vật", pet: "Loại pet" };
  const GROUP_OPT = {
    male: "Nam", female: "Nữ",
    motobike: "Xe máy", roadster: "Xe thể thao (Lamborghini, McLaren)", tutu: "Xe tuk-tuk", horse: "Ngựa",
    jeep: "Xe Jeep", monster_truck: "Xe tải quái vật", suv: "Xe SUV", amphibian: "Xe lội nước",
  };
  const HS_KINDS = [["avatar", "Ảnh đại diện"], ["banner", "Nền thẻ tên"], ["pin", "Khuy cài"]];
  const catOf = (k) => state.data?.categories.find((c) => c.key === k) || null;
  // Ba lô kiểu mới + kiểu cũ (UMA) là hai mục ở server, một mục trên web. Bước 2 lấy nguồn theo mục thật của item đang có.
  const MERGED = { backpack: ["backpack", "w_bag"] };
  const mergedInto = (k) => Object.keys(MERGED).find((m) => m !== k && MERGED[m].includes(k) && catOf(m)) || "";
  const tabCats = (k = state.cat) => (MERGED[k] ? MERGED[k].filter((x) => catOf(x)) : [k]);
  const toItem = () => state.data?.items.find((s) => s.id === state.to && s.dst && tabCats().includes(s.cat)) || null;
  const srcCat = () => toItem()?.cat || tabCats()[0];
  const fromItem = () => state.data?.items.find((s) => s.id === state.from && s.cat === srcCat()) || null;
  const iosOn = () => state.platform === "ios";
  // ---- Thiết kế riêng (02/12/2026 bản 278, public/js/texdesign.js): người dùng sửa ảnh màu của món MUỐN ĐỔI THÀNH (áo / quần /
  // tóc-mũ / giày / mặt nạ). state.design = { key: bản game|nền tảng|loại|món, pieces: { tên mảnh: thiết kế } }; đổi món / bản
  // game thì thiết kế cũ bỏ (ảnh gốc khác nhau).
  // gloo (04/12/2026, user: "bom keo ở phần mod lẻ… dán ảnh lên bom keo chỉnh sửa các kiểu"): trừ nguồn ảo (keo mini / thấp,
  // gamemod.VIRTUAL_GLOOS: không có bundle, engine dựng lại tường nên không có ảnh màu để sửa).
  const DESIGN_CATS = { w_top: "top", w_bottom: "bottom", w_hair: "hair", w_shoe: "shoe", w_face: "face", gloo: "gloo" };
  const virtualGloo = (it) => it.cat === "gloo" && it.dst === false && !(it.bundles || []).length;
  const designOn = (from) => !!(from && DESIGN_CATS[from.cat] && !from.fistbag && !from.xbag && !virtualGloo(from) && cfg.site.design?.enabled !== false && MSFF.texDesign);
  // Thiết kế tại chỗ (03/12/2026 bản 281, user: "thiết kế lên item user đang có thay vì đổi qua item khác rồi mới thiết kế", như
  // Ảnh hồ sơ): from === to là hợp lệ khi món đó thiết kế được — file chỉ đổi ảnh màu của chính món đang có.
  const selfOk = (to = toItem()) => !!(to && to.src && designOn(to));
  const isSelf = () => !!(state.to && state.from === state.to && selfOk());
  const pairReady = () => !!(state.to && state.from && (state.to !== state.from || selfOk()));
  const designKeyNow = () => [state.edition, state.platform, srcCat(), state.from || "", state.from && state.from === state.to ? "self" : ""].join("|");
  const designPieces = () => {
    if (state.design.key !== designKeyNow()) state.design = { key: designKeyNow(), pieces: {} };
    return state.design.pieces;
  };
  function openDesign() {
    const from = fromItem();
    if (!designOn(from) || !requireLogin()) return;
    const self = isSelf();      // thiết kế tại chỗ: máy chủ liệt kê mảnh từ mọi gói dữ liệu của món (self=1)
    const q = `edition=${encodeURIComponent(state.edition)}&platform=${encodeURIComponent(state.platform)}&cat=${encodeURIComponent(from.cat)}&skin=${encodeURIComponent(from.id)}${self ? "&self=1" : ""}`;
    const key = designKeyNow();
    MSFF.texDesign.forItem({
      item: from.id, part: DESIGN_CATS[from.cat], self,
      via: {
        pieces: () => api(`/api/design/item/pieces?${q}`),
        original: (name) => MSFF.texDesign.fetchBlob(`/api/design/item/original?${q}&name=${encodeURIComponent(name)}`),
        upload: (name, image) => api("/api/design/item/upload", { method: "POST", body: { edition: state.edition, platform: state.platform, cat: from.cat, skin: from.id, name, image, ...(self ? { self: 1 } : {}) } }),
        mesh: (name) => api(`/api/design/item/mesh?${q}&name=${encodeURIComponent(name)}`).then((r) => r.mesh || null),   // Dán ảnh (04/12/2026)
      },
      get: (name) => (state.design.key === key ? state.design.pieces[name] : null) || null,
      set: (name, d) => {
        if (designKeyNow() !== key) return;          // người dùng đã đổi món trong lúc hộp thiết kế mở
        const ps = designPieces();
        if (d) {
          if (!ps[name] && Object.keys(ps).length >= 6) return toast("Mỗi lần tạo tối đa 6 mảnh thiết kế riêng", "danger");
          ps[name] = d;
        } else delete ps[name];
        renderPicks();
      },
    });
  }
  // Xem 3D có chuyển động (04/12/2026, public/js/motion3d.js + /api/motion/item): hành động / xuất hiện chạy trên nhân vật mẫu.
  // "Xuất hiện" (groupanim) TẮT mặc định: quét 04/12 có 116 / 122 đoạn dời gốc rất xa (bay vào từ trời, nhân vật dời 150 đơn vị,
  // blackdress đẩy đầu lên ~19.000) — game có camera riêng, khung xem không giống game. Bật thử: cfg.site.motion3dGroup = true.
  const MOTION_CATS = new Set(["emote", ...(cfg.site.motion3dGroup === true ? ["groupanim"] : [])]);
  const motionGenders = (s) => ["male", "female"].filter((g) => !(s.kinds || []).length || (s.kinds || []).includes(`anim_${g}`));
  const motionOn = (s) => !!(s && MOTION_CATS.has(s.cat) && MSFF.motion3d && cfg.site.motion3d !== false && motionGenders(s).length);
  function openMotion(s) {
    if (!motionOn(s)) return;
    const gs = motionGenders(s);
    const q = (g) => `edition=${encodeURIComponent(state.edition)}&platform=${encodeURIComponent(state.platform)}&cat=${encodeURIComponent(s.cat)}&skin=${encodeURIComponent(s.id)}&gender=${g}`;
    if (s.cat === "emote" && emoteOn()) return openEmote(s, gs, q);
    MSFF.motion3d.open({ title: s.name, sub: `${catOf(s.cat)?.label || ""} · chỉ động tác, đạo cụ / hiệu ứng / âm thanh có trong game`, gender: gs[0], genders: gs,
      clip: (g) => (MSFF.motion3d.fetchClip ? MSFF.motion3d.fetchClip(`/api/motion/item?${q(g)}`, api) : api(`/api/motion/item?${q(g)}`).then((r) => r.clip || null)) });
  }
  // Xem 3D xoay được (04/12/2026, public/js/view3d.js + /api/preview3d/item): món dạng prefab — khớp lib/preview3d.PREVIEW_ITEM_CATS.
  // Nguồn ghép đặc biệt: nắm đấm / ba lô mới trên mục Ba lô có hình (máy chủ đổi id), Final Shot là hiệu ứng, keo mini / thấp là nguồn ảo.
  // 06/12/2026: + "parachute" (Dù, PLAN_XEM_3D D9) — khớp lib/preview3d.PREVIEW_ITEM_CATS
  const VIEW3D_CATS = new Set(["gloo", "grenade", "lootbox", "vehicle", "skyboard", "skywing", "backpack", "pet", "fist", "w_bag", "parachute"]);
  const viewOn = (s) => !!(s && MSFF.view3d && cfg.site.view3d !== false && VIEW3D_CATS.has(s.cat) && !virtualGloo(s)
    && !String(s.id).startsWith("finalshot_") && (s.cat !== "w_bag" || /^(fist|bag)_/.test(String(s.id))));
  function openView3d(s, which) {
    if (!viewOn(s)) return;
    MSFF.view3d.open({ title: s.name, icon: s.icon, sub: `${catOf(s.cat)?.label || ""} · ${which === "to" ? "item đang có" : "muốn đổi thành"}`,
      vfx: cfg.site.vfx3d !== false,        // hiệu ứng mô phỏng (vfx3d.js, 04/12 đêm); tắt: cfg.site.vfx3d = false
      url: `/api/preview3d/item?edition=${encodeURIComponent(state.edition)}&platform=${encodeURIComponent(state.platform)}&cat=${encodeURIComponent(s.cat)}&skin=${encodeURIComponent(s.id)}` });
  }
  // Trang phục mặc lên nhân vật mẫu (05/12/2026, PLAN_XEM_3D.md D1): áo / quần / tóc-mũ / giày / mặt nạ của kho game mặc trên
  // Alok (món nam) / Kapella (món nữ) trong khung Xem 3D của Studio (public/js/outfit3d.js + /api/preview3d/wear,
  // engine/outfit/wearview.py). Thiết kế riêng đang có của món "Đổi thành" hiện ngay trên hình. Tắt: cfg.site.wear3d = false.
  // w_bag (Ba lô kiểu cũ, 05/12 D3) là slot UMA như trang phục; id "fist_* / bag_*" ở mục đó là nguồn ghép prefab -> không mặc được
  const WEAR_CATS = new Set(["w_top", "w_bottom", "w_hair", "w_shoe", "w_face", "w_bag"]);
  const WV = "1";                                  // = WEAR3D_VER (lib/preview3d.js)
  const o3dOk = () => !!(MSFF.outfit3d && cfg.site.wear3d !== false && cfg.site.outfit3d?.enabled !== false);
  const aliasId = (s) => /^(fist|bag)_/.test(String(s.id));
  const wearOn = (s) => !!(s && WEAR_CATS.has(s.cat) && !(s.cat === "w_bag" && aliasId(s)) && o3dOk());
  const wearFam = (s) => (s.cat === "w_face" ? (/_(head|face)_/i.test(s.id) ? "Head" : "Accessory")
    : { w_top: "Top", w_bottom: "Bottom", w_hair: "Hair", w_shoe: "Shoe", w_bag: "Bag" }[s.cat]);
  const qsOf = (s) => `edition=${encodeURIComponent(state.edition)}&platform=${encodeURIComponent(state.platform)}&cat=${encodeURIComponent(s.cat)}&skin=${encodeURIComponent(s.id)}`;
  const wearUrl = (s) => `/api/preview3d/wear?${qsOf(s)}&v=${WV}`;
  const wearChar = (s) => (/^female/i.test(s.id) ? "kapella" : "alok");
  // Món TREO THEO XƯƠNG (05/12, PLAN_XEM_3D.md D3, /api/preview3d/attach -> engine vfxview.attach_vfx): nắm đấm trên hai tay (+ nút
  // "Đánh thử"), ba lô / ba lô kiểu cũ trên lưng Alok — lưới model + hiệu ứng neo theo tên xương. Tắt: cfg.site.attach3d = false.
  const ATTACH_CATS = new Set(["fist", "backpack", "w_bag"]);
  const AV = "1";                                  // = ATTACH3D_VER (lib/preview3d.js)
  const attachOn = (s) => !!(s && ATTACH_CATS.has(s.cat) && cfg.site.attach3d !== false && o3dOk());
  const attachUrl = (s) => `/api/preview3d/attach?${qsOf(s)}&v=${AV}`;
  const isFist = (s) => s.cat === "fist" || /^fist_/.test(String(s.id));
  function openWear(s, which) {
    const wear = wearOn(s), att = attachOn(s);
    if (!wear && !att) return;
    let view = null;
    const fist = att && isFist(s);
    const m = modal(`<div class="modal-head"><h3>${esc(s.name)}</h3><button class="modal-close" data-close>×</button></div>
      <p class="muted small v3d-sub">${esc(catOf(s.cat)?.label || "")} · ${which === "to" ? "item đang có" : "muốn đổi thành"} · ${fist ? "trên tay" : /bag|backpack/.test(s.cat) ? "đeo trên" : "mặc trên"} nhân vật mẫu</p>
      <div class="o3d-wear"></div>`, { wide: true, onClose: () => { view?.dispose(); view = null; } });
    view = MSFF.outfit3d.create(m.el.querySelector(".o3d-wear"), {
      onLogin: () => requireLogin(),
      hint: fist ? "Kéo để xoay, lăn chuột / chụm hai ngón để phóng to. Bấm Đánh thử để xem cú đấm. Phần còn lại là đồ gốc của nhân vật mẫu."
        : "Kéo để xoay, lăn chuột / chụm hai ngón để phóng to. Phần còn lại là đồ gốc của nhân vật mẫu, không phải nhân vật của bạn." });
    // thiết kế riêng đang có (chỉ món "Đổi thành", cùng món): engine trả `files` = tên ảnh của từng ảnh màu
    const designs = wear && which === "from" && state.from === s.id
      ? Object.values(designPieces()).filter((d) => d?.data).map((d) => ({ item: s.id, file: d.file, data: d.data })) : [];
    const female = wear && /^female/i.test(s.id);
    view.update({ character: female ? "kapella" : "alok", edition: state.edition, platform: state.platform, gender: female ? "female" : "male",
      picks: wear ? [{ id: s.id, family: wearFam(s), blanks: [], url: wearUrl(s) }] : [], designs,
      defIdle: cfg.site.outfit3d?.idle !== false,          // nắm đấm / ba lô: nhân vật mẫu đứng tay không (món mặc qua URL tự giữ chữ A)
      ...(fist ? { fist: attachUrl(s), sfx: `game:${String(s.id).replace(/^fist_/, "")}` } : att ? { fx: [attachUrl(s)] } : {}) });
  }
  // Hành động CÓ ĐẠO CỤ + HIỆU ỨNG (05/12 đêm, PLAN_XEM_3D.md D4, /api/preview3d/emote -> engine vfxview.emote_vfx): khung Xem 3D của
  // Studio (Alok / Kapella + đồ gốc), clip hành động chạy một lượt rồi đoạn lặp / dáng đứng, đạo cụ + hiệu ứng phát lại mỗi lượt.
  // Tắt riêng: cfg.site.emote3d = false (về hộp động tác cũ của motion3d.js).
  const EV = "1";                                  // = EMOTE3D_VER (lib/preview3d.js)
  const emoteOn = () => cfg.site.emote3d !== false && o3dOk();
  // `kinds` của danh mục chưa đủ: đạo cụ ở gói bắt buộc (cờ chiến `prop`, sách…) không ghi -> luôn hỏi engine (không có thì null, lưu
  // cache); chỉ chữ mô tả dựa vào kinds
  const emoteHasFx = (s) => (s.kinds || []).some((k) => /^vfx_|^prop$/.test(k));
  function openEmote(s, gs, q) {
    let view = null, g = gs[0];
    const fx = true;
    const m = modal(`<div class="modal-head"><h3>${esc(s.name)}</h3><button class="modal-close" data-close>×</button></div>
      <p class="muted small v3d-sub">${esc(catOf(s.cat)?.label || "")} · ${emoteHasFx(s) ? "động tác + đạo cụ / hiệu ứng mô phỏng, âm thanh có trong game" : "động tác (kèm đạo cụ / hiệu ứng mô phỏng nếu món có), âm thanh có trong game"}</p>
      ${gs.length > 1 ? `<div class="segment o3d-gsel">${gs.map((x) => `<button type="button" class="${x === g ? "active" : ""}" data-g="${x}">${x === "female" ? "Nữ" : "Nam"}</button>`).join("")}</div>` : ""}
      <div class="o3d-wear"></div>`, { wide: true, onClose: () => { view?.dispose(); view = null; } });
    view = MSFF.outfit3d.create(m.el.querySelector(".o3d-wear"), {
      onLogin: () => requireLogin(),
      hint: "Kéo để xoay, lăn chuột / chụm hai ngón để phóng to. Hành động chạy một lượt rồi lặp lại. Phần còn lại là đồ gốc của nhân vật mẫu." });
    const show = () => view?.update({ character: g === "female" ? "kapella" : "alok", edition: state.edition, platform: state.platform, gender: g,
      picks: [], designs: [], defIdle: cfg.site.outfit3d?.idle !== false, anim: `/api/motion/item?${q(g)}`,
      ...(fx ? { emoteFx: `/api/preview3d/emote?edition=${encodeURIComponent(state.edition)}&platform=${encodeURIComponent(state.platform)}&skin=${encodeURIComponent(s.id)}&gender=${g}&v=${EV}` } : {}) });
    m.el.querySelectorAll(".o3d-gsel button").forEach((b) => b.onclick = () => {
      g = b.dataset.g;
      m.el.querySelectorAll(".o3d-gsel button").forEach((x) => x.classList.toggle("active", x === b));
      show();
    });
    show();
  }
  // Final Shot (06/12/2026, PLAN_XEM_3D.md D8, /api/preview3d/emote?cat=finalshot -> engine vfxview.finalshot_vfx): hiệu ứng hạ mạng cuối
  // chạy lặp quanh nhân vật mẫu đứng tay không (game phát theo sự kiện hạ mạng; ở đây là bản mô phỏng). Tắt: cfg.site.final3d = false.
  // Trên web Final Shot KHÔNG có mục riêng (lib/gamemod.js WEB_HIDDEN_CATS): 9 món nằm ở ô "muốn đổi thành" của Hòm xác với id
  // `finalshot_<món>` (cat "lootbox") -> skin gửi route = phần sau tiền tố.
  const FSV = "1";                                 // = FINALSHOT3D_VER (lib/preview3d.js)
  const finalSkin = (s) => (!s ? "" : s.cat === "lootbox" && String(s.id).startsWith("finalshot_") ? String(s.id).slice(10)
    : s.cat === "finalshot" ? String(s.id) : "");
  const finalOn = (s) => !!(finalSkin(s) && cfg.site.final3d !== false && o3dOk());
  function openFinal(s, which) {
    if (!finalOn(s)) return;
    let view = null, g = "male";
    const m = modal(`<div class="modal-head"><h3>${esc(s.name)}</h3><button class="modal-close" data-close>×</button></div>
      <p class="muted small v3d-sub">Final Shot · ${which === "to" ? "item đang có" : "muốn đổi thành"} · hiệu ứng mô phỏng chạy lặp quanh nhân vật mẫu (trong game hiện khi hạ mạng cuối)</p>
      <div class="segment o3d-gsel"><button type="button" class="active" data-g="male">Nam</button><button type="button" data-g="female">Nữ</button></div>
      <div class="o3d-wear"></div>`, { wide: true, onClose: () => { view?.dispose(); view = null; } });
    view = MSFF.outfit3d.create(m.el.querySelector(".o3d-wear"), {
      onLogin: () => requireLogin(),
      hint: "Kéo để xoay, lăn chuột / chụm hai ngón để phóng to. Hiệu ứng chạy lặp. Phần còn lại là đồ gốc của nhân vật mẫu." });
    const show = () => view?.update({ character: g === "female" ? "kapella" : "alok", edition: state.edition, platform: state.platform, gender: g,
      picks: [], designs: [], defIdle: cfg.site.outfit3d?.idle !== false, wide: true,
      fx: [`/api/preview3d/emote?edition=${encodeURIComponent(state.edition)}&platform=${encodeURIComponent(state.platform)}&cat=finalshot&skin=${encodeURIComponent(finalSkin(s))}&gender=${g}&v=${FSV}`] });
    m.el.querySelectorAll(".o3d-gsel button").forEach((b) => b.onclick = () => {
      g = b.dataset.g;
      m.el.querySelectorAll(".o3d-gsel button").forEach((x) => x.classList.toggle("active", x === b));
      show();
    });
    show();
  }
  const cost = () => icfg.buildCost || 0;
  const costText = () => (cost() ? `${cost()} xu` : "miễn phí");

  renderFooter();
  const note = $("#itemNote");
  if (icfg.note) { note.textContent = icfg.note; note.classList.remove("hidden"); }
  if (icfg.enabled === false) { note.textContent = "Mod lẻ đang tạm tắt."; note.classList.remove("hidden"); }

  async function loadCatalog() {
    state.ready = false;
    $("#items").classList.add("is-loading");
    $("#items").innerHTML = Array.from({ length: 8 }, () => `<div class="item skel" aria-hidden="true"><div class="thumb sk"></div><div class="name sk"></div></div>`).join("");
    const r = await api(`/api/items/catalog?edition=${encodeURIComponent(state.edition)}&platform=${encodeURIComponent(state.platform)}&v=${Number(cfg.catalogRev) || 0}&ev=${Number(cfg.site.engine) || 0}&n=fav1`);
    // server gửi icon = id (gọn JSON) -> ghép URL CDN ở client
    const base = r.iconBase || "";
    for (const it of r.items) {
      if (it.icon && base && !/^https?:/.test(it.icon) && !String(it.icon).startsWith("/")) it.icon = base.replace(".png", "") + it.icon + ".png";
      it.rare = it.rare || ""; it.group = it.group || ""; it.parts = it.parts || {};
    }
    state.data = r;
    if (mergedInto(state.cat)) state.cat = mergedInto(state.cat);
    if (!r.categories.some((c) => c.key === state.cat)) state.cat = r.categories[0]?.key || "";
    if (state.to && !toItem()) state.to = null;
    if (state.from && !(fromItem()?.src)) state.from = null;
    state.ready = true;
    renderAll();
  }
  function renderAll() { renderSelects(); renderSteps(); renderItems(); renderPicks(); }

  function renderSelects() {
    const opt = (k, label, cur) => `<option value="${esc(k)}" ${k === cur ? "selected" : ""}>${esc(label)}</option>`;
    const iosItems = !!(cfg.site.ios?.enabled && icfg.ios !== false);
    $("#platSel").innerHTML = (cfg.platforms || [{ key: "android", name: "Android" }, { key: "ios", name: "iOS" }])
      .map((p) => opt(p.key, p.key === "ios" && !iosItems ? `${p.name} (sắp có)` : p.name, state.platform, p.key === "ios" && !iosItems)).join("");
    $("#edSel").innerHTML = editions.map((e) => opt(e.key, e.short, state.edition)).join("");
    const catOpts = (state.data?.categories || []).filter((c) => !mergedInto(c.key))
      .map((c) => [c.key, `${c.label} (${tabCats(c.key).reduce((a, k) => a + (catOf(k)?.n || 0), 0)})`]);
    // Ảnh hồ sơ (02/12/2026 bản 277, user: "để 3 cái này vào phần mod lẻ luôn"): ba loại nằm chung ô Loại item. Chúng ghi cache ảnh
    // chứ không sửa bundle nên chạy ở trang /hoso (cùng khung, tab Mod lẻ); chọn ở đây thì chuyển sang đó. /hoso đọc lại danh sách
    // loại item từ msff_icats để ô Loại hai bên giống nhau.
    const hsOn = cfg.site.profile?.enabled !== false;
    // 03/12/2026 (bản 282): Ảnh hồ sơ có iOS -> chỉ khoá khi iOS của Ảnh hồ sơ bị tắt (cfg.profile.ios = false)
    const hsOff = iosOn() && !(cfg.site.ios?.enabled && cfg.site.profile?.ios !== false);
    const hsOpts = hsOn ? `<optgroup label="Ảnh hồ sơ">${HS_KINDS.map(([k, l]) => `<option value="hs:${k}" ${hsOff ? "disabled" : ""}>${esc(hsOff ? `${l} (chỉ Android)` : l)}</option>`).join("")}</optgroup>` : "";
    if (catOpts.length) { try { localStorage.setItem("msff_icats", JSON.stringify(catOpts)); } catch { /* đầy bộ nhớ: bỏ qua */ } }
    $("#catSel").innerHTML = catOpts.map(([k, l]) => opt(k, l, state.cat)).join("") + hsOpts;
    const c = catOf(state.cat);
    const gc = tabCats().map(catOf).find((x) => x?.groups?.length);
    const groups = gc ? [...new Set((state.data?.items || []).filter((i) => i.cat === gc.key && i.group).map((i) => i.group))].sort() : [];
    $("#groupField").classList.toggle("hidden", !groups.length);
    if (groups.length) {
      $("#groupLabel").textContent = GROUP_LABEL[gc.group] || "Nhóm";
      if (!groups.includes(state.group)) state.group = groups.includes(localStorage.getItem("msff_igroup")) ? localStorage.getItem("msff_igroup") : groups[0];
      $("#groupSel").innerHTML = groups.map((g) => opt(g, GROUP_OPT[g] || g.replace(/_/g, " "), state.group)).join("");
    } else state.group = "";
    $("#catHint").textContent = [c?.hint, c?.note].filter(Boolean).join(" ");
  }
  $("#edSel").onchange = (e) => { state.edition = e.target.value; localStorage.setItem("msff_ed", state.edition); loadCatalog(); renderMerge(); };
  $("#platSel").onchange = (e) => { state.platform = e.target.value; localStorage.setItem("msff_plat", state.platform); loadCatalog(); renderMerge(); };
  $("#catSel").onchange = (e) => {
    if (e.target.value.startsWith("hs:")) {
      localStorage.setItem("msff_hs_kind", e.target.value.slice(3));
      location.href = MSFF.skinFFEmbed ? "/hoso?client=skinff" : "/hoso";
      return;
    }
    state.cat = e.target.value; localStorage.setItem("msff_icat", state.cat); state.to = state.from = null; state.step = "to"; state.review = false; renderAll(); };
  $("#groupSel").onchange = (e) => { state.group = e.target.value; localStorage.setItem("msff_igroup", state.group); state.to = state.from = null; state.step = "to"; state.review = false; renderSteps(); renderItems(); renderPicks(); };
  $$("#steps .step").forEach((b) => b.onclick = () => showList(b.dataset.step));
  $("#changeBtn").onclick = () => showList("from");
  $("#search").oninput = (e) => { state.q = e.target.value; renderItems(); };
  $("#fxOnly").onchange = (e) => { state.fxOnly = e.target.checked; localStorage.setItem("msff_ifx", state.fxOnly ? "1" : "0"); renderItems(); };

  const narrow = () => matchMedia("(max-width:980px)").matches;
  const motion = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
  // Điện thoại: chọn xong bước 2 thì giấu danh sách, kéo phần tạo file lên. Bấm bước hoặc “Đổi lựa chọn” để mở lại.
  function applyReview(scroll) {
    const pair = pairReady();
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
    const to = toItem(), from = fromItem();
    $$("#steps .step").forEach((b) => {
      const k = b.dataset.step;
      b.classList.toggle("active", !state.review && k === state.step);
      b.classList.toggle("done", k === "to" ? !!to : !!from);
    });
    $("#toSub").textContent = to ? to.name : "chọn item đang dùng trong game";
    $("#fromSub").textContent = isSelf() ? "thiết kế ngay trên item này" : from ? from.name : selfOk(to) ? "item khác, hoặc thiết kế ngay trên item này" : "item muốn nhìn thấy trong game";
    // Thanh "thiết kế ngay trên item đang có" phía trên danh sách bước 2 (chỉ 5 loại trang phục thiết kế được)
    const bar = $("#selfBar");
    if (bar) {
      const show = !state.review && state.step === "from" && selfOk(to);
      bar.classList.toggle("hidden", !show);
      if (show) {
        bar.innerHTML = `<span>Không cần đổi sang món khác: đổi màu hoặc đưa ảnh của bạn lên chính <b>${esc(to.name)}</b>.</span>
          <button type="button" class="btn btn-sm" id="selfBtn">${isSelf() && Object.keys(designPieces()).length ? "Sửa thiết kế" : "Thiết kế item này"}</button>`;
        $("#selfBtn").onclick = startSelf;
      }
    }
  }
  function startSelf() {
    if (!selfOk()) return;
    state.from = state.to;
    state.review = true;
    renderSteps(); renderItems(); renderPicks();
    openDesign();
  }

  // Hiệu ứng / âm thanh: game gọi theo TÊN tài nguyên của item ĐANG CÓ (config trong APK) -> item đang có không có lớp đó thì
  // nguồn có cũng không phát (cùng luật với lib/gamemod.js fxClass / engine itemcats.fx_class).
  const fxClass = (cat, k) => /^(?:[a-z0-9_]+\.)?(?:sfx|whoosh|sound)(?:_|$)/.test(k) ? "sound"
    : (/^(?:[a-z0-9_]+\.)?(?:vfx|car_effect|explode|trail)(?:_|$)/.test(k) || (cat === "grenade" && k.startsWith("store"))) ? "vfx" : null;
  const fxOf = (s) => { const set = new Set((s.kinds || []).map((k) => fxClass(s.cat, k)).filter(Boolean)); return { vfx: set.has("vfx"), sound: set.has("sound") }; };
  const catHasFx = (ck) => (state.data?.items || []).some((s) => tabCats(ck).includes(s.cat) && (fxOf(s).vfx || fxOf(s).sound));
  const apkAll = (s) => !!(s.apk?.length && (s.kinds || []).length && s.kinds.every((k) => s.apk.includes(k)));

  // useQuery=false: cả mục, để nhãn Yêu thích không đổi khi đang gõ tìm (giống Studio)
  function cards(useQuery = true) {
    const want = state.step;
    const fold = (s) => (s || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");
    const q = useQuery ? fold(state.q.trim()) : "";
    const cats = want === "to" ? tabCats() : [srcCat()];
    return (state.data?.items || [])
      .filter((s) => cats.includes(s.cat) && (want === "to" ? s.dst && !apkAll(s) : s.src)
        && (!state.group || s.fistbag || s.xbag || !catOf(s.cat)?.groups?.length || s.group === state.group))
      // 06/12/2026: người dùng hay dán mã FF (9 số) chép từ trang thư viện vật phẩm -> tìm cả theo itemID (s.icon).
      .filter((s) => !q || fold(s.name).includes(q) || fold(s.en).includes(q) || s.id.includes(q)
        || (/^\d{4,}$/.test(q) && String(s.icon || "").includes(q)))
      .filter((s) => !state.fxOnly || want !== "to" || (fxOf(s).vfx || fxOf(s).sound))
      .sort((a, b) => (b.picks || 0) - (a.picks || 0) || a.name.localeCompare(b.name, "vi"));
  }
  function renderItems() {
    const fav = new Set(cards(false).filter((s) => (s.picks || 0) > 0).slice(0, 3).map((s) => s.id));
    const list = cards();
    const cur = state.step === "to" ? state.to : state.from;
    $("#listTitle").textContent = state.step === "to" ? "item bạn ĐANG CÓ trong game" : "item muốn ĐỔI THÀNH";
    const fxWrap = $("#fxOnlyWrap");
    if (fxWrap) {
      fxWrap.classList.toggle("hidden", state.step !== "to" || !catHasFx(state.cat));
      $("#fxOnly").checked = !!state.fxOnly;
    }
    const badge = (s) => { const f = fxOf(s); return `${f.vfx ? `<span class="vfx" title="Có hiệu ứng riêng">VFX</span>` : ""}${f.sound ? `<span class="vfx snd" title="Có âm thanh riêng">ÂM</span>` : ""}${s.ico ? `<span class="vfx ico" title="Có icon gốc — ô đồ trong game đổi theo icon này">ICON</span>` : ""}`; };
    $("#items").innerHTML = list.map((s) => `<div class="item ${s.id === cur ? "active" : ""}" data-id="${esc(s.id)}" title="${esc(s.id)}">
        <div class="thumb">${s.icon ? `<img loading="lazy" width="256" height="256" src="${esc(s.icon)}" alt="" data-miss>` : `<span class="ph">không ảnh</span>`}
          ${badge(s)}
          ${fav.has(s.id) ? `<span class="rb">Yêu thích</span>` : ""}
          ${s.rare ? `<i class="rare rare-${esc(s.rare)}"></i>` : ""}</div>
        <div class="bar"></div>
        <div class="name">${esc(s.name)}</div>${state.step === "to" && s.bundles.length > 1 ? `<div class="snd muted" title="Item này nằm trong nhiều gói dữ liệu — file mod sẽ sửa tất cả">${s.bundles.length} gói dữ liệu</div>` : ""}
        <span class="tick">✓</span></div>`).join("");
    $("#items").classList.remove("is-loading");
    const empty = $("#itemsEmpty");
    empty.textContent = state.q.trim() ? "Không thấy item khớp từ khoá này." : "Không có item nào.";
    empty.classList.toggle("hidden", !!list.length);
    $$("#items .item").forEach((el) => el.onclick = () => {
      const id = el.dataset.id;
      const was = state.review;
      if (state.step === "to") {
        state.to = state.to === id ? null : id;
        if (state.from && !fromItem()) state.from = null;
        if (state.to && !state.from) state.step = "from";
      } else {
        state.from = state.from === id ? null : id;
        if (state.from === state.to) {
          if (selfOk()) return startSelf();          // bấm đúng item đang có = thiết kế tại chỗ
          state.from = null; toast("Chọn item khác với item đang có.", "warn", 4000);
        }
      }
      const pair = pairReady();
      state.review = state.step === "from" || pair ? pair : state.review;
      if (!pair) state.review = false;
      renderSteps(); renderItems(); renderPicks({ scroll: state.review && !was });
      if (was && !state.review && narrow()) requestAnimationFrame(() => $("#steps")?.scrollIntoView({ behavior: motion(), block: "start" }));
    });
  }

  function renderPicks(opts) {
    const to = toItem(), from = fromItem();
    const nDesign = Object.keys(designPieces()).length;
    const how = [...new Set(Object.values(designPieces()).map((d) => d.how))].join(" + ");
    const self = isSelf();
    // Hàng 1 có nút "Thiết kế" khi chưa chọn bước 2 (thiết kế tại chỗ); hàng 2 có nút khi đã chọn món (kể cả chính món đó).
    const row = (lbl, s, which) => s
      ? `<div class="pick">${s.icon ? `<img src="${esc(s.icon)}" alt="" data-miss>` : `<span class="ph"></span>`}
          <div style="min-width:0"><div class="lbl">${lbl}</div><div class="nm">${esc(s.name)}</div>${which === "from" && nDesign ? `<span class="td-badge">Thiết kế riêng · ${esc(how)}</span>` : ""}</div>
          ${which === "from" && designOn(s) ? `<button class="ds${nDesign ? " on" : ""}" title="Đổi màu hoặc tự vẽ lại hoạ tiết món này">${nDesign ? "Sửa thiết kế" : "Thiết kế"}</button>`
            : which === "to" && !from && selfOk(s) ? `<button class="ds self" title="Giữ item này, chỉ đổi màu hoặc hoạ tiết của nó">Thiết kế</button>` : ""}${motionOn(s) ? `<button class="mv3" data-which="${which}" title="Xem chuyển động của món trên nhân vật 3D">Xem 3D</button>` : ""}${finalOn(s) ? `<button class="mv3 fs3" data-which="${which}" title="Xem hiệu ứng Final Shot quanh nhân vật 3D">Xem 3D</button>` : ""}${viewOn(s) ? MSFF.view3d.button(`data-v3d="${which}"`) : ""}${wearOn(s) ? `<button class="mv3 wv3" data-which="${which}" title="Xem món mặc trên nhân vật 3D">Xem 3D</button>` : attachOn(s) ? `<button class="mv3 wv3" data-which="${which}" title="${isFist(s) ? "Xem nắm đấm trên tay nhân vật 3D, có nút Đánh thử" : "Xem ba lô đeo trên nhân vật 3D"}">Trên người</button>` : ""}<button class="x" data-which="${which}" title="Bỏ">×</button></div>`
      : `<div class="pick"><span class="ph"></span><div><div class="lbl">${lbl}</div><div class="nm muted">chưa chọn</div></div></div>`;
    $("#pickList").innerHTML = row("1 · Item đang có", to, "to") + row(self ? "2 · Thiết kế trên chính item này" : "2 · Đổi thành", from, "from");
    $$("#pickList .x").forEach((b) => b.onclick = () => {
      if (b.dataset.which === "to" && state.from === state.to) state.from = null;   // bỏ item đang có thì bỏ luôn thiết kế tại chỗ
      state[b.dataset.which] = null; showList(b.dataset.which);
    });
    $$("#pickList .ds").forEach((b) => b.onclick = b.classList.contains("self") ? startSelf : openDesign);
    $$("#pickList .wv3").forEach((b) => {
      const s = () => (b.dataset.which === "to" ? toItem() : fromItem());
      b.onclick = () => openWear(s(), b.dataset.which);
      const warm = () => {
        const x = s(), w = wearOn(x);
        if (!w && !attachOn(x)) return;
        MSFF.outfit3d.preload({ character: w ? wearChar(x) : "alok", edition: state.edition, wear: w ? [wearUrl(x)] : [] });
        if (attachOn(x)) fetch(attachUrl(x)).catch(() => {});      // máy chủ dựng sẵn + cache trình duyệt
      };
      b.addEventListener("pointerenter", warm, { once: true });
      b.addEventListener("touchstart", warm, { once: true, passive: true });
    });
    $$("#pickList .fs3").forEach((b) => { b.onclick = () => openFinal(b.dataset.which === "to" ? toItem() : fromItem(), b.dataset.which); });
    $$("#pickList .mv3:not(.wv3):not(.fs3)").forEach((b) => {
      b.onclick = () => openMotion(b.dataset.which === "to" ? toItem() : fromItem());
      b.addEventListener("pointerenter", () => MSFF.motion3d?.preload?.(), { once: true });
    });
    $$("#pickList [data-v3d]").forEach((b) => b.onclick = () => openView3d(b.dataset.v3d === "to" ? toItem() : fromItem(), b.dataset.v3d));
    const warns = [];
    if (self) {
      warns.push(nDesign ? `File chỉ đổi hoạ tiết của “${esc(to.name)}” trên máy bạn. Hình dáng, hiệu ứng và icon giữ nguyên.`
        : `Bấm <b>Thiết kế</b> để đổi màu hoặc đưa ảnh của bạn lên “${esc(to.name)}”. Hình dáng, hiệu ứng và icon giữ nguyên.`);
      if (to.apk?.length) warns.push(`Phần ${esc(to.apk.join(", "))} của “${esc(to.name)}” game nạp từ APK → phần này không đổi được bằng mod.`);
    } else if (to && from && to.id === from.id) warns.push("Hai item trùng nhau.");
    else if (to && from && from.cat === "lootbox" && from.id.startsWith("finalshot_")) {
      warns.push(`Trong trận hòm xác vẫn hiện, “${esc(from.name)}” chạy hết hiệu ứng rồi tự tắt. Kho đồ cũng ẩn hòm, chỉ hiện Final Shot bản sảnh (hòm quá nhỏ không đủ chỗ thì kho giữ hòm).`);
    } else if (to && from && from.fistbag) {
      if (!fxOf(to).vfx) warns.push(`<b>“${esc(to.name)}” không có hiệu ứng riêng</b> → không gắn được nắm đấm. Ở bước 1 chọn ba lô có nhãn VFX.`);
      else warns.push(`Ba lô “${esc(to.name)}” ẩn trên người. “${esc(from.name)}” hiện ở cả hai tay (sảnh và trong trận, mọi nhân vật) khi đeo ba lô này; tay vẫn đấm như nắm đấm đang dùng. Ô xem trước ba lô trong kho và icon vẫn là ba lô.`);
    } else if (to && from && from.xbag) {
      if (!fxOf(to).vfx) warns.push(`<b>“${esc(to.name)}” không có hiệu ứng riêng</b> → không gắn được ba lô kiểu mới. Ở bước 1 chọn ba lô có nhãn VFX.`);
      else warns.push(`“${esc(to.name)}” là ba lô kiểu cũ: ba lô cũ ẩn, “${esc(from.name)}” (cùng hiệu ứng của nó) hiện trên lưng qua hiệu ứng của ba lô đang có, sảnh và trong trận. Ô xem trước trong kho đổi theo ba lô mới. Kiểu ghép này chưa được thử trong game.`);
    } else if (to && from) {
      const sf = fxOf(from), df = fxOf(to);
      const miss = [["vfx", "hiệu ứng"], ["sound", "âm thanh"]].filter(([k]) => sf[k] && !df[k]).map(([, l]) => l);
      if (miss.length) {
        const what = miss.join(" và ");
        warns.push(`<b>“${esc(to.name)}” không có ${what} riêng</b> → game sẽ KHÔNG phát ${what} của “${esc(from.name)}” (game chỉ gọi hiệu ứng/âm thanh mà item đang có vốn có). Muốn đủ ${what}, ở bước 1 bật “chỉ item có hiệu ứng/âm thanh” và chọn item đang có khác.`);
      }
      if (to.apk?.length) warns.push(`Phần ${esc(to.apk.join(", "))} của “${esc(to.name)}” game nạp từ APK → phần này không đổi được bằng mod.`);
      const missing = (to.kinds || []).map((k) => k.replace(/(_low|_high|_lobby|_ingame|_mvp|_\d+)+$/, "")).filter((k, i, a) => a.indexOf(k) === i)
        .filter((k) => !(from.kinds || []).some((x) => x === k || x.startsWith(k + "_") || k.startsWith(x + "_")));
      if (missing.length) warns.push(esc(`“${from.name}” không có phần: ${missing.join(", ")} — phần đó sẽ giữ của “${to.name}” hoặc bỏ hiệu ứng.`));
      const more = Object.entries(from.parts || {}).filter(([k, n]) => (to.parts || {})[k] && n > to.parts[k]);
      if (more.length) warns.push(esc(`“${from.name}” có nhiều mảnh (${more.map(([k, n]) => `${n} so với ${to.parts[k]}`).join(", ")}) hơn “${to.name}” — game chỉ nạp số mảnh của item đang có nên có thể thiếu một mảnh nhỏ.`));
      if (to.dstSize && from.srcSize > to.dstSize * 1.5) warns.push(esc(`Dữ liệu của “${from.name}” nặng hơn gói của “${to.name}” — file có thể lớn hơn gốc (game vẫn nhận, đã kiểm chứng với súng).`));
    }
    if (to && !from) {
      const df = fxOf(to);
      if (!df.vfx && !df.sound && catHasFx(to.cat)) warns.push(`“${esc(to.name)}” không có hiệu ứng/âm thanh riêng → mod chỉ đổi được hình dáng/hoạt ảnh, không có hiệu ứng và tiếng của item nguồn. Muốn đủ, chọn item đang có có nhãn VFX / ÂM.`);
    }
    if (state.platform !== "ios" && from && !self && !from.ico && !from.fistbag) {
      warns.push(`“${esc(from.name)}” không có icon gốc trong src → ô đồ trong game giữ icon cũ. Chỉ món có nhãn ICON mới đổi icon.`);
    }
    $("#warnBox").innerHTML = warns.map((w) => `<div class="notice small">${w}</div>`).join("");
    const b = $("#costBadge"); if (b) b.textContent = costText();
    renderMerge();
    $("#buildBtn").disabled = !(to && from && (to.id !== from.id || (self && nDesign > 0))) || !!((from?.fistbag || from?.xbag) && !fxOf(to).vfx) || cfg.site.maintenance || icfg.enabled === false || !!state.mergeBlocked;
    $("#buildHint").textContent = cfg.site.maintenance ? "Web đang bảo trì."
      : `Android, FF Thường, FF MAX và FF VN. Tải lại file đã tạo miễn phí trong ${cfg.site.freeRedownloadHours} giờ ở mục File đã tạo. File tạo trước bản sửa phải tạo mới, nút Tải lại không đổi.`;
    applyReview(!!opts?.scroll);
  }
  $("#clearBtn").onclick = () => { state.to = state.from = null; showList("to"); };

  // ---------- gộp: thêm item này vào file mod lẻ đã tạo (cùng bản game) -> zip mới chứa mọi item
  async function loadMine() {
    if (!MSFF.user) { state.mine = []; renderMerge(); return; }
    try {
      const r = await api("/api/me/builds");
      state.mine = (r.rows || []).filter((b) => b.kind === "item" && b.status === "ok" && b.canDownload);
    } catch { state.mine = []; }
    renderMerge();
  }
  const mergeList = () => state.mine.filter((b) => b.edition === state.edition && (b.platform || "android") === state.platform);
  function mergeBlock(b, to, from) {
    const pairs = b.itemPairs || [];
    if (pairs.length >= 16) return "file đã đủ 16 item";
    for (const p of pairs) {
      if (p.cat === to.cat && p.to === to.id) return `“${to.name}” đã có trong file này`;
      if (p.cat === to.cat && p.from === to.id) return `“${to.name}” đang là nguồn của một item trong file`;
      if (from && p.cat === to.cat && p.from === from.id && (p.bundles || []).some((s) => to.bundles.includes(s))) return `“${from.name}” đã dùng cho item khác cùng gói dữ liệu`;
    }
    return "";
  }
  // File đã bị bản gộp mới hơn thay (mergeOf) thì nội dung đã nằm trong file mới — không lập lại cảnh báo.
  function replacedIds(list) {
    const ids = new Set();
    for (const b of list) if (b.mergeOf) ids.add(b.mergeOf);
    return ids;
  }
  function clashFiles(to, list, exceptId) {
    const old = replacedIds(list);
    return list.filter((b) => b.id !== exceptId && !old.has(b.id) && (b.itemPairs || []).some((p) => (p.bundles || []).some((s) => to.bundles.includes(s))));
  }
  function lostMods(b, to) {
    return (b.itemPairs || []).filter((p) => (p.bundles || []).some((s) => to.bundles.includes(s)))
      .map((p) => state.data?.items.find((s) => s.id === p.to && s.cat === p.cat)?.name || p.to);
  }
  function renderMerge() {
    const list = mergeList();
    const f = $("#mergeField");
    state.mergeBlocked = "";
    f.classList.toggle("hidden", !list.length);
    if (!list.length) { state.merge = ""; $("#mergeWarn").innerHTML = ""; return; }
    const to = toItem(), from = fromItem();
    if (state.merge && !list.some((b) => b.id === state.merge)) state.merge = "";
    if (!state.mergeTouched) {
      const clashOk = to && from ? clashFiles(to, list, "").find((b) => !mergeBlock(b, to, from)) : null;
      const curOk = state.merge && list.some((b) => b.id === state.merge && !(to && mergeBlock(b, to, from)));
      if (!curOk) state.merge = (clashOk || list.find((b) => !to || !mergeBlock(b, to, from)) || { id: "" }).id;
    }
    const name = (b) => `${(b.outfit || []).length} item: ${(b.outfit || []).map((n) => n.split(" → ")[0].replace(/^[^:]+:\s*/, "")).join(", ")}`.slice(0, 80);
    $("#mergeSel").innerHTML = list.slice(0, 20).map((b) => {
      const block = to ? mergeBlock(b, to, from) : "";
      return `<option value="${esc(b.id)}" ${b.id === state.merge ? "selected" : ""} ${block ? "disabled" : ""}>Thêm vào file ${esc(name(b))}${block ? " — không thêm được" : ""}</option>`;
    }).join("") + `<option value="" ${!state.merge ? "selected" : ""}>Tạo file mới, chỉ có item này</option>`;
    const cur = list.find((b) => b.id === state.merge);
    const block = cur && to ? mergeBlock(cur, to, from) : "";
    state.mergeBlocked = block;
    $("#mergeHint").textContent = cur
      ? (block ? `Không thêm được vào file này: ${block}. Hãy chọn file khác hoặc “Tạo file mới”.`
        : `Zip mới = ${cur.outfit.length} item cũ + item này (dán 1 lần là đủ, file cũ không cần dán nữa). Giá vẫn tính 1 item.`)
      : "Mỗi lần tạo chỉ đổi 1 item. Muốn dùng nhiều mod lẻ cùng lúc: chọn “Thêm vào file…” để zip mới chứa cả item cũ.";
    const clash = to && from ? clashFiles(to, list, block ? "" : state.merge) : [];
    const box = (html) => `<div class="notice small mt" style="border-color:#e0a800">⚠ ${html}</div>`;
    let clashHtml = "";
    if (clash.length === 1) {
      const b = clash[0];
      const lost = lostMods(b, to);
      const canMerge = !mergeBlock(b, to, from);
      clashHtml = box(`File “${esc(b.label)}” của bạn cũng sửa gói dữ liệu chứa “${esc(to.name)}”. Dán cả 2 file thì file dán sau <b>đè</b> file trước — mất mod: ${esc(lost.join(", "))}. ${canMerge ? "Nên chọn “Thêm vào file” đó ở trên để 1 zip có đủ." : "Không thêm vào file đó được (" + esc(mergeBlock(b, to, from)) + ") → file mới sẽ thay thế."}`);
    } else if (clash.length > 1) {
      const names = [...new Set(clash.flatMap((b) => lostMods(b, to)))].filter(Boolean);
      const shown = names.slice(0, 6);
      const extra = names.length > shown.length ? ` và ${names.length - shown.length} món nữa` : "";
      const canMerge = clash.some((b) => !mergeBlock(b, to, from));
      clashHtml = box(`Có ${clash.length} file khác cũng sửa gói dữ liệu chứa “${esc(to.name)}”. Dán nhiều file thì file dán sau <b>đè</b> file trước — mất mod: ${esc(shown.join(", "))}${esc(extra)}. ${canMerge ? "Chọn “Thêm vào file” ở trên để gộp thành 1 zip, rồi chỉ dán file mới." : "Hãy chỉ dán file mới và bỏ các file cũ."}`);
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
        <p>Bạn có <b>${u.coins}</b> xu, cần <b>${need}</b> xu để tạo file.</p>
        <div class="row mt"><a class="btn btn-brand" href="/earn">Kiếm xu miễn phí</a><a class="btn" href="/topup">Nạp xu</a></div>`);
      return;
    }
    const btn = $("#buildBtn"); btn.disabled = true; btn.innerHTML = `<span class="spin"></span> Đang tạo…`;
    const m = modal(`<div class="modal-head"><h3>Đang tạo file</h3></div>
      <div class="build-wait"><div class="build-spin" role="status" aria-label="Đang xử lí file"></div>
        <p class="muted small" id="_st">Đang ghép item${state.merge ? " + gộp vào file đã tạo" : ""}… thường 20–120 giây. Máy chủ đang bận thì trang tự chờ.</p></div>`);
    try {
      const r = await api("/api/items/build", { method: "POST", retryBusy: 3, onBusy: () => { const p = $("#_st", m.el); if (p) p.textContent = "Máy chủ đang ghép file khác. Trang vẫn chờ, không cần bấm lại."; }, body: { edition: state.edition, platform: state.platform, cat: srcCat(), from: state.from, to: state.to, mergeId: state.merge || "",
        ...(Object.keys(designPieces()).length ? { designs: Object.entries(designPieces()).map(([name, d]) => ({ name, id: d.id })) } : {}) } });
      m.close();
      await refreshMe();
      showResult(r);
      loadMine().then(() => { if (state.mine.some((b) => b.id === r.buildId)) { state.merge = r.buildId; renderMerge(); } });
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
    if (MSFF.appInstallResult && MSFF.appInstallResult(r, state.edition, "item")) return;
    MSFF.downloadGeneratedFile(r);
    const g = cfg.site.guideVideo;
    const guide = g && typeof g === "object" ? String((iosOn() ? g.ios : g.android) || "").trim() : String(g || "").trim();
    const play = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5-11-6.5z"/></svg>`;
    modal(`<div class="modal-head"><h3>Xong! File của bạn đã sẵn sàng</h3><button class="modal-close" data-close>×</button></div>
      <div class="kv"><dt>Tên</dt><dd>${esc(r.filename)}</dd><dt>Item</dt><dd>${(r.names || []).map((n) => `<div>${esc(n)}</div>`).join("")}</dd><dt>Dung lượng</dt><dd>${fmtBytes(r.size)}</dd><dt>Chi phí</dt><dd>Miễn phí</dd>${r.cached ? `<dt></dt><dd class="muted">dùng lại bản đã tạo trước đó</dd>` : ""}</div>
      ${(r.report?.notes || []).map((n) => `<div class="notice small mt" style="border-color:#e0a800">⚠ ${esc(n)}</div>`).join("")}
      <div class="notice small mt">Vào game xem ${r.pairs > 1 ? "các item này" : "item này"} trong kho một lần (để game tải dữ liệu) → thoát game → ${iosOn() ? "dùng <b>Filza</b> dán file vào đúng thư mục <code>Documents/contentcache/Optional/ios/…</code> của Free Fire (xem “Lưu ý khi dán bằng Filza.txt” trong zip)" : "dán file theo đúng thư mục trong zip"} → mở lại game.${(r.files || 0) > 1 ? ` Zip có <b>${r.files} file</b>, dán hết.` : ""}</div>
      <a class="btn btn-brand btn-lg btn-block mt" href="${esc(r.url)}" download="${esc(r.filename)}">Tải ${esc(r.filename)}</a>
      <p class="tiny faint mt">Link tải có hạn 10 phút; tải lại miễn phí trong ${cfg.site.freeRedownloadHours} giờ tại <a href="/builds" class="link">File đã tạo</a>.</p>
      ${guide ? `<div class="guide-row mt"><a class="btn guide-video" href="${esc(guide)}" target="_blank" rel="noopener">${play}Video hướng dẫn cài${iosOn() ? " (iOS)" : ""}</a></div>` : ""}`);
  }

  function renderFooter() {
    const c = (cfg.site.contacts || []).filter((x) => x.value);
    $("#footer").innerHTML = c.length ? `<span class="row">${c.map((x) => `<a href="${esc(x.value)}" target="_blank" rel="noopener">${esc(x.label)}</a>`).join("")}</span>` : "";
    $("#footer").classList.toggle("hidden", !c.length);
  }

  onUser(() => { renderPicks(); loadMine(); });
  loadCatalog().catch((e) => { $("#items").innerHTML = `<div class="empty">${esc(e.message)}</div>`; $("#items").classList.remove("is-loading"); });
})();
