(async function () {
  const { $, esc, fmtBytes, fmtTime, toast, modal, api, boot, onUser, login } = MSFF;
  const cfg = await boot();
  const embedded = MSFF.skinFFEmbed;
  const PENDING_INSTALL_KEY = "skinff_pending_install_v1";
  const charName = (k) => k === "gun" ? "Skin súng" : k === "item" ? "Mod lẻ" : k === "anim" ? "Hoạt ảnh" : k === "fistdef" ? "Nắm đấm mặc định" : k === "profile" ? "Mod lẻ · Ảnh hồ sơ" : (cfg.characters.find((c) => c.key === k)?.name || k);
  const edShort = (k) => cfg.editions.find((e) => e.key === k)?.short || k;
  $("#lg").onclick = login;
  $("#redlHint").textContent = `Tải lại miễn phí trong ${cfg.site.freeRedownloadHours} giờ.`;

  // Nút "Cách cài" trên từng file (02/12/2026, user yêu cầu): mở video hướng dẫn ĐÚNG nền tảng của file đó (Android / iOS),
  // link lấy từ cấu hình site.guideVideo như mục "Cách cài" ở menu bên. Nền tảng chưa có link thì không hiện nút.
  const play = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" width="14" height="14"><path d="M8 5.5v13l11-6.5-11-6.5z"/></svg>`;
  const guideBtn = (b) => {
    const href = MSFF.guideLink(b.platform === "ios" ? "ios" : "android");
    return href ? `<a class="btn btn-sm guide-video" href="${esc(href)}" ${embedded ? "" : 'target="_blank" rel="noopener"'} title="Video hướng dẫn cài trên ${b.platform === "ios" ? "iOS" : "Android"}">${play}Cách cài${b.platform === "ios" ? " (iOS)" : ""}</a>` : "";
  };

  let activeInstallButton = null;
  window.MSFF_APP = window.MSFF_APP || {};
  window.MSFF_APP.onInstallResult = (result) => {
    if (activeInstallButton) activeInstallButton.disabled = false;
    activeInstallButton = null;
    if (result?.ok) {
      localStorage.removeItem(PENDING_INSTALL_KEY);
      toast(result.message || "Cài mod thành công", "success", 5000);
    } else {
      toast((result?.message || "Chưa cài được") + ". File vẫn được giữ để cài lại sau.", "danger", 7000);
    }
  };

  // ---------- Báo lỗi (02/12/2026, user yêu cầu). Ảnh/video tải thẳng trình duyệt -> Google Drive của chủ web (server chỉ
  // mở phiên). Hoàn xu chỉ khi kiểm tra xác nhận đúng lỗi như mô tả, không hoàn tự động.
  let repMeta = null;   // { limits, categories, where, graphics }
  const REP_STATUS = {
    uploading: ["warn", "chưa gửi xong"], open: ["warn", "đang chờ kiểm tra"], need_info: ["warn", "cần thêm thông tin"],
    confirmed: ["ok", "đúng lỗi"], rejected: ["danger", "không đúng lỗi"],
  };
  const repBadge = (r) => {
    const [k, t] = REP_STATUS[r.status] || ["warn", r.status];
    return `<span class="badge ${k}">${esc(t)}${r.status === "confirmed" && r.refunded ? ` · hoàn ${r.refunded} xu` : ""}</span>`;
  };
  function reportBtn(b, webEngine) {
    const r = b.report;
    if (r && !["uploading", "need_info"].includes(r.status)) return `<span class="tiny">${repBadge(r)}</span>`;
    return `<button class="btn btn-sm btn-report" data-report="${esc(b.id)}" title="Báo lỗi file này để được sửa">${r?.status === "need_info" ? "Bổ sung báo lỗi" : "Báo lỗi"}</button>`;
  }

  async function reportMeta() {
    if (!repMeta) repMeta = await api("/api/me/reports");
    return repMeta;
  }

  /** Ảnh -> JPEG cạnh dài ≤ 1600 px (~200–500 KB): đủ nhìn lỗi, đỡ tốn dung lượng Drive và mạng người dùng. */
  async function shrinkImage(file) {
    try {
      const bmp = await createImageBitmap(file);
      const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas");
      c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.82));
      if (blob && blob.size < file.size) return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
    } catch { /* trình duyệt cũ / HEIC: gửi nguyên ảnh nếu đúng định dạng */ }
    return file;
  }
  const videoSeconds = (file) => new Promise((res) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    const url = URL.createObjectURL(file);
    const done = (s) => { URL.revokeObjectURL(url); res(s); };
    v.onloadedmetadata = () => done(Number.isFinite(v.duration) ? v.duration : 0);
    v.onerror = () => done(0);
    setTimeout(() => done(0), 8000);
    v.src = url;
  });
  /** PUT thẳng lên URL phiên (Google Drive / storage), có % tiến độ. Lỗi mạng ở cuối (CORS đọc phản hồi) không coi là hỏng:
   *  server kiểm lại file thật ở bước finish. */
  const putFile = (u, file, onProgress) => new Promise((res, rej) => {
    const x = new XMLHttpRequest();
    x.open(u.method || "PUT", u.url);
    if (u.contentType) x.setRequestHeader("Content-Type", u.contentType);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onload = () => (x.status >= 200 && x.status < 300 ? res(true) : rej(new Error(`Tải lên lỗi ${x.status}`)));
    x.onerror = () => res(false);
    x.send(file);
  });

  async function openReport(b, webEngine) {
    if (!b) return;
    let meta;
    try { meta = await reportMeta(); } catch (e) { toast(e.message, "danger", 5000); return; }
    if (!meta.enabled) { toast("Chức năng báo lỗi đang bảo trì, thử lại sau", "danger", 5000); return; }
    const L = meta.limits;
    const radios = (name, obj) => `<div class="opts">${Object.entries(obj).map(([k, v]) => `<label><input type="radio" name="${name}" value="${esc(k)}">${esc(v)}</label>`).join("")}</div>`;
    const old = (b.engine || 0) !== webEngine;
    const m = modal(`<div class="modal-head"><h3>Báo lỗi file</h3><button class="modal-close" data-close>×</button></div>
      <form class="report-form" id="repForm">
        <p class="small muted" style="margin-top:0"><b>${esc(b.label || "")}</b> · ${(b.outfit || []).map(esc).join(", ")}</p>
        ${old ? `<div class="notice small mb">File này tạo trước bản sửa mới nhất. Hãy <b>tạo lại file</b> và thử trước — lỗi có thể đã được sửa.</div>` : ""}
        <div class="notice small mb">Gửi mô tả rõ + ảnh/video chụp đúng chỗ lỗi. Kiểm tra thấy <b>đúng lỗi như mô tả</b> thì được hoàn${b.cost ? ` <b>${b.cost} xu</b>` : " xu"} của file này và lỗi sẽ được sửa. Báo không đúng sự thật thì không được hoàn.</div>
        <div class="field"><label>Loại lỗi</label>${radios("category", meta.categories)}</div>
        <div class="field"><label>Thấy lỗi ở đâu</label>${radios("where", meta.where)}</div>
        <div class="field"><label>Cài đặt đồ họa trong game</label><select class="input" name="graphics">${Object.entries(meta.graphics).map(([k, v]) => `<option value="${esc(k)}"${k === "unknown" ? " selected" : ""}>${esc(v)}</option>`).join("")}</select></div>
        <div class="field"><label>Mô tả chi tiết</label><textarea class="input" name="desc" maxlength="${L.descMax}" placeholder="Ví dụ: Mặc áo X vào trận thì thân người bị trắng, ở sảnh vẫn bình thường. Đồ họa Thấp. Tóc Y không hiện."></textarea><span class="tiny muted" id="repCount">0 / ít nhất ${L.descMin} ký tự</span></div>
        <div class="field"><label>Máy đang chơi <span class="faint">(không bắt buộc)</span></label><input class="input" name="device" maxlength="80" placeholder="Ví dụ: Samsung A12, iPhone 11"></div>
        <div class="field"><label>Ảnh hoặc video chụp lỗi <span class="faint">(bắt buộc · tối đa ${L.maxImages} ảnh + ${L.maxVideos} video ≤ ${Math.round(L.videoBytes / 1048576)} MB)</span></label>
          <label class="report-drop"><input type="file" id="repFiles" accept="image/*,video/*" multiple hidden><b>Chọn ảnh / video</b><span class="tiny muted">Video quay màn hình ngắn (dưới 1 phút) đúng đoạn bị lỗi là tốt nhất</span></label>
          <div class="report-thumbs" id="repThumbs"></div></div>
        <label class="check small mb"><input type="checkbox" name="installedOk"> Tôi đã làm đủ các bước trong file hướng dẫn (tải gói mở rộng, thoát game, dán đè file)</label>
        <div class="report-bar hidden" id="repBar"><i></i></div>
        <div class="row mt" style="justify-content:flex-end"><button type="button" class="btn" data-close>Huỷ</button><button class="btn btn-primary" id="repSend">Gửi báo lỗi</button></div>
      </form>`, { wide: true });
    const f = m.el.querySelector("#repForm");
    const picked = [];
    const desc = f.elements.desc;
    desc.oninput = () => { m.el.querySelector("#repCount").textContent = `${desc.value.trim().length} / ít nhất ${L.descMin} ký tự`; };
    const drawThumbs = () => {
      m.el.querySelector("#repThumbs").innerHTML = picked.map((p, i) => `<div class="th">${p.file.type.startsWith("video/")
        ? `<video src="${p.url}" muted></video>` : `<img src="${p.url}" alt="">`}<button type="button" data-rm="${i}" aria-label="Bỏ">×</button></div>`).join("");
      m.el.querySelectorAll("[data-rm]").forEach((x) => x.onclick = () => { URL.revokeObjectURL(picked[+x.dataset.rm].url); picked.splice(+x.dataset.rm, 1); drawThumbs(); });
    };
    m.el.querySelector("#repFiles").onchange = async (e) => {
      for (const raw of [...e.target.files]) {
        const isVid = raw.type.startsWith("video/");
        if (!isVid && !raw.type.startsWith("image/")) { toast(`${raw.name}: không phải ảnh / video`, "danger"); continue; }
        if (isVid) {
          if (picked.some((p) => p.file.type.startsWith("video/"))) { toast("Chỉ kèm 1 video", "danger"); continue; }
          if (raw.size > L.videoBytes) { toast(`Video quá ${Math.round(L.videoBytes / 1048576)} MB, hãy cắt ngắn đoạn có lỗi`, "danger", 5000); continue; }
          const s = await videoSeconds(raw);
          if (s > 150) { toast("Video dài quá, hãy cắt còn đoạn có lỗi (dưới 1–2 phút)", "danger", 5000); continue; }
          picked.push({ file: raw, url: URL.createObjectURL(raw) });
        } else {
          if (picked.filter((p) => !p.file.type.startsWith("video/")).length >= L.maxImages) { toast(`Tối đa ${L.maxImages} ảnh`, "danger"); continue; }
          const img = await shrinkImage(raw);
          if (!/^image\/(jpeg|png|webp)$/.test(img.type)) { toast(`${raw.name}: chụp lại ảnh màn hình dạng JPG/PNG`, "danger", 5000); continue; }
          if (img.size > L.imageBytes) { toast(`${raw.name}: ảnh quá lớn`, "danger"); continue; }
          picked.push({ file: img, url: URL.createObjectURL(img) });
        }
      }
      e.target.value = "";
      drawThumbs();
    };
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const v = (n) => f.elements[n]?.value || "";
      const body = {
        buildId: b.id, category: (f.querySelector("input[name=category]:checked") || {}).value || "",
        where: (f.querySelector("input[name=where]:checked") || {}).value || "", graphics: v("graphics"),
        desc: desc.value.trim(), device: v("device").trim(), installedOk: f.elements.installedOk.checked,
        files: picked.map((p) => ({ name: p.file.name, type: p.file.type, size: p.file.size })),
      };
      if (!body.category) return toast("Chọn loại lỗi", "danger");
      if (!body.where) return toast("Chọn lỗi thấy ở đâu", "danger");
      if (body.desc.length < L.descMin) return toast(`Mô tả chi tiết hơn (ít nhất ${L.descMin} ký tự)`, "danger");
      if (!picked.length) return toast("Phải kèm ít nhất 1 ảnh hoặc video chụp lỗi", "danger");
      if (!body.installedOk) return toast("Hãy làm đủ các bước cài trong file hướng dẫn trước", "danger", 5000);
      const send = m.el.querySelector("#repSend");
      const bar = m.el.querySelector("#repBar");
      send.disabled = true; send.textContent = "Đang gửi…";
      try {
        const st = await api("/api/reports/start", { method: "POST", body });
        bar.classList.remove("hidden");
        const total = picked.reduce((s, p) => s + p.file.size, 0);
        let doneBytes = 0;
        for (let i = 0; i < picked.length; i++) {
          const sz = picked[i].file.size;
          send.textContent = `Đang tải ${i + 1}/${picked.length}…`;
          await putFile(st.uploads[i], picked[i].file, (p) => { bar.firstElementChild.style.width = `${Math.round(((doneBytes + p * sz) / total) * 100)}%`; });
          doneBytes += sz;
        }
        bar.firstElementChild.style.width = "100%";
        await api(`/api/reports/${encodeURIComponent(st.id)}/finish`, { method: "POST", body: { token: st.token } });
        picked.forEach((p) => URL.revokeObjectURL(p.url));
        m.close();
        toast("Đã gửi báo lỗi. Lỗi sẽ được kiểm tra và sửa, đúng lỗi sẽ được hoàn xu.", "success", 6000);
        const row = document.querySelector(`button[data-report="${CSS.escape(b.id)}"]`);
        if (row) row.outerHTML = `<span class="tiny">${repBadge({ status: "open" })}</span>`;
        b.report = { status: "open" };
        repMeta = null;
        loadReports(null, webEngine);
      } catch (e) {
        toast(e.message, "danger", 6000);
        send.disabled = false; send.textContent = "Gửi báo lỗi";
      }
    };
  }

  /** Mục "Báo lỗi của bạn" dưới bảng file: còn thấy sau khi file hết hạn tải lại. */
  async function loadReports(byId, webEngine) {
    const card = $("#reportsCard");
    if (!card) return;
    try {
      repMeta = await api("/api/me/reports");
      const rows = repMeta.rows || [];
      card.classList.toggle("hidden", !rows.length);
      $("#reportsList").innerHTML = rows.map((r) => `<div class="rep">
        <div class="row" style="justify-content:space-between"><b class="small">${esc(r.label)}</b>${repBadge(r)}</div>
        <div class="tiny muted">${fmtTime(r.at)} · ${esc(r.categoryLabel)}${r.outfit?.length ? " · " + r.outfit.map(esc).join(", ") : ""}</div>
        <div class="small" style="margin-top:4px;white-space:pre-wrap">${esc(r.desc.length > 220 ? r.desc.slice(0, 220) + "…" : r.desc)}</div>
        ${r.reply ? `<div class="reply small"><b>Phản hồi:</b> ${esc(r.reply)}</div>` : ""}
        ${r.status === "confirmed" && r.fixedIn ? `<div class="tiny muted" style="margin-top:4px">Đã sửa. Hãy tạo lại file để nhận bản sửa.</div>` : ""}
      </div>`).join("");
      // mở từ chuông thông báo (/builds#reportsCard): mục nạp sau nên cuộn tới khi đã có nội dung
      if (location.hash === "#reportsCard" && rows.length) card.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch { card.classList.add("hidden"); }
  }

  let loaded = false;
  onUser(async (u) => {
    $("#needLogin").classList.toggle("hidden", !!u);
    $("#list").classList.toggle("hidden", !u);
    if (!u || loaded) return;
    loaded = true;
    const tb = $("#buildsBody");
    try {
      const data = await api("/api/me/builds");
      const rows = data.rows || [];
      const webEngine = data.engine || 0;
      tb.innerHTML = rows.length ? rows.map((b) => `<tr>
        <td class="small when">${fmtTime(b.at)}</td>
        <td class="what"><b>${esc(charName(b.character))}</b><div class="outfit">${(b.outfit || []).map(esc).join(", ")}</div>${b.status === "ok" && (b.engine || 0) !== webEngine ? `<div class="tiny">Tạo trước bản sửa. Tải lại vẫn là file cũ — hãy tạo file mới.</div>` : ""}</td>
        <td class="small ed">${esc(edShort(b.edition))} <span class="badge ${b.platform}">${b.platform === "ios" ? "iOS" : "Android"}</span></td>
        <td class="st">${b.status === "ok" ? `<span class="badge ok">xong</span> <span class="tiny muted">${fmtBytes(b.size)}</span>` : b.status === "pending" ? `<span class="badge warn">đang tạo</span>` : `<span class="badge danger" title="${esc(b.error || "")}">lỗi</span>`}</td>
        <td class="act">${b.canDownload ? `<div class="build-actions"><button class="btn btn-sm" data-download="${esc(b.id)}">Tải lại</button>${embedded && b.platform === "android" ? `<button class="btn btn-brand btn-sm" data-install="${esc(b.id)}" data-edition="${esc(b.edition)}" data-filename="${esc((b.label || "mod-skin") + ".zip")}">Cài lại</button>` : ""}${guideBtn(b)}${data.reportsOn ? reportBtn(b, webEngine) : ""}</div>` : ""}</td></tr>`).join("")
        : `<tr><td colspan="5" class="empty">Chưa có file nào. <a href="/studio${embedded ? "?client=skinff" : ""}" class="link">Đi tạo mod skin</a></td></tr>`;
      const byId = new Map(rows.map((b) => [b.id, b]));
      tb.querySelectorAll("button[data-report]").forEach((btn) => btn.onclick = () => openReport(byId.get(btn.dataset.report), webEngine));
      loadReports(byId, webEngine);
      tb.querySelectorAll("button[data-download]").forEach((b) => b.onclick = async () => {
        b.disabled = true;
        try { const r = await api(`/api/download/${b.dataset.download}`); const a = document.createElement("a"); a.href = r.url; a.download = r.filename; a.click(); }
        catch (e) { toast(e.message, "danger", 5000); }
        b.disabled = false;
      });
      tb.querySelectorAll("button[data-install]").forEach((b) => b.onclick = async () => {
        if (!window.SkinFFBridge || typeof window.SkinFFBridge.installTicket !== "function") {
          toast("Chỉ cài tự động khi mở bằng app SkinFF", "danger", 5000);
          return;
        }
        b.disabled = true;
        activeInstallButton = b;
        const pending = {
          buildId: b.dataset.install,
          edition: b.dataset.edition,
          filename: b.dataset.filename,
          createdAt: Date.now(),
        };
        localStorage.setItem(PENDING_INSTALL_KEY, JSON.stringify(pending));
        try {
          const r = await api("/api/app/install-ticket", {
            method: "POST",
            body: { buildId: pending.buildId, edition: pending.edition },
          });
          window.SkinFFBridge.installTicket(r.ticket);
          toast("Đang chuyển file sang bộ cài SkinFF…", "", 4500);
        } catch (e) {
          b.disabled = false;
          activeInstallButton = null;
          toast(e.message, "danger", 5000);
        }
      });
    } catch (e) { tb.innerHTML = `<tr><td colspan="5" class="danger">${esc(e.message)}</td></tr>`; }
  });
})();
