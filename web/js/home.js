/* Trang chủ: kệ sản phẩm nổi bật do admin thêm (app, file, acc…). */
(async function () {
  const { $, $$, esc, boot } = MSFF;
  const cfg = await boot();
  const site = cfg.site;
  const spots = site.home?.highlights || [];
  const box = $("#spots");
  const empty = $("#spotEmpty");
  const head = $("#spotHead");
  empty.classList.toggle("hidden", !!spots.length);
  if (head) head.classList.toggle("hidden", !spots.length);
  const platName = { android: "Android", ios: "iOS" };
  const plats = (p) => p.platform === "both" ? ["android", "ios"] : p.platform ? [p.platform] : [];
  box.innerHTML = spots.map((p) => {
    const open = (href) => /^https?:/i.test(href) ? `href="${esc(href)}" target="_blank" rel="noopener"` : `href="${esc(href)}"`;
    const banner = p.image ? `<img src="${esc(p.image)}" alt="">` : "";
    const marks = plats(p).map((k) => `<span class="offer-plat">${platName[k]}</span>`).join("");
    return `<article class="offer">
      <div class="offer-banner">${banner}${marks ? `<span class="offer-plats">${marks}</span>` : ""}${p.badge ? `<span class="badge">${esc(p.badge)}</span>` : ""}</div>
      <div class="offer-body">
        <div class="offer-title"><h2>${esc(p.title)}</h2></div>
        ${p.text ? `<p class="muted">${esc(p.text)}</p>` : ""}
        <div class="offer-actions"><a class="btn offer-get" ${open(p.link)}>Link</a></div>
      </div>
    </article>`;
  }).join("");
  $$(".offer-banner img").forEach((img) => { img.onerror = () => img.remove(); });

  const c = (site.contacts || []).filter((x) => x.value);
  const foot = $("#footer");
  if (foot) {
    foot.innerHTML = c.length ? `<span class="row">${c.map((x) => `<a href="${esc(x.value)}" target="_blank" rel="noopener">${esc(x.label)}</a>`).join("")}</span>` : "";
    foot.classList.toggle("hidden", !c.length);
  }
})();
