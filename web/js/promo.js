(async function () {
  const { $, esc, toast, boot } = MSFF;
  await boot();

  const TIERS = [
    ["1.000 – 2.999", 10000, 15000],
    ["3.000 – 4.999", 20000, 30000],
    ["5.000 – 9.999", 35000, 50000],
    ["10.000 – 19.999", 50000, 80000],
    ["20.000 – 29.999", 75000, 120000],
    ["30.000 – 49.999", 100000, 180000],
    ["50.000 – 99.999", 200000, 300000],
    ["100.000 – 199.999", 350000, 500000],
    ["200.000 – 499.999", 500000, 800000],
    ["500.000 trở lên", 700000, 1000000],
  ];
  const MODES = [
    ["cash", "Tiền"],
    ["card", "Thẻ"],
    ["gem", "Kim cương"],
    ["coin", "Xu"],
  ];
  const NOTES = {
    cash: "Chuyển khoản đúng số trong bảng. YouTube cao hơn TikTok cùng mức view.",
    card: "Thẻ Viettel, Mobifone, Vinaphone hoặc Garena. Ghép từ mệnh giá 10, 20, 30, 50, 100, 200, 300 và 500 nghìn. Phần lẻ dưới 10.000đ cộng thêm xu.",
    gem: "Theo mệnh giá nạp Free Fire: 25 kc = 5.000đ, 51 = 10.000đ, 113 = 20.000đ, 283 = 50.000đ, 566 = 100.000đ, 1.132 = 200.000đ, 2.830 = 500.000đ. Ghép các gói vừa đúng số tiền.",
    coin: "Xu dùng để tạo file trên web. 1.000đ = 1 xu, bằng gói nạp 10 xu / 10.000đ.",
  };
  const ZALO = "0368220518";

  const dot = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const money = (n) => dot(n) + "đ";
  function cardText(amount) {
    const denoms = [500000, 300000, 200000, 100000, 50000, 30000, 20000, 10000];
    const bits = [];
    let left = amount;
    for (const d of denoms) {
      const n = Math.floor(left / d);
      if (!n) continue;
      left -= n * d;
      const face = money(d);
      bits.push(n > 1 ? `${n} thẻ ${face}` : face);
    }
    if (left) bits.push(`${dot(left / 1000)} xu`);
    return "Thẻ " + bits.join(" + ");
  }
  const GEM_PACKS = [[100, 2830], [40, 1132], [20, 566], [10, 283], [4, 113], [2, 51], [1, 25]];
  function gemCount(amount) {
    const n = amount / 5000;
    const dp = new Array(n + 1).fill(0);
    for (const [w, kc] of GEM_PACKS) {
      for (let i = w; i <= n; i++) dp[i] = Math.max(dp[i], dp[i - w] + kc);
    }
    return dp[n];
  }
  function show(mode, amount) {
    if (mode === "card") return cardText(amount);
    if (mode === "gem") return dot(gemCount(amount)) + " kc";
    if (mode === "coin") return dot(amount / 1000) + " xu";
    return money(amount);
  }

  let mode = "cash";
  const pick = $("#rewardPick");
  pick.innerHTML = MODES.map(([id, label]) => `<button class="chip${id === mode ? " active" : ""}" type="button" data-mode="${id}" role="tab" aria-selected="${id === mode}">${label}</button>`).join("");

  function render() {
    $$chips();
    $("#rewardNote").textContent = NOTES[mode];
    $("#rateBody").innerHTML = TIERS.map(([views, tt, yt]) => `<tr>
      <td class="views">${esc(views)}</td>
      <td class="val" data-plat="TikTok">${esc(show(mode, tt))}</td>
      <td class="val" data-plat="YouTube">${esc(show(mode, yt))}</td>
    </tr>`).join("");
    const sample = TIERS[3];
    $("#rewardEg").textContent = `Ví dụ ${sample[0]} view: TikTok ${show("cash", sample[1])} · ${show("card", sample[1])} · ${show("gem", sample[1])} · ${show("coin", sample[1])}. YouTube cùng mức là ${show("cash", sample[2])}.`;
  }
  function $$chips() {
    pick.querySelectorAll("[data-mode]").forEach((btn) => {
      const on = btn.dataset.mode === mode;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-selected", on ? "true" : "false");
    });
  }
  pick.onclick = (e) => {
    const btn = e.target.closest("[data-mode]");
    if (!btn) return;
    mode = btn.dataset.mode;
    render();
  };
  $("#copyZalo").onclick = async () => {
    try {
      await navigator.clipboard.writeText(ZALO);
      toast("Đã sao chép số Zalo", "ok");
    } catch {
      toast("Không sao chép được. Hãy bấm Nhắn tin.", "");
    }
  };
  render();
})();
