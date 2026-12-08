(async function () {
  const { $, esc, fmtTime, fmtVnd, toast, api, boot, onUser, login, refreshMe } = MSFF;
  const cfg = await boot();
  const pay = cfg.site?.pay || {};
  const packages = Array.isArray(pay.packages) ? pay.packages : [];
  let pkg = 0;
  let watchTimer = 0;
  let watching = "";

  const statusOf = (o) => {
    if (o.status === "paid") return { cls: "ok", text: "Đã cộng xu" };
    if (o.expiresAt && o.expiresAt < Date.now()) return { cls: "warn", text: "Hết hạn" };
    return { cls: "warn", text: "Đang chờ" };
  };

  function paint() {
    const p = packages[pkg];
    $("#presets").querySelectorAll(".pay-amt").forEach((b) => b.classList.toggle("active", Number(b.dataset.i) === pkg));
    $("#eq").textContent = p ? `${fmtVnd(p.amount)} · ${p.coins} xu` : "";
  }

  if (!pay.enabled || !packages.length) {
    $("#createCard").innerHTML = `<div class="notice">Nạp xu đang tắt. Quay lại sau, hoặc kiếm xu miễn phí ở trang Vượt link.</div>`;
  } else {
    $("#presets").innerHTML = packages.map((p, i) => `<button type="button" class="pay-amt${i === pkg ? " active" : ""}" data-i="${i}"><b>${fmtVnd(p.amount)}</b><span>${p.coins} xu</span></button>`).join("");
    $("#presets").onclick = (e) => {
      const b = e.target.closest(".pay-amt");
      if (!b) return;
      pkg = Number(b.dataset.i);
      paint();
    };
    paint();
    $("#create").onclick = async () => {
      if (!MSFF.user) { login(); return; }
      const btn = $("#create");
      btn.disabled = true;
      btn.innerHTML = `<span class="spin"></span> Đang tạo đơn…`;
      try {
        showOrder(await api("/api/pay/order", { method: "POST", body: { pkg } }));
        loadHistory();
      } catch (e) { toast(e.message, "danger", 5000); }
      btn.disabled = false;
      btn.textContent = "Tạo đơn nạp";
    };
  }

  $("#another").onclick = () => {
    clearInterval(watchTimer);
    watching = "";
    $("#orderCard").classList.add("hidden");
    $("#createCard").classList.remove("hidden");
  };

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast("Đã chép", "ok", 1600);
    } catch { toast("Không chép được, hãy chọn và chép tay"); }
  }

  function showOrder(o) {
    $("#createCard").classList.add("hidden");
    $("#orderCard").classList.remove("hidden");
    const box = $("#order");
    if (o.status === "paid") {
      clearInterval(watchTimer);
      watching = "";
      box.innerHTML = `<div class="notice ok">Đã nhận ${esc(fmtVnd(o.amount))} và cộng <b>${o.coins} xu</b>.</div>`;
      return;
    }
    const bank = o.bank || {};
    const left = o.expiresAt ? fmtTime(o.expiresAt) : "";
    const expired = o.expiresAt && o.expiresAt < Date.now();
    box.innerHTML = `<div class="pay-order">
      ${o.qr ? `<img class="qr" alt="Mã QR chuyển khoản" src="${esc(o.qr)}">` : ""}
      <dl class="kv">
        <dt>Số tiền</dt><dd><span class="mono">${esc(fmtVnd(o.amount))}</span><button class="btn btn-sm" type="button" data-copy="${esc(String(o.amount))}">Chép</button></dd>
        <dt>Nội dung</dt><dd><span class="mono">${esc(o.content)}</span><button class="btn btn-sm" type="button" data-copy="${esc(o.content)}">Chép</button></dd>
        <dt>Ngân hàng</dt><dd>${esc(bank.code || "")}</dd>
        <dt>Số tài khoản</dt><dd><span class="mono">${esc(bank.account || "")}</span><button class="btn btn-sm" type="button" data-copy="${esc(bank.account || "")}">Chép</button></dd>
        <dt>Chủ tài khoản</dt><dd>${esc(bank.name || "")}</dd>
        <dt>Nhận</dt><dd>${o.coins} xu</dd>
      </dl>
      <p class="pay-wait">${expired ? "Đơn đã quá 2 giờ. Chuyển đúng nội dung thì xu vẫn được cộng." : `Đang chờ tiền vào${left ? ` · giữ đến ${esc(left)}` : ""}. Có thể đóng trang.`}</p>
    </div>`;
    box.querySelectorAll("[data-copy]").forEach((b) => { b.onclick = () => copyText(b.dataset.copy); });
    watch(o.code);
    orderCardScroll();
  }

  function orderCardScroll() {
    $("#orderCard").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function watch(code) {
    if (watching === code) return;
    clearInterval(watchTimer);
    watching = code;
    watchTimer = setInterval(async () => {
      if (watching !== code) return;
      try {
        const s = await api(`/api/pay/order/${encodeURIComponent(code)}`);
        if (s.status !== "paid") return;
        showOrder(s);
        toast(`Đã cộng ${s.coins} xu`, "ok");
        await refreshMe();
        loadHistory();
      } catch { /* mạng chập chờn thì lần sau hỏi lại */ }
    }, 4000);
  }

  async function loadHistory() {
    const box = $("#hist");
    if (!MSFF.user) {
      box.innerHTML = `<p class="muted small mb">Đăng nhập để xem lịch sử nạp.</p><button class="btn btn-brand" id="lg" type="button">Đăng nhập</button>`;
      $("#lg").onclick = login;
      return;
    }
    let orders = [];
    try { orders = (await api("/api/pay/orders")).orders || []; }
    catch (e) { box.innerHTML = `<div class="notice danger">${esc(e.message)}</div>`; return; }
    if (!orders.length) {
      box.innerHTML = `<div class="table-wrap table-cards orders"><table class="table"><thead><tr><th>Mã đơn</th><th>Gói</th><th>Trạng thái</th><th>Thời gian</th></tr></thead><tbody><tr><td colspan="4" class="empty">Chưa có đơn nạp.</td></tr></tbody></table></div>`;
      return;
    }
    box.innerHTML = `<div class="table-wrap table-cards orders"><table class="table"><thead><tr><th>Mã đơn</th><th>Gói</th><th>Trạng thái</th><th>Thời gian</th></tr></thead><tbody>
      ${orders.map((o) => {
        const st = statusOf(o);
        const open = o.status !== "paid" ? ` data-open="${esc(o.code)}"` : "";
        return `<tr${open}><td class="mono code">${esc(o.code)}</td><td class="pack">${o.coins} xu · ${esc(fmtVnd(o.amount))}</td><td class="st"><span class="badge ${st.cls}">${st.text}</span></td><td class="small when">${esc(fmtTime(o.paidAt || o.at))}</td></tr>`;
      }).join("")}
    </tbody></table></div>`;
    box.querySelectorAll("[data-open]").forEach((row) => {
      row.style.cursor = "pointer";
      row.onclick = async () => {
        try { showOrder(await api(`/api/pay/order/${encodeURIComponent(row.dataset.open)}`)); }
        catch (e) { toast(e.message, "danger"); }
      };
    });
  }

  $("#reload").onclick = () => {
    $("#hist").innerHTML = `<div class="sk sk-line w3"></div><div class="sk sk-line w2" style="margin-top:10px"></div>`;
    loadHistory();
  };
  onUser(loadHistory);
})();
