(async function () {
  const { $, esc, fmtTime, api, boot, onUser, login } = MSFF;
  await boot();
  $("#lg").onclick = login;
  const label = { build: "Tạo file", refund: "Hoàn xu", report_refund: "Hoàn xu báo lỗi",earn_link: "Vượt link", first_earn: "Thưởng vượt link lần đầu", signup: "Tặng khi đăng ký", topup: "Nạp xu", adjust: "Admin điều chỉnh", admin: "Admin điều chỉnh", app_key: "Key app" };

  let loaded = false;
  onUser(async (u) => {
    $("#needLogin").classList.toggle("hidden", !!u);
    $("#list").classList.toggle("hidden", !u);
    if (!u || loaded) return;
    loaded = true;
    const tb = $("#ledgerBody");
    try {
      const { rows } = await api("/api/me/ledger");
      tb.innerHTML = rows.length ? rows.map((r) => `<tr><td class="small when">${fmtTime(r.at)}</td><td class="delta ${r.delta >= 0 ? "ok" : "danger"}"><b>${r.delta >= 0 ? "+" : ""}${r.delta}</b></td><td class="small note">${esc(label[r.reason] || r.reason)}${r.note ? ` · <span class="muted">${esc(r.note)}</span>` : ""}</td></tr>`).join("")
        : `<tr><td colspan="3" class="empty">Chưa có giao dịch.</td></tr>`;
    } catch (e) { tb.innerHTML = `<tr><td colspan="3" class="danger">${esc(e.message)}</td></tr>`; }
  });
})();
