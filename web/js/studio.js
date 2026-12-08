/* Studio phối đồ */
(async function () {
  const { $, $$, esc, fmtBytes, toast, modal, api, boot, onUser, requireLogin, refreshMe } = MSFF;
  const cfg = await boot();
  const embedded = MSFF.skinFFEmbed;
  const PENDING_INSTALL_KEY = "skinff_pending_install_v1";
  const characters = cfg.characters;
  // User mới (chưa lưu lựa chọn) luôn vào Ignis. User đã chọn rồi thì giữ lựa chọn đó.
  const defaultChar = characters.find((c) => c.key === "ignis")?.key || characters[0].key;
  const PAGE = 120;   // số món hiện mỗi trang trong một mục (kho đồ gốc game: >1.000 món/mục)
  const state = {
    limit: PAGE,
    character: localStorage.getItem("msff_char") || defaultChar,
    edition: localStorage.getItem("msff_ed") || "ffth",
    platform: embedded ? "android" : (localStorage.getItem("msff_plat") || "android"),
    family: null, picks: {}, designs: {}, set: null, sets: [], vfx: "off", items: [], bases: [], q: "", catalogReady: false,   // hiệu ứng gốc của nhân vật: luôn TẮT (không cho chọn)
    voice: { mode: "none", mp3: null, seconds: 0, kbps: 0, start: 0, cap: 0 }, voiceBuf: null, voiceName: "",
    ingameFist: localStorage.getItem("msff_ingame") !== "off",   // FF MAX Android + Nắm đấm: kèm bundle tiếng đấm/VFX trong trận
    vfxOnly: localStorage.getItem("msff_vfxonly") === "1",   // Ignis/Kapella: chỉ hiện món có VFX đi kèm
    skipVfx: localStorage.getItem("msff_skipvfx") === "1",   // Bỏ VFX: vẫn đổi trang phục, không ghép hiệu ứng đi kèm
  };
  const editions = cfg.editions.filter((e) => !e.hidden);
  if (!editions.some((e) => e.key === state.edition)) state.edition = editions[0]?.key || "ffth";
  // FF VN dùng base / ẩn món của kho FF Thường (`data`)
  const dataEd = (k = state.edition) => cfg.editions.find((e) => e.key === k)?.data || k;
  const V = MSFF.voice;
  const curBase = () => state.bases.find((b) => b.character === state.character && b.edition === dataEd() && b.platform === state.platform);
  // 25/10: giọng nói nối blob mới vào .resource (như KEN/FISH) -> cap cố định 48 KB cho mọi nhân vật; voiceChecked && !voiceCap
  // = bundle không có clip giọng (nằm trong APK: Antonio, Caroline, Joseph, Kla, Laura, Miguel, Nikita, Paloma, Shani, Wukong).
  const curCap = () => curBase()?.voiceCap || 48 * 1024;
  const voiceUnavailable = () => { const b = curBase(); return !!(b && b.voiceChecked && !b.voiceCap); };
  if (!characters.find((c) => c.key === state.character)) state.character = defaultChar;
  const prof = () => characters.find((c) => c.key === state.character);
  const hasBase = (ed, plat) => state.bases.some((b) => b.character === state.character && b.edition === dataEd(ed) && b.platform === plat && (b.kind || "avatar") === "avatar");
  // base hoạt ảnh trong trận (optionalab_maxanimation, dùng chung, chỉ FF MAX Android) — có thì mới hiện tuỳ chọn "Tiếng đấm trong trận"
  // FF Thường (app ffth) không có cài đặt Hoạt ảnh, dù FF VN dùng chung base ffth
  const maxanimBase = () => state.edition !== "ffth" && state.bases.find((b) => b.kind === "maxanimation" && b.edition === dataEd() && b.platform === state.platform);
  const fistPick = () => (state.picks.Fist || []).map((id) => state.items.find((i) => i.id === id)).find(Boolean) || null;
  const ingameAvailable = () => !!(maxanimBase() && fistPick() && prof().ingameFist !== false);
  // Nhãn tiếng của item Nắm đấm: FF Thường chỉ có tiếng ở sảnh; FF MAX Android (có base hoạt ảnh) thêm tiếng trong trận khi bật Hoạt ảnh
  // Kapella ingameFist=false: không có tiếng/VFX trong trận, nhãn luôn là sảnh dù FF MAX đang bật tuỳ chọn đó cho Ignis.
  const matchSound = () => prof().ingameFist !== false && !!maxanimBase() && state.ingameFist;
  const soundText = (it) => (it.family === "Fist" && matchSound() ? "có âm thanh trong trận" : "có âm thanh sảnh");
  // cột "Bộ đồ của bạn": ghi liền sau tên (đủ chỗ)
  const soundLabel = (it) => (it?.hasSound ? ` <span class="small" style="color:var(--ok,#16a34a)">(${soundText(it)})</span>` : "");
  // thẻ item: dòng riêng dưới tên (tên bị cắt 2 dòng -> ghi liền sẽ lấp chữ trên điện thoại)
  const soundLine = (it) => (it?.hasSound
    ? `<div class="snd" title="${soundText(it)}">🔊 ${it.family === "Fist" && matchSound() ? "có tiếng trong trận" : "có tiếng sảnh"}</div>` : "");

  // giá lần tạo này: bật "Tiếng đấm trong trận" (kèm bundle hoạt ảnh) = ingameFistCost (mặc định 2 xu), còn lại = buildCost
  const ingameOn = () => ingameAvailable() && state.ingameFist;
  const currentCost = () => (ingameOn() ? (cfg.site.ingameFistCost || cfg.site.buildCost || 0) : (cfg.site.buildCost || 0));
  const costText = () => (currentCost() ? `${currentCost()} xu` : "miễn phí");
  const renderCost = () => { const b = $("#costBadge"); if (b) b.textContent = costText(); };

  renderFooter();
  $("#platSel").closest(".field").classList.toggle("hidden", embedded);
  renderCost();

  function pendingInstall() {
    if (!embedded) return null;
    try {
      const value = JSON.parse(localStorage.getItem(PENDING_INSTALL_KEY) || "null");
      return value && /^[A-Za-z0-9_-]{6,80}$/.test(String(value.buildId || ""))
        && cfg.editions.some((e) => e.key === value.edition) ? value : null;
    } catch { return null; }
  }
  function savePendingInstall(value) {
    localStorage.setItem(PENDING_INSTALL_KEY, JSON.stringify(value));
    renderPendingInstall();
  }
  function clearPendingInstall() {
    localStorage.removeItem(PENDING_INSTALL_KEY);
    renderPendingInstall();
  }
  function renderPendingInstall() {
    const box = $("#pendingInstall");
    if (!box) return;
    const pending = pendingInstall();
    box.classList.toggle("hidden", !pending);
    if (!pending) { box.innerHTML = ""; return; }
    box.innerHTML = `<div class="card-head" style="gap:12px;align-items:center">
      <div><b>File đang chờ cài</b><div class="small muted">${esc(pending.filename || "Mod đã tạo")} · ${esc(cfg.editions.find((e) => e.key === pending.edition)?.short || pending.edition)}</div></div>
      <div class="row"><button class="btn btn-brand btn-sm" id="pendingInstallNow">Cài ngay</button><button class="btn btn-ghost btn-sm" id="pendingInstallRemove">Xoá</button></div>
    </div>`;
    $("#pendingInstallNow").onclick = () => requestPendingInstall(pending);
    $("#pendingInstallRemove").onclick = clearPendingInstall;
  }
  async function requestPendingInstall(pending = pendingInstall()) {
    if (!pending || !requireLogin()) return;
    if (!window.SkinFFBridge || typeof window.SkinFFBridge.installTicket !== "function") {
      toast("Chỉ cài tự động khi mở bằng app SkinFF", "danger", 5000);
      return;
    }
    const button = $("#pendingInstallNow");
    if (button) { button.disabled = true; button.textContent = "Đang chuẩn bị…"; }
    try {
      const out = await api("/api/app/install-ticket", {
        method: "POST",
        body: { buildId: pending.buildId, edition: pending.edition },
      });
      window.SkinFFBridge.installTicket(out.ticket);
      toast("Đang chuyển file sang bộ cài SkinFF…", "", 4500);
    } catch (error) {
      toast(error.message, "danger", 6000);
      renderPendingInstall();
    }
  }
  window.MSFF_APP = window.MSFF_APP || {};
  window.MSFF_APP.onInstallResult = (result) => {
    if (result?.ok) {
      clearPendingInstall();
      toast(result.message || "Cài mod thành công", "success", 5000);
    } else {
      renderPendingInstall();
      toast((result?.message || "Chưa cài được") + ". File vẫn được giữ để cài lại sau.", "danger", 7000);
    }
  };
  renderPendingInstall();

  function showItemSkeleton() {
    $("#items").classList.add("is-loading");
    $("#items").classList.remove("reveal");
    $("#items").innerHTML = Array.from({ length: 10 }, () => `<div class="item skel" aria-hidden="true"><div class="thumb sk"></div><div class="name sk"></div></div>`).join("");
    $("#itemsEmpty").classList.add("hidden");
  }

  async function loadCatalog() {
    state.catalogReady = false;
    showItemSkeleton();
    $("#warnBox").innerHTML = "";
    const rev = Number(cfg.catalogRev) || 0;
    const r = await api(`/api/catalog?character=${encodeURIComponent(state.character)}&v=${rev}&n=icon5`);
    state.bases = r.bases;
    // VFX tích hợp vào trang phục (như KEN): hiệu ứng có attachedTo không hiện riêng; chọn món trang phục là có luôn VFX.
    // Chỉ nhân vật có mục Hiệu ứng (Ignis) ghép được VFX -> nhân vật khác không gắn nhãn.
    const hasVfx = prof().families.includes("Effect");
    state.vfxOf = {};
    state.fxOf = {};   // id món -> [id món Hiệu ứng đi kèm]: khung Xem 3D treo hiệu ứng vào xương nhân vật (04/12 đêm)
    for (const it of r.items) {
      if (!it.attachedTo || !hasVfx) continue;
      (state.vfxOf[it.attachedTo] ||= []).push(it.name);
      if (it.family === "Effect") (state.fxOf[it.attachedTo] ||= []).push(it.id);
    }
    state.items = r.items.filter((it) => !it.attachedTo);
    // Gói đồ (trọn bộ, vd Yujiro): tab riêng; món setOnly chỉ đi theo gói, không hiện ở tab lẻ
    state.sets = r.sets || [];
    if (!families().includes(state.family)) state.family = families()[0];
    // thu hẹp picks về nhân vật hiện tại
    for (const f of Object.keys(state.picks)) if (!prof().families.includes(f)) delete state.picks[f];
    if (state.set && !state.sets.some((s) => s.id === state.set)) clearSet();
    dropHiddenPicks();
    state.catalogReady = true;
    renderAll();
  }

  function renderAll() {
    renderSelects(); renderFamilies(); renderItems(); renderPicks();
  }

  // 3 ô chọn: nhân vật / nền tảng / phiên bản
  function renderSelects() {
    if (embedded) state.platform = "android";
    const opt = (k, label, cur, dis = false) => `<option value="${esc(k)}" ${k === cur ? "selected" : ""} ${dis ? "disabled" : ""}>${esc(label)}</option>`;
    // 69 nhân vật (24/10): nhóm theo giới (optgroup "Nhân vật nam" / "Nhân vật nữ"), server đã xếp nam trước, nữ sau
    const groups = [];
    for (const c of characters) {
      const g = c.group || "Nhân vật";
      const last = groups[groups.length - 1];
      (last && last.label === g ? last : (groups.push({ label: g, rows: [] }), groups[groups.length - 1])).rows.push(c);
    }
    $("#charSel").innerHTML = groups.map((g) => `<optgroup label="${esc(g.label)}">${g.rows.map((c) => opt(c.key, c.selectName || c.name, state.character)).join("")}</optgroup>`).join("");
    $("#platSel").innerHTML = cfg.platforms.map((p) => opt(p.key, p.name, state.platform, p.key === "ios" && !cfg.site.ios.enabled)).join("");
    $("#edSel").innerHTML = editions.map((e) => opt(e.key, e.short, state.edition)).join("");
  }
  $("#charSel").onchange = (e) => { state.character = e.target.value; localStorage.setItem("msff_char", state.character); state.picks = {}; state.set = null; loadCatalog(); };
  $("#platSel").onchange = (e) => {
    state.platform = embedded ? "android" : e.target.value;
    if (!embedded) localStorage.setItem("msff_plat", state.platform);
    dropHiddenPicks(); renderItems(); renderFamilies(); renderPicks(); refitVoice();
  };
  $("#edSel").onchange = (e) => { state.edition = e.target.value; localStorage.setItem("msff_ed", state.edition); dropHiddenPicks(); renderItems(); renderFamilies(); renderPicks(); refitVoice(); };

  // ---------- giọng nói nhân vật: Giọng gốc / âm thanh người dùng tải lên (nén vừa slot ngay trên máy)
  const vcfg = cfg.site.voice || { enabled: false };
  if (vcfg.maxSeconds > 0) V.limit = vcfg.maxSeconds;
  $("#voiceField").classList.toggle("hidden", !vcfg.enabled);
  $$("#voiceSeg button").forEach((b) => b.onclick = () => { state.voice.mode = b.dataset.v; renderVoice(); renderPicks(); });
  let voiceBusy = false;
  function renderVoice() {
    const v = state.voice, box = $("#voiceBox"), max = V.maxSeconds(curCap());
    $$("#voiceSeg button").forEach((x) => x.classList.toggle("active", x.dataset.v === v.mode));
    if (voiceUnavailable()) {
      if (v.mode !== "none") { v.mode = "none"; v.mp3 = null; $$("#voiceSeg button").forEach((x) => x.classList.toggle("active", x.dataset.v === "none")); }
      box.classList.remove("hidden");
      box.innerHTML = `<div class="tiny muted">${esc(prof().name)} không có giọng nói trong file trang phục (giọng nằm trong game) nên không đổi được — giữ giọng gốc.</div>`;
      return;
    }
    box.classList.toggle("hidden", v.mode === "none");
    if (v.mode === "none") return;
    const pick = `<label class="upl"><input type="file" id="voiceFile" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac,.opus">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m0-12 4 4m-4-4-4 4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>
        ${v.mp3 ? "Đổi file khác" : "Chọn file âm thanh"}</label>`;
    if (voiceBusy) { box.innerHTML = `<div class="stack"><div class="sk sk-line w3"></div><div class="sk sk-line w2"></div></div><div class="tiny muted">Đang nén âm thanh…</div>`; return; }
    if (!state.voiceBuf) {
      box.innerHTML = `${pick}<div class="tiny muted">MP3 / WAV / M4A / OGG… Cho phép <b>${vcfg.minSeconds || 0.3} – ${max} giây</b>. File dài hơn thì kéo chọn đoạn ${max} giây. Câu này phát ở sảnh khi ${esc(prof().name)} xuất hiện, được chọn, chạm vào hoặc lên cấp. Lời thoại trong trận giữ nguyên.</div>`;
    } else {
      const buf = state.voiceBuf, long = buf.duration > max + 0.05;
      const url = v.mp3 ? URL.createObjectURL(new Blob([v.mp3], { type: "audio/mpeg" })) : "";
      box.innerHTML = `${url ? `<audio controls src="${url}"></audio>` : ""}
        <div class="vm"><span title="${esc(state.voiceName)}">${esc(state.voiceName.length > 26 ? state.voiceName.slice(0, 24) + "…" : state.voiceName)}</span><b>${V.fmtSec(v.seconds)} · ${v.kbps} kbps · ${fmtBytes(v.mp3?.length || 0)}</b></div>
        ${long ? `<div class="rng"><div class="vm"><span>Đoạn dùng: từ giây <b id="vStart">${v.start.toFixed(1)}</b> → <b>${(v.start + max).toFixed(1)}</b> / ${V.fmtSec(buf.duration)}</span></div>
          <input type="range" id="voiceStart" min="0" max="${Math.max(0, buf.duration - max).toFixed(2)}" step="0.1" value="${v.start}"></div>` : ""}
        ${pick}`;
      const r = $("#voiceStart");
      if (r) { let t; r.oninput = () => { $("#vStart").textContent = Number(r.value).toFixed(1); clearTimeout(t); t = setTimeout(() => fitVoice(Number(r.value)), 250); }; }
    }
    $("#voiceFile").onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      voiceBusy = true; renderVoice();
      try {
        state.voiceBuf = await V.decode(f); state.voiceName = f.name;
        if (state.voiceBuf.duration < (vcfg.minSeconds || 0.3)) throw new Error(`Âm thanh quá ngắn (${V.fmtSec(state.voiceBuf.duration)}), cần ≥ ${vcfg.minSeconds || 0.3} giây`);
        voiceBusy = false;
        await fitVoice(0);
      } catch (err) { voiceBusy = false; state.voiceBuf = null; state.voice.mp3 = null; renderVoice(); toast(err.message, "danger", 6000); }
    };
  }
  /** Cắt từ start, dài tối đa theo slot của base hiện tại, nén MP3. */
  async function fitVoice(start) {
    const buf = state.voiceBuf; if (!buf) return;
    const cap = curCap(), max = V.maxSeconds(cap);
    const s = Math.max(0, Math.min(start, Math.max(0, buf.duration - max)));
    try {
      const pcm = await V.toMono16k(buf, s, Math.min(max, buf.duration - s));
      const r = await V.encode(pcm, cap);
      state.voice = { ...state.voice, mp3: r.mp3, seconds: r.seconds, kbps: r.kbps, start: s, cap };
    } catch (err) { state.voice.mp3 = null; toast(err.message, "danger", 6000); }
    renderVoice(); renderPicks();
  }
  function refitVoice() { if (state.voice.mode === "custom" && state.voiceBuf && state.voice.cap !== curCap()) fitVoice(state.voice.start); else renderVoice(); }

  // ---------- Gói đồ (trọn bộ): chọn gói = điền sẵn mọi món của gói; món setOnly khoá mục đó (bỏ gói mới đổi được),
  // món hiện lẻ được (tóc, dáng đứng) thì người dùng vẫn đổi tự do. Server (/api/build) nhận `set` và áp cùng luật.
  const SET = "Set";
  // món / gói admin ẩn ở bản game đang chọn (hideEditions; gói ẩn khi chính nó hoặc một món trong gói bị ẩn)
  const hiddenOne = (x) => !!x && ((x.hideEditions || []).includes(dataEd()) || (x.hidePlatforms || []).includes(state.platform));
  const hiddenHere = (x) => hiddenOne(x) || (!!x && Array.isArray(x.members) && x.members.some((id) => hiddenOne(itemOf(id))));
  // đổi bản game -> bỏ món/gói không hỗ trợ bản mới khỏi bộ đồ đang chọn
  function dropHiddenPicks() {
    const gone = [];
    const s = curSet();
    if (s && hiddenHere(s)) { gone.push(s.name); clearSet(); }
    for (const f of Object.keys(state.picks)) {
      const keep = state.picks[f].filter((id) => { const h = hiddenHere(itemOf(id)); if (h) gone.push(itemOf(id)?.name || id); return !h; });
      if (keep.length) state.picks[f] = keep; else delete state.picks[f];
    }
    if (gone.length) toast(`Đã bỏ ${gone.map((n) => `“${n}”`).join(", ")}: chưa hỗ trợ ${cfg.editions.find((e) => e.key === state.edition)?.short || state.edition} ${state.platform === "ios" ? "iOS" : "Android"}.`, "warn", 6000);
  }
  // Không có tab "Hiệu ứng" (24/10, user chốt): VFX trang phục đi chung món (attachedTo), hiệu ứng lẻ chỉ đi theo Gói đồ.
  const TAB_HIDDEN = ["Effect"];
  // packOnly (03/12/2026): nhân vật chỉ mở Gói đồ trọn bộ -> chỉ có tab Gói đồ (máy chủ cũng chỉ gửi gói và từ chối món lẻ)
  const families = () => (state.sets?.length || prof().packOnly ? [SET] : []).concat(prof().packOnly ? [] : prof().families.filter((f) => !TAB_HIDDEN.includes(f)));
  const famLabel = (f) => (f === SET ? "Gói đồ" : prof().familyLabels[f]);
  const curSet = () => state.sets?.find((s) => s.id === state.set) || null;
  // gói = một món duy nhất: mọi mục có trong gói đều khoá (bỏ gói mới chọn lẻ), danh sách đã chọn chỉ hiện dòng gói
  const setLocks = (f) => !!curSet()?.members.some((id) => itemOf(id)?.family === f);
  function applySet(s) {
    clearSet();
    state.set = s.id;
    // mục chọn nhiều (Hiệu ứng): gói Killua có 5 món Effect -> cộng dồn, không ghi đè (ghi đè thì món toàn thân rớt
    // khỏi picks -> không khoá Tóc/Mặt/Áo/Quần/Giày, vẫn cho phối thêm)
    for (const id of s.members) {
      const it = itemOf(id); if (!it) continue;
      state.picks[it.family] = prof().multi.includes(it.family) ? [...new Set([...(state.picks[it.family] || []), id])] : [id];
    }
  }
  function clearSet() {
    const s = curSet();
    if (s) for (const id of s.members) {
      const it = itemOf(id); if (!it) continue;
      const keep = (state.picks[it.family] || []).filter((x) => x !== id);
      if (keep.length) state.picks[it.family] = keep; else delete state.picks[it.family];
    }
    state.set = null;
  }

  function renderFamilies() {
    const p = prof();
    const count = (f) => (f === SET ? state.sets.filter((s) => !hiddenHere(s)).length : state.items.filter((i) => i.family === f && !i.setOnly && !hiddenHere(i)).length);
    const picked = (f) => (f === SET ? !!state.set : state.picks[f]?.length);
    $("#familyChips").innerHTML = families().map((f) => `<button class="chip ${f === state.family ? "active" : ""} ${count(f) ? "" : "disabled"}" data-f="${f}">
      ${esc(famLabel(f))}${picked(f) ? `<span class="dot"></span>` : `<span class="n">${count(f)}</span>`}</button>`).join("");
    $$("#familyChips .chip").forEach((b) => b.onclick = () => { if (b.classList.contains("disabled")) return; state.family = b.dataset.f; state.limit = PAGE; renderFamilies(); renderItems(); b.scrollIntoView({ inline: "nearest", block: "nearest", behavior: "smooth" }); });
  }
  // tag là ghi chú nội bộ của admin -> không hiện nhãn / gợi ý "có da chân" cho người dùng (không chắc 100% với mọi item)
  const vfxChar = () => prof().families.includes("Effect");
  const vfxOn = () => vfxChar() && state.vfxOnly;
  function syncVfxOnly() {
    const wrap = $("#vfxOnlyWrap");
    if (!wrap) return;
    wrap.classList.toggle("hidden", !vfxChar());
    const box = $("#vfxOnly");
    if (box) box.checked = !!state.vfxOnly;
  }
  const fold = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");
  const query = () => fold(state.q.trim());
  const textHit = (q, ...parts) => !q || parts.some((p) => fold(p).includes(q));
  const wordsOf = (s) => fold(s).split(/[^a-z0-9]+/).filter(Boolean);
  // Tên Việt khớp cả cụm ("đi biển", "tay súng"). Tên Anh và tên nội bộ chỉ khớp cả từ:
  // gõ "sùng" ra "Tay súng", không dính "Gangster Sunglasses" / "Sunglasses".
  const wordHit = (q, ...parts) => !!q && parts.some((p) => wordsOf(p).includes(q));
  // 06/12/2026: gõ / dán mã FF 9 số (chép từ trang thư viện vật phẩm) cũng ra món (i.ffId, kho đã seed lại mới có).
  const itemHit = (i, q) => textHit(q, i.name) || wordHit(q, i.en, i.internalName)
    || (/^\d{4,}$/.test(q) && String(i.ffId || "").includes(q));
  const shownItem = (i) => !i.setOnly && !hiddenHere(i) && (!vfxOn() || state.vfxOf?.[i.id]);
  function renderSearchElse(q, current) {
    const el = $("#searchElse");
    if (!el) return;
    if (!q) { el.classList.add("hidden"); el.innerHTML = ""; return; }
    const rows = [];
    for (const fam of families()) {
      if (fam === current) continue;
      const n = fam === SET
        ? state.sets.filter((s) => !hiddenHere(s) && textHit(q, s.name) && (!vfxOn() || (s.members || []).some((id) => state.vfxOf?.[id]))).length
        : state.items.filter((i) => i.family === fam && shownItem(i) && itemHit(i, q)).length;
      if (n) rows.push({ fam, n });
    }
    el.classList.toggle("hidden", !rows.length);
    el.innerHTML = rows.length ? `<span class="muted small">Còn ở</span>${rows.map((r) => `<button type="button" data-f="${esc(r.fam)}">${esc(famLabel(r.fam))} ${r.n}</button>`).join("")}` : "";
    el.querySelectorAll("button").forEach((b) => b.onclick = () => {
      state.family = b.dataset.f;
      state.limit = PAGE;
      renderFamilies();
      renderItems();
      $("#familyChips")?.querySelector(".chip.active")?.scrollIntoView({ inline: "nearest", block: "nearest", behavior: "smooth" });
    });
  }
  function renderItems() {
    const p = prof(); const f = state.family;
    syncVfxOnly();
    const q = query();
    if (f === SET) return renderSets();
    const list = state.items.filter((i) => i.family === f && shownItem(i) && itemHit(i, q))
      .sort((a, b) => (b.picks || 0) - (a.picks || 0) || a.name.localeCompare(b.name, "vi"));
    const sel = new Set(state.picks[f] || []);
    // không có ô "giữ đồ gốc": mục nào không chọn thì tự giữ đồ gốc; chạm lại món đang chọn để bỏ
    $("#familyTitle").textContent = q ? (list.length ? `${list.length} món trong mục này` : "không có trong mục này") : (sel.size ? "chạm lại để bỏ" : (p.multi.includes(f) ? "chọn nhiều được" : "bỏ trống = đồ gốc"));
    const fav = new Set(list.filter((i) => (i.picks || 0) > 0).slice(0, 3).map((i) => i.id));
    // mục này bị KHOÁ bởi một món đã chọn ở mục khác (tóc trùm cả đầu -> Mặt / Mặt nạ; gói đồ -> các mục của gói) -> banner + thẻ mờ, như KEN
    const blocker = blockerOf(f);
    const banner = $("#familyBlock");
    if (banner) {
      banner.classList.toggle("hidden", !blocker);
      if (blocker) {
        banner.innerHTML = `<span>Đang giữ ${esc(famLabel(blocker.item.family))} <b>${esc(blocker.item.name)}</b>. ${esc(blocker.why)}. Chưa chọn thêm ${esc(famLabel(f))}.</span>
          <button class="btn btn-sm" id="unblockBtn">Bỏ món này</button>`;
        $("#unblockBtn").onclick = () => { if (blocker.item.family === SET) clearSet(); else delete state.picks[blocker.item.family]; renderItems(); renderFamilies(); renderPicks(); };
      }
    }
    // kho đồ gốc game (24/10): một mục có thể >1.000 món -> hiện theo trang (PAGE), nút "Xem thêm" nối tiếp; đổi mục / tìm thì về trang đầu
    const limit = state.limit || PAGE;
    const cards = [];
    for (const it of list.slice(0, limit)) {
      const vfx = state.vfxOf?.[it.id];
      cards.push(`<div class="item ${sel.has(it.id) ? "active" : ""} ${blocker ? "blocked" : ""}" data-id="${esc(it.id)}" title="${esc(it.internalName)}${vfx ? ` · kèm VFX: ${esc(vfx.join(", "))}` : ""}">
        <div class="thumb">${it.thumb ? `<img loading="lazy" width="256" height="256" src="${esc(it.thumb)}" alt="">` : `<span class="ph">không ảnh</span>`}${vfx ? `<span class="vfx" title="Có hiệu ứng VFX đi kèm">VFX</span>` : ""}${fav.has(it.id) ? `<span class="rb">Yêu thích</span>` : ""}</div>
        <div class="bar"></div>
        <div class="name">${esc(it.name)}</div>${soundLine(it)}
        <span class="tick">✓</span></div>`);
    }
    const fromSkeleton = $("#items").classList.contains("is-loading");
    $("#items").innerHTML = cards.join("");
    $("#items").classList.remove("is-loading");
    $("#items").classList.toggle("reveal", fromSkeleton && cards.length > 0);
    const empty = $("#itemsEmpty");
    empty.textContent = q ? "Không thấy trong mục này." : (vfxOn() ? "Mục này không có món nào kèm VFX." : "Chưa có item nào cho mục này.");
    empty.classList.toggle("hidden", !!list.length);
    renderSearchElse(q, f);
    const more = $("#itemsMore");
    if (more) {
      more.innerHTML = list.length > limit ? `<button class="btn" type="button">Xem thêm (${list.length - limit} món nữa)</button>` : "";
      const mb = more.querySelector("button");
      if (mb) mb.onclick = () => { state.limit = limit + PAGE * 2; renderItems(); };
    }
    $$("#items .item").forEach((el) => el.onclick = () => {
      const id = el.dataset.id;
      const fam = itemOf(id)?.family || f;
      const lock = blockerOf(fam);
      if (lock) { toast(`Đang giữ “${lock.item.name}”. ${lock.why}. Bỏ món đó trước nếu muốn chọn ${famLabel(fam)}.`, "warn", 5000); return; }
      if (fam !== state.family) state.family = fam;
      const many = p.multi.includes(fam);
      let added = false;
      if (many) {
        const cur = new Set(state.picks[fam] || []);
        cur.has(id) ? cur.delete(id) : (cur.add(id), added = true);
        if (cur.size) state.picks[fam] = [...cur]; else delete state.picks[fam];
      } else {
        if ((state.picks[fam] || [])[0] === id) delete state.picks[fam]; else { state.picks[fam] = [id]; added = true; }
      }
      if (added) dropConflicts(fam, id);
      renderItems(); renderFamilies(); renderPicks();
      // Nắm đấm có tiếng trên FF MAX Android: tiếng trong trận chỉ phát khi người chơi bật Hoạt ảnh (Full HD) trong game
      if (added && fam === "Fist" && itemOf(id)?.hasSound && maxanimBase() && prof().ingameFist !== false) {
        toast(state.ingameFist
          ? "Nắm đấm này có tiếng trong trận: vào game bật Cài đặt → Hiển thị → Hoạt ảnh (Full HD) thì mới nghe được."
          : "Bạn đang tắt “Tiếng đấm trong trận” — bật lại ở cột bên phải nếu muốn đấm có tiếng trong trận.", "", 6000);
      }
    });
  }
  // tab Gói đồ: mỗi thẻ = một bộ trọn gói (thân người + các mục rỗng + da/dáng đứng). Chạm = chọn cả bộ, chạm lại = bỏ.
  function renderSets() {
    $("#familyBlock")?.classList.add("hidden");
    const q = query();
    const list = state.sets.filter((s) => !hiddenHere(s) && textHit(q, s.name) && (!vfxOn() || (s.members || []).some((id) => state.vfxOf?.[id])))
      .sort((a, b) => (b.picks || 0) - (a.picks || 0) || a.name.localeCompare(b.name, "vi"));
    $("#familyTitle").textContent = q ? (list.length ? `${list.length} gói trong mục này` : "không có trong mục này") : (state.set ? "chạm lại để bỏ gói" : "chọn cả bộ một lần");
    const more = $("#itemsMore");
    if (more) more.innerHTML = "";
    const parts = (s) => s.members.length === 1 && has(itemOf(s.members[0]) || {}, "tron_bo") ? "toàn thân"
      : [...new Set(s.members.map((id) => itemOf(id)?.family).filter((f) => f && prof().familyLabels[f]))].map((f) => prof().familyLabels[f]).join(", ");
    $("#items").innerHTML = list.map((s) => `<div class="item ${s.id === state.set ? "active" : ""}" data-id="${esc(s.id)}" title="Gói gồm: ${esc(parts(s))}">
        <div class="thumb">${s.thumb ? `<img loading="lazy" width="256" height="256" src="${esc(s.thumb)}" alt="">` : `<span class="ph">không ảnh</span>`}<span class="vfx" title="Bộ trọn gói">BỘ</span></div>
        <div class="bar"></div>
        <div class="name">${esc(s.name)}</div>
        <span class="tick">✓</span></div>`).join("");
    $("#items").classList.remove("is-loading");
    const empty = $("#itemsEmpty");
    empty.textContent = q ? "Không thấy gói nào khớp." : (vfxOn() ? "Không có gói nào kèm VFX." : "Chưa có item nào cho mục này.");
    empty.classList.toggle("hidden", !!list.length);
    renderSearchElse(q, SET);
    $$("#items .item").forEach((el) => el.onclick = () => {
      const s = state.sets.find((x) => x.id === el.dataset.id);
      if (state.set === s.id) clearSet();
      else {
        applySet(s);
        // món ngoài gói đang chọn mà xung đột với món trong gói (tóc trùm đầu vs mặt gói…) -> bỏ như khi chọn lẻ
        for (const id of s.members) if (itemOf(id)) dropConflicts(itemOf(id).family, id);
        enforceLocks();
        toast(`Đã chọn cả bộ “${s.name}”: ${parts(s)}.`, "", 4500);
      }
      renderItems(); renderFamilies(); renderPicks();
    });
  }
  // Xung đột giữa các món (cùng logic với lib/items.js pickConflict; server kiểm tra lại y hệt):
  //  - tóc TRÙM CẢ ĐẦU (flag "tron_dau": Đầu Gojo…) đã gồm đầu + mặt nạ -> khoá mục Mặt / Mặt nạ (banner + "Bỏ chọn tóc", như KEN)
  //  - mũ ở mục Mặt nạ (flag "mu", Mũ Elf) + tóc khác bộ ở Tóc/Mũ -> chồng lên nhau, chỉ giữ món chọn sau
  //  - bộ đồ TOÀN THÂN (flag "tron_bo", Luffy Gear 5: một mesh phủ cả người) -> khoá các mục trong `blanks` (tóc/mặt/quần/giày)
  const HEAD_FAMILIES = ["Hair", "Accessory"];
  const itemOf = (id) => state.items.find((i) => i.id === id);
  const has = (x, t) => (x.flags || []).includes(t);
  const blanksOf = (x) => (Array.isArray(x.blanks) ? x.blanks : ["Hair", "Head", "Bottom", "Shoe"]);
  const BODY_WHY = "Bộ này đã gồm các mục bên trong";
  const COVER_WHY = "trong game đã che mục này (tóc/mặt gốc bị ẩn khi mặc)";   // flag "che": món gốc game ẩn family khác theo recipe
  function pickConflict(a, b) {
    if (!a || !b || a.id === b.id || a.family === b.family) return null;
    for (const [hair, other] of [[a, b], [b, a]]) {
      if (hair.family === "Hair" && has(hair, "tron_dau") && ["Head", "Accessory"].includes(other.family)) return "Món này đã kèm đầu và mặt";
    }
    for (const [body, other] of [[a, b], [b, a]]) {
      if (has(body, "tron_bo") && blanksOf(body).includes(other.family)) return BODY_WHY;
      if (has(body, "che") && blanksOf(body).includes(other.family)) return COVER_WHY;
    }
    if (HEAD_FAMILIES.includes(a.family) && HEAD_FAMILIES.includes(b.family) && (has(a, "mu") || has(b, "mu")) && a.internalName !== b.internalName) return "đội chung đầu sẽ chồng lên nhau";
    return null;
  }
  // mục f có bị một món đã chọn khoá hẳn không (tóc trùm đầu -> Head/Accessory; bộ toàn thân -> các mục trong blanks)
  // Kapella: Chuyển động sảnh và Nắm đấm không đi chung (file gốc nhỏ, cả hai thì tạo không được).
  function charLocks() {
    if (prof().locks?.length) return prof().locks;
    return prof().key === "kapella" ? [["Anim", "Fist"]] : [];
  }
  function lockBlocker(f) {
    for (const pair of charLocks()) {
      const other = pair[0] === f ? pair[1] : pair[1] === f ? pair[0] : null;
      if (!other) continue;
      const id = (state.picks[other] || []).find((x) => itemOf(x));
      if (!id) continue;
      return { item: itemOf(id), why: "Hai món này không vừa một file" };
    }
    return null;
  }
  function enforceLocks() {
    for (const [a, b] of charLocks()) {
      if (!(state.picks[a] || []).length || !(state.picks[b] || []).length) continue;
      const gone = (state.picks[b] || []).map((id) => itemOf(id)?.name || id);
      delete state.picks[b];
      toast(`Đã bỏ ${gone.map((n) => `“${n}”`).join(", ")}. Hai món này không vừa một file.`, "warn", 6000);
    }
  }
  function blockerOf(f) {
    // mục thuộc gói đồ đang chọn (món chỉ-trong-gói) -> khoá; bỏ gói mới chọn lẻ được
    if (setLocks(f)) return { item: { family: SET, name: curSet().name }, why: "Bộ này đã gồm mục này" };
    const locked = lockBlocker(f);
    if (locked) return locked;
    for (const g of Object.keys(state.picks)) {
      if (g === f) continue;
      for (const id of state.picks[g] || []) {
        const it = itemOf(id);
        if (!it || !(has(it, "tron_bo") || has(it, "che")) || !blanksOf(it).includes(f)) continue;
        const why = has(it, "tron_bo") ? BODY_WHY : COVER_WHY;
        // bộ toàn thân đang chọn qua tab Gói đồ -> nút "Bỏ chọn gói đồ" phải bỏ cả gói (state.set), không chỉ món
        if (curSet()?.members.includes(id)) return { item: { family: SET, name: curSet().name }, why };
        return { item: it, why };
      }
    }
    if (!["Head", "Accessory"].includes(f)) return null;
    for (const id of state.picks.Hair || []) { const it = itemOf(id); if (it && has(it, "tron_dau")) return { item: it, why: "Món này đã kèm đầu và mặt" }; }
    return null;
  }
  function dropConflicts(f, id) {
    const me = itemOf(id); if (!me) return;
    const dropped = []; let why = "";
    const inSet = new Set(curSet()?.members || []);   // món trong gói đang chọn không bị bỏ bởi chính gói
    for (const g of Object.keys(state.picks)) {
      if (g === f) continue;
      const keep = state.picks[g].filter((x) => { if (inSet.has(x)) return true; const w = pickConflict(me, itemOf(x)); if (w) { dropped.push(x); why = w; return false; } return true; });
      if (keep.length) state.picks[g] = keep; else delete state.picks[g];
    }
    if (dropped.length) {
      const nm = (x) => itemOf(x)?.name || x;
      toast(`Đã bỏ ${dropped.map((x) => `“${nm(x)}”`).join(", ")}: “${me.name}” ${why}.`, "warn", 6000);
    }
  }
  $("#search").oninput = (e) => { state.q = e.target.value; state.limit = PAGE; renderItems(); };
  $("#vfxOnly").onchange = (e) => { state.vfxOnly = e.target.checked; localStorage.setItem("msff_vfxonly", state.vfxOnly ? "1" : "0"); state.limit = PAGE; renderItems(); };

  // ---- Thiết kế riêng (02/12/2026 bản 278, public/js/texdesign.js): người dùng sửa ảnh màu của món đã chọn (đổi màu nhanh / ảnh AI).
  // state.designs: "<item>|<file>" -> { item, file, id, data, params, how, w, h }; id = mã ảnh đã tải lên (/api/design/upload).
  const DESIGN_FAMILIES = ["Top", "Bottom", "Hair", "Head", "Accessory", "Shoe"];
  const designOn = () => cfg.site.design?.enabled !== false && !!MSFF.texDesign;
  const designsOf = (id) => Object.values(state.designs).filter((d) => d.item === id);
  const pickedIds = () => new Set(Object.values(state.picks).flat());
  function pruneDesigns() {   // bỏ món khỏi lựa chọn (hoặc đổi nhân vật) -> thiết kế của món đó cũng bỏ
    const ids = pickedIds();
    for (const k of Object.keys(state.designs)) if (!ids.has(state.designs[k].item)) delete state.designs[k];
  }
  const designBtn = (id, f) => {
    if (!designOn() || !DESIGN_FAMILIES.includes(f)) return "";
    const n = designsOf(id).length;
    return `<button class="ds${n ? " on" : ""}" data-id="${esc(id)}" data-f="${esc(f)}" title="Đổi màu hoặc tự vẽ lại hoạ tiết món này">${n ? "Sửa thiết kế" : "Thiết kế"}</button>`;
  };
  async function openDesign(id, f) {
    if (!(await requireLogin())) return;
    MSFF.texDesign.forItem({
      item: id, family: f,
      get: (file) => state.designs[`${id}|${file}`] || null,
      set: (file, d) => {
        if (d) {
          if (!state.designs[`${id}|${file}`] && Object.keys(state.designs).length >= 6) return toast("Mỗi lần tạo tối đa 6 mảnh thiết kế riêng", "danger");
          state.designs[`${id}|${file}`] = d;
        } else delete state.designs[`${id}|${file}`];
        renderPicks();
      },
    });
  }

  // ---- Xem cả bộ 3D (04/12/2026, public/js/outfit3d.js + engine/outfit/outfitview.py): nhân vật mặc đủ các món đang chọn bằng
  // lưới + ảnh màu thật, xoay được; món chưa chọn = đồ gốc. Nút "Xem 3D" bật / tắt (nhớ trong máy; mặc định mở trên màn rộng).
  // Chỉ để xem: không đổi file tạo ra. cfg.site.outfit3d.enabled === false -> ẩn nút.
  const o3dOn = () => cfg.site.outfit3d?.enabled !== false && !!MSFF.outfit3d;
  let o3d = null;
  state.o3d = (() => {
    try { const v = localStorage.getItem("msff_o3d"); if (v) return v === "1"; } catch { /* ignore */ }
    return !!window.matchMedia?.("(min-width: 900px)").matches;
  })();
  function syncOutfit3d() {
    const btn = $("#o3dBtn"), box = $("#o3d");
    if (!btn || !box) return;
    btn.classList.toggle("hidden", !o3dOn());
    const open = o3dOn() && state.o3d;
    btn.classList.toggle("active", !!open);
    box.classList.toggle("hidden", !open);
    if (!open) { o3d?.pause(); return; }
    if (!o3d) o3d = MSFF.outfit3d.create(box, { onLogin: () => requireLogin() });
    o3d.resume();
    if (!state.catalogReady) return;
    const picks = [];
    for (const [f, ids] of Object.entries(state.picks)) {
      for (const id of ids) {
        const it = itemOf(id); if (!it) continue;
        // mục game làm rỗng khi mặc món này (bộ toàn thân / mũ trùm): cùng luật khoá mục ở trên
        // 05/12: tóc trùm đầu (tron_dau) ẩn đầu + mặt nạ gốc như engine (blank_families); catalog cũ chưa gửi `blanks` thì mặc định
        const blanks = has(it, "tron_bo") || has(it, "che") ? blanksOf(it)
          : Array.isArray(it.blanks) ? it.blanks : has(it, "tron_dau") ? ["Head", "Accessory"] : [];
        picks.push({ id, family: f, blanks });
      }
    }
    // 04/12 đêm (user: "nó không hiện vfx và dáng đứng chuyển động nắm đấm"): hiệu ứng đi kèm các món đang chọn (bỏ khi người
    // dùng tắt hiệu ứng cho file), Dáng đứng / Chuyển động sảnh, Nắm đấm -> khung xem treo vào xương + cho nhân vật đứng theo dáng
    const one = (f) => (state.picks[f] || []).find((id) => itemOf(id)) || null;
    const fx = vfxChar() && !state.skipVfx
      ? [...new Set([...picks.flatMap((p) => state.fxOf?.[p.id] || []), ...(state.picks.Effect || []).filter((id) => itemOf(id))])] : [];
    o3d.update({ character: state.character, edition: state.edition, platform: state.platform, picks,
      designs: Object.values(state.designs).map((d) => ({ item: d.item, file: d.file, data: d.data })),
      gender: prof().gender === "female" ? "female" : "male", fx, idle: one("Idle"), anim: one("Anim"), fist: one("Fist"),
      phys: cfg.site.outfit3d?.phys !== false,            // 05/12: vật lý tóc / tà áo khi đứng theo dáng (tắt khẩn cấp: cfg.site.outfit3d.phys = false)
      defIdle: cfg.site.outfit3d?.idle !== false });      // 05/12 tối: chưa chọn Dáng đứng -> đứng tay không của game (tắt: cfg.site.outfit3d.idle = false)
  }
  // 04/12 tối: rê / chạm nút là tải trước three.js + đồ gốc + các món đang chọn -> bấm mở là có hình (khung đang mở thì đã tải rồi)
  const o3dWarm = () => {
    if (!o3dOn() || state.o3d || !state.catalogReady) return;
    MSFF.outfit3d.preload?.({ character: state.character, edition: state.edition, items: Object.values(state.picks).flat().filter((id) => itemOf(id)) });
  };
  $("#o3dBtn").addEventListener("pointerenter", o3dWarm);
  $("#o3dBtn").addEventListener("touchstart", o3dWarm, { passive: true });
  $("#o3dBtn").onclick = () => {
    state.o3d = !state.o3d;
    try { localStorage.setItem("msff_o3d", state.o3d ? "1" : "0"); } catch { /* ignore */ }
    syncOutfit3d();
  };

  function renderPicks() {
    const p = prof();
    const rows = [];
    const s = curSet();
    pruneDesigns();
    if (s) rows.push(`<div class="pick">${s.thumb ? `<img src="${esc(s.thumb)}" alt="">` : `<span class="ph"></span>`}
          <div><div class="lbl">Gói đồ · trọn bộ</div><div class="nm">${esc(s.name)}</div></div>
          <button class="x" data-f="${SET}" data-id="${esc(s.id)}" title="Bỏ cả bộ">×</button></div>`);
    for (const f of p.families) {
      for (const id of state.picks[f] || []) {
        if (s && s.members.includes(id)) continue;   // món của gói: không liệt kê riêng, gói là một dòng duy nhất
        const it = state.items.find((i) => i.id === id); if (!it) continue;
        const vfx = state.skipVfx ? null : state.vfxOf?.[id];
        rows.push(`<div class="pick">${it.thumb ? `<img src="${esc(it.thumb)}" alt="">` : `<span class="ph"></span>`}
          <div><div class="lbl">${esc(p.familyLabels[f])}</div><div class="nm">${esc(it.name)}${vfx ? ` <span class="muted small">+ VFX</span>` : ""}${soundLabel(it)}</div>${designsOf(id).length ? `<span class="td-badge">Thiết kế riêng · ${esc(designsOf(id).map((d) => d.how).filter((v, i, a) => a.indexOf(v) === i).join(" + "))}</span>` : ""}</div>
          ${designBtn(id, f)}<button class="x" data-f="${f}" data-id="${esc(id)}" title="Bỏ">×</button></div>`);
      }
    }
    $("#pickList").innerHTML = rows.join("") || `<div class="muted small">Chưa chọn món nào. Món không chọn sẽ giữ nguyên đồ gốc.</div>`;
    $$("#pickList .x").forEach((b) => b.onclick = () => {
      const f = b.dataset.f;
      if (f === SET) clearSet();
      else {
        state.picks[f] = (state.picks[f] || []).filter((x) => x !== b.dataset.id);
        if (!state.picks[f].length) delete state.picks[f];
      }
      renderItems(); renderFamilies(); renderPicks();
    });
    $$("#pickList .ds").forEach((b) => b.onclick = () => openDesign(b.dataset.id, b.dataset.f));
    // cảnh báo (chỉ về nền tảng / base / giọng nói; không đoán tương thích item theo tag)
    const warns = [];
    if (p.packOnly) warns.push(`${p.name} hiện chỉ dùng được Gói đồ trọn bộ (thay cả nhân vật). Áo, quần, tóc lẻ chưa mở cho nhân vật này.`);
    if (state.catalogReady && !hasBase(state.edition, state.platform)) warns.push(`Chưa có bundle gốc ${p.name} cho ${cfg.editions.find((e) => e.key === state.edition).short} ${state.platform === "ios" ? "iOS" : "Android"} — chưa tạo được, hãy chọn bản khác.`);
    const voiceMissing = state.voice.mode === "custom" && !state.voice.mp3;
    if (voiceMissing) warns.push("Chọn file âm thanh cho giọng nói, hoặc chuyển về “Gốc”.");
    $("#warnBox").innerHTML = warns.map((w) => `<div class="notice small">${esc(w)}</div>`).join("");
    renderIngame();
    renderSkipVfx();
    $("#buildBtn").disabled = !(Object.keys(state.picks).length || state.set) || !hasBase(state.edition, state.platform) || cfg.site.maintenance || voiceMissing;
    syncOutfit3d();
    $("#buildHint").textContent = cfg.site.maintenance ? "Web đang bảo trì." : `Tải lại file đã tạo miễn phí trong ${cfg.site.freeRedownloadHours} giờ ở mục File đã tạo. File tạo trước bản sửa phải tạo mới, nút Tải lại không đổi.`;
  }
  $("#clearBtn").onclick = () => { state.picks = {}; state.set = null; renderItems(); renderFamilies(); renderPicks(); };

  // ---------- tiếng đấm trong trận (FF MAX Android, cần bật "Hoạt ảnh" trong cài đặt game)
  function renderIngame() {
    const field = $("#ingameField"); if (!field) return;
    const ok = ingameAvailable();
    field.classList.toggle("hidden", !ok);
    renderCost();
    if (!ok) return;
    const it = fistPick();
    const extra = (cfg.site.ingameFistCost || 0) > (cfg.site.buildCost || 0) ? ` Giá ${cfg.site.ingameFistCost} xu/lần (file thường ${cfg.site.buildCost || 0} xu).` : "";
    $$("#ingameSeg button").forEach((b) => b.classList.toggle("active", (b.dataset.v === "on") === state.ingameFist));
    $("#ingameHint").textContent = state.ingameFist
      ? (it?.hasSound ? `Kèm bundle hoạt ảnh trong trận: đấm có tiếng + hiệu ứng. Trong game bật Cài đặt → Hiển thị → Hoạt ảnh (Full HD).${extra}`
        : `Nắm đấm này không có tiếng riêng — chỉ kèm hiệu ứng khi đấm trong trận (cần bật Hoạt ảnh trong game).${extra}`)
        // 02/12/2026: cùng một file với trang Hoạt ảnh / Mặc định -> báo trước, tạo xong có nút thêm hoạt ảnh vào đúng file này
        + " File hoạt ảnh này dùng chung với trang Hoạt ảnh và Mặc định: muốn thêm hồi máu, dáng chạy… thì tạo xong bấm “Thêm hoạt ảnh vào file này”."
      : `Chỉ xuất bundle nhân vật (tiếng đấm/hiệu ứng ở sảnh vẫn có). Giá ${cfg.site.buildCost ? cfg.site.buildCost + " xu" : "miễn phí"}.`;
  }
  function renderSkipVfx() {
    const field = $("#skipVfxField"); if (!field) return;
    const ok = vfxChar();
    field.classList.toggle("hidden", !ok);
    if (!ok) return;
    $$("#skipVfxSeg button").forEach((b) => b.classList.toggle("active", (b.dataset.v === "off") === state.skipVfx));
    const hint = $("#skipVfxHint");
    if (hint) hint.textContent = state.skipVfx
      ? "Không ghép hiệu ứng đi kèm áo, quần, tóc, mặt nạ. Trang phục vẫn đổi. Nắm đấm vẫn giữ hiệu ứng riêng."
      : "Hiệu ứng đi kèm trang phục sẽ được ghép. Nếu không tạo được, chọn Không rồi tạo lại.";
  }
  $$("#skipVfxSeg button").forEach((b) => b.onclick = () => {
    state.skipVfx = b.dataset.v === "off";
    localStorage.setItem("msff_skipvfx", state.skipVfx ? "1" : "0");
    renderPicks();
  });

  $$("#ingameSeg button").forEach((b) => b.onclick = () => {
    state.ingameFist = b.dataset.v === "on";
    localStorage.setItem("msff_ingame", state.ingameFist ? "on" : "off");
    renderItems(); renderPicks();   // nhãn "(có âm thanh ...)" đổi theo
  });

  // ---------- build
  $("#buildBtn").onclick = async () => {
    if (!requireLogin()) return;
    const u = MSFF.user;
    const need = currentCost();
    if (!u.isAdmin && u.coins < need) {
      const m = modal(`<div class="modal-head"><h3>Không đủ xu</h3><button class="modal-close" data-close>×</button></div>
        <p>Bạn có <b>${u.coins}</b> xu, cần <b>${need}</b> xu để tạo file${ingameOn() ? " có tiếng đấm trong trận" : ""}.</p>
        ${ingameOn() && u.coins >= (cfg.site.buildCost || 0) ? `<p class="muted small">Tắt “Tiếng đấm trong trận” ở cột bên phải thì chỉ tốn ${cfg.site.buildCost || 0} xu.</p>` : ""}
        <div class="row mt"><a class="btn btn-brand" href="/earn">Kiếm xu miễn phí</a><a class="btn" href="/topup">Nạp xu</a></div>`);
      return;
    }
    const btn = $("#buildBtn"); btn.disabled = true; btn.innerHTML = `<span class="spin"></span> Đang tạo…`;
    const m = modal(`<div class="modal-head"><h3>Đang tạo file</h3></div>
      <div class="build-wait">
        <div class="build-spin" role="status" aria-label="Đang xử lí file"></div>
        <p class="muted small" id="_st">Hệ thống đang xử lí yêu cầu của bạn. Máy chủ đang bận thì trang tự chờ.</p>
      </div>`);
    try {
      const voice = state.voice.mode === "custom" ? { mode: "custom", mp3: V.b64(state.voice.mp3) } : { mode: state.voice.mode };
      const r = await api("/api/build", { method: "POST", retryBusy: 3, onBusy: () => { const p = $("#_st", m.el); if (p) p.textContent = "Máy chủ đang ghép file khác. Trang vẫn chờ, không cần bấm lại."; }, body: { character: state.character, edition: state.edition, platform: state.platform, picks: state.picks, set: state.set, baseVfx: state.vfx, voice,
        skipVfx: vfxChar() && state.skipVfx, ingameFist: ingameAvailable() ? state.ingameFist : false,
        ...(Object.keys(state.designs).length ? { designs: Object.values(state.designs).map((d) => ({ item: d.item, file: d.file, id: d.id })) } : {}) } });
      m.close();
      await refreshMe();
      await showResult(r);
    } catch (e) {
      m.close();
      if (e.extra?.busy) toast("Máy chủ vẫn đang ghép file khác. Bấm Tạo file thêm lần nữa — không mất xu.", "", 7000);
      else toast(e.message, "danger", /nặng|vượt|Bỏ VFX/i.test(e.message || "") ? 8000 : 6000);
      if (e.extra?.log) console.warn(e.extra.log);
      refreshMe();
    } finally {
      btn.disabled = false; btn.innerHTML = `Tạo file <span class="badge" id="costBadge" style="background:rgba(255,255,255,.2);color:#fff">${costText()}</span>`;
      renderPicks();
    }
  };

  async function showResult(r) {
    if (embedded && window.SkinFFBridge && typeof window.SkinFFBridge.installTicket === "function") {
      const pending = {
        buildId: r.buildId,
        edition: state.edition,
        filename: r.filename,
        createdAt: Date.now(),
      };
      savePendingInstall(pending);
      const box = modal(`<div class="modal-head"><h3>File đã sẵn sàng</h3><button class="modal-close" data-close>×</button></div>
        <p>Đã tạo xong <b>${esc(r.filename)}</b>. Bạn có thể cấp quyền Shizuku rồi quay lại cài mà không cần tạo hoặc trừ xu lần nữa.</p>
        <div class="row mt" style="justify-content:flex-end"><button class="btn" id="installLater">Cài sau</button><button class="btn btn-brand" id="installNow">Cài ngay</button></div>`);
      $("#installLater", box.el).onclick = () => {
        box.close();
        toast("Đã giữ file trong mục “File đang chờ cài”", "", 4500);
      };
      $("#installNow", box.el).onclick = () => {
        box.close();
        requestPendingInstall(pending);
      };
      return;
    }
    MSFF.downloadGeneratedFile(r);
    const g = cfg.site.guideVideo;
    const links = g && typeof g === "object"
      ? { android: String(g.android || "").trim(), ios: String(g.ios || "").trim() }
      : { android: String(g || "").trim(), ios: String(g || "").trim() };
    const play = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5-11-6.5z"/></svg>`;
    const videoBtn = (key, label) => links[key]
      ? `<a class="btn guide-video" href="${esc(links[key])}" target="_blank" rel="noopener">${play}${label}</a>`
      : `<button type="button" class="btn guide-video" data-novid="${key}">${play}${label}</button>`;
    const box = modal(`<div class="modal-head"><h3>Xong! File của bạn đã sẵn sàng</h3><button class="modal-close" data-close>×</button></div>
      <div class="kv"><dt>Tên</dt><dd>${esc(r.filename)}</dd><dt>Dung lượng</dt><dd>${fmtBytes(r.size)}</dd><dt>Giọng nói</dt><dd>${r.voice === "custom" ? "âm thanh của bạn" : "giữ giọng gốc"}</dd><dt>Chi phí</dt><dd>Miễn phí</dd>${r.cached ? `<dt></dt><dd class="muted">dùng lại bản đã tạo trước đó</dd>` : ""}</div>
      ${(r.warnings || []).map((w) => `<div class="notice small mt">${esc(w)}</div>`).join("")}
      ${state.platform === "android" && ["Hair", "Top", "Bottom", "Shoe", "Accessory"].some((f) => (state.picks[f] || []).length) ? `<div class="notice small mt">Tủ đồ hiện icon món đã chọn nếu món đó có icon gốc trong game (áo, quần, giày; tóc và mặt nạ khi nhân vật có ô riêng). Không có icon gốc thì ô đó giữ hình cũ. File tạo trước bản này giữ icon cũ.</div>` : ""}
      ${r.ingameFist ? `<div class="notice small mt"><b>Nắm đấm có ${r.ingameFist.sound ? "âm thanh" : "hiệu ứng"} trong trận:</b> zip có 2 file, dán cả 2 đúng thư mục như trong zip. Vào game bật <b>Cài đặt → Hiển thị → Hoạt ảnh</b> (Full HD) thì đấm mới ${r.ingameFist.sound ? "có tiếng + hiệu ứng" : "có hiệu ứng"}.</div>
      <div class="notice small mt">File hoạt ảnh trong zip này là <b>cùng một file</b> với trang Hoạt ảnh và Mặc định. Dán thêm file của hai trang đó thì nắm đấm trong trận của nhân vật này mất. Muốn có thêm hồi máu, nhảy cửa sổ, dáng chạy: <a class="link" href="/anims?merge=${encodeURIComponent(r.buildId || "")}"><b>Thêm hoạt ảnh vào file này</b></a>.</div>` : ""}
      <a class="btn btn-brand btn-lg btn-block mt" href="${esc(r.url)}" download="${esc(r.filename)}">Tải ${esc(r.filename)}</a>
      <p class="tiny faint mt">Link tải có hạn 10 phút; tải lại miễn phí trong ${cfg.site.freeRedownloadHours} giờ tại <a href="/builds" class="link">File đã tạo</a>.</p>
      <p class="tiny faint mt">Video hướng dẫn cài</p>
      <div class="guide-row">${videoBtn("android", "Android")}${videoBtn("ios", "iOS")}</div>`);
    $$("[data-novid]", box.el).forEach((b) => b.onclick = () => toast(`Chưa gắn link video ${b.dataset.novid === "ios" ? "iOS" : "Android"}. Thêm trong Admin → Cấu hình.`, "", 4000));
  }

  function renderFooter() {
    const c = (cfg.site.contacts || []).filter((x) => x.value);
    $("#footer").innerHTML = c.length ? `<span class="row">${c.map((x) => `<a href="${esc(x.value)}" target="_blank" rel="noopener">${esc(x.label)}</a>`).join("")}</span>` : "";
    $("#footer").classList.toggle("hidden", !c.length);
  }

  onUser(() => renderPicks());
  loadCatalog().catch((e) => { $("#items").innerHTML = `<div class="empty">${esc(e.message)}</div>`; });
})();
