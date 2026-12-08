/* Trang Chrome ngoài app: đăng nhập Firebase, xin mã handoff một lần rồi quay về deep link SkinFF. */
(async function () {
  const { $, api, boot, loginGoogle, onUser, toast } = MSFF;
  await boot();
  let issuing = false;

  async function finish(u) {
    if (!u || issuing) return;
    issuing = true;
    $("#google").disabled = true;
    $("#status").textContent = "Đang quay lại SkinFF…";
    try {
      const r = await api("/api/app/auth/handoff", { method: "POST", body: {} });
      location.replace(`skinff://studio-auth?code=${encodeURIComponent(r.code)}`);
    } catch (e) {
      issuing = false;
      $("#google").disabled = false;
      $("#status").textContent = "Không tạo được mã kết nối. Hãy thử lại.";
      toast(e.message, "danger", 5000);
    }
  }

  onUser(finish);
  $("#google").onclick = async () => {
    $("#google").disabled = true;
    try { await loginGoogle(); }
    catch (e) { $("#google").disabled = false; toast(e.message, "danger", 5000); }
  };
})();
