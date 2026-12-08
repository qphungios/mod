(async function () {
  const { $, esc, toast, api, boot, onUser, login, refreshMe } = MSFF;
  const cfg = await boot();
  const ref = (location.pathname.match(/^\/r\/([\w-]+)/) || [])[1];
  let busy = false;
  const pay = (n) => `Bắt đầu vượt 1 link (+${n}xu)`;

  function render(u) {
    const body = $("#earnBody");
    if (!u) {
      $("#coinsNow").textContent = "—";
      $("#leftToday").textContent = "—";
      body.innerHTML = `<button class="btn btn-brand earn-go" id="lg">${pay(cfg.site.earnLink)}</button>`;
      $("#lg").onclick = login;
      return;
    }
    $("#coinsNow").textContent = u.coins;
    $("#leftToday").textContent = u.earn ? `${u.earn.left}/${u.earn.dailyMax}` : "—";
    if (ref && !busy) { complete(u); return; }
    const left = u.earn ? u.earn.left : 0;
    const bonus = u.earn?.firstBonus || 0;
    const gain = cfg.site.earnLink + bonus;
    if (u.earn?.blocked) {
      body.innerHTML = `<div class="notice">${esc(u.earn.blocked)}</div><div class="earn-actions"><button class="btn" id="resend">Gửi lại thư xác minh</button></div>`;
      $("#resend").onclick = async () => { try { await MSFF.sendVerifyEmail(); toast("Đã gửi thư xác minh, kiểm tra hộp thư (cả Spam)", "ok", 5000); } catch (e) { toast(e.message, "danger"); } };
      return;
    }
    body.innerHTML = left > 0
      ? `<button class="btn btn-brand earn-go" id="go">${pay(gain)}</button>`
      : `<div class="notice">Đã đủ ${u.earn?.dailyMax || 5} lần trên tài khoản này hôm nay.</div>`;
    const go = $("#go");
    if (go) go.onclick = async () => {
      go.disabled = true; go.innerHTML = `<span class="spin"></span> Đang tạo link…`;
      try {
        const r = await api("/api/earn/start", { method: "POST" });
        body.innerHTML = `<a class="btn btn-brand earn-go" href="${esc(r.url)}" rel="noopener">Đi vượt 1 link</a>
          <p class="tiny faint mt">${r.reused ? "Đang dùng lại link chưa xong. " : ""}Hết hạn sau 60 phút.</p>`;
      } catch (e) { toast(e.message, "danger", 5000); render(u); }
    };
  }

  async function complete(u) {
    busy = true;
    const body = $("#earnBody");
    body.innerHTML = `<div class="stack skel"><div class="sk sk-line w2" style="margin:0 auto"></div><div class="sk sk-line w1" style="margin:8px auto 0"></div></div><p class="tiny muted mt">Đang cộng xu…</p>`;
    let tries = 0;
    const tick = async () => {
      try {
        const r = await api("/api/earn/complete", { method: "POST", body: { ref } });
        const got = (r.reward || 0) + (r.bonus || 0);
        body.innerHTML = `<p class="earn-lead">${r.already ? "Lượt này đã được cộng trước đó." : `+${got} xu`}</p>
          <div class="earn-actions"><a class="btn btn-brand" href="/studio">Tạo mod</a><a class="btn" href="/earn">Vượt tiếp</a></div>`;
        await refreshMe();
        $("#coinsNow").textContent = MSFF.user?.coins ?? "—";
        $("#leftToday").textContent = MSFF.user?.earn ? `${MSFF.user.earn.left}/${MSFF.user.earn.dailyMax}` : "—";
        history.replaceState(null, "", "/earn");
      } catch (e) {
        if (e.status === 425 && tries++ < 30) {
          body.innerHTML = `<div class="stack skel"><div class="sk sk-line w2" style="margin:0 auto"></div></div><p class="tiny muted mt">${esc(e.message)}</p>`;
          setTimeout(tick, Math.max(1000, (e.extra?.wait || 2) * 1000 / 2));
          return;
        }
        body.innerHTML = `<div class="notice danger">${esc(e.message)}</div><div class="earn-actions"><a class="btn btn-primary" href="/earn">Lấy link mới</a></div>`;
      }
    };
    tick();
  }
  onUser(render);
})();
