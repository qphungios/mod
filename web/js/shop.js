(async function () {
  const { $, esc, boot, toast } = MSFF;
  const cfg = await boot();
  const shop = cfg.site.shop || {};
  const list = shop.enabled ? shop.listings || [] : [];
  $("#intro").textContent = shop.intro || "";
  $("#intro").classList.toggle("hidden", !shop.intro);
  $("#empty").classList.toggle("hidden", !!list.length);
  $("#listings").classList.toggle("one", list.length === 1);
  $("#listings").innerHTML = list.map((p, i) => {
    const btns = [
      p.copy ? `<button class="btn btn-lg" type="button" data-copy="${i}">${esc(p.copyLabel)}</button>` : "",
      p.link ? `<a class="btn btn-brand btn-lg" href="${esc(p.link)}" target="_blank" rel="noopener">${esc(p.linkLabel)}</a>` : "",
    ].filter(Boolean);
    return `<article class="card listing reveal" id="${esc(p.id)}">
      ${p.image ? `<img class="listing-banner" src="${esc(p.image)}" alt="${esc(p.title)}" loading="${i ? "lazy" : "eager"}">` : ""}
      <div class="listing-head"><h2>${esc(p.title)}</h2>${p.badge ? `<span class="badge hot">${esc(p.badge)}</span>` : ""}${p.price ? `<span class="listing-price">${esc(p.price)}</span>` : ""}</div>
      ${p.text ? `<p class="listing-text">${esc(p.text)}</p>` : ""}
      ${btns.length ? `<div class="listing-actions${btns.length === 1 ? " single" : ""}">${btns.join("")}</div>` : ""}
      ${p.note ? `<div class="notice"><b>Lưu ý:</b> ${esc(p.note).replace(/(&quot;|")([^"&<]{1,40})\1/g, "\"<b>$2</b>\"")}</div>` : ""}
    </article>`;
  }).join("");
  document.querySelectorAll("[data-copy]").forEach((b) => b.onclick = async () => {
    const text = list[b.dataset.copy].copy;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const t = document.createElement("textarea");
      t.value = text;
      t.style.cssText = "position:fixed;opacity:0";
      document.body.appendChild(t);
      t.select();
      document.execCommand("copy");
      t.remove();
    }
    toast("Đã copy " + text, "success");
  });
})();
