/* Trang đăng nhập: Google. Chế độ local (không Firebase) vẫn cho nhập email giả để thử. */
(async function () {
  const { $, toast, boot, onUser, loginGoogle, loginEmail } = MSFF;
  const cfg = await boot();
  $("#siteName").textContent = cfg.site.siteName;
  $("#tagline").textContent = cfg.site.tagline;
  const next = (() => { const n = new URLSearchParams(location.search).get("next") || "/"; return /^\/(?!\/)/.test(n) ? n : "/"; })();
  const local = MSFF.authMode !== "firebase";
  $("#form").classList.toggle("hidden", !local);
  $("#google").classList.toggle("hidden", local);
  $("#hint").textContent = local
    ? "Chế độ local: nhập email bất kỳ để tạo tài khoản thử."
    : (cfg.site.firstEarnBonus ? `Vượt link lần đầu được thưởng thêm ${cfg.site.firstEarnBonus} xu.` : "");

  let done = false;
  onUser((u) => { if (u && !done) { done = true; toast(`Xin chào ${u.name || ""}`.trim(), "ok", 1800); setTimeout(() => location.replace(next), 400); } });

  const busy = (b, on) => { b.disabled = on; if (on) { b.dataset.t = b.innerHTML; b.innerHTML = `<span class="spin"></span>`; } else b.innerHTML = b.dataset.t || b.innerHTML; };
  $("#form").onsubmit = async (e) => {
    e.preventDefault();
    const email = $("#email").value.trim();
    if (!email) return toast("Nhập email", "danger");
    busy($("#submit"), true);
    try { await loginEmail(email, "local"); } catch (err) { toast(err.message, "danger", 5000); }
    busy($("#submit"), false);
  };
  $("#google").onclick = async () => {
    const b = $("#google"); busy(b, true);
    try { await loginGoogle(); } catch (err) { toast(err.message, "danger", 5000); }
    busy(b, false);
  };
})();
