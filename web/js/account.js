(async function () {
  const { $, esc, boot, onUser, login, logout } = MSFF;
  const appPath = (path) => MSFF.skinFFEmbed ? `${path}?client=skinff` : path;
  if (location.hash === "#topup") { location.replace(appPath("/topup")); return; }
  if (location.hash === "#builds") { location.replace(appPath("/builds")); return; }
  if (location.hash === "#ledger") { location.replace(appPath("/ledger")); return; }
  const cfg = await boot();
  $("#lg").onclick = login;
  $("#logoutBtn").onclick = async () => { await logout(); location.href = appPath("/"); };

  onUser((u) => {
    $("#needLogin").classList.toggle("hidden", !!u);
    $("#acct").classList.toggle("hidden", !u);
    if (!u) return;
    $("#name").textContent = u.name;
    $("#email").textContent = u.email || "";
    $("#photoWrap").innerHTML = u.photo ? `<img class="avatar" src="${esc(u.photo)}" alt="" referrerpolicy="no-referrer" style="width:56px;height:56px">` : esc((u.name || u.email || "?")[0].toUpperCase());
    $("#totalBuilds").textContent = u.totalBuilds;
  });
})();
