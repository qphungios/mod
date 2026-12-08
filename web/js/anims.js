/* Hoạt ảnh trong trận: chọn bộ Hồi máu / Nhảy qua cửa sổ / Nhảy lên lốp xe + Dáng chạy -> một file optionalab_maxanimation.
   02/12/2026 (bản 275): chọn kèm Nắm đấm mặc định (trang /macdinh) ngay tại đây -> một lần tạo, một file có đủ (route
   /api/fistdef/build nhận thêm anim). Lựa chọn nhớ chung với /macdinh (js/maxanimshare.js). Ô "Gộp" chỉ còn cho file Nhân vật
   có Tiếng đấm trong trận (mở sẵn bằng /anims?merge=<id> từ trang Nhân vật). */
(async function () {
  const { $, $$, esc, fmtBytes, toast, modal, api, boot, onUser, requireLogin, refreshMe } = MSFF;
  const cfg = await boot();
  const acfg = cfg.site.anims || {};
  const share = MSFF.maxShare.load();
  const state = {
    edition: localStorage.getItem("msff_ed") || "ffmax",
    platform: localStorage.getItem("msff_plat") || "android",
    picks: { cure: share.cure, window: share.window, falling: share.falling, run: share.run }, data: null,
    fist: share.fist, fdata: null,
    mine: [], merge: new URLSearchParams(location.search).get("merge") || "",
  };
  // FF Thường không có cài đặt Hoạt ảnh
  const editions = cfg.editions.filter((e) => !e.hidden && e.key !== "ffth");
  if (!editions.some((e) => e.key === state.edition)) state.edition = editions.find((e) => e.key === "ffvn")?.key || editions[0]?.key || "ffmax";
  const iosOn = () => state.platform === "ios";
  // file Nhân vật đang chọn gộp: chỉ tính khi có trong danh sách file của user, đúng bản game + nền tảng đang xem
  const mergeList = () => state.mine.filter((b) => b.edition === state.edition && (b.platform || "android") === state.platform);
  const mergeId = () => (mergeList().some((b) => b.id === state.merge) ? state.merge : "");
  const fistOf = () => (mergeId() ? null : state.fdata?.skins.find((s) => s.key === state.fist)) || null;
  // kèm nắm đấm -> giá của trang Mặc định (một lần trừ xu cho cả file)
  const cost = () => (fistOf() ? state.fdata.cost : state.data?.cost) || 0;
  const costText = () => (cost() ? `${cost()} xu` : "miễn phí");
  const opt = (k, label, cur, dis) => `<option value="${esc(k)}" ${k === cur ? "selected" : ""} ${dis ? "disabled" : ""}>${esc(label)}</option>`;
  const saveShare = () => MSFF.maxShare.save({ ...state.picks, fist: state.fist });

  renderFooter();
  if (acfg.note) { $("#animNote").textContent = acfg.note; $("#animNote").classList.remove("hidden"); }

  async function loadCatalog() {
    state.data = null; state.fdata = null;
    $("#kinds").innerHTML = `<div class="card"><div class="items is-loading">${Array.from({ length: 4 }, () => `<div class="item skel" aria-hidden="true"><div class="thumb sk"></div><div class="name sk"></div></div>`).join("")}</div></div>`;
    renderSelects();
    const q = `edition=${encodeURIComponent(state.edition)}&platform=${encodeURIComponent(state.platform)}&v=${Number(cfg.catalogRev) || 0}`;
    // skin nắm đấm mặc định của trang /macdinh (tắt / lỗi -> trang vẫn tạo được file hoạt ảnh đơn)
    const fp = cfg.site.fistdef?.enabled === false ? Promise.resolve(null) : api(`/api/fistdef/catalog?${q}`).catch(() => null);
    try {
      state.data = await api(`/api/anims/catalog?${q}`);
    } catch (e) {
      $("#kinds").innerHTML = `<div class="empty">${esc(e.message)}</div>`;
      renderPicks();
      return;
    }
    const fd = await fp;
    state.fdata = fd && fd.available ? fd : null;
    for (const k of state.data.kinds) if (!k.options.some((o) => o.key === state.picks[k.key])) state.picks[k.key] = "";
    if (!state.data.run.some((r) => r.key === state.picks.run)) state.picks.run = "keep";
    renderAll();
  }
  function renderAll() { renderSelects(); renderKinds(); renderPicks(); }

  function renderSelects() {
    const iosSite = !!cfg.site.ios?.enabled;
    $("#platSel").innerHTML = (cfg.platforms || [{ key: "android", name: "Android" }, { key: "ios", name: "iOS" }])
      .map((p) => opt(p.key, p.key === "ios" && !iosSite ? `${p.name} (sắp có)` : p.name, state.platform, p.key === "ios" && !iosSite)).join("");
    $("#edSel").innerHTML = editions.map((e) => opt(e.key, e.short, state.edition)).join("");
    const runs = state.data?.run || [];
    $("#runSel").innerHTML = runs.map((r) => opt(r.key, r.name, state.picks.run)).join("");
    // Nắm đấm mặc định: chọn nhiều lên đầu như trang /macdinh. Đang gộp file Nhân vật -> khoá (file đó đã có nắm đấm riêng).
    const skins = (state.fdata?.skins || []).map((s, i) => ({ s, i })).sort((a, b) => (b.s.picks || 0) - (a.s.picks || 0) || a.i - b.i).map((x) => x.s);
    const cur = fistOf()?.key || "";
    $("#fistSel").innerHTML = opt("", mergeId() ? "Đã có trong file Nhân vật" : skins.length ? "Không kèm" : "Chưa có cho bản này", cur)
      + skins.map((s) => opt(s.key, s.name, cur)).join("");
    $("#fistSel").disabled = !skins.length || !!mergeId();
    $("#runHint").textContent = [state.data?.runNote || "", fistOf() ? "Nắm đấm mặc định: trong trận dùng tay không, chạy nhanh rồi nằm để hiện nắm đấm; đấm có hiệu ứng và tiếng." : ""].filter(Boolean).join(" ");
  }
  $("#edSel").onchange = (e) => { state.edition = e.target.value; localStorage.setItem("msff_ed", state.edition); loadCatalog(); renderMerge(); };
  $("#platSel").onchange = (e) => { state.platform = e.target.value; localStorage.setItem("msff_plat", state.platform); loadCatalog(); renderMerge(); };
  $("#runSel").onchange = (e) => { state.picks.run = e.target.value; saveShare(); renderPicks(); };
  $("#fistSel").onchange = (e) => { state.fist = e.target.value; saveShare(); renderSelects(); renderPicks(); };

  // Xem 3D có chuyển động (04/12/2026, js/motion3d.js + /api/motion/anim): chỉ bộ sưu tập (đổi động tác); "Mặc định" và
  // hiệu ứng theo trang phục giữ động tác gốc nên không có nút
  const motionOn = (o) => !!(o.key && !o.cos && MSFF.motion3d && cfg.site.motion3d !== false);
  function openMotion(kind, o) {
    const k = state.data?.kinds.find((x) => x.key === kind);
    // xem bản đứng; lốp xe xem kiểu tay không (game có thêm bản ngồi / cầm súng, cùng bộ)
    const sub = { cure: "Hồi máu khi đứng: mở đầu → lặp → kết thúc.", falling: "Nhảy lên lốp xe khi tay không: bật lên → rơi → tiếp đất.",
      window: "Nhảy qua cửa sổ." }[kind] || "";
    const url = (g) => `/api/motion/anim?edition=${encodeURIComponent(state.edition)}&platform=${encodeURIComponent(state.platform)}&kind=${encodeURIComponent(kind)}&set=${encodeURIComponent(o.key)}&gender=${g}`;
    MSFF.motion3d.open({ title: `${k?.label || ""}: ${o.name}`, sub: `${sub} Hiệu ứng / âm thanh có trong game.`, genders: ["male", "female"],
      clip: (g) => MSFF.motion3d.fetchClip(url(g), api) });
  }
  const tile = (o, cur, fav) => `<div class="item ${o.key === cur ? "active" : ""}" data-key="${esc(o.key)}">
        <div class="thumb">${o.icon ? `<img loading="lazy" width="256" height="256" src="${esc(o.icon)}" alt="" data-miss>` : ""}${fav?.has(o.key) ? `<span class="rb">Yêu thích</span>` : ""}${motionOn(o) ? `<button type="button" class="mv3 mv3-tile" title="Xem động tác 3D">Xem 3D</button>` : ""}</div>
        <div class="bar"></div><div class="name">${esc(o.name)}</div><span class="tick">✓</span></div>`;
  // chọn nhiều lên đầu (lượt chọn khi tạo file, như Studio / Súng / Mod lẻ); ô "Mặc định" luôn đứng đầu
  const byPicks = (list) => list.map((o, i) => ({ o, i })).sort((a, b) => (!a.o.key ? -1 : !b.o.key ? 1 : 0)
    || (b.o.picks || 0) - (a.o.picks || 0) || a.i - b.i).map((x) => x.o);
  function renderKinds() {
    $("#kinds").innerHTML = state.data.kinds.map((k) => {
      const sets = byPicks(k.options.filter((o) => !o.cos)), cos = byPicks(k.options.filter((o) => o.cos));
      const fav = new Set(k.options.filter((o) => o.key && (o.picks || 0) > 0).sort((a, b) => b.picks - a.picks).slice(0, 3).map((o) => o.key));
      return `<div class="card">
      <div class="card-head"><h3>${esc(k.label)}</h3></div>
      <p class="small muted">Bộ sưu tập: đổi cả động tác</p>
      <div class="items" data-kind="${esc(k.key)}">${sets.map((o) => tile(o, state.picks[k.key], fav)).join("")}</div>
      ${cos.length ? `<p class="small muted mt">Theo trang phục: giữ động tác gốc, thêm hiệu ứng của món đồ (${cos.length})</p>
      <div class="items" data-kind="${esc(k.key)}">${cos.map((o) => tile(o, state.picks[k.key], fav)).join("")}</div>` : ""}</div>`;
    }).join("");
    $$("#kinds .items .mv3-tile").forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        const el = b.closest(".item"), kind = el.parentElement.dataset.kind;
        const o = state.data.kinds.find((k) => k.key === kind)?.options.find((x) => x.key === el.dataset.key);
        if (o) openMotion(kind, o);
      };
      b.addEventListener("pointerenter", () => MSFF.motion3d.preload(), { once: true });
    });
    $$("#kinds .items .item").forEach((el) => el.onclick = () => {
      const kind = el.parentElement.dataset.kind;
      state.picks[kind] = el.dataset.key;
      saveShare();
      $$(`#kinds .items[data-kind="${kind}"] .item`).forEach((x) => x.classList.toggle("active", x === el));
      renderPicks();
    });
  }

  // Gộp với file Nhân vật (Studio) có Tiếng đấm trong trận: cùng một file maxanimation, dán riêng thì file sau đè file trước.
  // File Nắm đấm mặc định không còn nằm ở đây: chọn thẳng ở ô "Nắm đấm mặc định" phía trên (bản 275).
  async function loadMine() {
    if (!MSFF.user) { state.mine = []; renderMerge(); return; }
    try {
      const r = await api("/api/me/builds");
      state.mine = (r.rows || []).filter((b) => b.kind === "outfit" && b.ingameFist && b.status === "ok" && b.canDownload);
      // /anims?merge=<id> (nút "Thêm hoạt ảnh vào file này" ở trang Nhân vật): chuyển sang đúng bản game + nền tảng của file đó
      const want = state.mine.find((b) => b.id === state.merge);
      if (want && (want.edition !== state.edition || (want.platform || "android") !== state.platform) && editions.some((e) => e.key === want.edition)) {
        state.edition = want.edition; state.platform = want.platform || "android";
        loadCatalog();
      }
    } catch { state.mine = []; }
    renderMerge();
  }
  function renderMerge() {
    const list = mergeList();
    $("#mergeField").classList.toggle("hidden", !list.length);
    $("#mergeSel").innerHTML = `<option value="" ${!mergeId() ? "selected" : ""}>Không gộp, chỉ tạo file hoạt ảnh</option>`
      + list.slice(0, 20).map((b) => `<option value="${esc(b.id)}" ${b.id === mergeId() ? "selected" : ""}>Gộp vào file ${esc(b.label)}</option>`).join("");
    $("#mergeHint").textContent = mergeId() ? "Zip mới có đủ nhân vật, nắm đấm trong trận và hoạt ảnh. Dán file mới thay file cũ." : "";
    renderSelects();
    renderPicks();
  }
  $("#mergeSel").onchange = (e) => { state.merge = e.target.value; renderMerge(); };

  const chosen = () => {
    if (!state.data) return [];
    const rows = state.data.kinds.map((k) => ({ lbl: k.label, rm: k.key, o: k.options.find((o) => o.key === state.picks[k.key]) }))
      .filter((r) => r.o && r.o.key);
    const run = state.data.run.find((r) => r.key === state.picks.run);
    if (run && run.key !== "keep") rows.push({ lbl: "Dáng chạy", rm: "run", o: { name: run.name } });
    return rows;
  };
  // nút × ở ô Lựa chọn (02/12 tối, user: "thêm nút x để user bỏ item đó nếu không muốn kèm")
  function removePick(rm) {
    if (rm === "fist") state.fist = "";
    else if (rm === "run") state.picks.run = "keep";
    else if (rm in state.picks) state.picks[rm] = "";
    saveShare();
    renderAll();
  }

  function renderPicks() {
    const f = fistOf();
    const rows = [...chosen(), ...(f ? [{ lbl: "Nắm đấm mặc định", rm: "fist", o: { name: f.name, icon: f.icon } }] : [])];
    $("#pickList").innerHTML = rows.length
      ? rows.map(({ lbl, o, rm }) => `<div class="pick">${o.icon ? `<img src="${esc(o.icon)}" alt="" data-miss>` : `<span class="ph"></span>`}
          <div style="min-width:0"><div class="lbl">${esc(lbl)}</div><div class="nm">${esc(o.name)}</div></div>
          <button class="x" type="button" data-rm="${esc(rm)}" title="Bỏ ${esc(lbl)}" aria-label="Bỏ ${esc(lbl)}">×</button></div>`).join("")
      : `<div class="pick"><span class="ph"></span><div><div class="lbl">Chưa chọn</div><div class="nm muted">chọn ít nhất một hoạt ảnh, dáng chạy hoặc nắm đấm</div></div></div>`;
    $$("#pickList .x").forEach((b) => b.onclick = () => removePick(b.dataset.rm));
    const warns = [];
    if (state.data && !state.data.available) warns.push(esc(state.data.note || "Bản game này chưa làm được hoạt ảnh."));
    if (!mergeId()) warns.push(MSFF.maxShare.NOTE + (state.fdata && !f ? " Muốn có nắm đấm cho mọi nhân vật, chọn ô <b>Nắm đấm mặc định</b> phía trên." : ""));
    $("#warnBox").innerHTML = warns.map((w) => `<div class="notice small">${w}</div>`).join("");
    const b = $("#costBadge"); if (b) b.textContent = costText();
    // gộp file Nhân vật cần ít nhất một hoạt ảnh / dáng chạy; kèm nắm đấm thì chỉ nắm đấm cũng tạo được
    $("#buildBtn").disabled = !(mergeId() ? chosen().length : rows.length) || !state.data?.available || cfg.site.maintenance;
    $("#buildHint").textContent = cfg.site.maintenance ? "Web đang bảo trì."
      : `Vào game bật Hoạt ảnh trong Cài đặt thì mới thấy. Tải lại file đã tạo miễn phí trong ${cfg.site.freeRedownloadHours} giờ ở mục File đã tạo.`;
  }
  $("#clearBtn").onclick = () => { state.picks = { cure: "", window: "", falling: "", run: "keep" }; state.fist = ""; saveShare(); if (state.data) renderAll(); };

  $("#buildBtn").onclick = async () => {
    if (!requireLogin()) return;
    const u = MSFF.user, need = cost();
    if (!u.isAdmin && u.coins < need) {
      modal(`<div class="modal-head"><h3>Không đủ xu</h3><button class="modal-close" data-close>×</button></div>
        <p>Bạn có <b>${u.coins}</b> xu, cần <b>${need}</b> xu để tạo file.</p>
        <div class="row mt"><a class="btn btn-brand" href="/earn">Kiếm xu miễn phí</a><a class="btn" href="/topup">Nạp xu</a></div>`);
      return;
    }
    const f = fistOf();
    const btn = $("#buildBtn"); btn.disabled = true; btn.innerHTML = `<span class="spin"></span> Đang tạo…`;
    const m = modal(`<div class="modal-head"><h3>Đang tạo file</h3></div>
      <div class="build-wait"><div class="build-spin" role="status" aria-label="Đang xử lí file"></div>
        <p class="muted small" id="_st">Đang ghép hoạt ảnh${f ? " + nắm đấm" : ""}… thường ${f ? "1–3 phút" : "30–90 giây"}. Máy chủ đang bận thì trang tự chờ.</p></div>`);
    const onBusy = () => { const p = $("#_st", m.el); if (p) p.textContent = "Máy chủ đang ghép file khác. Trang vẫn chờ, không cần bấm lại."; };
    try {
      // kèm Nắm đấm mặc định -> route của trang Mặc định (một file có cả hai); không thì route hoạt ảnh như cũ
      const r = f
        ? await api("/api/fistdef/build", { method: "POST", retryBusy: 3, onBusy,
          body: { edition: state.edition, platform: state.platform, skin: f.key, aura: true, sound: true, anim: chosen().length ? state.picks : null } })
        : await api("/api/anims/build", { method: "POST", retryBusy: 3, onBusy,
          body: { edition: state.edition, platform: state.platform, picks: state.picks, mergeId: mergeId() } });
      m.close();
      await refreshMe();
      showResult(r, !!f);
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

  function showResult(r, withFist) {
    if (MSFF.appInstallResult && MSFF.appInstallResult(r, state.edition, withFist ? "hoạt ảnh + nắm đấm" : "hoạt ảnh")) return;
    MSFF.downloadGeneratedFile(r);
    const g = cfg.site.guideVideo;
    const guide = g && typeof g === "object" ? String((iosOn() ? g.ios : g.android) || "").trim() : String(g || "").trim();
    const play = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5-11-6.5z"/></svg>`;
    modal(`<div class="modal-head"><h3>Xong! File của bạn đã sẵn sàng</h3><button class="modal-close" data-close>×</button></div>
      <div class="kv"><dt>Tên</dt><dd>${esc(r.filename)}</dd><dt>Gồm</dt><dd>${(r.names || []).map((n) => `<div>${esc(n)}</div>`).join("")}</dd><dt>Dung lượng</dt><dd>${fmtBytes(r.size)}</dd><dt>Chi phí</dt><dd>Miễn phí</dd>${r.cached ? `<dt></dt><dd class="muted">dùng lại bản đã tạo trước đó</dd>` : ""}</div>
      <div class="notice small mt">Vào game bật <b>Hoạt ảnh</b> trong Cài đặt → thoát game → ${iosOn() ? "dùng <b>Filza</b> dán file vào đúng thư mục <code>Documents/contentcache/Optional/ios/…</code> của Free Fire (xem “Lưu ý khi dán bằng Filza.txt” trong zip)" : "dán file theo đúng thư mục trong zip"} → vào trận ${withFist ? "tay không + chạy nhanh + nằm để hiện nắm đấm" : "để xem"}.${(r.files || 0) > 1 ? ` Zip có <b>${r.files} file</b>, dán hết.` : ""}</div>
      <div class="notice small mt">File này thay luôn file Hoạt ảnh / Nắm đấm cũ (nếu có). Đừng dán thêm file Hoạt ảnh hay file Nắm đấm khác sau nó, file sau sẽ đè file này.</div>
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
  loadCatalog();
  loadMine();
})();
