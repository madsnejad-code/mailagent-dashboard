/* Mailagent: dashboard + Outlook-sidepanel (samme kode). Se GUIDE.md.
 * Principper: Graph læser gratis og direkte; agenten bruges kun når brugeren beder om det.
 * Intet her kan slette eller sende. Se graph.js for hvidlisten. */
(function () {
  "use strict";
  const cfg = window.APP_CONFIG, $ = (id) => document.getElementById(id), L = window.Logic, G = window.GraphLib;
  const qs = new URLSearchParams(location.search);
  const DEMO = qs.get("demo") === "1";
  if (DEMO && qs.get("move") === "1") cfg.directMove = true;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const md = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/^- (.+)$/gm, "• $1").replace(/\n/g, "<br>");
  const ls = { get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set: (k, v) => localStorage.setItem(k, JSON.stringify(v)) };
  const toast = (t) => { const e = $("toast"); e.textContent = t; e.classList.remove("hidden"); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.add("hidden"), 3500); };
  const fmtT = (iso) => { const d = new Date(iso), n = new Date(), t = d.toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" }); return d.toDateString() === n.toDateString() ? "i dag " + t : d.toLocaleDateString("da-DK", { day: "numeric", month: "short" }) + " " + t; };

  const S = { ov: null, folders: null, piles: null, person: null, personAddr: null, style: null, since: null, report: undefined, approvals: [], tab: "chat", agentTone: "short", agentLang: "da", briefAgent: "", srResult: "", inOutlook: false, openMail: null, busy: false, mock: null };
  let graph, agent;
  const PN = () => cfg.agentName || "Saga";
  const RUNES = "ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ".split("");
  const LOGO = (s) => { const big = s >= 60, g = "lg" + s; return `<svg class="rl" viewBox="-100 -100 200 200" width="${s}" height="${s}" aria-hidden="true"><defs><linearGradient id="${g}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#22d3ee"/><stop offset="1" stop-color="#a78bfa"/></linearGradient></defs><g class="rl-ring" fill="none" stroke="url(#${g})" stroke-width="${big ? 2 : 5}"><circle r="88"/><circle r="76" stroke-dasharray="3 7"/></g>${big ? `<g class="rl-runes" fill="url(#${g})" font-size="13" text-anchor="middle" font-family="serif">${RUNES.map((c, k) => { const a = k / RUNES.length * Math.PI * 2; return `<text x="${(Math.cos(a) * 82).toFixed(1)}" y="${(Math.sin(a) * 82 + 4).toFixed(1)}" style="animation-delay:${(k * 0.08).toFixed(2)}s">${c}</text>`; }).join("")}</g>` : ""}<g class="rl-core" fill="none" stroke="url(#${g})" stroke-width="${big ? 6 : 12}" stroke-linecap="round" stroke-linejoin="round"><path d="M22 -34 L-14 -14 L14 10 L-22 34"/><path d="M22 -34 L22 -50 M-22 34 L-22 50" stroke-width="${big ? 4 : 9}"/></g></svg>`; };

  /* ---------- Hukommelse i browseren: regler, journal, noter ---------- */
  const userRules = () => ls.get("alma.rules", []);
  const ruleOff = () => ls.get("alma.ruleOff", {});
  const allRules = () => (cfg.rules || []).map((r) => Object.assign({}, r, { on: !ruleOff()[r.id], builtin: true })).concat(userRules().map((r) => ({ id: r.id, name: r.name || r.contains, folder: r.folder, contains: r.contains, on: r.on !== false })));
  const journal = () => ls.get("alma.journal", []);
  const notes = () => ls.get("alma.notes", {});

  /* ---------- Avatar og status ---------- */
  const LBL = { idle: "Klar", listening: "Lytter…", thinking: "Arbejder…", speaking: "Svarer…" };
  function setState(s, ms) {
    $("avw").className = "avwrap s-" + s; $("stt").textContent = LBL[s];
    if (ms) setTimeout(() => { if ($("avw").className === "avwrap s-" + s) setState("idle"); }, ms);
  }
  function applyPersona() {
    document.querySelectorAll(".pn").forEach((e) => (e.textContent = PN()));
    document.querySelectorAll(".avs").forEach((e) => (e.innerHTML = LOGO(30)));
    document.querySelectorAll(".avb").forEach((e) => (e.innerHTML = LOGO(+e.dataset.s || 44)));
    $("av3d").innerHTML = LOGO(96); document.title = PN() + " · Spa Kompagniet";
  }

  /* ---------- Faner ---------- */
  const renderers = { chat: () => {}, brief: renderBrief, co: () => renderCo(), fu: () => renderFu(), jr: () => renderJournal(), sr: renderSR, ap: renderAp, clean: renderClean, fold: renderFolders, rep: renderRep, learn: renderLearn };
  async function tab(t) {
    S.tab = t;
    document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.act === "tab:" + t));
    document.querySelectorAll(".pv").forEach((v) => v.classList.toggle("on", v.id === "v-" + t));
    $("in").classList.toggle("hidden", false);
    try { await renderers[t](); } catch (e) { showErr("Kunne ikke hente data: " + e.message); }
    applyPersona();
  }
  const showErr = (m) => { $("err").textContent = m; };

  /* ---------- Overblik (Graph, gratis) ---------- */
  async function loadOv() {
    showErr(""); $("refbtn").disabled = true;
    try {
      const prevIds = S.ov ? new Set((S.ov.inbox || []).map((m) => m.id)) : null;
      S.ov = await G.loadOverview(graph, cfg);
      if (prevIds) notifyNew((S.ov.inbox || []).filter((m) => !prevIds.has(m.id) && m.isRead === false));
      const o = S.ov, h = new Date().getHours();
      $("greet").textContent = (h < 10 ? "Godmorgen" : h < 18 ? "Goddag" : "Godaften") + ", " + o.navn + ". " + (o.haster.length ? o.haster.length + " ting kræver dig." : "Intet haster lige nu.");
      $("kpis").innerHTML = [["#22d3ee", o.ulaeste, "ulæste"], ["#a78bfa", o.i_dag, "i dag"], ["#f472b6", o.haster.length, "kræver dig"], ["#fbbf24", o.moeder.length, "møder"], ["#34d399", o.kladder, "kladder"], ["#94a3b8", agent.calls(), "agent-kald i dag"]]
        .map((k) => `<div class="k"><b style="color:${k[0]}">${k[1]}</b><small>${k[2]}</small></div>`).join("");
      badge();
      S.lastLoad = Date.now(); const hm = new Date().toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" });
      $("refbtn").textContent = "⟳ Opdater (" + hm + ")";
    } catch (e) { showErr("Kunne ikke hente overblik: " + e.message); }
    $("refbtn").disabled = false;
    $("foot").textContent = "Læser med dit eget login. Sletter aldrig · sender aldrig uden dit klik · " + (cfg.directMove ? "kan selv flytte mails" : "flytter kun via agenten") + (DEMO ? " · DEMO" : "");
  }
  function badge() {
    const n = S.approvals.filter((a) => !a.done).length + (S.ov ? S.ov.kladder : 0), b = $("apb");
    b.textContent = n; b.hidden = !n;
    const k = $("kpis").querySelector(".k:last-child b"); if (k) k.textContent = agent.calls();
  }

  /* ---------- Vejr (Open-Meteo, gratis og uden nøgle) ---------- */
  const WX = { lat: 56.27, lon: 9.78, navn: "Hinnerup/Østjylland", dage: ["i dag", "i morgen", "i overmorgen"] };
  async function loadWx() {
    if (DEMO) return (S.wx = { daily: { temperature_2m_max: [4, 3, 1], temperature_2m_min: [-1, -2, -4], precipitation_sum: [1, 6, 0], snowfall_sum: [0, 0, 3], wind_speed_10m_max: [7, 9, 12], wind_gusts_10m_max: [12, 16, 18] } });
    try {
      const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 5000);
      const r = await fetch("https://api.open-meteo.com/v1/forecast?latitude=" + WX.lat + "&longitude=" + WX.lon + "&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum,wind_speed_10m_max,wind_gusts_10m_max&wind_speed_unit=ms&timezone=Europe%2FCopenhagen&forecast_days=3", { signal: ctl.signal });
      clearTimeout(to); if (!r.ok) throw new Error(r.status); S.wx = await r.json();
    } catch (e) { S.wx = null; }
    return S.wx;
  }
  const NEWS_RE = /rente|inflation|forbrug|bolig|byg|moms|afgift|told|fragt|transport|brændstof|diesel|energi|el-?pris|strøm|valuta|dollar|euro|konkurs|detail|handel|virksomhed|erhverv|økonomi|løn|skat|arbejdsløs|lager|import|eksport|vejr|storm|sne|is\b/i;
  async function loadNews() {
    if (S.news !== undefined && Date.now() - (S.newsAt || 0) < 600000) return S.news;
    if (DEMO) { S.news = [{ kilde: "DR Penge", titel: "Nationalbanken holder renten uændret", link: "#" }, { kilde: "DR Indland", titel: "Byggeriet melder om faldende ordrer", link: "#" }]; S.newsAt = Date.now(); return S.news; }
    try {
      const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 6000);
      const r = await fetch("/api/news", { signal: ctl.signal }); clearTimeout(to);
      if (!r.ok) throw new Error(r.status);
      const j = await r.json(), all = j.items || [], rel = all.filter((x) => NEWS_RE.test(x.titel));
      S.news = (rel.length >= 3 ? rel : rel.concat(all.filter((x) => !rel.includes(x)))).slice(0, 5);
    } catch (e) { S.news = null; }
    S.newsAt = Date.now(); return S.news;
  }
  const newsHtml = (n) => n && n.length ? n.map((x) => "• <a href=\"" + esc(x.link) + "\" target=\"_blank\" rel=\"noopener\">" + esc(x.titel) + "</a> <span class=\"muted\">" + esc(x.kilde) + "</span>").join("<br>") : "";
  const DOT = { grøn: "🟢", gul: "🟡", rød: "🔴" };
  function wxSpeech() {
    if (!S.wx) return "";
    const w = L.weatherAdvice(S.wx.daily, 0);
    return "Vejret " + WX.dage[0] + ": " + Math.round(w.tmin) + " til " + Math.round(w.tmax) + " grader. Montage: " + w.montage.tekst + " Transport: " + w.transport.tekst;
  }
  function briefingHtml() {
    const o = S.ov, n = new Date(), h = n.getHours();
    const dato = n.toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "long" });
    let x = "<b>" + (h < 10 ? "Godmorgen" : h < 18 ? "Goddag" : "Godaften") + ", " + esc(o.navn) + ".</b> Her er dit overblik for " + esc(dato) + ".<ul class=\"bl\">";
    x += "<li>📬 " + o.ulaeste + " ulæste, " + o.i_dag + " nye i dag" + (o.haster.length ? ", og <b>" + o.haster.length + " kræver dig</b>" : ", intet haster") + ".</li>";
    if (o.haster.length) x += "<li>⚡ Øverst: " + o.haster.slice(0, 3).map((m) => "«" + esc(L.clip(m.emne, 50)) + "» fra " + esc(m.fra)).join("; ") + ".</li>";
    x += "<li>📅 " + (o.moeder.length ? o.moeder.length + " møde" + (o.moeder.length === 1 ? "" : "r") + " i dag, første kl. " + esc(o.moeder[0].start) + ": " + esc(o.moeder[0].emne) : "Ingen møder i dag") + ".</li>";
    if (o.kladder) x += "<li>✍️ " + o.kladder + (o.kladder === 1 ? " kladde venter" : " kladder venter") + " på dit ok.</li>";
    if (S.wx) {
      const w = L.weatherAdvice(S.wx.daily, 0), w2 = L.weatherAdvice(S.wx.daily, 1);
      x += "<li>🌤 Vejret (" + esc(WX.navn) + "): " + Math.round(w.tmin) + "° til " + Math.round(w.tmax) + "°, vind op til " + Math.round(w.wind) + " m/s.<br>" + DOT[w.montage.niveau] + " <b>Montage:</b> " + esc(w.montage.tekst) + "<br>" + DOT[w.transport.niveau] + " <b>Transport:</b> " + esc(w.transport.tekst) + "<br><span class=\"muted\">I morgen: " + DOT[w2.montage.niveau] + " montage, " + DOT[w2.transport.niveau] + " transport (" + Math.round(w2.tmin) + "° til " + Math.round(w2.tmax) + "°, stød " + Math.round(w2.gust) + " m/s).</span></li>";
    } else x += "<li>🌤 Vejret kunne ikke hentes lige nu.</li>";
    const nh = newsHtml(S.news); if (nh) x += "<li>📰 <b>Økonomi og erhverv</b><br>" + nh + "</li>";
    x += "</ul>";
    return x;
  }
  function briefingButtons(el) {
    const bt = (t, act, cls) => '<button type="button" class="btn ' + (cls || "ghost") + '" data-act="' + act + '">' + t + "</button>";
    const b = document.createElement("div"); b.className = "btns";
    b.innerHTML = bt("🔈 Læs op", "speak:brief", "") + bt("Hvad haster?", "gotab:briefing") + bt("Godkend kladder" + (S.ov.kladder ? " (" + S.ov.kladder + ")" : ""), "gotab:approve") + bt("Ryd op i mapper", "gotab:cleanup") + bt("Økonomi-nyheder", "news");
    const rd = el.querySelector(".rd"); if (rd) rd.remove();
    el.querySelector(".b").appendChild(b);
  }
  function notifyNew(list) {
    if (!list.length) return;
    const nm = (m) => L.fromOf(m).name || L.fromOf(m).address || "Ukendt", first = list[0], txt = list.length === 1 ? "Ny mail fra " + nm(first) + ": " + L.clip(first.subject, 60) : list.length + " nye mails, fx fra " + L.fromOf(first);
    toast(txt);
    const el = addMsg("bot", "📬 <b>" + esc(txt) + "</b><br>" + list.slice(0, 4).map((m) => "• " + esc(nm(m)) + ": " + esc(L.clip(m.subject, 60))).join("<br>"));
    const b = document.createElement("div"); b.className = "btns";
    b.innerHTML = '<button type="button" class="btn" data-act="gotab:cleanup">Foreslå mappe</button><button type="button" class="btn ghost" data-act="gotab:briefing">Se hvad haster</button>';
    el.querySelector(".b").appendChild(b);
    try { if (window.Notification && Notification.permission === "granted" && document.hidden) new Notification(PN() + ": " + txt); } catch (e) { /* */ }
  }

  /* ---------- Chat ---------- */
  const log = () => $("chat");
  function addMsg(cls, html) {
    const d = document.createElement("div"); d.className = "msg " + (cls === "me" ? "me" : "");
    d.innerHTML = (cls === "me" ? "" : '<div class="avs"></div>') + `<div class="b ${cls === "me" ? "u" : cls === "bot" ? "a" : cls}">${html}</div>`;
    if (cls === "bot") { const rb = document.createElement("button"); rb.type = "button"; rb.className = "mini rd"; rb.textContent = "🔈 Læs op"; rb.dataset.act = "readmsg"; rb.hidden = !TTS; d.querySelector(".b").appendChild(rb); }
    log().appendChild(d); d.querySelector(".avs") && (d.querySelector(".avs").innerHTML = LOGO(30)); $("pb").scrollTop = $("pb").scrollHeight; return d;
  }
  function renderActivities(acts) {
    for (const a of acts) {
      const v = Cards.activityToView(a);
      if (!v.text && !v.lines.length && !v.buttons.length && !v.unsupported) continue;
      const el = addMsg("bot", md(v.text)); if (autoRead() && v.text) speak(v.text);
      const bub = el.querySelector(".b");
      if (v.lines.length) { const c = document.createElement("div"); c.className = "lines"; c.textContent = v.lines.join("\n"); bub.appendChild(c); }
      if (v.unsupported) { const n = document.createElement("div"); n.className = "note"; n.textContent = "Agenten viste et kort, som ikke kan vises helt her. Åbn agenten i Teams eller Copilot for at gennemføre den handling."; bub.appendChild(n); }
      if (v.buttons.length) {
        const b = document.createElement("div"); b.className = "btns";
        const entry = Cards.needsDecision(v) ? { id: "a" + Date.now() + Math.random().toString(36).slice(2, 6), title: v.lines[0] || v.text || "Handling kræver dit ok", lines: v.lines.slice(1), buttons: v.buttons, done: null, btns: b } : null;
        for (const btn of v.buttons) { const x = document.createElement("button"); x.className = "btn" + (/godkend|ja|ok/i.test(btn.title) ? " ok" : " ghost"); x.textContent = btn.title; x.dataset.act = "card"; x._btn = btn; x._entry = entry; b.appendChild(x); }
        bub.appendChild(b); if (entry) { S.approvals.push(entry); badge(); }
      }
    }
  }
  async function turn(fn, label) {
    if (S.busy) return toast("Vent et øjeblik, jeg arbejder stadig."); S.busy = true; $("go").disabled = true; setState("thinking");
    const w = addMsg("tool", "⚙ " + esc(label || "Agenten arbejder…"));
    try { renderActivities(await fn()); setState("speaking", 1800); } catch (e) { addMsg("err", esc("Agenten svarede ikke: " + e.message)); setState("idle"); }
    w.remove(); S.busy = false; $("go").disabled = false; badge();
  }
  async function ask(text, opts) {
    text = String(text || "").trim(); if (!text) return;
    opts = opts || {}; if (S.tab !== "chat" && !opts.stay) await tab("chat");
    addMsg("me", esc(opts.shown || text));
    let full = text;
    if (S.openMail) full += "\n\n[Brugeren har denne mail åben i Outlook: " + S.openMail + "]";
    await turn(() => agent.ask(full));
    if (opts.after) opts.after();
  }
  async function cardAct(btn, entry) {
    if (entry) { if (entry.done) return; entry.done = btn.title; entry.btns && entry.btns.querySelectorAll("button").forEach((b) => (b.disabled = true)); }
    addMsg("me", esc(btn.title));
    await turn(() => (btn.kind === "submit" ? agent.submit(btn.value) : agent.ask(String(btn.value))), "Sender dit svar til agenten…");
    if (S.tab === "ap") renderAp();
  }
  function chips() {
    const c = [["Hvad haster?", "Hvad haster i min indbakke lige nu? Hold det kort."], ["Foreslå oprydning", "Se mine mapper og de 40 nyeste mails i indbakken, og foreslå hvilke der kan flyttes til eksisterende mapper. Vis en liste først. Lad mails der kræver handling ligge."]];
    if (S.openMail) c.unshift(["Opsummér åben mail", "Opsummér den åbne mail kort og sig hvad jeg bør gøre."], ["Svarkladde til åben mail", "Skriv en svarkladde til den åbne mail. Marker [udfyld: …] hvor du mangler fakta. Send den ikke."]);
    $("sug").innerHTML = ""; c.forEach(([l, q]) => { const b = document.createElement("button"); b.textContent = l; b.dataset.act = "ask"; b._q = q; $("sug").appendChild(b); });
  }

  /* ---------- Briefing (gratis; agent kun hvis du beder om det) ---------- */
  function renderBrief() {
    const o = S.ov; if (!o) { $("v-brief").innerHTML = '<div class="card">Henter…</div>'; return; }
    $("v-brief").innerHTML = `<div class="card"><div style="display:flex;gap:10px;align-items:center"><div class="avb" data-s="44" style="width:44px;height:44px;border-radius:50%;overflow:hidden;flex:none"></div><div><h3 style="margin:0">Briefing · ${new Date().toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "long" })}</h3><small class="muted">Fra <span class="pn"></span> · bygget af din postkasse direkte</small></div></div>
      <div class="brief" style="margin-top:10px">${esc(L.briefText(o, o.navn))}</div>
      ${S.briefAgent ? `<div class="draft" style="font-size:13px">${md(S.briefAgent)}</div>` : ""}
      <div class="btns"><button class="btn" data-act="speak:brief">Læs op<span class="wave" id="w1"><i></i><i></i><i></i><i></i><i></i></span></button><button class="btn ghost" data-act="agentbrief">Lav dybere briefing med agenten</button></div></div>
      <div class="card"><h3>Kræver dig · åbn situationsrum</h3>${o.haster.map((x) => `<div class="row k" data-act="srmail:${esc(x.adresse)}"><span><i class="dot ${x.hvorfor.includes("VIP") || x.hvorfor.includes("vigtig") ? "r" : "y"}"></i>${esc(x.fra)}: ${esc(x.emne)}</span><em>${esc(x.hvorfor.join(" · "))} ›</em></div>`).join("") || '<div class="muted">Intet haster 🎉</div>'}</div>
      <div class="cols"><div class="card"><h3>Dagens møder</h3>${o.moeder.map((x) => `<div class="row"><span>${esc(x.start)} ${esc(x.emne)}</span><em>${esc(x.sted || "")}</em></div>`).join("") || '<div class="muted">Ingen møder i dag</div>'}</div>
      <div class="card"><h3>Postkassen lige nu</h3><div class="row"><span>Ulæste</span><em>${o.ulaeste}</em></div><div class="row"><span>I indbakken i alt</span><em>${o.i_alt}</em></div><div class="row"><span>Kladder der venter</span><em>${o.kladder}</em></div></div></div>`;
  }
  async function agentBrief() {
    await ask("Lav min morgenbriefing: hvad haster i indbakken, hvad står i kalenderen i dag, og hvad bør jeg svare på først? Hold det kort.", {});
  }

  /* ---------- Situationsrum ---------- */
  async function openPerson(addr) {
    S.personAddr = addr; await tab("sr");
  }
  async function renderSR() {
    const v = $("v-sr"), o = S.ov; if (!o) return;
    const quick = []; const seen = new Set();
    for (const x of o.haster) if (x.adresse && !seen.has(x.adresse)) { seen.add(x.adresse); quick.push([x.fra, x.adresse]); }
    if (S.openMailAddr && !seen.has(S.openMailAddr)) quick.unshift(["Åben mail", S.openMailAddr]);
    if (!S.personAddr && quick[0]) S.personAddr = quick[0][1];
    let head = `<div class="seg" style="margin-bottom:10px">${quick.map((q) => `<button class="${q[1] === S.personAddr ? "on" : ""}" data-act="srmail:${esc(q[1])}">${esc(q[0])}</button>`).join("")}</div>
      <form class="rowf" data-act="srsearch" style="margin-bottom:10px"><input class="field" id="srq" aria-label="Find person" placeholder="Skriv e-mailadresse eller navn (fra din indbakke)"><button class="btn">Find</button></form>`;
    if (!S.personAddr) { v.innerHTML = head + '<div class="card muted">Vælg en person ovenfor, eller søg.</div>'; return; }
    v.innerHTML = head + '<div class="card muted">Henter historik…</div>';
    if (!S.person || S.person.adresse !== S.personAddr) S.person = await G.loadPerson(graph, S.personAddr);
    const p = S.person, nts = notes()[p.adresse] || [];
    v.innerHTML = head + `<div class="card"><div style="font-family:var(--disp);font-size:20px;font-weight:300">${esc(p.navn)}</div><div class="muted">${esc(p.adresse)}</div>
      <div style="margin-top:6px"><span class="pill p-cy">${p.antalFra} ${p.antalFra === 1 ? "mail" : "mails"} fra</span> <span class="pill p-warn">${p.ulaeste} ulæste</span> ${p.seneste ? `<span class="pill p-vi">senest ${esc(fmtT(p.seneste))}</span>` : ""}</div></div>
      <div class="cols"><div class="card"><h3>Historik</h3><div class="tl">${p.tidslinje.map((x) => `<div><small>${esc(fmtT(x.t))} · ${x.dir === "til" ? "du skrev" : "de skrev"}</small>${esc(x.emne)}</div>`).join("") || '<span class="muted">Ingen mails fundet</span>'}</div></div>
      <div class="card"><h3>Åbne punkter (dine egne noter)</h3>${nts.map((n, i) => `<label class="chk"><input type="checkbox" data-act="note:${i}" ${n.done ? "checked" : ""}><span>${esc(n.t)}</span></label>`).join("")}
      <form class="rowf" data-act="addnote" style="margin-top:8px"><input class="field" id="nt" aria-label="Nyt punkt" placeholder="Nyt punkt…"><button class="btn">Tilføj</button></form>
      <div class="btns"><button class="btn ghost" data-act="srfind">Lad agenten finde åbne punkter</button></div></div></div>
      <div class="card"><h3>Svarkladde i din tone</h3><div class="rowf" style="align-items:center"><span class="muted">Tone</span><div class="seg">${[["short", "Som dig"], ["formal", "Formel"], ["warm", "Varm"]].map((x) => `<button class="${S.agentTone === x[0] ? "on" : ""}" data-act="tone:${x[0]}">${x[1]}</button>`).join("")}</div><span class="muted">Sprog</span><div class="seg">${[["da", "Dansk"], ["en", "English"], ["de", "Deutsch"]].map((x) => `<button class="${S.agentLang === x[0] ? "on" : ""}" data-act="lang:${x[0]}">${x[1]}</button>`).join("")}</div></div>
      <div class="btns"><button class="btn ok" data-act="srdraft">Bed agenten skrive kladden</button></div>
      <div class="muted" style="margin-top:6px">Kladden lægges i Outlooks Kladder og vises under Godkend. Intet sendes, før du godkender.</div>
      ${S.srResult ? `<div class="draft">${md(S.srResult)}</div>` : ""}</div>`;
  }
  const TONE = { short: "kort, direkte og i min egen tone (som mine sendte mails)", formal: "formel og høflig", warm: "varm og imødekommende" };
  const LANG = { da: "dansk", en: "engelsk", de: "tysk" };
  const agentTo = (text, opts) => ask(text, Object.assign({ stay: true }, opts || {}));
  async function srDraft() {
    const p = S.person; if (!p) return;
    await ask("Skriv en svarkladde til den seneste mail fra " + L.clip(p.navn, 60) + " (" + p.adresse + "). Tone: " + TONE[S.agentTone] + ". Sprog: " + LANG[S.agentLang] + ". Marker [udfyld: …] hvor du mangler fakta. Gem kun som kladde. Send den IKKE.", { shown: "Skriv svarkladde til " + p.navn });
  }
  async function srFind() {
    const p = S.person; if (!p) return;
    await ask("Find åbne punkter i mine mails med " + L.clip(p.navn, 60) + " (" + p.adresse + "): hvad venter på mig, og hvad venter jeg på? Kort punktliste.", { shown: "Find åbne punkter med " + p.navn });
  }

  /* ---------- Godkend ---------- */
  function renderAp() {
    const o = S.ov || { kladdeliste: [] }, open = S.approvals.filter((a) => !a.done);
    $("v-ap").innerHTML = `<div class="safe"><b>Du bestemmer.</b> <span>Intet bliver sendt, flyttet eller oprettet, før du klikker. Der findes ingen slet-knap.</span></div>
      <div class="card"><h3>Venter på dit ok (fra agenten)</h3>${open.map((a) => `<div class="row" style="align-items:flex-start;flex-direction:column"><b>${esc(a.title)}</b>${a.lines.length ? `<div class="muted" style="white-space:pre-wrap">${esc(a.lines.join("\n"))}</div>` : ""}<div class="btns">${a.buttons.map((b, i) => `<button class="btn ${/godkend|ja|ok/i.test(b.title) ? "ok" : "ghost"}" data-act="apcard:${a.id}:${i}">${esc(b.title)}</button>`).join("")}</div></div>`).join("") || '<div class="muted">Ingen ventende kort. Når agenten beder om lov til at flytte eller sende, dukker de op her og i chatten.</div>'}</div>
      <div class="card"><h3>Kladder i Outlook (${o.kladdeliste.length})</h3>${o.kladdeliste.map((d) => `<div class="row" style="align-items:flex-start;flex-direction:column"><div style="display:flex;justify-content:space-between;width:100%;gap:8px"><b>${esc(d.emne)}</b><em class="muted">${esc(fmtT(d.ændret))}</em></div><div class="muted">Til: ${esc(d.til || "(ingen modtager)")}</div><div class="draft" style="font-size:12px;max-height:90px;overflow:auto;margin:4px 0">${esc(d.udkast || "")}</div><div class="btns"><a class="btn ghost" href="${esc(d.link)}" target="_blank" rel="noopener">Åbn i Outlook og redigér</a><button class="btn ok" data-act="apsend:${esc(d.id)}">Send via agenten (du får et godkendelseskort)</button></div></div>`).join("") || '<div class="muted">Ingen kladder.</div>'}
      <div class="muted" style="margin-top:6px">Dashboardet kan ikke sende selv. «Send via agenten» beder agentens send-flow om lov, og først når du trykker godkend på kortet, sendes mailen.</div></div>`;
  }

  /* ---------- Oprydning ---------- */
  async function ensureFolders() { if (!S.folders) S.folders = await G.loadFolders(graph); return S.folders; }
  async function renderClean() {
    const v = $("v-clean"); v.innerHTML = '<div class="card muted">Finder forslag i dine 100 nyeste mails…</div>';
    await ensureFolders(); if (!S.ov) return;
    if (!S.piles) {
      const rp = L.proposePiles(S.ov.inbox, S.folders, allRules(), S.ov.cfgUsed || cfg), used = new Set();
      rp.forEach((p) => p.items.forEach((x) => used.add(x.id)));
      let hp = [];
      try { if (!S.habits) S.habits = await G.loadHabits(graph, S.folders); hp = L.habitPiles(S.ov.inbox, S.habits, S.folders, Object.assign({}, S.ov.cfgUsed || cfg, { ownDomains: cfg.ownDomains || [] }), { used }); } catch (e) { hp = []; }
      S.piles = rp.concat(hp).map((p) => Object.assign(p, { st: 0, skip: new Set() }));
    }
    const piles = S.piles, done = piles.filter((p) => p.st === 1).length, tot = piles.reduce((s, p) => s + (p.st === 1 ? p.moved || 0 : 0), 0);
    const mode = cfg.directMove ? "Jeg flytter selv, når du godkender." : "Når du godkender, beder jeg agenten flytte dem. Du får et godkendelseskort.";
    v.innerHTML = `<div class="card"><h3>Oprydningsforslag</h3><div class="brief" style="font-size:13px">${piles.reduce((s, p) => s + p.items.length, 0)} mails i ${piles.length} bunker. <b>Jeg flytter kun og sletter aldrig.</b> Mails fra VIP, med nøgleord, markeret eller vigtige ligger altid i fred. ${mode}</div><div class="bar" style="height:9px"><i style="width:${piles.length ? (done / piles.length) * 100 : 0}%"></i></div><div class="muted" style="margin-top:4px">${done} af ${piles.length} bunker udført · ${tot} mails flyttet</div></div>` +
      (piles.map((p, i) => { const n = p.items.filter((x) => !p.skip.has(x.id)).length; return `<div class="card" style="${p.st ? "opacity:.75" : ""}"><div style="display:flex;justify-content:space-between;gap:8px"><div><b>${esc(p.name)}</b><div class="muted">${n} ${n === 1 ? "mail" : "mails"}${p.total > p.items.length ? " (viser de første " + p.items.length + ")" : ""}</div></div><div class="cnt">${n}</div></div>
        <details><summary class="muted" style="cursor:pointer">Gennemse mails</summary><div class="mails">${p.items.map((x) => `<label><input type="checkbox" data-act="pileitem:${i}:${esc(x.id)}" ${p.skip.has(x.id) ? "" : "checked"}><span>${esc(x.fra)}: ${esc(x.emne)}</span></label>`).join("")}</div></details>
        <div class="rowf" style="align-items:center"><span>Flyttes til <b>«${esc(p.folderName)}»</b></span>${p.isNew ? '<span class="pill p-vi">NY MAPPE</span>' : ""}
        ${p.st === 1 ? `<span class="pill p-ok">${p.agent ? "SENDT TIL AGENTEN" : "UDFØRT"}</span>${p.entry ? `<button class="btn ghost" data-act="pileundo:${i}">Fortryd</button>` : ""}` : `<button class="btn ok" data-act="pileok:${i}" ${n ? "" : "disabled"}>${p.isNew ? "Opret mappe og flyt" : "Godkend bunke"}</button>`}</div></div>`; }).join("") || '<div class="card muted">Ingen forslag lige nu. Din indbakke er ryddelig, eller reglerne under «Lærer» matcher ikke noget.</div>') +
      (cfg.directMove ? "" : '');
    const mails = (S.ov.inbox || []).slice(0, 25);
    v.insertAdjacentHTML("beforeend", `<div class="card"><h3>Flyt selv</h3><div class="muted">Vælg mails, og skriv en eksisterende mappe eller et nyt navn. Findes mappen ikke, opretter jeg den. Jeg sletter aldrig.</div>
      <form data-act="manmove"><div class="mails">${mails.map((m) => `<label><input type="checkbox" name="mm" value="${esc(m.id)}"><span>${esc(L.fromOf(m).name || L.fromOf(m).address || "Ukendt")}: ${esc(L.clip(m.subject, 70))}</span></label>`).join("") || '<span class="muted">Ingen mails i indbakken.</span>'}</div>
      <div class="rowf" style="margin-top:8px"><input class="field" id="mmf" list="mmfl" aria-label="Mappenavn" placeholder="Mappenavn (vælg eller skriv nyt)" autocomplete="off"><datalist id="mmfl">${(S.folders || []).map((f) => `<option value="${esc(f.path || f.displayName)}">`).join("")}</datalist><button class="btn ok">Flyt valgte</button></div></form></div>`);
    v.insertAdjacentHTML("afterbegin", triCardHtml() + resetCardHtml());
  }
  async function doMove(ids, name) { // fælles kerne: find eller opret mappe, flyt, skriv journal. Aldrig til Slettet post.
    if (!ids.length) { toast("Vælg mindst én mail."); return false; }
    if (!name) { toast("Skriv eller vælg en mappe."); return false; }
    if (L.isDeletedName(name)) { toast("Jeg flytter aldrig til Slettet post."); return false; }
    if (!cfg.directMove) { toast("Direkte flytning er ikke slået til."); return false; }
    setState("thinking");
    try {
      await ensureFolders();
      const lc = name.toLowerCase(); let f = S.folders.find((x) => (x.path || "").toLowerCase() === lc) || S.folders.find((x) => (x.displayName || "").toLowerCase() === lc), dest = f && f.id, isNew = !dest;
      if (!dest) { const c = await G.createFolder(graph, name); dest = c.id; S.folders = null; await ensureFolders(); }
      let n = 0; const jes = [];
      try {
        for (const id of ids) { const m0 = findMsg(id), r = await G.moveMessage(graph, id, dest); n++; jes.push({ action: "flyttet", source: "flyt selv", company: m0 ? Sg.companyOf(m0, companies(), "from") : null, fra: m0 ? L.fromOf(m0).name || L.fromOf(m0).address : "", emne: m0 ? m0.subject : "", detail: "til «" + name + "»", undo: m0 && m0.parentFolderId ? { kind: "move", id: r.id, to: m0.parentFolderId } : null }); }
      } finally { J.addMany(jes); }
      ls.set("alma.journal", journal().concat([{ ts: Date.now(), pile: "Flyttet manuelt", folder: name, n }]).slice(-200));
      toast(n + " mail" + (n === 1 ? "" : "s") + " flyttet til «" + name + "»" + (isNew ? " (ny mappe oprettet)." : "."));
      S.piles = null; S.folders = null; S.ov = null; await ensureFolders(); await loadOv(); setState("idle"); return true; // S.ov nulstilles, så flyttede mails ikke tæller som nye
    } catch (e) { showErr("Flytning stoppede: " + e.message); setState("idle"); return false; }
  }
  async function manMove(form) {
    const ids = [...form.querySelectorAll('input[name="mm"]:checked')].map((x) => x.value);
    if (await doMove(ids, $("mmf").value.trim())) await renderClean();
  }
  /* ---------- Mapper: se alle mapper i din egen postkasse, åbn dem og flyt mails (også tilbage til indbakken) ---------- */
  async function renderFolders() {
    const v = $("v-fold"); v.innerHTML = '<div class="card muted">Henter dine mapper…</div>';
    await ensureFolders();
    const fl = S.folders.slice().sort((a, b) => a.path.localeCompare(b.path, "da"));
    let open = "";
    if (S.openFold) {
      const f = S.folders.find((x) => x.id === S.openFold);
      if (f) {
        let list = []; try { list = (await graph.get("/me/mailFolders/" + encodeURIComponent(f.id) + "/messages?$top=50&$select=id,subject,from,receivedDateTime,isRead&$orderby=receivedDateTime desc")).value || []; } catch (e) { open = '<div class="card err">Kunne ikke læse mappen: ' + esc(e.message) + "</div>"; }
        S.foldMsgs = list.map((m) => Object.assign({ parentFolderId: f.id }, m));
        if (!open) open = `<div class="card"><h3>${esc(f.path)} · ${f.total} mails</h3><div class="muted">De ${list.length} nyeste. Vælg mails og flyt dem, fx tilbage til Indbakke. Jeg sletter aldrig.</div>
          <form data-act="foldmove"><div class="mails">${list.map((m) => `<label><input type="checkbox" name="mm" value="${esc(m.id)}"><span>${esc(L.fromOf(m).name || L.fromOf(m).address || "Ukendt")}: ${esc(L.clip(m.subject, 70))} <em class="muted">${esc(fmtT(m.receivedDateTime))}</em></span></label>`).join("") || '<span class="muted">Mappen er tom.</span>'}</div>
          <div class="rowf" style="margin-top:8px"><input class="field" id="fmf" list="fmfl" aria-label="Flyt til mappe" placeholder="Flyt til… (fx Indbakke)" autocomplete="off" value="Indbakke"><datalist id="fmfl">${S.folders.map((x) => `<option value="${esc(x.path)}">`).join("")}</datalist><button class="btn ok">Flyt valgte</button></div></form></div>`;
      }
    }
    v.innerHTML = open + `<div class="card"><h3>Dine mapper (din egen postkasse)</h3><div class="muted">Tryk på en mappe for at se mails i den.</div><div class="btns" style="margin-top:8px">${fl.map((f) => `<button class="mini${f.id === S.openFold ? " on" : ""}" data-act="fold:${esc(f.id)}">${esc(f.path)} · ${f.total}${f.unread ? " (" + f.unread + " ulæste)" : ""}</button>`).join("")}</div></div>`;
  }
  async function foldMove(form) {
    const ids = [...form.querySelectorAll('input[name="mm"]:checked')].map((x) => x.value);
    if (await doMove(ids, $("fmf").value.trim())) await renderFolders();
  }
  async function pileOk(i) {
    const p = S.piles[i], items = p.items.filter((x) => !p.skip.has(x.id)); if (!items.length || p.st) return;
    if (cfg.directMove) {
      setState("thinking");
      try {
        let dest = p.folderId;
        if (!dest) { const f = await G.createFolder(graph, p.folderName); dest = f.id; S.folders = null; await ensureFolders(); }
        const moved = [];
        const jes = [];
        try { for (const it of items) { const r = await G.moveMessage(graph, it.id, dest); moved.push({ newId: r.id, from: it.fromFolder }); const m0 = findMsg(it.id); jes.push({ action: "flyttet", source: "oprydning", company: m0 ? Sg.companyOf(m0, companies(), "from") : null, fra: it.fra, emne: it.emne, detail: "til «" + p.folderName + "» (" + p.name + ")", undo: it.fromFolder ? { kind: "move", id: r.id, to: it.fromFolder } : null }); } } finally { J.addMany(jes); }
        const entry = { ts: Date.now(), pile: p.name, folder: p.folderName, moved };
        ls.set("alma.journal", journal().concat([{ ts: entry.ts, pile: p.name, folder: p.folderName, n: moved.length }]).slice(-200));
        p.st = 1; p.moved = moved.length; p.entry = entry; p.folderId = dest; p.isNew = false;
        toast(moved.length + " mails flyttet til «" + p.folderName + "». Du kan fortryde.");
      } catch (e) { showErr("Flytning stoppede: " + e.message); }
      setState("idle"); await renderClean(); loadOv(); return;
    }
    p.st = 1; p.agent = true; p.moved = 0;
    const ids = items.slice(0, 30).map((x) => x.id);
    const prompt = "Flyt disse " + ids.length + " mails til mappen «" + p.folderName + "»" + (p.isNew ? " (mappen findes ikke endnu, opret den først)" : "") + ". Brug præcis disse mail-id'er, og rør ingen andre. Vis mig en godkendelse først. Slet aldrig noget.\nMail-id'er:\n" + ids.join("\n");
    await ask(prompt, { shown: "Flyt " + ids.length + " mails til «" + p.folderName + "» (" + p.name + ")" });
  }
  async function pileUndo(i) {
    const p = S.piles[i]; if (!p.entry) return;
    setState("thinking");
    try {
      const inbox = await graph.get("/me/mailFolders/inbox?$select=id");
      for (const m of p.entry.moved) await G.moveMessage(graph, m.newId, m.from || inbox.id);
      { const ids = new Set(p.entry.moved.map((m) => m.newId)); for (const e of J.all()) if (e.undo && ids.has(e.undo.id) && !e.undone) J.patch(e.id, { undone: true }); J.add({ action: "fortryd", source: "oprydning", detail: "Fortrød bunken «" + p.name + "» (" + p.entry.moved.length + " mails)" }); }
      p.st = 0; p.entry = null; S.piles = null; toast("Fortrudt. Mails er lagt tilbage."); await loadOv();
    } catch (e) { showErr("Kunne ikke fortryde: " + e.message); }
    setState("idle"); await renderClean();
  }

  /* ---------- Rapport ---------- */
  const donut = (segs, tot) => { const C = 2 * Math.PI * 40; let off = 0; const arcs = segs.map((s) => { const l = (s[1] / (tot || 1)) * C, e = `<circle cx="60" cy="60" r="40" fill="none" stroke="${s[2]}" stroke-width="16" stroke-dasharray="${l} ${C - l}" stroke-dashoffset="${-off}" transform="rotate(-90 60 60)"/>`; off += l; return e; }).join("");
    return `<div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap"><svg viewBox="0 0 120 120" width="130" height="130" role="img" aria-label="Fordeling af ${tot} mails"><circle cx="60" cy="60" r="40" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="16"/>${arcs}<text x="60" y="58" text-anchor="middle" fill="#eaf1ff" font-size="22" font-weight="200">${tot}</text><text x="60" y="73" text-anchor="middle" fill="#a3b6d8" font-size="8">mails</text></svg><div style="flex:1;min-width:150px">${segs.map((s) => `<div class="hb"><span style="display:flex;align-items:center;width:150px"><i class="dot" style="background:${s[2]};margin-right:6px"></i>${esc(s[0])}</span><em style="width:auto">${s[1]}</em></div>`).join("")}</div></div>`; };
  const hoursSvg = (v) => { const mx = Math.max(...v, 1), pk = v.indexOf(Math.max(...v)); const bars = v.map((x, i) => { const h = (x / mx) * 80, xx = 8 + i * 14.2, y = 100 - h; return `<rect x="${xx}" y="${y}" width="11" height="${h}" rx="3" fill="${i === pk && x ? "#f472b6" : "#22d3ee"}" opacity="${i === pk && x ? 1 : .75}"/>${i % 3 === 0 ? `<text x="${xx + 5}" y="114" text-anchor="middle" fill="#a3b6d8" font-size="8">${String(i).padStart(2, "0")}</text>` : ""}`; }).join(""); return `<svg viewBox="0 0 350 122" width="100%" role="img" aria-label="Mails pr. time. Travlest kl. ${pk}"><line x1="6" y1="100" x2="346" y2="100" stroke="rgba(255,255,255,.2)"/>${bars}</svg>`; };
  async function loadRep() {
    const d0 = new Date(); d0.setHours(0, 0, 0, 0); const y0 = new Date(d0 - 864e5);
    await ensureFolders();
    const [since, rep] = await Promise.all([S.since ? S.since : G.loadSince(graph, y0), S.report !== undefined ? S.report : G.findReport(graph, cfg.reportSubject)]);
    S.since = since; S.report = rep; S.reportParsed = rep ? L.parseReport(rep.body && rep.body.content) : null;
  }
  async function renderRep() {
    const v = $("v-rep"); v.innerHTML = '<div class="card muted">Henter tal fra din postkasse…</div>';
    await loadRep();
    const d0 = new Date(); d0.setHours(0, 0, 0, 0); const y0 = new Date(d0 - 864e5);
    const own = new Set(S.folders.filter((f) => /^(kladder|drafts|sendt post|sent items|sendte elementer|udbakke|outbox)$/i.test(f.displayName)).map((f) => f.id)); // egne mails er ikke 'modtaget'
    const yest = S.since.filter((m) => !own.has(m.parentFolderId) && new Date(m.receivedDateTime) >= y0 && new Date(m.receivedDateTime) < d0);
    const names = {}; S.folders.forEach((f) => (names[f.id] = f.path));
    const inboxId = (S.folders.find((f) => f.displayName === "Indbakke" || f.displayName === "Inbox") || {}).id;
    const where = L.byFolder(yest, names), inInbox = yest.filter((m) => m.parentFolderId === inboxId).length, unread = yest.filter((m) => !m.isRead && m.parentFolderId === inboxId).length;
    const rp = S.reportParsed, jr = journal(), jt = jr.filter((j) => j.ts > Date.now() - 864e5 * 7).reduce((s, j) => s + (j.n || 0), 0);
    const sum = rp && rp.resume ? rp.resume : "I går modtog du " + yest.length + " mails. " + (yest.length - inInbox) + " ligger nu i andre mapper, " + inInbox + " ligger stadig i indbakken, heraf " + unread + " ulæste. Jeg har aldrig slettet noget.";
    S.repText = sum;
    v.innerHTML = `<div class="card"><div style="display:flex;gap:10px;align-items:center"><div class="avb" data-s="44" style="width:44px;height:44px;border-radius:50%;overflow:hidden;flex:none"></div><div style="flex:1"><h3 style="margin:0"><span class="pn"></span>s dagsrapport</h3><small class="muted">${rp ? "Fra agentens rapport-mail " + esc(fmtT(S.report.receivedDateTime)) : "Beregnet direkte fra din postkasse (agentens rapport er ikke fundet endnu)"}</small></div></div>
      <div class="brief" style="font-size:13px;margin-top:8px">${esc(sum)}</div>
      <div class="btns"><button class="btn" data-act="savereport">Gem dagsrapport som kladde</button><button class="btn" data-act="speak:rep">Læs op<span class="wave" id="w2"><i></i><i></i><i></i><i></i><i></i></span></button></div></div>
      <div class="kp"><div class="card"><b style="color:#22d3ee">${rp ? rp.gennemgaaet : yest.length}</b><small>${rp ? "gennemgået" : "modtaget i går"}</small></div><div class="card"><b style="color:#a78bfa">${rp ? Object.values(rp.flyttet).reduce((a, b) => a + b, 0) : yest.length - inInbox}</b><small>flyttet på plads</small></div><div class="card"><b style="color:#f472b6">${rp ? rp.kladder : S.ov.kladder}</b><small>kladder</small></div><div class="card"><b style="color:#34d399">${rp ? rp.sendt : "–"}</b><small>sendt efter dit ok</small></div><div class="card"><b style="color:#fbbf24">0</b><small>slettet</small></div></div>
      <div class="cols"><div class="card"><h3>Hvor ligger gårsdagens mails nu</h3>${donut([["Stadig i indbakken", inInbox, "#94a3b8"], ["Flyttet til mapper", yest.length - inInbox, "#22d3ee"]], yest.length)}</div>
      <div class="card"><h3>Hvilke mapper</h3>${where.slice(0, 8).map((m) => `<div class="hb"><span>${esc(m[0])}</span><div class="bar"><i style="width:${(m[1] / (where[0][1] || 1)) * 100}%"></i></div><em>${m[1]}</em></div>`).join("") || '<span class="muted">Ingen mails i går</span>'}</div></div>
      ${rp ? `<div class="card"><h3>Agentens flytninger</h3>${Object.entries(rp.flyttet).map((m) => `<div class="hb"><span>${esc(m[0])}</span><div class="bar"><i style="width:${(m[1] / Math.max(...Object.values(rp.flyttet), 1)) * 100}%"></i></div><em>${m[1]}</em></div>`).join("")}</div>` : ""}
      <div class="card"><h3>Mails pr. time (i går)</h3>${hoursSvg(L.hourHistogram(yest, y0, d0))}</div>
      <div class="card"><h3>Flyttet af dashboardet de sidste 7 dage</h3><div class="muted">${jt ? jt + " mails i " + jr.length + " handlinger" : "Intet. " + (cfg.directMove ? "" : "Dashboardet flytter ikke selv; alt går via agenten.")}</div></div>`;
  }

  /* ---------- Dagsrapport som kladde: [Saga-rapport] ---------- */
  async function saveReport(manual) {
    if (!cfg.directMove || !graph) return manual && toast("Skriveadgang er ikke slået til.");
    const day = new Date().toISOString().slice(0, 10);
    if (!manual && ls.get("saga.reportDay", "") === day) return;
    const d0 = new Date(); d0.setHours(0, 0, 0, 0);
    const jr = journal().filter((j) => j.ts >= d0.getTime()), moved = jr.reduce((x, j) => x + (j.n || 0), 0);
    if (!manual && !jr.length) return;
    const o = S.ov || {}, byF = {}; jr.forEach((j) => { byF[j.folder] = (byF[j.folder] || 0) + (j.n || 0); });
    const dato = new Date().toLocaleDateString("da-DK", { day: "numeric", month: "long", year: "numeric" });
    const resume = "Saga har i dag flyttet " + moved + " mails, og " + (o.kladder || 0) + " kladder venter på dit ok. Intet er sendt, og intet er slettet.";
    const json = { dato: day, gennemgaaet: moved, flyttet: byF, kladder: o.kladder || 0, sendt: 0, slettet: 0, resume };
    const html = "<h3>Sagas dagsrapport " + esc(dato) + "</h3><p>" + esc(resume) + "</p><ul>" + (Object.entries(byF).map((e) => "<li>" + esc(e[0]) + ": " + e[1] + "</li>").join("") || "<li>Ingen flytninger i dag</li>") + "</ul><pre id=\"alma-report\">" + esc(JSON.stringify(json)) + "</pre>";
    await G.saveReportDraft(graph, "[Saga-rapport] " + dato, html);
    ls.set("saga.reportDay", day);
    toast("Dagsrapporten ligger som kladde i Kladder.");
  }

  /* ---------- Lærer ---------- */
  async function renderLearn() {
    const v = $("v-learn"); v.innerHTML = '<div class="card muted">Henter dine sendte mails…</div>';
    await ensureFolders();
    if (!S.style) S.style = L.analyzeStyle(await G.loadSent(graph, 30));
    const st = S.style, rules = allRules();
    v.innerHTML = `<div class="card"><h3>Sådan skriver du, ifølge <span class="pn"></span></h3>${st.n ? [["Kort", st.kort], ["Direkte", st.direkte], ["Varm", st.varm], ["Formel", st.formel]].map((x) => `<div class="hb"><span>${x[0]}</span><div class="bar"><i style="width:${x[1]}%"></i></div><em>${x[1]}</em></div>`).join("") + `<div class="muted" style="margin-top:6px">Baseret på dine ${st.n} seneste sendte mails (gns. ${st.avgWords} ord). Hilsen: ${esc(st.hilsen || "–")} · afslutning: ${esc(st.afslutning || "–")}. Beregnet her i browseren, intet sendes videre.</div>` : '<div class="muted">Ingen sendte mails fundet.</div>'}</div>
      <div class="card"><h3>Lær mig en oprydningsregel</h3><form class="rowf" data-act="addrule"><input class="field" id="rc" aria-label="Indeholder" placeholder="Afsender eller emne indeholder… (fx fragtfirma)" maxlength="60"><select class="field" id="rf" aria-label="Mappe">${(S.folders || []).filter((f) => !L.isDeletedName(f.displayName)).map((f) => `<option>${esc(f.path)}</option>`).join("")}</select><button class="btn">Lær</button></form><div class="muted" style="margin-top:6px">Reglen bruges i Oprydning. VIP, nøgleord, markerede og vigtige mails flyttes stadig aldrig.</div>
      <div class="rowf" style="margin-top:8px"><input class="field" id="tn" aria-label="Fortæl agenten" placeholder="Eller fortæl agenten noget at huske…"><button class="btn ghost" data-act="teach">Fortæl agenten</button></div></div>
      <div class="card"><h3>Mine regler · ${rules.filter((r) => r.on).length} aktive</h3>${rules.map((r, i) => `<div class="tg"><div style="min-width:0"><div>${esc(r.name)} → <b>${esc(r.folder)}</b>${r.builtin ? "" : ' <span class="pill p-vi">DIN</span>'}</div></div><div style="display:flex;gap:6px;align-items:center"><button class="sw ${r.on ? "on" : ""}" role="switch" aria-checked="${!!r.on}" aria-label="Slå reglen til eller fra" data-act="rule:${esc(r.id)}:t"></button>${r.builtin ? "" : `<button class="mini" data-act="rule:${esc(r.id)}:d">Glem</button>`}</div></div>`).join("")}</div>
      <div class="card"><h3>VIP og nøgleord (config.js)</h3><div class="muted">VIP: ${esc((cfg.vip || []).join(", "))}<br>Nøgleord: ${esc((cfg.keywords || []).join(", "))}</div></div>`;
  }

  /* ---------- Tale: browserens indbyggede Web Speech API (gratis, ingen betalte tjenester) ---------- */
  const TTS = !!window.speechSynthesis && typeof window.SpeechSynthesisUtterance !== "undefined";
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const plain = (t) => {
    let x = String(t || "").replace(/🔈 Læs op/g, "");
    x = x.replace(/```[\s\S]*?```/g, " ").replace(/`([^`]*)`/g, "$1");
    x = x.replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/https?:\/\/\S+/g, "");
    x = x.replace(/^\s{0,3}#{1,6}\s*(.+)$/gm, "$1.");
    x = x.replace(/^\s*[-*•+]\s+/gm, ". ").replace(/^\s*\d+[.)]\s+/gm, ". ");
    x = x.replace(/^\s*>\s?/gm, "").replace(/^\s*[-=_*]{3,}\s*$/gm, " ");
    x = x.replace(/(\*\*|__|\*|_|~~|#|\|)/g, " ");
    x = x.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu, "");
    x = x.replace(/[ \t]+\n/g, "\n").replace(/\n+/g, ". ").replace(/([.!?:;,])\s*\.(\s|$)/g, "$1 ").replace(/\.(\s*\.)+/g, ".").replace(/\s+/g, " ").replace(/^\.\s*/, "");
    return x.trim();
  };
  let voiceWarned = false;
  const getVoices = () => (TTS ? speechSynthesis.getVoices() : []);
  const voicePref = () => ls.get("alma.voice", "");
  const voiceRate = () => Math.min(1.3, Math.max(0.7, +ls.get("alma.rate", 0.95) || 0.95));
  /* Azure Speech (naturlig dansk neural stemme). Nøglen gemmes kun i denne enhed (localStorage), aldrig i koden. */
  const azKey = () => (ls.get("alma.azkey", "") || "").trim();
  const azRegion = () => ls.get("alma.azregion", "northeurope");
  const azVoice = () => ls.get("alma.azvoice", "da-DK-ChristelNeural");
  let azAudio = null;
  function azStop() { if (azAudio) { try { azAudio.pause(); } catch (e) { /* */ } azAudio = null; } }
  const azKeyless = () => !DEMO && !!cfg.speechEndpoint && !!window.AppAuth;
  async function azAuthHeader() {
    if (azKey()) return { "Ocp-Apim-Subscription-Key": azKey() };
    const t = await AppAuth.token(["https://cognitiveservices.azure.com/.default"]);
    return { Authorization: "Bearer " + t };
  }
  async function azSpeak(text, waveId) {
    const esc = (t) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c]));
    const pct = Math.round((voiceRate() - 1) * 100);
    const ssml = `<speak version="1.0" xml:lang="da-DK" xmlns="http://www.w3.org/2001/10/synthesis"><voice name="${azVoice()}"><prosody rate="${pct >= 0 ? "+" : ""}${pct}%">${esc(text.slice(0, 3000))}</prosody></voice></speak>`;
    const r = await fetch(azKey() ? `https://${azRegion()}.tts.speech.microsoft.com/cognitiveservices/v1` : cfg.speechEndpoint + "tts/cognitiveservices/v1", { method: "POST", headers: Object.assign(await azAuthHeader(), { "Content-Type": "application/ssml+xml", "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3" }), body: ssml });
    if (!r.ok) throw new Error("Azure Speech svarede " + r.status);
    const url = URL.createObjectURL(await r.blob()); azStop();
    const a = new Audio(url); azAudio = a; const w = $(waveId);
    a.onplay = () => { setState("speaking"); w && w.classList.add("on"); };
    a.onended = a.onerror = () => { setState("idle"); w && w.classList.remove("on"); URL.revokeObjectURL(url); };
    await a.play();
  }
  function speak(text, waveId) {
    if (azKey() || azKeyless()) {
      speechSynthesis && speechSynthesis.cancel(); azStop(); if (!text) return;
      return azSpeak(plain(text), waveId).catch((e) => { toast("Azure-stemmen virkede ikke (" + e.message + "). Bruger browserens stemme."); azFallback(text, waveId); });
    }
    azFallback(text, waveId);
  }
  function azFallback(text, waveId) {
    if (!TTS) return toast("Din browser kan ikke læse op.");
    speechSynthesis.cancel(); if (!text) return;
    const u = new SpeechSynthesisUtterance(plain(text)); u.lang = "da-DK"; u.rate = voiceRate();
    const voice = L.pickVoice(getVoices(), voicePref());
    if (voice) { u.voice = voice; u.lang = voice.lang || "da-DK"; }
    else if (!voiceWarned) { voiceWarned = true; toast("Ingen dansk stemme fundet. Prøv Microsoft Edge, som har gratis, naturlige danske stemmer."); }
    const w = $(waveId); u.onstart = () => { setState("speaking"); w && w.classList.add("on"); }; u.onend = u.onerror = () => { setState("idle"); w && w.classList.remove("on"); };
    speechSynthesis.speak(u);
  }
  function fillVoiceUi() {
    const sel = $("vsel"); if (!sel) return;
    const dk = L.danishVoices(getVoices()), cur = L.pickVoice(getVoices(), voicePref());
    sel.innerHTML = "";
    const a = document.createElement("option"); a.value = ""; a.textContent = "Automatisk (bedste danske stemme)" + (!voicePref() && cur ? ": " + cur.name : ""); sel.appendChild(a);
    for (const v of dk) { const o = document.createElement("option"); o.value = v.name; o.textContent = v.name; sel.appendChild(o); }
    sel.value = voicePref() && dk.some((v) => v.name === voicePref()) ? voicePref() : "";
    $("vnone").hidden = dk.some((v) => /natural|neural/i.test(v.name));
    $("vrate").value = voiceRate();
  }
  function initVoicePanel() {
    $("vsel").addEventListener("change", (e) => { ls.set("alma.voice", e.target.value); fillVoiceUi(); });
    $("vrate").addEventListener("input", (e) => ls.set("alma.rate", +e.target.value));
    $("vtest").addEventListener("click", () => speak("Hej, jeg er " + PN() + ".  Sådan lyder jeg. Du har tre mails, der kræver dig i dag."));
    $("azkey").value = azKey() ? "••••••••" : ""; $("azvoice").value = azVoice();
    $("azkey").addEventListener("change", (e) => { const v = e.target.value.trim(); if (/^•+$/.test(v)) return; ls.set("alma.azkey", v); e.target.value = v ? "••••••••" : ""; toast(v ? "Azure-nøgle gemt på denne enhed." : "Azure-nøgle fjernet."); });
    $("azvoice").addEventListener("change", (e) => ls.set("alma.azvoice", e.target.value));
    $("vclose").addEventListener("click", () => { $("vpanel").hidden = true; });
    fillVoiceUi();
    if (speechSynthesis.addEventListener) speechSynthesis.addEventListener("voiceschanged", fillVoiceUi);
  }
  let rec = null, listening = false;
  function mic() {
    if (!SR) return;
    if (listening && rec) { rec.stop(); return; }
    rec = new SR(); rec.lang = "da-DK"; rec.interimResults = true; rec.continuous = false;
    const q = $("q"), base = q.value ? q.value + " " : "";
    rec.onstart = () => { listening = true; $("mic").classList.add("rec"); setState("listening"); };
    rec.onresult = (e) => { let t = ""; for (const r of e.results) t += r[0].transcript; q.value = base + t; if (e.results[e.results.length - 1].isFinal) q.dataset.final = "1"; };
    rec.onerror = (e) => toast(e.error === "not-allowed" || e.error === "service-not-allowed" ? "Mikrofonen er ikke tilladt her. Tillad den i browseren, eller skriv i stedet." : "Tale-input fejlede: " + e.error);
    rec.onend = () => { listening = false; $("mic").classList.remove("rec"); setState("idle"); q.focus(); };
    try { rec.start(); } catch (e) { toast("Kunne ikke starte mikrofonen: " + e.message); }
  }
  const autoRead = () => ls.get("alma.autoread", false);
  function initSpeechUi() {
    if (SR) $("mic").hidden = false;
    if (TTS) { $("vbtn").hidden = false; initVoicePanel(); $("auto").hidden = false; const set = () => { $("auto").setAttribute("aria-pressed", autoRead()); $("auto").textContent = autoRead() ? "🔊" : "🔈"; }; set(); $("auto").dataset.set = ""; $("auto")._set = set; }
  }

  /* ---------- Åben mail i Outlook ---------- */
  function trackItem() {
    const upd = () => {
      S.openMail = null; S.openMailAddr = null;
      try {
        const it = Office.context.mailbox.item;
        if (it && it.subject) {
          const fr = it.from && (it.from.emailAddress || it.from.displayName);
          S.openMail = "emne «" + L.clip(it.subject, 120) + "», fra " + L.clip(fr || "ukendt", 80);
          S.openMailAddr = (it.from && it.from.emailAddress) || null;
        }
      } catch (e) { /* ikke i Outlook */ }
      chips(); if (S.tab === "sr") { if (S.openMailAddr) S.personAddr = S.openMailAddr; renderSR().catch(() => {}); }
    };
    upd(); try { Office.context.mailbox.addHandlerAsync(Office.EventType.ItemChanged, upd); } catch (e) { /* */ }
  }

  /* ---------- Saga Runde 1: virksomheder, fem tilstande, opfølgning, journal, pause og tørkørsel ---------- */
  const Sg = window.Saga;
  const J = Sg.createJournal(ls, { keepDays: cfg.journalKeepDays || 730 });
  const companies = () => ls.get("saga.companies", null) || cfg.companies || [];
  const coName = (id) => (id === "_andet" ? "Andet" : ((companies().find((c) => c.id === id) || {}).name || ""));
  const coColor = (id) => ((companies().find((c) => c.id === id) || {}).color || "#94a3b8");
  const neverList = () => ls.get("saga.never", null) || cfg.neverTouch || [];
  const isPaused = () => ls.get("saga.paused", false);
  const isDry = () => ls.get("saga.dry", true); // tørkørsel er standard for nye funktioner
  const inCo = (id) => !S.co || (S.co === "_andet" ? !id : id === S.co);
  S.co = ""; S.waiting = null; S.flagged = null; S.waitDays = 5; S.triEx = new Set(); S.reset = null; S.close = null; S.jf = { p: "today", a: "", q: "" };
  const findMsg = (id) => ((S.ov && S.ov.inbox) || []).find((m) => m.id === id) || (S.foldMsgs || []).find((m) => m.id === id) || null;
  const agoTxt = (d) => (d === 0 ? "i dag" : d === 1 ? "i går" : d + " dage");
  const dl = (name, text, type) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
  const coPill = (id) => (id ? `<span class="pill" style="border-color:${coColor(id)};color:${coColor(id)}">${esc(coName(id) || "Andet")}</span>` : "");

  function renderCtl() {
    const p = isPaused(), d = isDry();
    $("ctl").innerHTML = `<button class="mini ${p ? "warnb" : ""}" data-act="sg:pause" aria-pressed="${p}">${p ? "▶ Genoptag Saga" : "⏸ Pause Saga"}</button><button class="mini ${d ? "on" : ""}" data-act="sg:dry" aria-pressed="${d}" title="Nye funktioner viser kun, hvad de ville gøre">🧪 Tørkørsel: ${d ? "TIL" : "fra"}</button>` +
      (p ? '<span class="ctlmsg bad">Saga er på pause: intet ændres i postkassen.</span>' : d ? '<span class="ctlmsg">Tørkørsel: sortering, opfølgning og nulstilling viser kun, hvad de ville gøre. Slå fra for at udføre.</span>' : '<span class="ctlmsg ok">Tørkørsel er fra: godkendte handlinger udføres, logges og kan fortrydes.</span>');
  }
  function renderCoBar() {
    const cs = companies(), b = $("cobar");
    if (!cs.length) { b.innerHTML = '<span class="muted">Ingen virksomheder endnu. <a href="#" class="lnk" data-act="tab:co">Tilføj dem her</a>, så kan alt filtreres pr. virksomhed.</span>'; return; }
    const chip = (id, name, col) => `<button class="mini${S.co === id ? " on" : ""}" data-act="sg:co:${esc(id)}"${col ? ` style="border-color:${col}"` : ""}>${esc(name)}</button>`;
    b.innerHTML = chip("", "Alle virksomheder") + cs.map((c) => chip(c.id, c.name, c.color)).join("") + chip("_andet", "Andet");
  }
  async function afterCoChange() { renderCoBar(); if (["co", "fu", "jr", "clean"].includes(S.tab)) await renderers[S.tab](); }

  /* ----- Udfør ændringer: pause, tørkørsel, journal ----- */
  async function runOp(op, source) {
    const base = { source, company: op.company || null, fra: op.fra, emne: op.emne };
    if (op.kind === "cat") { await G.patchMessage(graph, op.id, { categories: op.next }); return Object.assign(base, { action: "kategori", detail: op.state + (op.why ? " (" + op.why + ")" : ""), undo: { kind: "cats", id: op.id, prev: op.prev } }); }
    if (op.kind === "flag") { await G.patchMessage(graph, op.id, Sg.flagBody(op.days)); return Object.assign(base, { action: "opfølgning", detail: "Følg op om " + op.days + (op.days === 1 ? " dag" : " dage"), undo: { kind: "flag", id: op.id, prev: op.prevFlag || { flagStatus: "notFlagged" } } }); }
    if (op.kind === "move") { const r = await G.moveMessage(graph, op.id, op.dest); return Object.assign(base, { action: "flyttet", detail: "til «" + op.destName + "»", undo: op.from ? { kind: "move", id: r.id, to: op.from } : null }); }
    throw new Error("Ukendt handling");
  }
  // Returnerer { dry, ok, fail } eller null hvis blokeret. Alt logges i journalen.
  async function execOps(ops, label, source) {
    if (!ops.length) { toast("Intet at gøre."); return null; }
    if (isPaused()) { toast("Saga er på pause. Tryk «Genoptag Saga» for at fortsætte."); return null; }
    if (!cfg.directMove) { toast("Skriveadgang er ikke slået til (directMove)."); return null; }
    if (isDry()) {
      J.add({ action: "tørkørsel", source, detail: label + ": ville have gjort " + ops.length + " ændringer. Intet ændret.", result: "tørkørsel" });
      toast("Tørkørsel: " + ops.length + (ops.length === 1 ? " ændring" : " ændringer") + " ville være udført. Intet er ændret. Slå tørkørsel fra for at udføre."); return { dry: true, n: ops.length };
    }
    let ok = 0, fail = 0, lastErr = ""; const entries = [];
    setState("thinking");
    try {
      for (const op of ops) {
        if (isPaused()) { lastErr = "pause"; break; }
        try { entries.push(await runOp(op, source)); ok++; }
        catch (e) { fail++; lastErr = e.message; entries.push({ action: "fejl", source, company: op.company || null, fra: op.fra, emne: op.emne, detail: e.message, result: "fejl" }); if (/Blokeret|pause/.test(e.message)) break; }
      }
    } finally { J.addMany(entries); setState("idle"); }
    toast(ok + " udført" + (fail ? ", " + fail + " fejlede (se Journal)" : "") + ". Du kan fortryde under Journal.");
    return { ok, fail, lastErr };
  }
  async function undoEntry(id) {
    const e = J.all().find((x) => x.id === id), rq = Sg.undoRequest(e);
    if (!rq) return toast("Kan ikke fortrydes.");
    if (isPaused()) return toast("Saga er på pause.");
    await graph.call(rq.method, rq.path, rq.body);
    J.patch(id, { undone: true }); J.add({ action: "fortryd", source: "knap", company: e.company, fra: e.fra, emne: e.emne, detail: "Fortrød: " + e.action + " " + (e.detail || "") });
  }
  async function undoToday() {
    const d0 = new Date(); d0.setHours(0, 0, 0, 0);
    const list = J.all().filter((e) => e.ts >= +d0 && Sg.undoRequest(e)).sort((a, b) => b.ts - a.ts);
    if (!list.length) return toast("Intet at fortryde fra i dag.");
    setState("thinking"); let n = 0, bad = 0;
    for (const e of list) { try { await undoEntry(e.id); n++; } catch (er) { bad++; } }
    setState("idle"); toast(n + " fortrudt" + (bad ? ", " + bad + " kunne ikke fortrydes" : "") + "."); S.ov = null; S.piles = null; await loadOv(); await renderJournal();
  }

  /* ----- Venter på svar og opfølgning ----- */
  async function ensureWaiting() {
    if (S.waiting) return S.waiting;
    const since = new Date(Date.now() - 30 * 864e5);
    const [sent, recv] = await Promise.all([G.loadSentSince(graph, since, 200), G.loadReceivedConv(graph, since, 600)]);
    return (S.waiting = Sg.awaitingReply(sent, recv, { me: S.ov && S.ov.upn, minDays: 2, now: Date.now(), companies: companies(), never: neverList() }));
  }
  const fuBtns = (id) => [1, 3, 7].map((d) => `<button class="mini" data-act="sg:fu:${esc(id)}:${d}" title="Sæt opfølgningsmarkering i Outlook">Følg op om ${d} d</button>`).join(" ");
  async function followUp(id, days) {
    const w = (S.waiting || []).find((x) => x.id === id), m = findMsg(id) || (S.flagged || []).find((x) => x.id === id);
    const meta = w ? { fra: w.til.join(", "), emne: w.emne, company: w.company, prevFlag: w.prevFlag } : m ? { fra: L.fromOf(m).name || L.fromOf(m).address, emne: m.subject, company: Sg.companyOf(m, companies(), "from"), prevFlag: m.flag } : null;
    if (!meta) return toast("Fandt ikke mailen.");
    const r = await execOps([Object.assign({ kind: "flag", id, days }, meta)], "Følg op om " + days + " dage", "følg op");
    if (r && !r.dry && r.ok) { const fb = Sg.flagBody(days).flag; if (m) m.flag = fb; if (w) w.flagged = true; S.flagged = null; }
    if (S.tab === "fu") await renderFu();
  }
  async function renderFu() {
    const v = $("v-fu"); v.innerHTML = '<div class="card muted">Henter sendte mails og svar…</div>';
    const all = await ensureWaiting(); if (!S.flagged) S.flagged = await G.loadFlagged(graph).catch(() => []);
    const wl = all.filter((w) => w.dage >= S.waitDays && inCo(w.company)), fl = (S.flagged || []).filter((m) => inCo(Sg.companyOf(m, companies(), "from")));
    const now = Date.now(), due = (m) => Sg.flagDue(m);
    const seg = [2, 5, 10].map((n) => `<button class="${S.waitDays === n ? "on" : ""}" data-act="sg:wd:${n}">${n} dage</button>`).join("");
    v.innerHTML = `<div class="card"><h3>Aftenlukning</h3><div class="muted">Dagens afslutning: hvad blev klaret, hvad er forfaldent, og de tre første ting i morgen.</div><div class="btns"><button class="btn" data-act="sg:close">Kør aftenlukning</button></div>${S.close ? closeHtml() : ""}</div>
      <div class="card"><h3>Venter på svar${S.co ? " · " + esc(coName(S.co)) : ""}</h3><div class="rowf" style="align-items:center"><span class="muted">Ingen svar efter mindst</span><div class="seg">${seg}</div></div>
      ${wl.map((w) => `<div class="row" style="align-items:flex-start;flex-direction:column"><div style="display:flex;justify-content:space-between;width:100%;gap:8px"><b>${esc(L.clip(w.emne, 70))}</b><em class="${w.dage >= 10 ? "bad" : ""}">${agoTxt(w.dage)}</em></div><div class="muted">Til: ${esc(w.til.join(", "))} ${coPill(w.company)} ${w.flagged ? '<span class="pill p-warn">MARKERET</span>' : ""}</div>
      <div class="btns">${w.link ? `<a class="btn ghost" href="${esc(w.link)}" target="_blank" rel="noopener">Åbn i Outlook</a>` : ""}${fuBtns(w.id)}<button class="mini" data-act="sg:venter:${esc(w.id)}" title="Sæt kategorien Saga: Venter">Mærk «Venter»</button><button class="mini" data-act="sg:remind:${esc(w.id)}">Bed agenten skrive påmindelse</button></div></div>`).join("") || `<div class="muted" style="margin-top:8px">Intet venter på svar i mere end ${S.waitDays} dage${S.co ? " i " + esc(coName(S.co)) : ""}. 🎉</div>`}
      <div class="muted" style="margin-top:6px">Ud fra dine sendte mails de sidste 30 dage uden nyere svar i samme samtale.</div></div>
      <div class="card"><h3>Markeret til opfølgning (${fl.length})</h3>${fl.map((m) => { const d = due(m), over = d && +d < now; return `<div class="row"><span>${esc(L.fromOf(m).name || L.fromOf(m).address)}: ${esc(L.clip(m.subject, 60))} ${coPill(Sg.companyOf(m, companies(), "from"))}</span><em class="${over ? "bad" : ""}">${d ? (over ? "forfalden " : "senest ") + esc(d.toLocaleDateString("da-DK", { day: "numeric", month: "short" })) : "uden dato"}</em></div>`; }).join("") || '<div class="muted">Ingen markerede mails.</div>'}</div>
      <div class="card"><h3>Sæt opfølgning på det, der kræver dig</h3>${((S.ov && S.ov.haster) || []).filter((h) => { const m = findMsg(h.id); return !m || inCo(Sg.companyOf(m, companies(), "from")); }).map((h) => `<div class="row" style="align-items:flex-start;flex-direction:column"><span>${esc(h.fra)}: ${esc(L.clip(h.emne, 60))}</span><div class="btns">${fuBtns(h.id)}</div></div>`).join("") || '<div class="muted">Intet haster.</div>'}</div>`;
  }
  function closeHtml() {
    const c = S.close; if (!c) return "";
    return `<div class="draft" style="margin-top:10px"><b>I dag</b><br>Flyttet ${c.done.flyttet} · kategorier ${c.done.kategorier} · opfølgninger ${c.done.opfoelgning} · slettet 0<br><br><b>Forfaldent</b><br>• ${c.overdueWaiting.length} venter på svar<br>• ${c.overdueFlags.length} markeringer forfalder i dag eller er overskredet<br>• ${c.vipUnread.length} ulæste fra VIP/vigtige<br><br><b>I morgen</b><br>${c.tomorrow.length ? c.tomorrow.map((x) => "• " + esc(x.start) + " " + esc(x.emne)).join("<br>") : "Ingen møder"}<br><br><b>De tre første ting</b><br>${c.top3.map((t, i) => (i + 1) + ". " + esc(t)).join("<br>") || "Intet presserende."}</div><div class="btns"><button class="btn ghost" data-act="sg:speakclose">🔈 Læs op</button></div>`;
  }
  async function runClose() {
    const w = await ensureWaiting(); if (!S.flagged) S.flagged = await G.loadFlagged(graph).catch(() => []);
    const t0 = new Date(); t0.setDate(t0.getDate() + 1); t0.setHours(0, 0, 0, 0);
    const tomorrow = await G.loadMeetings(graph, t0, new Date(+t0 + 864e5)).catch(() => []);
    S.close = Sg.closing({ journal: J.all(), waiting: w, flagged: S.flagged, inbox: S.ov.inbox, cfg: S.ov.cfgUsed || cfg, tomorrow, waitDays: S.waitDays });
    S.closeText = Sg.closingText(S.close, S.ov.navn);
    await renderFu();
  }

  /* ----- Virksomheder ----- */
  async function renderCo() {
    const v = $("v-co"); if (!S.ov) { v.innerHTML = '<div class="card muted">Henter…</div>'; return; }
    const cs = companies(); let waiting = [];
    if (cs.length) { try { waiting = await ensureWaiting(); } catch (e) { waiting = []; } }
    const rows = Sg.perCompany(S.ov.inbox, waiting, cs, S.ov.cfgUsed || cfg, Date.now());
    const ids = cs.map((c) => c.id).concat(["_andet"]).filter((id) => !S.co || id === S.co);
    const tr = (id) => { const r = rows[id] || { ulaeste: 0, kraever: 0, venter: 0, aeldste: null, total: 0 }; return `<div class="row"><span><i class="dot" style="background:${coColor(id)}"></i><b>${esc(coName(id))}</b></span><span class="cols4"><em>${r.ulaeste} ulæste</em><em class="${r.kraever ? "bad" : ""}">${r.kraever} kræver dig</em><em>${r.venter} venter på svar</em><em>${r.aeldste ? "ældste " + Math.floor((Date.now() - r.aeldste) / 864e5) + " d" : "–"}</em></span></div>`; };
    const mine = S.co ? S.ov.inbox.filter((m) => !m.isRead && inCo(Sg.companyOf(m, cs, "from"))).slice(0, 15) : [];
    v.innerHTML = `<div class="card"><h3>Overblik pr. virksomhed</h3>${cs.length ? ids.map(tr).join("") + '<div class="muted" style="margin-top:6px">Ud fra de 100 nyeste mails i indbakken og dine sendte mails de sidste 30 dage.</div>' : '<div class="muted">Tilføj dine virksomheder nedenfor (navn og e-maildomæner), så sorteres overblikket pr. virksomhed.</div>'}</div>` +
      (S.co ? `<div class="card"><h3>Ulæst i ${esc(coName(S.co))}</h3>${mine.map((m) => `<div class="row"><span>${esc(L.fromOf(m).name || L.fromOf(m).address)}: ${esc(L.clip(m.subject, 60))}</span><em>${esc(fmtT(m.receivedDateTime))}</em></div>`).join("") || '<div class="muted">Intet ulæst.</div>'}</div>` : "") +
      `<div class="card"><h3>Mine virksomheder</h3>${cs.map((c) => `<div class="tg"><div style="min-width:0"><i class="dot" style="background:${esc(c.color)}"></i><b>${esc(c.name)}</b><div class="muted">${esc((c.domains || []).join(", ") || "ingen domæner")}${(c.keywords || []).length ? " · ord: " + esc(c.keywords.join(", ")) : ""}</div></div><button class="mini" data-act="sg:delco:${esc(c.id)}">Fjern</button></div>`).join("") || '<div class="muted">Ingen endnu.</div>'}
      <form class="rowf" data-act="sg_addco" style="margin-top:10px"><input class="field" id="cn" aria-label="Virksomhedens navn" placeholder="Navn" maxlength="60" required><input class="field" id="cd" aria-label="Domæner" placeholder="Mail-domæner, adskilt med komma (fx firma.dk)"><input class="field" id="ck" aria-label="Nøgleord" placeholder="Nøgleord i emne (valgfrit)"><button class="btn">Tilføj</button></form>
      <div class="muted" style="margin-top:6px">Gemmes i denne browser. Virksomheden genkendes på afsenderens (eller modtagerens) mail-domæne, ellers på nøgleord i emnet.</div></div>`;
  }

  /* ----- Fem tilstande + nulstilling (vises i Oprydning) ----- */
  function triPlan() {
    const p = Sg.planTriage(S.ov.inbox, { cfg: S.ov.cfgUsed || cfg, companies: companies(), never: neverList(), company: S.co, now: Date.now() });
    p.items = p.items.filter((x) => !S.triEx.has(x.id)); return p;
  }
  function triCardHtml() {
    const p = triPlan(), dry = isDry();
    const chip = (s) => `<span class="pill p-cy">${esc(s)}: ${p.items.filter((x) => x.state === s).length}</span>`;
    return `<div class="card"><h3>Fem tilstande: Gør · Svar · Venter · Læs · Arkivér</h3><div class="muted">Giver hver mail et farvemærke (kategori «Saga: …»). Intet flyttes og intet slettes. Usikre mails får intet mærke. Mærker du selv har sat, bevares.</div>
      <div style="margin:8px 0">${["Gør", "Svar", "Læs", "Arkivér"].map(chip).join(" ")}</div>
      <div class="muted">${p.items.length} forslag${S.co ? " i " + esc(coName(S.co)) : ""}. Sprunget over: ${p.skipped.usikker} usikre, ${p.skipped.har} har allerede et Saga-mærke, ${p.skipped.never} på «Rør aldrig»-listen${S.co ? ", " + p.skipped.andenVirksomhed + " i andre virksomheder" : ""}.</div>
      <details><summary class="muted" style="cursor:pointer">Gennemse forslag</summary><div class="mails">${p.items.slice(0, 60).map((x) => `<label><input type="checkbox" data-act="sg:triex:${esc(x.id)}" checked><span><b>${esc(x.state)}</b> · ${esc(x.fra)}: ${esc(L.clip(x.emne, 55))} <em class="muted">(${esc(x.why)})</em></span></label>`).join("") || '<span class="muted">Ingen forslag.</span>'}</div></details>
      <div class="btns"><button class="btn ok" data-act="sg:tri:go" ${p.items.length ? "" : "disabled"}>${dry ? "Kør tørkørsel (intet ændres)" : "Sæt " + p.items.length + " mærker"}</button></div></div>`;
  }
  function resetCardHtml() {
    const r = S.reset, dry = isDry(), seg = [30, 60, 90].map((n) => `<button class="${r && r.days === n ? "on" : ""}" data-act="sg:reset:find:${n}">Ældre end ${n} dage</button>`).join("");
    let body = "";
    if (r && r.busy) body = '<div class="muted" style="margin-top:8px">Finder gamle mails…</div>';
    else if (r && r.plan) {
      const n = Math.min(r.plan.items.length, 200);
      body = `<div class="muted" style="margin-top:8px">${r.plan.items.length} mails kan flyttes til «${esc(cfg.resetFolder || "Saga arkiv")}»${r.plan.items.length > 200 ? " (jeg flytter 200 ad gangen)" : ""}. Sprunget over: ${r.plan.skipped.hard} VIP/markerede/vigtige, ${r.plan.skipped.aktiv} i aktive tråde (du har skrevet i dem), ${r.plan.skipped.never} på «Rør aldrig»-listen${S.co ? ", " + r.plan.skipped.andenVirksomhed + " i andre virksomheder" : ""}.</div>
        <details><summary class="muted" style="cursor:pointer">Gennemse</summary><div class="mails">${r.plan.items.slice(0, 40).map((x) => `<div class="muted">${esc(x.fra)}: ${esc(L.clip(x.emne, 55))} · ${esc(fmtT(x.modtaget))}</div>`).join("")}</div></details>
        <div class="btns"><button class="btn ok" data-act="sg:reset:go" ${n ? "" : "disabled"}>${dry ? "Kør tørkørsel (intet ændres)" : "Flyt " + n + " mails til arkiv"}</button></div>`;
    }
    return `<div class="card"><h3>Postkasse-nulstilling</h3><div class="muted">Flytter gamle, læste mails fra indbakken til en arkivmappe. Aldrig slet. Alt kan fortrydes under Journal.</div><div class="seg" style="margin-top:8px">${seg}</div>${body}</div>`;
  }
  async function resetFind(days) {
    S.reset = { days, busy: true }; await renderClean();
    try {
      const before = new Date(Date.now() - days * 864e5), [old, sent] = await Promise.all([G.loadInboxBefore(graph, before, 300), G.loadSentSince(graph, before, 400)]);
      S.reset = { days, plan: Sg.planReset(old, { cfg: S.ov.cfgUsed || cfg, companies: companies(), never: neverList(), company: S.co, sentConvIds: sent.map((x) => x.conversationId).filter(Boolean), now: Date.now() }) };
    } catch (e) { S.reset = null; showErr("Kunne ikke finde gamle mails: " + e.message); }
    await renderClean();
  }
  async function resetGo() {
    const plan = S.reset && S.reset.plan; if (!plan) return;
    const items = plan.items.slice(0, 200), name = cfg.resetFolder || "Saga arkiv";
    let dest = null;
    if (!isDry() && !isPaused() && cfg.directMove) {
      await ensureFolders(); const f = L.findFolder(S.folders, name);
      if (f) dest = f.id; else { try { dest = (await G.createFolder(graph, name)).id; S.folders = null; await ensureFolders(); } catch (e) { return showErr("Kunne ikke oprette mappen «" + name + "»: " + e.message); } }
    }
    const r = await execOps(items.map((x) => Object.assign({}, x, { dest, destName: name })), "Postkasse-nulstilling", "nulstilling");
    if (r && !r.dry) { S.reset = null; S.piles = null; S.ov = null; await loadOv(); }
    await renderClean();
  }

  /* ----- Journal ----- */
  function jFiltered() {
    const d0 = new Date(); d0.setHours(0, 0, 0, 0); const since = S.jf.p === "today" ? +d0 : S.jf.p === "week" ? Date.now() - 7 * 864e5 : 0;
    return Sg.query(J.all(), { since, company: S.co, action: S.jf.a, q: S.jf.q });
  }
  async function renderJournal() {
    const list = jFiltered(), v = $("v-jr"), all = J.all(), d0 = new Date(); d0.setHours(0, 0, 0, 0);
    const canUndo = all.filter((e) => e.ts >= +d0 && Sg.undoRequest(e)).length;
    const wk = all.filter((e) => e.ts > Date.now() - 7 * 864e5);
    const cnt = (a) => wk.filter((e) => e.action === a && e.result === "ok").length;
    const seg = (items, cur, pre) => items.map((x) => `<button class="${cur === x[0] ? "on" : ""}" data-act="${pre}:${x[0]}">${x[1]}</button>`).join("");
    v.innerHTML = `<div class="card"><h3>Journal over alt Saga gør${S.co ? " · " + esc(coName(S.co)) : ""}</h3>
      <div class="kp" style="margin-bottom:8px"><div class="card"><b style="color:#22d3ee">${cnt("flyttet")}</b><small>flyttet (7 dage)</small></div><div class="card"><b style="color:#a78bfa">${cnt("kategori")}</b><small>kategorier</small></div><div class="card"><b style="color:#f472b6">${cnt("opfølgning")}</b><small>opfølgninger</small></div><div class="card"><b style="color:#34d399">${wk.filter((e) => e.action === "fortryd").length}</b><small>fortrudt</small></div><div class="card"><b style="color:#fbbf24">0</b><small>slettet</small></div></div>
      <div class="rowf" style="align-items:center"><div class="seg">${seg([["today", "I dag"], ["week", "7 dage"], ["all", "Alt"]], S.jf.p, "sg:jp")}</div><div class="seg">${seg([["", "Alle"], ["flyttet", "Flyttet"], ["kategori", "Kategori"], ["opfølgning", "Opfølgning"], ["tørkørsel", "Tørkørsel"], ["fortryd", "Fortryd"], ["fejl", "Fejl"]], S.jf.a, "sg:jact")}</div></div>
      <form class="rowf" data-act="sg_jsearch" style="margin-top:8px"><input class="field" id="jq" aria-label="Søg i journalen" placeholder="Søg i afsender, emne eller handling" value="${esc(S.jf.q)}"><button class="btn">Søg</button></form>
      <div class="btns"><button class="btn ghost" data-act="sg:undoall" ${canUndo ? "" : "disabled"}>Fortryd alt fra i dag (${canUndo})</button><button class="btn ghost" data-act="sg:exp:csv">Eksportér til Excel (CSV)</button><button class="btn ghost" data-act="sg:exp:jsonl">Eksportér JSONL</button></div></div>
      <div class="card"><h3>${list.length} poster</h3>${list.slice(0, 200).map((e) => `<div class="row" style="align-items:flex-start;flex-direction:column"><div style="display:flex;justify-content:space-between;width:100%;gap:8px"><span><span class="pill ${e.result === "fejl" ? "p-bad" : e.result === "tørkørsel" ? "p-vi" : "p-cy"}">${esc(e.action)}${e.result === "tørkørsel" ? " (tør)" : ""}</span> ${coPill(e.company)} ${e.undone ? '<span class="pill p-warn">FORTRUDT</span>' : ""}</span><em>${esc(fmtT(e.ts))}</em></div><div>${e.fra ? esc(e.fra) + ": " : ""}${esc(L.clip(e.emne || "", 70))}</div><div class="muted">${esc(e.detail || "")} · udløst af ${esc(e.source || "")}</div>${Sg.undoRequest(e) ? `<div class="btns"><button class="mini" data-act="sg:undo:${esc(e.id)}">Fortryd</button></div>` : ""}</div>`).join("") || '<div class="muted">Ingen poster i dette udsnit.</div>'}${list.length > 200 ? '<div class="muted">Viser de nyeste 200. Eksportér for alle.</div>' : ""}</div>
      <div class="card"><h3>Hvad må Saga?</h3><div class="brief" style="font-size:13px"><b>Kan:</b> læse din mail og kalender · sætte kategorier og opfølgningsmarkering · flytte mails mellem mapper og oprette mapper · lave en rapport-kladde uden modtagere.<br><b>Kan ikke (spærret i koden):</b> slette · sende, svare eller videresende · ændre en mails tekst · flytte til Slettet post.<br><b>Lige nu:</b> ${isPaused() ? "på pause" : "aktiv"} · tørkørsel ${isDry() ? "til" : "fra"} · skriveadgang ${cfg.directMove ? "slået til" : "slået fra"}. Journalen gemmer kun afsender, emne og handling (ikke mailens tekst) i denne browser i ${cfg.journalKeepDays || 730} dage.</div></div>
      <div class="card"><h3>Rør aldrig</h3><div class="muted">Mails med disse ord i emne eller afsender får aldrig kategori, flyttes aldrig og tæller ikke med i nulstilling.</div><form class="rowf" data-act="sg_never" style="margin-top:8px"><input class="field" id="nv" aria-label="Rør aldrig-ord" value="${esc(neverList().join(", "))}"><button class="btn">Gem</button></form></div>`;
  }

  async function sagaAct(act, el) {
    if (!act.startsWith("sg:")) return false;
    const p = act.split(":"), k = p[1];
    if (k === "co") { S.co = p.slice(2).join(":"); await afterCoChange(); return true; }
    if (k === "pause") { const n = !isPaused(); ls.set("saga.paused", n); J.add({ action: "pause", source: "knap", detail: n ? "Saga sat på pause" : "Saga genoptaget" }); renderCtl(); toast(n ? "Saga er på pause." : "Saga er genoptaget."); if (S.tab === "jr") renderJournal(); return true; }
    if (k === "dry") { ls.set("saga.dry", !isDry()); renderCtl(); if (S.tab === "clean") renderClean(); return true; }
    if (k === "delco") { ls.set("saga.companies", companies().filter((c) => c.id !== p[2])); if (S.co === p[2]) S.co = ""; S.waiting = null; renderCoBar(); await renderCo(); return true; }
    if (k === "wd") { S.waitDays = +p[2]; await renderFu(); return true; }
    if (k === "fu") { await followUp(p[2], +p[3]); return true; }
    if (k === "venter") { const w = (S.waiting || []).find((x) => x.id === p[2]); if (!w) return true; await execOps([{ kind: "cat", id: w.id, state: "Venter", why: "ingen svar efter " + w.dage + " dage", prev: w.prev, next: w.prev.filter((c) => !Sg.isSagaCat(c)).concat([Sg.catName("Venter")]), fra: w.til.join(", "), emne: w.emne, company: w.company }], "Mærk Venter", "venter på svar"); return true; }
    if (k === "remind") { const w = (S.waiting || []).find((x) => x.id === p[2]); if (!w) return true; await ask("Skriv en høflig påmindelse som kladde til denne mail: emne «" + L.clip(w.emne, 100) + "», sendt til " + L.clip(w.til.join(", "), 100) + " for " + w.dage + " dage siden uden svar. Tone: " + TONE[S.agentTone] + ". Gem kun som kladde. Send den IKKE.", { shown: "Skriv påmindelse til " + w.til.join(", ") }); return true; }
    if (k === "close") { await runClose(); return true; }
    if (k === "speakclose") { speak(S.closeText || ""); return true; }
    if (k === "triex") { el.checked ? S.triEx.delete(p[2]) : S.triEx.add(p[2]); return true; }
    if (k === "tri") {
      const plan = triPlan(), r = await execOps(plan.items, "Fem tilstande", "fem tilstande");
      if (r && !r.dry && r.ok) { for (const it of plan.items) { const m = findMsg(it.id); if (m) m.categories = it.next; } }
      await renderClean(); return true;
    }
    if (k === "reset") { if (p[2] === "find") await resetFind(+p[3]); else await resetGo(); return true; }
    if (k === "undo") { try { await undoEntry(p[2]); toast("Fortrudt."); S.ov = null; S.piles = null; await loadOv(); } catch (e) { showErr("Kunne ikke fortryde: " + e.message); } await renderJournal(); return true; }
    if (k === "undoall") { await undoToday(); return true; }
    if (k === "jp") { S.jf.p = p[2]; await renderJournal(); return true; }
    if (k === "jact") { S.jf.a = p[2] || ""; await renderJournal(); return true; }
    if (k === "exp") { const list = jFiltered(), day = new Date().toISOString().slice(0, 10); if (p[2] === "csv") dl("saga-journal-" + day + ".csv", Sg.toCSV(list, coName), "text/csv;charset=utf-8"); else dl("saga-journal-" + day + ".jsonl", Sg.toJSONL(list), "application/x-ndjson"); return true; }
    return false;
  }
  async function sagaSubmit(act, f) {
    if (act === "sg_addco") { const c = Sg.makeCompany($("cn").value, $("cd").value, $("ck").value, companies()); if (!c) return true; ls.set("saga.companies", companies().concat([c])); S.waiting = null; renderCoBar(); toast("Virksomhed tilføjet: " + c.name); await renderCo(); return true; }
    if (act === "sg_never") { ls.set("saga.never", Sg.splitList($("nv").value)); S.triEx = new Set(); S.reset = null; toast("Gemt."); await renderJournal(); return true; }
    if (act === "sg_jsearch") { S.jf.q = $("jq").value.trim(); await renderJournal(); return true; }
    return false;
  }

  /* ---------- Hændelser ---------- */
  document.addEventListener("click", (e) => { const l = e.target.closest && e.target.closest(".rl"); if (l) { l.classList.add("on"); setTimeout(() => l.classList.remove("on"), 1800); } });
  document.addEventListener("click", async (e) => {
    const el = e.target.closest("[data-act]"); if (!el) return;
    const act = el.dataset.act, [a, b, c] = act.split(":");
    if (el.tagName === "FORM") return;
    try {
      if (await sagaAct(act, el)) return;
      if (a === "tab") return tab(b);
      if (a === "fold") { S.openFold = act.split(":").slice(1).join(":"); return renderFolders(); }
      if (act === "savereport") return saveReport(true);
      if (a === "signin") { $("lerr").textContent = ""; try { await AppAuth.signIn(); $("login").hidden = true; return start(); } catch (er) { $("lerr").textContent = er.message; return; } }
      if (a === "refresh") { S.folders = S.piles = S.habits = S.person = S.style = S.since = S.waiting = S.flagged = S.reset = null; S.report = undefined; await loadOv(); return renderers[S.tab](); }
      if (a === "ask") return ask(el._q);
      if (a === "mic") return mic();
      if (a === "voice") { $("vpanel").hidden = !$("vpanel").hidden; if (!$("vpanel").hidden) fillVoiceUi(); return; }
      if (a === "auto") { ls.set("alma.autoread", !autoRead()); el._set(); if (!autoRead() && TTS) speechSynthesis.cancel(); return toast(autoRead() ? "Jeg læser svar op automatisk." : "Automatisk oplæsning slået fra."); }
      if (a === "readmsg") { const b = el.closest(".b"); return speak(b.innerText.replace("🔈 Læs op", "")); }
      if (a === "card") return cardAct(el._btn, el._entry);
      if (a === "apcard") { const en = S.approvals.find((x) => x.id === b); if (!en || en.done) return; const btn = en.buttons[+c]; await tab("chat"); return cardAct(btn, en); }
      if (a === "apsend") { const d = S.ov.kladdeliste.find((x) => x.id === b); if (!d) return; return ask("Send min kladde med emnet «" + L.clip(d.emne, 100) + "» (til " + L.clip(d.til, 100) + ") via dit send-flow. Spørg mig om godkendelse først, og send ikke noget andet.", { shown: "Send kladden «" + d.emne + "» via agenten" }); }
      if (a === "srmail") { S.person = null; return openPerson(act.slice(7)); }
      if (a === "tone") { S.agentTone = b; return renderSR(); }
      if (a === "lang") { S.agentLang = b; return renderSR(); }
      if (a === "srdraft") return srDraft();
      if (a === "srfind") return srFind();
      if (a === "agentbrief") return agentBrief();
      if (a === "gotab") return tab({ briefing: "brief", approve: "ap", cleanup: "clean" }[b] || b);
      if (a === "news") { S.newsAt = 0; const n = await loadNews(); return addMsg("bot", n && n.length ? "📰 <b>Økonomi og erhverv lige nu</b><br>" + newsHtml(n) : "Jeg kunne ikke hente nyheder lige nu. Prøv igen om lidt."); }
      if (a === "speak") return speak(b === "brief" ? L.briefText(S.ov, S.ov.navn) + " " + wxSpeech() : S.repText || "", b === "brief" ? "w1" : "w2");
      if (a === "note") { const all = notes(), arr = all[S.person.adresse] || []; arr[+b].done = el.checked; all[S.person.adresse] = arr; return ls.set("alma.notes", all); }
      if (a === "pileitem") { const p = S.piles[+b], id = act.split(":").slice(2).join(":"); el.checked ? p.skip.delete(id) : p.skip.add(id); return; }
      if (a === "pileok") return pileOk(+b);
      if (a === "pileundo") return pileUndo(+b);
      if (a === "rule") { if (c === "t") { const ur = userRules(), u = ur.find((r) => r.id === b); if (u) { u.on = u.on === false; ls.set("alma.rules", ur); } else { const off = ruleOff(); off[b] = !off[b]; ls.set("alma.ruleOff", off); } } if (c === "d") ls.set("alma.rules", userRules().filter((r) => r.id !== b)); S.piles = null; return renderLearn(); }
      if (a === "teach") { const t = $("tn").value.trim(); if (!t) return; $("tn").value = ""; return ask("Husk dette om mig og min postkasse (gem det i din hukommelse, ændr ingen mails): " + L.clip(t, 300), { shown: "Husk: " + t }); }
    } catch (er) { showErr(er.message); }
  });
  document.addEventListener("submit", async (e) => {
    const f = e.target.closest("form[data-act]"), act = f && f.dataset.act; if (!f) return; e.preventDefault();
    if (act.startsWith("sg_")) return sagaSubmit(act, f);
    if (act === "manmove") return manMove(f);
    if (act === "foldmove") return foldMove(f);
    if (act === "srsearch") { const t = $("srq").value.trim().toLowerCase(); if (!t) return; let addr = t.includes("@") ? t : null; if (!addr && S.ov) { const hit = S.ov.inbox.find((m) => L.fromOf(m).name && L.fromOf(m).name.toLowerCase().includes(t)); addr = hit && L.fromOf(hit).address; } if (!addr) return toast("Fandt ingen i indbakken med det navn. Skriv e-mailadressen."); S.person = null; return openPerson(addr); }
    if (act === "addnote") { const t = $("nt").value.trim(); if (!t) return; const all = notes(); (all[S.person.adresse] = all[S.person.adresse] || []).push({ t: t.slice(0, 200), done: false }); ls.set("alma.notes", all); return renderSR(); }
    if (act === "addrule") { const c = $("rc").value.trim(), fo = $("rf").value; if (!c || !fo) return; ls.set("alma.rules", userRules().concat([{ id: "u" + Date.now(), name: c, contains: c, folder: fo, on: true }])); S.piles = null; toast("Regel lært: «" + c + "» → " + fo); return renderLearn(); }
  });
  $("in").onsubmit = (e) => { e.preventDefault(); const t = $("q").value; $("q").value = ""; ask(t); };
  $("q").addEventListener("focus", () => setState("listening")); $("q").addEventListener("blur", () => { if (!S.busy) setState("idle"); });

  /* ---------- Start ---------- */
  function loadOffice() {
    return new Promise((res) => {
      if (window.Office && Office.onReady) return res(true);
      const s = document.createElement("script"); s.src = "https://appsforoffice.microsoft.com/lib/1/hosted/office.js"; s.onload = () => res(true); s.onerror = () => res(false); document.head.appendChild(s);
      setTimeout(() => res(false), 3000);
    });
  }
  async function detectOutlook() {
    if (!(await loadOffice())) return false;
    const info = await Promise.race([Office.onReady(), new Promise((r) => setTimeout(() => r(null), 1500))]).catch(() => null);
    return !!(info && info.host === Office.HostType.Outlook);
  }
  async function start() {
    if (DEMO) {
      S.mock = Mock.create({ agentDelay: qs.get("fast") ? 0 : 350 });
      window.__demo = S.mock; // kun demo: bruges til test
      graph = G.createGraph({ getToken: async () => "demo", fetchImpl: S.mock.fetchImpl, allowMove: !!cfg.directMove, isPaused }); agent = S.mock.agent;
      $("demo").hidden = false;
    } else {
      if (!graph) {
        if (/^INDSÆT/.test(cfg.clientId || "INDSÆT")) { showErr("config.js mangler clientId/tenant (guiden, trin 3). Du kan prøve demoen: ?demo=1"); $("login").hidden = false; $("signin").disabled = true; return; }
        try { await AppAuth.init(S.inOutlook); } catch (e) { showErr("Login fejlede: " + e.message); return; }
        graph = G.createGraph({ getToken: () => AppAuth.token(AppAuth.graphScopes()), allowMove: !!cfg.directMove, isPaused });
        agent = AgentLib.createAgent({ getToken: (sc) => AppAuth.token(sc), cfg });
      }
      if (!AppAuth.signedIn) { $("login").hidden = false; return; }
    }
    await graph.init();
    renderCtl(); renderCoBar();
    chips(); await loadOv(); S.inOutlook ? trackItem() : 0;
    if (S.tab !== "chat") renderers[S.tab]();
    await Promise.all([loadWx(), loadNews()]); if (S.ov) { const el = addMsg("bot", briefingHtml()); briefingButtons(el); } else addMsg("bot", md("Hej, jeg er **" + esc(PN()) + "**."));
    setState("idle");
  }
  (async function main() {
    initSpeechUi();
    applyPersona();
    if (!DEMO || qs.get("outlook") === "1") { S.inOutlook = await detectOutlook(); document.body.classList.toggle("outlook", S.inOutlook); }
    if (!DEMO && S.inOutlook && Office.context && Office.context.mailbox) { /* panel */ }
    if ("serviceWorker" in navigator && !S.inOutlook && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
    await start();
    // Auto-opdatering: hent nye mails hvert 90. sekund og når vinduet får fokus igen
    const auto = async () => {
      if (DEMO || document.hidden || !S.ov || S.loading) return;
      if (S.lastLoad && Date.now() - S.lastLoad < 30000) return;
      S.loading = true;
      try {
        await loadOv();
        const talking = azAudio || (window.speechSynthesis && speechSynthesis.speaking);
        if (S.tab !== "chat" && !talking) { S.folders = S.piles = S.habits = S.person = S.style = S.since = S.waiting = S.flagged = null; S.report = undefined; renderers[S.tab](); }
      } finally { S.loading = false; }
    };
    setInterval(auto, 60000);
    setInterval(() => { if (new Date().getHours() >= 16) saveReport(false).catch(() => {}); }, 600000); // dagsrapport-kladde efter kl. 16, én gang om dagen, kun hvis der er flyttet noget
    document.addEventListener("visibilitychange", () => { if (!document.hidden) auto(); });
    window.addEventListener("focus", auto);
    window.__alma = { S, tab, ask, get graph() { return graph; }, get agent() { return agent; }, cfg };
  })();
})();
