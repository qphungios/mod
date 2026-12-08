/* Cổng xác minh chống bot (Cloudflare Turnstile).
   - Đã qua cổng (cookie msff_gate_ok) -> không gọi API, không hiện gì.
   - Chưa -> hỏi /api/verify; nếu server bật cổng thì phủ overlay, render widget, gửi token về server lấy cookie 24h.
   - API trả 403 needVerify (cookie hết hạn / bị xoá) -> common.js gọi MSFF_GATE.show() để xác minh lại. */
(function () {
  var API = "https://challenges.cloudflare.com/turnstile/v0/api.js?onload=msffTurnstileReady&render=explicit";
  var gate = null, host = null, statusEl = null, widgetId = null, siteKey = "", busy = false, pending = false, retries = 0;

  var verified = function () { return /(^|;\s*)msff_gate_ok=1(;|$)/.test(document.cookie); };

  function build() {
    if (gate) return;
    gate = document.createElement("div");
    gate.className = "bot-gate"; gate.id = "botGate"; gate.setAttribute("role", "dialog"); gate.setAttribute("aria-modal", "true");
    gate.innerHTML = '<div class="bot-gate-inner"><div class="bot-gate-domain"></div>' +
      '<h1 class="bot-gate-title">Thực hiện xác minh bảo mật</h1>' +
      '<p class="bot-gate-desc">Trang web này sử dụng dịch vụ bảo mật để chống bot độc hại. Trang này hiển thị trong khi trang web xác minh bạn không phải là bot.</p>' +
      '<div class="bot-gate-widget" id="turnstileHost"></div><p class="bot-gate-status" hidden></p></div>';
    gate.querySelector(".bot-gate-domain").textContent = location.hostname;
    host = gate.querySelector("#turnstileHost"); statusEl = gate.querySelector(".bot-gate-status");
    (document.body || document.documentElement).appendChild(gate);
  }
  function status(msg) { if (!statusEl) return; statusEl.hidden = !msg; statusEl.textContent = msg || ""; }
  function show() { build(); document.documentElement.classList.add("gate-locked"); gate.hidden = false; }
  function hide() { document.documentElement.classList.remove("gate-locked"); if (gate) gate.hidden = true; busy = false; }

  function loadApi() {
    if (window.turnstile && window.turnstile.render) return render();
    if (document.getElementById("cf-turnstile-api")) return;
    var s = document.createElement("script"); s.id = "cf-turnstile-api"; s.src = API; s.async = true; s.defer = true;
    s.onerror = function () { status("Không tải được xác minh. Kiểm tra mạng rồi tải lại trang."); };
    document.head.appendChild(s);
  }
  window.msffTurnstileReady = function () { render(); };

  function render() {
    if (!host || !siteKey) return;
    if (!window.turnstile || !window.turnstile.render) { if (retries++ < 15) setTimeout(render, 500); else status("Tải lại trang để thử lại"); return; }
    try {
      if (widgetId != null) { try { window.turnstile.remove(widgetId); } catch (e) {} widgetId = null; }
      host.innerHTML = "";
      widgetId = window.turnstile.render(host, {
        sitekey: siteKey,
        theme: document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark",
        language: "vi", size: "normal", appearance: "always",
        callback: submit,
        "error-callback": function () { status("Thử lại"); retry(); },
        "expired-callback": retry, "timeout-callback": retry
      });
      status("");
    } catch (e) { status("Tải lại trang để thử lại"); }
  }
  function retry() { setTimeout(function () { if (window.turnstile && widgetId != null) { try { window.turnstile.reset(widgetId); return; } catch (e) {} } render(); }, 700); }

  function submit(token) {
    if (busy) return; busy = true; status("");
    fetch("/api/verify", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ token: token }) })
      .then(function (r) { return r.json().then(function (d) { return { ok: r.ok && d && d.ok, d: d }; }); })
      .then(function (p) {
        if (p.ok) { hide(); document.dispatchEvent(new CustomEvent("msff:gate-ok")); return; }
        busy = false; status((p.d && p.d.error) || "Xác minh thất bại, thử lại"); retry();
      })
      .catch(function () { busy = false; status("Lỗi mạng, thử lại"); retry(); });
  }

  /** Mở cổng xác minh (gọi khi API báo needVerify). force=true bỏ qua cookie đánh dấu. */
  function start(force) {
    if (pending) return; if (!force && verified()) return;
    pending = true;
    fetch("/api/verify", { credentials: "same-origin", cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        pending = false;
        if (!d || !d.configured || (d.cleared && !force)) return;
        siteKey = d.siteKey || ""; show(); loadApi(); render();
      })
      .catch(function () { pending = false; });
  }

  window.MSFF_GATE = { show: function () { start(true); }, verified: verified };
  start(false);
})();
