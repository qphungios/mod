/* Nắm đấm mặc định (trang /macdinh, 01/12/2026): chọn skin nắm đấm -> một file optionalab_maxanimation cho mọi nhân vật.
   Tay không + chạy nhanh + nằm = hào quang tay; đấm = hiệu ứng + tiếng skin.
   02/12/2026 (bản 275): Dáng chạy + Hoạt ảnh (hồi máu / cửa sổ / lốp xe) chọn ngay tại đây, tạo MỘT lần ra một file có đủ
   (trước đó phải tạo file Hoạt ảnh riêng rồi "Gộp vào", user báo nhiều người không biết dùng). Lựa chọn hoạt ảnh nhớ chung
   với trang /anims (js/maxanimshare.js). */
(async function () {
  const { $, $$, esc, fmtBytes, toast, modal, api, boot, onUser, requireLogin, refreshMe } = MSFF;
  const cfg = await boot();
  const fcfg = cfg.site.fistdef || {};
  const share = MSFF.maxShare.load();
  const state = {
    edition: localStorage.getItem("msff_ed") || "ffvn",
    platform: localStorage.getItem("msff_plat") || "android",
    skin: share.fist || localStorage.getItem("msff_fistdef") || "nb", aura: true, sound: true, data: null,
    anim: { cure: share.cure, window: share.window, falling: share.falling, run: share.run }, adata: null,
  };
  // FF Thường không có cài đặt Hoạt ảnh
  const editions = cfg.editions.filter((e) => !e.hidden && e.key !== "ffth");
  if (!editions.some((e) => e.key === state.edition)) state.edition = editions.find((e) => e.key === "ffvn")?.key || editions[0]?.key || "ffmax";
  const iosOn = () => state.platform === "ios";
  const cost = () => state.data?.cost || 0;
  const costText = () => (cost() ? `${cost()} xu` : "miễn phí");
  const opt = (k, label, cur, dis) => `<option value="${esc(k)}" ${k === cur ? "selected" : ""} ${dis ? "disabled" : ""}>${esc(label)}</option>`;
  const skinOf = () => state.data?.skins.find((s) => s.key === state.skin);
  const animOn = () => !!state.adata && cfg.site.anims?.enabled !== false;
  const saveShare = () => MSFF.maxShare.save({ ...state.anim, fist: state.skin });

  renderFooter();
  if (fcfg.note) { $("#fdNote").textContent = fcfg.note; $("#fdNote").classList.remove("hidden"); }

  function howTo() {
    modal(`<div class="modal-head"><h3>🚀 Mod Nắm Đấm Mặc Định</h3><button class="modal-close" data-close>×</button></div>
      <p><b>Cách kích hoạt hiệu ứng nắm đấm trong trận</b></p>
      <ol class="small" style="padding-left:18px;line-height:1.8">
        <li>Vào game bật <b>Cài đặt → Hiển thị → Hoạt ảnh</b>, thoát game rồi dán file mod.</li>
        <li>Trong trận dùng <b>tay không</b> (không cầm katana, chảo…).</li>
        <li>Nhấn <b>chạy nhanh</b> rồi ấn <b>nằm</b> → nắm đấm hiện trên hai tay và giữ suốt trận, kể cả khi cầm súng. Chỉ cần làm <b>một lần</b> mỗi trận.</li>
        <li>Đấm là ra hiệu ứng + tiếng của skin đã chọn.</li>
      </ol>
      <p class="small muted">Tiếng nắm đấm được nhúng sẵn vào file hoạt ảnh, không cần vào mục ưa thích tải dữ liệu nắm đấm. Hỗ trợ FF MAX và FF VN (Android, iOS khi web bật iOS).</p>
      <div class="notice small mt">${MSFF.maxShare.NOTE} Dáng chạy và hoạt ảnh (hồi máu, nhảy cửa sổ, nhảy lốp xe) chọn được ngay trên trang này.</div>
      <button class="btn btn-brand btn-block mt" data-close>Đã hiểu</button>`);
  }
  $("#howBtn").onclick = howTo;
  if (!localStorage.getItem("msff_fistdef_how")) { localStorage.setItem("msff_fistdef_how", "1"); setTimeout(howTo, 400); }

  async function loadCatalog() {
    state.data = null; state.adata = null;
    $("#skins").innerHTML = Array.from({ length: 8 }, () => `<div class="item skel" aria-hidden="true"><div class="thumb sk"></div><div class="name sk"></div></div>`).join("");
    $("#skins").classList.add("is-loading");
    renderSelects();
    const q = `edition=${encodeURIComponent(state.edition)}&platform=${encodeURIComponent(state.platform)}&v=${Number(cfg.catalogRev) || 0}`;
    // danh sách hoạt ảnh + dáng chạy của trang /anims (tắt / lỗi -> trang vẫn tạo được file nắm đấm đơn)
    const ap = cfg.site.anims?.enabled === false ? Promise.resolve(null) : api(`/api/anims/catalog?${q}`).catch(() => null);
    try {
      state.data = await api(`/api/fistdef/catalog?${q}`);
    } catch (e) {
      $("#skins").innerHTML = `<div class="empty">${esc(e.message)}</div>`;
      renderPicks();
      return;
    } finally { $("#skins").classList.remove("is-loading"); }
    const ad = await ap;
    state.adata = ad && ad.available ? ad : null;
    if (state.adata) {
      for (const k of state.adata.kinds) if (!k.options.some((o) => o.key === state.anim[k.key])) state.anim[k.key] = "";
      if (!state.adata.run.some((r) => r.key === state.anim.run)) state.anim.run = "keep";
    }
    if (!state.data.skins.some((s) => s.key === state.skin)) state.skin = state.data.skins[0]?.key || "";
    renderSelects();
    renderAnim();
    renderSkins();
    renderPicks();
  }

  function renderSelects() {
    const iosSite = !!cfg.site.ios?.enabled;
    $("#platSel").innerHTML = (cfg.platforms || [{ key: "android", name: "Android" }, { key: "ios", name: "iOS" }])
      .map((p) => opt(p.key, p.key === "ios" && !iosSite ? `${p.name} (sắp có)` : p.name, state.platform, p.key === "ios" && !iosSite)).join("");
    $("#edSel").innerHTML = editions.map((e) => opt(e.key, e.short, state.edition)).join("");
    const runs = state.adata?.run || [];
    $("#runSel").innerHTML = runs.length ? runs.map((r) => opt(r.key, r.name, state.anim.run)).join("") : opt("keep", "Giữ nguyên dáng chạy", "keep");
    $("#runSel").disabled = !runs.length;
    $("#runHint").textContent = runs.length ? (state.adata.runNote || "") : "";
  }
  $("#edSel").onchange = (e) => { state.edition = e.target.value; localStorage.setItem("msff_ed", state.edition); loadCatalog(); };
  $("#platSel").onchange = (e) => { state.platform = e.target.value; localStorage.setItem("msff_plat", state.platform); loadCatalog(); };
  $("#runSel").onchange = (e) => { state.anim.run = e.target.value; saveShare(); renderPicks(); };
  $("#auraChk").onchange = (e) => { state.aura = e.target.checked; renderPicks(); };
  $("#soundChk").onchange = (e) => { state.sound = e.target.checked; renderPicks(); };

  // Hồi máu / Nhảy qua cửa sổ / Nhảy lên lốp xe: ô chọn gọn (hình từng bộ xem ở trang Hoạt ảnh)
  function renderAnim() {
    $("#animCard").classList.toggle("hidden", !animOn());
    if (!animOn()) return;
    $("#animSels").innerHTML = state.adata.kinds.map((k) => {
      const sets = k.options.filter((o) => o.key && !o.cos), cos = k.options.filter((o) => o.cos);
      return `<div class="field"><label for="an_${esc(k.key)}">${esc(k.label)}</label>
        <select class="input" id="an_${esc(k.key)}" data-kind="${esc(k.key)}">${opt("", "Không đổi", state.anim[k.key])}
          ${sets.length ? `<optgroup label="Bộ sưu tập">${sets.map((o) => opt(o.key, o.name, state.anim[k.key])).join("")}</optgroup>` : ""}
          ${cos.length ? `<optgroup label="Theo trang phục">${cos.map((o) => opt(o.key, o.name, state.anim[k.key])).join("")}</optgroup>` : ""}
        </select></div>`;
    }).join("");
    $$("#animSels select").forEach((el) => el.onchange = () => { state.anim[el.dataset.kind] = el.value; saveShare(); renderPicks(); });
  }

  function renderSkins() {
    // chọn nhiều lên đầu (lượt chọn khi tạo file, như Studio / Súng / Mod lẻ); bằng nhau giữ thứ tự server (Chidori đầu, rồi tên)
    const list = state.data.skins.map((s, i) => ({ s, i })).sort((a, b) => (b.s.picks || 0) - (a.s.picks || 0) || a.i - b.i).map((x) => x.s);
    const fav = new Set(list.filter((s) => (s.picks || 0) > 0).slice(0, 3).map((s) => s.key));
    $("#skinCount").textContent = `${list.length} skin`;
    $("#skins").innerHTML = list.map((s) => `<div class="item ${s.key === state.skin ? "active" : ""}" data-key="${esc(s.key)}" title="${esc(s.name)}">
        <div class="thumb">${s.icon ? `<img loading="lazy" width="256" height="256" src="${esc(s.icon)}" alt="" data-fb="${esc(s.fallback && s.fallback !== s.icon ? s.fallback : "")}" data-miss>` : ""}
          ${s.sound ? `<span class="vfx snd" title="Có sẵn tiếng nắm đấm">ÂM</span>` : ""}${fav.has(s.key) ? `<span class="rb">Yêu thích</span>` : ""}</div>
        <div class="bar"></div><div class="name">${esc(s.name)}</div><span class="tick">✓</span></div>`).join("");
    $$("#skins .item").forEach((el) => el.onclick = () => {
      state.skin = el.dataset.key;
      localStorage.setItem("msff_fistdef", state.skin);
      saveShare();
      $$("#skins .item").forEach((x) => x.classList.toggle("active", x === el));
      renderPicks();
    });
  }

  // hoạt ảnh + dáng chạy đang chọn (chỉ khi bản game này có)
  const animRows = () => {
    if (!animOn()) return [];
    const rows = state.adata.kinds.map((k) => ({ lbl: k.label, rm: k.key, o: k.options.find((o) => o.key && o.key === state.anim[k.key]) })).filter((r) => r.o);
    const run = state.adata.run.find((r) => r.key === state.anim.run);
    if (run && run.key !== "keep") rows.push({ lbl: "Dáng chạy", rm: "run", o: { name: run.name } });
    return rows.map(({ lbl, rm, o }) => ({ lbl, rm, nm: o.name, icon: o.icon || "" }));
  };
  // nút × ở ô Lựa chọn (02/12 tối, user: "thêm nút x để user bỏ item đó nếu không muốn kèm"): bỏ từng phần kèm theo.
  // Skin nắm đấm là phần chính của trang nên không có ×.
  function removePick(rm) {
    if (rm === "aura") { state.aura = false; $("#auraChk").checked = false; }
    else if (rm === "sound") { state.sound = false; $("#soundChk").checked = false; }
    else if (rm === "run") { state.anim.run = "keep"; saveShare(); renderSelects(); }
    else if (rm in state.anim) { state.anim[rm] = ""; saveShare(); renderAnim(); }
    renderPicks();
  }
  const animBody = () => (animRows().length ? { cure: state.anim.cure, window: state.anim.window, falling: state.anim.falling, run: state.anim.run } : null);

  function renderPicks() {
    const s = skinOf();
    const rows = s ? [{ lbl: "Nắm đấm", nm: s.name, icon: s.icon }] : [];
    if (s && state.aura) rows.push({ lbl: "Hào quang", rm: "aura", nm: s.aura ? "Chạy nhanh + nằm" : "Skin này không có hào quang tay" });
    if (s && state.sound) rows.push({ lbl: "Tiếng", rm: "sound", nm: s.sound ? "Có sẵn trong file" : "Skin này không có tiếng riêng" });
    if (s) rows.push(...animRows());
    $("#pickList").innerHTML = rows.length
      ? rows.map(({ lbl, nm, icon, rm }) => `<div class="pick">${icon ? `<img src="${esc(icon)}" alt="" data-miss>` : `<span class="ph"></span>`}
          <div style="min-width:0"><div class="lbl">${esc(lbl)}</div><div class="nm">${esc(nm)}</div></div>
          ${rm ? `<button class="x" type="button" data-rm="${esc(rm)}" title="Bỏ ${esc(lbl)}" aria-label="Bỏ ${esc(lbl)}">×</button>` : ""}</div>`).join("")
      : `<div class="pick"><span class="ph"></span><div><div class="lbl">Chưa chọn</div><div class="nm muted">chọn một skin nắm đấm</div></div></div>`;
    $$("#pickList .x").forEach((b) => b.onclick = () => removePick(b.dataset.rm));
    const warns = [];
    if (state.data && !state.data.available) warns.push(esc(state.data.note || "Bản game này chưa làm được nắm đấm mặc định."));
    warns.push(MSFF.maxShare.NOTE);
    $("#warnBox").innerHTML = warns.map((w) => `<div class="notice small">${w}</div>`).join("");
    const b = $("#costBadge"); if (b) b.textContent = costText();
    $("#buildBtn").disabled = !s || !state.data?.available || cfg.site.maintenance;
    $("#buildHint").textContent = cfg.site.maintenance ? "Web đang bảo trì."
      : `Vào game bật Hoạt ảnh trong Cài đặt thì mới thấy. Tải lại file đã tạo miễn phí trong ${cfg.site.freeRedownloadHours} giờ ở mục File đã tạo.`;
  }

  $("#buildBtn").onclick = async () => {
    if (!requireLogin()) return;
    const u = MSFF.user, need = cost();
    if (!u.isAdmin && u.coins < need) {
      modal(`<div class="modal-head"><h3>Không đủ xu</h3><button class="modal-close" data-close>×</button></div>
        <p>Bạn có <b>${u.coins}</b> xu, cần <b>${need}</b> xu để tạo file.</p>
        <div class="row mt"><a class="btn btn-brand" href="/earn">Kiếm xu miễn phí</a><a class="btn" href="/topup">Nạp xu</a></div>`);
      return;
    }
    const anim = animBody();
    const btn = $("#buildBtn"); btn.disabled = true; btn.innerHTML = `<span class="spin"></span> Đang tạo…`;
    const m = modal(`<div class="modal-head"><h3>Đang tạo file</h3></div>
      <div class="build-wait"><div class="build-spin" role="status" aria-label="Đang xử lí file"></div>
        <p class="muted small" id="_st">Đang ghép nắm đấm${anim ? " + hoạt ảnh" : ""}… thường ${anim ? "1–3 phút" : "30–90 giây"}. Máy chủ đang bận thì trang tự chờ.</p></div>`);
    try {
      const r = await api("/api/fistdef/build", { method: "POST", retryBusy: 3, onBusy: () => { const p = $("#_st", m.el); if (p) p.textContent = "Máy chủ đang ghép file khác. Trang vẫn chờ, không cần bấm lại."; },
        body: { edition: state.edition, platform: state.platform, skin: state.skin, aura: state.aura, sound: state.sound, anim } });
      m.close();
      await refreshMe();
      showResult(r);
    } catch (e) {
      m.close();
      if (e.extra?.busy) toast("Máy chủ vẫn đang ghép file khác. Bấm Tạo file thêm lần nữa — không mất xu.", "", 7000);
      else toast(e.message, "danger", 7000);
      if (e.extra?.log) console.warn(e.extra.log);
      refreshMe();
    } finally {
      btn.innerHTML = `Tạo file <span class="badge" id="costBadge" style="background:rgba(255,255,255,.2);color:#fff">${costText()}</span>`;
      renderPicks();
    }
  };

  function showResult(r) {
    if (MSFF.appInstallResult && MSFF.appInstallResult(r, state.edition, "nắm đấm mặc định")) return;
    MSFF.downloadGeneratedFile(r);
    const g = cfg.site.guideVideo;
    const guide = g && typeof g === "object" ? String((iosOn() ? g.ios : g.android) || "").trim() : String(g || "").trim();
    const play = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5-11-6.5z"/></svg>`;
    modal(`<div class="modal-head"><h3>Xong! File của bạn đã sẵn sàng</h3><button class="modal-close" data-close>×</button></div>
      <div class="kv"><dt>Tên</dt><dd>${esc(r.filename)}</dd><dt>Gồm</dt><dd>${(r.names || []).map((n) => `<div>${esc(n)}</div>`).join("")}</dd><dt>Dung lượng</dt><dd>${fmtBytes(r.size)}</dd><dt>Chi phí</dt><dd>Miễn phí</dd>${r.cached ? `<dt></dt><dd class="muted">dùng lại bản đã tạo trước đó</dd>` : ""}</div>
      <div class="notice small mt">Vào game bật <b>Hoạt ảnh</b> trong Cài đặt → thoát game → ${iosOn() ? "dùng <b>Filza</b> dán file vào đúng thư mục <code>Documents/contentcache/Optional/ios/…</code> của Free Fire (xem “Lưu ý khi dán bằng Filza.txt” trong zip)" : "dán file theo đúng thư mục trong zip"} → vào trận: tay không + chạy nhanh + nằm, rồi đấm.${(r.files || 0) > 1 ? ` Zip có <b>${r.files} file</b>, dán hết.` : ""}</div>
      <div class="notice small mt">File này thay luôn file Hoạt ảnh cũ (nếu có). Đừng dán thêm file Hoạt ảnh hay file Nắm đấm khác sau nó, file sau sẽ đè file này.</div>
      <a class="btn btn-brand btn-lg btn-block mt" href="${esc(r.url)}" download="${esc(r.filename)}">Tải ${esc(r.filename)}</a>
      <p class="tiny faint mt">Link tải có hạn 10 phút; tải lại miễn phí trong ${cfg.site.freeRedownloadHours} giờ tại <a href="/builds" class="link">File đã tạo</a>.</p>
      ${guide ? `<div class="guide-row mt"><a class="btn guide-video" href="${esc(guide)}" target="_blank" rel="noopener">${play}Video hướng dẫn cài${iosOn() ? " (iOS)" : ""}</a></div>` : ""}`);
  }

  function renderFooter() {
    const c = (cfg.site.contacts || []).filter((x) => x.value);
    $("#footer").innerHTML = c.length ? `<span class="row">${c.map((x) => `<a href="${esc(x.value)}" target="_blank" rel="noopener">${esc(x.label)}</a>`).join("")}</span>` : "";
    $("#footer").classList.toggle("hidden", !c.length);
  }

  onUser(() => { renderPicks(); });
  loadCatalog();
})();
