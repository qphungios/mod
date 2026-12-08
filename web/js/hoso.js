/* Mod lẻ · Ảnh hồ sơ (trang /hoso, 02/12/2026 bản 277): ảnh đại diện / nền thẻ tên / khuy cài. KHÔNG có tab riêng: người dùng
   vào từ ô Loại item của trang Mod lẻ (/items), trang này giữ tab Mod lẻ sáng và cùng ô Loại item.
   Bước 1 chọn ảnh ĐANG DÙNG trong game, bước 2 chọn ảnh muốn hiện: ảnh khác trong game, hoặc ảnh của bạn (web cắt + thu về
   đúng khung rồi gửi lên). Ảnh vẽ từ ảnh ghép /img/hoso/<loại>_<n>.webp, vị trí = thứ tự món trong danh sách.
   File chỉ ghi cache ảnh trên máy người dùng (ImageCache/CDNICON), không đụng bundle.
   03/12/2026 (bản 282): có iOS (user: "sao ios không có phần hồ sơ"). Cùng danh sách món, engine ghi file cache dạng iOS vào
   Documents/ImageCache/CDNICON. Nền tảng dùng chung khoá msff_plat với trang Mod lẻ. */
(async function () {
  const { $, $$, esc, fmtBytes, toast, modal, api, boot, onUser, requireLogin, refreshMe } = MSFF;
  const cfg = await boot();
  const pcfg = cfg.site.profile || {};
  const PAGE = 60;
  const state = {
    edition: localStorage.getItem("msff_ed") || "ffvn", platform: localStorage.getItem("msff_plat") === "ios" ? "ios" : "android",
    kind: localStorage.getItem("msff_hs_kind") || "avatar", step: "cur", src: "game",
    cur: {}, want: {}, own: {}, q: "", shown: PAGE, data: null, merge: "", builds: [],
    aiStyle: 0,
  };
  const editions = cfg.editions.filter((e) => !e.hidden);
  if (!editions.some((e) => e.key === state.edition)) state.edition = editions[0]?.key || "ffmax";
  const opt = (k, label, cur, dis) => `<option value="${esc(k)}" ${k === cur ? "selected" : ""} ${dis ? "disabled" : ""}>${esc(label)}</option>`;
  const kindOf = () => state.data?.kinds.find((k) => k.key === state.kind);
  const cost = () => state.data?.cost || 0;
  const costText = () => (cost() ? `${cost()} xu` : "miễn phí");
  const nameOf = (k, id) => k?.byId.get(Number(id))?.[1] || "";
  // iOS bật khi web bật iOS + không tắt riêng Ảnh hồ sơ iOS; có danh sách rồi thì theo máy chủ (platforms)
  const iosOk = () => (state.data ? (state.data.platforms || []).includes("ios") : !!(cfg.site.ios?.enabled && pcfg.ios !== false));
  const isIos = () => state.platform === "ios";
  if (isIos() && !iosOk()) state.platform = "android";

  renderFooter();
  if (pcfg.note) { $("#hsNote").textContent = pcfg.note; $("#hsNote").classList.remove("hidden"); }

  // ---- ảnh ghép: món thứ i nằm ở tấm floor(i / per), ô (i % per) ----
  function spriteStyle(k, id) {
    const sp = k.sprite, i = k.pos.get(Number(id));
    if (!sp || i === undefined) return "";
    const sheet = Math.floor(i / sp.per), n = i % sp.per;
    const inSheet = Math.min(sp.per, k.items.length - sheet * sp.per);
    const rows = Math.ceil(inSheet / sp.cols), col = n % sp.cols, row = Math.floor(n / sp.cols);
    const px = sp.cols > 1 ? (col / (sp.cols - 1)) * 100 : 0, py = rows > 1 ? (row / (rows - 1)) * 100 : 0;
    return `background-image:url(/img/hoso/${sp.sheets[sheet]}?v=${sp.v});background-size:${sp.cols * 100}% ${rows * 100}%;background-position:${px.toFixed(3)}% ${py.toFixed(3)}%`;
  }
  const sprite = (k, id) => `<i class="sp k-${esc(k.key)}" style="${spriteStyle(k, id)}"></i>`;

  async function loadCatalog() {
    $("#items").innerHTML = Array.from({ length: 8 }, () => `<div class="item skel" aria-hidden="true"><div class="thumb sk"></div><div class="name sk"></div></div>`).join("");
    try {
      const d = await api(`/api/profile/catalog?v=${Number(cfg.catalogRev) || 0}`);
      for (const k of d.kinds) {
        k.pos = new Map(k.items.map((r, i) => [r[0], i]));
        k.byId = new Map(k.items.map((r) => [r[0], r]));
        const hot = new Map((k.hot || []).map((id, i) => [id, i]));
        // được chọn nhiều lên đầu, còn lại món mới nhất trước (mã lớn hơn = ra sau)
        k.order = [...k.items].sort((a, b) => (hot.has(a[0]) ? hot.get(a[0]) : 99) - (hot.has(b[0]) ? hot.get(b[0]) : 99) || b[0] - a[0]);
        k.hotSet = new Set(k.hot || []);
      }
      state.data = d;
    } catch (e) {
      $("#items").innerHTML = `<div class="empty">${esc(e.message)}</div>`;
      renderPicks();
      return;
    }
    if (!kindOf()) state.kind = state.data.kinds[0]?.key || "avatar";
    if (isIos() && !iosOk()) state.platform = "android";
    renderSelects();
    renderAll();
  }

  function renderSelects() {
    $("#platSel").innerHTML = opt("android", "Android", state.platform) + (iosOk() ? opt("ios", "iOS", state.platform) : opt("ios", "iOS (đang tắt)", state.platform, true));
    $("#edSel").innerHTML = editions.map((e) => opt(e.key, e.short, state.edition)).join("");
    // Ô Loại item giống hệt trang Mod lẻ (user 02/12: "để 3 cái này vào phần mod lẻ luôn"): các loại item trước (items.js ghi
    // danh sách vào msff_icats), rồi nhóm Ảnh hồ sơ. Chọn một loại item thì quay về /items đúng loại đó.
    let cats = [];
    try { cats = JSON.parse(localStorage.getItem("msff_icats") || "[]").filter((c) => Array.isArray(c) && c[0] && c[1]); } catch { cats = []; }
    const itemOpts = cats.length ? cats.map(([k, l]) => opt("it:" + k, l, "")).join("") : opt("it:", "Item trong game (nắm đấm, ba lô, xe, pet…)", "");
    $("#kindSel").innerHTML = `${itemOpts}<optgroup label="Ảnh hồ sơ">${(state.data?.kinds || []).map((k) => opt(k.key, `${k.label} (${k.items.length})`, state.kind)).join("")}</optgroup>`;
  }
  $("#edSel").onchange = (e) => { state.edition = e.target.value; localStorage.setItem("msff_ed", state.edition); state.merge = ""; renderMerge(); renderPicks(); };
  $("#platSel").onchange = (e) => { state.platform = e.target.value === "ios" && iosOk() ? "ios" : "android"; localStorage.setItem("msff_plat", state.platform); state.merge = ""; renderMerge(); renderPicks(); };
  $("#kindSel").onchange = (e) => {
    if (e.target.value.startsWith("it:")) {
      const key = e.target.value.slice(3);
      if (key) localStorage.setItem("msff_icat", key);
      location.href = MSFF.skinFFEmbed ? "/items?client=skinff" : "/items";
      return;
    }
    state.kind = e.target.value; localStorage.setItem("msff_hs_kind", state.kind);
    state.step = state.cur[state.kind] ? "want" : "cur"; state.q = ""; $("#search").value = ""; state.shown = PAGE;
    renderAll();
  };

  function setStep(s) { state.step = s; state.shown = PAGE; renderAll(); }
  $$("#steps .step").forEach((b) => b.onclick = () => setStep(b.dataset.step));
  $$("#srcSeg button").forEach((b) => b.onclick = () => { state.src = b.dataset.src; renderAll(); });
  $("#search").oninput = (e) => { state.q = e.target.value.trim().toLowerCase(); state.shown = PAGE; renderItems(); };
  $("#moreBtn").onclick = () => { state.shown += PAGE * 2; renderItems(); };
  $("#clearBtn").onclick = () => { state.cur = {}; state.want = {}; state.own = {}; state.step = "cur"; state.src = "game"; renderAll(); };

  const fold = (s) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d");
  function renderItems() {
    const k = kindOf();
    if (!k) return;
    const sel = state.step === "cur" ? state.cur[k.key] : state.want[k.key];
    const other = state.step === "cur" ? null : state.cur[k.key];
    const q = fold(state.q);
    // r = [id, tên Việt, tên Anh?] — 06/12/2026 tìm cả tên Anh (người dùng chép từ thư viện vật phẩm FF)
    const list = k.order.filter((r) => r[0] !== other && (!q || fold(r[1]).includes(q) || fold(r[2] || "").includes(q) || String(r[0]).includes(q)));
    const show = list.slice(0, state.shown);
    $("#items").className = `items hs-items k-${k.key}`;
    $("#items").innerHTML = show.map((r) => `<div class="item ${r[0] === sel ? "active" : ""}" data-id="${r[0]}" title="${esc(r[1])} · ${r[0]}">
        <div class="thumb">${sprite(k, r[0])}${k.hotSet.has(r[0]) ? `<span class="rb">Yêu thích</span>` : ""}</div>
        <div class="bar"></div><div class="name">${esc(r[1])}</div><span class="tick">✓</span></div>`).join("");
    $("#itemsEmpty").classList.toggle("hidden", list.length > 0);
    $("#moreBtn").classList.toggle("hidden", list.length <= show.length);
    $("#moreBtn").textContent = `Xem thêm (${list.length - show.length})`;
    $("#listTitle").textContent = `${list.length} ảnh`;
    $$("#items .item").forEach((el) => el.onclick = () => {
      const id = Number(el.dataset.id);
      if (state.step === "cur") {
        state.cur[k.key] = id;
        if (state.want[k.key] === id) delete state.want[k.key];
        state.step = "want"; state.shown = PAGE; state.q = ""; $("#search").value = "";
        renderAll();
        $("#steps").scrollIntoView({ behavior: "smooth", block: "start" });
      } else {
        state.want[k.key] = id;
        $$("#items .item").forEach((x) => x.classList.toggle("active", x === el));
        renderPicks();
      }
    });
  }

  // ---- ảnh của bạn: cắt giữa cho kín khung (ảnh đại diện, nền) hoặc thu vừa khung, giữ nền trong (khuy cài) ----
  const outSize = (k) => (k.key === "pin" ? k.size : [k.size[0] * 2, k.size[1] * 2]);
  function fitToCanvas(img, k) {
    const [w, h] = outSize(k);
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const g = c.getContext("2d"); g.imageSmoothingQuality = "high";
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    const cover = !k.alpha;
    const s = cover ? Math.max(w / iw, h / ih) : Math.min(w / iw, h / ih);
    const dw = iw * s, dh = ih * s;
    if (cover) { g.fillStyle = "#000"; g.fillRect(0, 0, w, h); }
    g.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
    return c;
  }
  $("#ownPick").onclick = () => $("#ownFile").click();
  $("#ownClear").onclick = () => { delete state.own[state.kind]; renderOwn(); renderPicks(); };
  $("#ownFile").onchange = async (e) => {
    const f = e.target.files?.[0]; e.target.value = "";
    const k = kindOf();
    if (!f || !k) return;
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return toast("Chỉ nhận ảnh PNG, JPG hoặc WebP", "danger");
    if (f.size > 12 * 1024 * 1024) return toast("Ảnh quá lớn (tối đa 12 MB)", "danger");
    const url = URL.createObjectURL(f);
    try {
      const img = new Image();
      await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = url; });
      if (img.naturalWidth < 16 || img.naturalHeight < 16) throw new Error("nhỏ");
      const canvas = fitToCanvas(img, k);
      let data = canvas.toDataURL("image/png");
      if (data.length > 820000 && !k.alpha) data = canvas.toDataURL("image/jpeg", 0.9);
      if (data.length > 820000) throw new Error("lớn");
      state.own[k.key] = { data, canvas, name: f.name };
      state.src = "own";
      renderAll();
    } catch (err) {
      toast(err.message === "lớn" ? "Ảnh quá nhiều chi tiết, hãy thử ảnh khác" : "Không đọc được ảnh này, hãy thử ảnh khác", "danger");
    } finally { URL.revokeObjectURL(url); }
  };
  function renderOwn() {
    const k = kindOf();
    if (!k) return;
    const own = state.own[k.key];
    const [w, h] = k.size;
    $("#ownSize").textContent = `${w}×${h} px`;
    $("#ownHint").textContent = k.alpha
      ? `Ảnh PNG nền trong suốt là đẹp nhất. Web tự thu ảnh vừa khung vuông ${w}×${h}, không cắt mất hình.`
      : `Web tự cắt giữa và thu về ${w}×${h} px (tỉ lệ ${k.key === "banner" ? "ngang 11:3" : "vuông 1:1"}). Ảnh đúng tỉ lệ thì không bị cắt.`;
    const box = $("#ownPreview"); box.innerHTML = "";
    if (own) {
      const c = document.createElement("canvas"); c.width = own.canvas.width; c.height = own.canvas.height;
      c.getContext("2d").drawImage(own.canvas, 0, 0);
      c.style.width = `${Math.min(w, 260)}px`;
      box.appendChild(c);
    } else box.innerHTML = `<span class="muted small">Chưa chọn ảnh</span>`;
    $("#ownPick").textContent = own ? "Chọn ảnh khác" : "Chọn ảnh từ máy";
    $("#ownClear").classList.toggle("hidden", !own);
    renderAi();
  }

  // ---- lệnh AI theo ý người dùng (02/12/2026, user: "làm lệnh theo yêu cầu người dùng muốn thay đổi gì tuỳ sở thích") ----
  const AI_STYLES = [["Tự do", ""], ["Anime", "phong cách anime, nét sắc, màu rực"], ["Ngầu / tối", "tông tối, ánh sáng neon, cảm giác mạnh mẽ"],
    ["Dễ thương", "phong cách chibi dễ thương, màu pastel"], ["Hoàng kim", "tông vàng kim sang trọng, ánh kim loại"], ["Lửa", "hiệu ứng lửa và tia lửa, tông đỏ cam"],
    ["Băng", "hiệu ứng băng tuyết, tông xanh lạnh"], ["Chân thực", "phong cách tả thực, chi tiết cao"]];
  function aiPrompt() {
    const k = kindOf();
    if (!k) return "";
    const [w, h] = k.size;
    const wish = $("#aiWish").value.trim().replace(/\s+/g, " ");
    const style = AI_STYLES[state.aiStyle]?.[1] || "";
    const what = { avatar: "một ảnh đại diện (avatar) hình vuông", banner: "một ảnh nền thẻ tên (banner) nằm ngang", pin: "một huy hiệu (khuy cài) dạng logo" }[k.key];
    const rules = {
      avatar: [`Ảnh vuông tỉ lệ 1:1, hiển thị trong game ở cỡ ${w}×${h} px nên chủ thể phải to, rõ, nằm giữa khung.`, "Không để chữ nhỏ, không viền trắng, không khung tròn, không watermark."],
      banner: [`Ảnh ngang tỉ lệ 11:3 (rộng gấp khoảng 3,7 lần cao), hiển thị trong game ở cỡ ${w}×${h} px.`, "Tên người chơi sẽ đè lên nửa bên trái: để bên trái thoáng, chi tiết chính dồn sang phải.", "Không viền, không khung, không watermark, không chữ nhỏ."],
      pin: [`Ảnh vuông 1:1, nền TRONG SUỐT (PNG có alpha), hiển thị trong game ở cỡ ${w}×${h} px.`, "Một khối huy hiệu duy nhất nằm gọn giữa khung, viền rõ, không đổ bóng ra ngoài, không nền, không chữ nhỏ."],
    }[k.key];
    // 03/12/2026: thêm hai câu AI hay làm sai khi người dùng gửi kèm ảnh (trả nhiều ảnh / vẽ lại thành người khác) - cùng đợt nâng lệnh
    // AI của Thiết kế riêng (public/js/texdesign.js).
    return [`Hãy vẽ giúp mình ${what} dùng trong game Free Fire. Trả về đúng MỘT ảnh hoàn chỉnh (không ghép nhiều phương án vào một ảnh, không vẽ ảnh minh hoạ giao diện game).`,
      wish ? `Ý tưởng của mình: ${wish.replace(/[.\s]+$/, "")}.` : "Ý tưởng của mình: (viết điều bạn muốn ở ô phía trên)",
      "Nếu mình gửi kèm ảnh thì dùng đúng nhân vật / khuôn mặt / logo trong ảnh đó, không vẽ thành người hay hình khác.",
      style ? `Phong cách: ${style}.` : "",
      "Yêu cầu bắt buộc:", ...rules.map((r) => `- ${r}`), "- Xuất ảnh PNG chất lượng cao, đúng tỉ lệ đã nêu, không cắt, không thêm lề."].filter(Boolean).join("\n");
  }
  function renderAi() {
    $("#aiStyles").innerHTML = AI_STYLES.map(([n], i) => `<button type="button" class="${i === state.aiStyle ? "active" : ""}" data-i="${i}">${esc(n)}</button>`).join("");
    $$("#aiStyles button").forEach((b) => b.onclick = () => { state.aiStyle = Number(b.dataset.i); renderAi(); });
    $("#aiPrompt").textContent = aiPrompt();
  }
  $("#aiWish").oninput = () => { $("#aiPrompt").textContent = aiPrompt(); };
  $("#aiCopy").onclick = async () => {
    const text = aiPrompt();
    try { await navigator.clipboard.writeText(text); }
    catch { const t = document.createElement("textarea"); t.value = text; document.body.appendChild(t); t.select(); document.execCommand("copy"); t.remove(); }
    toast("Đã chép lệnh. Dán vào ChatGPT / Gemini rồi tải ảnh về.", "success", 4000);
  };

  // ---- lựa chọn + tạo file ----
  function current() {
    const k = kindOf();
    if (!k) return null;
    const cur = state.cur[k.key] || 0;
    const own = state.src === "own" ? state.own[k.key] : null;
    const want = state.src === "game" ? (state.want[k.key] || 0) : 0;
    return { k, cur, want, own, ready: !!cur && (!!want || !!own) };
  }
  function renderMerge() {
    const list = state.builds.filter((b) => b.kind === "profile" && b.canDownload && b.edition === state.edition && (b.platform || "android") === state.platform);
    $("#mergeField").classList.toggle("hidden", !list.length);
    if (!list.some((b) => b.id === state.merge)) state.merge = "";
    $("#mergeSel").innerHTML = opt("", "Không, tạo file mới", state.merge) + list.map((b) => opt(b.id, `${b.label} · ${(b.outfit || []).length} ảnh`, state.merge)).join("");
  }
  $("#mergeSel").onchange = (e) => { state.merge = e.target.value; renderPicks(); };

  function renderPicks() {
    const c = current();
    const k = c?.k;
    const rows = [];
    if (k) {
      rows.push(c.cur ? { lbl: "Đang dùng", nm: nameOf(k, c.cur), pic: sprite(k, c.cur), rm: "cur" } : { lbl: "Đang dùng", nm: `chọn ${k.noun} đang đặt trong game`, muted: true });
      if (c.own) rows.push({ lbl: "Đổi thành", nm: "Ảnh của bạn", pic: `<img class="own k-${esc(k.key)}" src="${c.own.data}" alt="">`, rm: "own" });
      else if (c.want) rows.push({ lbl: "Đổi thành", nm: nameOf(k, c.want), pic: sprite(k, c.want), rm: "want" });
      else rows.push({ lbl: "Đổi thành", nm: state.src === "own" ? "chọn ảnh từ máy" : "chọn ảnh muốn hiện", muted: true });
    }
    $("#pickList").innerHTML = rows.map(({ lbl, nm, pic, rm, muted }) => `<div class="pick">${pic || `<span class="ph"></span>`}
        <div style="min-width:0"><div class="lbl">${esc(lbl)}</div><div class="nm ${muted ? "muted" : ""}">${esc(nm)}</div></div>
        ${rm ? `<button class="x" type="button" data-rm="${rm}" title="Bỏ" aria-label="Bỏ ${esc(lbl)}">×</button>` : ""}</div>`).join("");
    $$("#pickList .x").forEach((b) => b.onclick = () => {
      if (b.dataset.rm === "cur") { delete state.cur[k.key]; state.step = "cur"; }
      else if (b.dataset.rm === "own") delete state.own[k.key];
      else delete state.want[k.key];
      renderAll();
    });
    const warns = ["Dán file xong mở game là thấy ảnh mới. Game tải lại ảnh (cập nhật, xoá dữ liệu) thì dán lại file."];
    if (k?.key === "banner") warns.push("Nền có hiệu ứng động: hiệu ứng vẫn theo nền đang đặt trong game, file chỉ đổi phần ảnh.");
    if (k?.key === "avatar") warns.push("Viền động của ảnh đại diện vẫn theo ảnh đang đặt trong game.");
    if (isIos()) warns.push("Bản iOS mới mở: dán bằng Filza vào thư mục Documents của Free Fire. Dán xong mà ảnh không đổi thì bấm Báo lỗi ở mục File đã tạo.");
    $("#warnBox").innerHTML = warns.map((w) => `<div class="notice small">${esc(w)}</div>`).join("");
    const b = $("#costBadge"); if (b) b.textContent = costText();
    $("#buildBtn").disabled = !c?.ready || cfg.site.maintenance || pcfg.enabled === false;
    $("#buildHint").textContent = cfg.site.maintenance ? "Web đang bảo trì."
      : `File cho ${isIos() ? "iOS" : "Android"}. Tải lại file đã tạo miễn phí trong ${cfg.site.freeRedownloadHours} giờ ở mục File đã tạo.`;
  }

  function renderAll() {
    const k = kindOf();
    if (!k) return;
    $$("#steps .step").forEach((b) => b.classList.toggle("active", b.dataset.step === state.step));
    $("#curTitle").textContent = `${k.label} đang dùng`;
    $("#curSub").textContent = state.cur[k.key] ? nameOf(k, state.cur[k.key]) : `chọn ${k.noun} đang đặt trong game`;
    $("#wantSub").textContent = state.src === "own" && state.own[k.key] ? "Ảnh của bạn" : state.want[k.key] ? nameOf(k, state.want[k.key]) : "ảnh trong game hoặc ảnh của bạn";
    const wantStep = state.step === "want";
    $("#srcSeg").classList.toggle("hidden", !wantStep);
    $$("#srcSeg button").forEach((b) => b.classList.toggle("active", b.dataset.src === state.src));
    const own = wantStep && state.src === "own";
    $("#browse").classList.toggle("hidden", own);
    $("#ownCard").classList.toggle("hidden", !own);
    if (own) renderOwn(); else renderItems();
    renderPicks();
  }

  $("#buildBtn").onclick = async () => {
    if (!requireLogin()) return;
    const c = current();
    if (!c?.ready) return;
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
        <p class="muted small" id="_st">Đang ghi ảnh… thường dưới 20 giây. Máy chủ đang bận thì trang tự chờ.</p></div>`);
    try {
      const r = await api("/api/profile/build", { method: "POST", retryBusy: 3, onBusy: () => { const p = $("#_st", m.el); if (p) p.textContent = "Máy chủ đang ghép file khác. Trang vẫn chờ, không cần bấm lại."; },
        body: { edition: state.edition, platform: state.platform, kind: c.k.key, cur: c.cur, want: c.own ? "" : c.want, image: c.own ? c.own.data : "", mergeId: state.merge } });
      m.close();
      await refreshMe();
      loadBuilds();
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
    if (MSFF.appInstallResult && MSFF.appInstallResult(r, state.edition, "hồ sơ")) return;
    MSFF.downloadGeneratedFile(r);
    const guide = MSFF.guideLink ? MSFF.guideLink(state.platform) : "";
    const play = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5-11-6.5z"/></svg>`;
    const notes = (r.report?.notes || []).map((n) => `<div class="notice small mt">${esc(n)}</div>`).join("");
    modal(`<div class="modal-head"><h3>Xong! File của bạn đã sẵn sàng</h3><button class="modal-close" data-close>×</button></div>
      <div class="kv"><dt>Tên</dt><dd>${esc(r.filename)}</dd><dt>Gồm</dt><dd>${(r.names || []).map((n) => `<div>${esc(n)}</div>`).join("")}</dd><dt>Dung lượng</dt><dd>${fmtBytes(r.size)}</dd><dt>Chi phí</dt><dd>Miễn phí</dd>${r.cached ? `<dt></dt><dd class="muted">dùng lại bản đã tạo trước đó</dd>` : ""}</div>
      <div class="notice small mt">${isIos() ? "Thoát game → dùng <b>Filza</b> dán thư mục <code>Documents</code> trong zip đè lên thư mục <code>Documents</code> của Free Fire (ảnh nằm ở <code>Documents/ImageCache/CDNICON</code>, xem “Lưu ý khi dán bằng Filza.txt” trong zip) → mở game." : "Thoát game → dán thư mục trong zip đè lên thư mục game (<code>…/files/ImageCache/CDNICON</code>) → mở game."} Chỉ máy bạn thấy ảnh mới.</div>${notes}
      <a class="btn btn-brand btn-lg btn-block mt" href="${esc(r.url)}" download="${esc(r.filename)}">Tải ${esc(r.filename)}</a>
      <p class="tiny faint mt">Link tải có hạn 10 phút; tải lại miễn phí trong ${cfg.site.freeRedownloadHours} giờ tại <a href="/builds" class="link">File đã tạo</a>.</p>
      ${guide ? `<div class="guide-row mt"><a class="btn guide-video" href="${esc(guide)}" target="_blank" rel="noopener">${play}Video hướng dẫn cài${isIos() ? " (iOS)" : ""}</a></div>` : ""}`);
  }

  async function loadBuilds() {
    if (!MSFF.user) { state.builds = []; renderMerge(); return; }
    try { state.builds = (await api("/api/me/builds")).rows || []; } catch { state.builds = []; }
    renderMerge();
  }

  function renderFooter() {
    const c = (cfg.site.contacts || []).filter((x) => x.value);
    $("#footer").innerHTML = c.length ? `<span class="row">${c.map((x) => `<a href="${esc(x.value)}" target="_blank" rel="noopener">${esc(x.label)}</a>`).join("")}</span>` : "";
    $("#footer").classList.toggle("hidden", !c.length);
  }

  onUser(() => { loadBuilds(); renderPicks(); });
  renderSelects();
  loadCatalog();
})();
