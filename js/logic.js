/* Ren logik (ingen DOM, ingen netværk): scoring, oprydningsforslag, stilanalyse, rapport, briefing-tekst.
 * Bruges både i browseren (window.Logic) og i testene (require). */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Logic = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const lc = (s) => String(s == null ? "" : s).toLowerCase();
  const fromOf = (m) => (m && m.from && m.from.emailAddress) || {};
  const fromStr = (m) => lc(fromOf(m).name + " " + fromOf(m).address);

  /* ---------- Hvad kræver ejeren? ---------- */
  // Returnerer {s, why[], hard}. 'hard' = grunde der gør, at en mail ALDRIG foreslås flyttet.
  function scoreMail(m, cfg, now) {
    cfg = cfg || {}; now = now || Date.now();
    const vips = (cfg.vip || []).map(lc), kws = (cfg.keywords || []).map(lc);
    const w = fromStr(m), t = lc(m.subject);
    let s = 0; const why = []; let hard = false;
    if (vips.some((v) => v && w.includes(v))) { s += 4; why.push("VIP"); hard = true; }
    if (kws.some((k) => k && t.includes(k))) { s += 3; why.push("nøgleord"); hard = true; }
    if (m.importance === "high") { s += 3; why.push("vigtig"); hard = true; }
    if (m.flag && m.flag.flagStatus === "flagged") { s += 2; why.push("markeret"); hard = true; }
    const noise = /no-?reply|nyhedsbrev|newsletter|mailchimp|notification/.test(w);
    if (!m.isRead && !noise && (now - new Date(m.receivedDateTime)) / 36e5 > 48) { s += 2; why.push("ligger >48 t"); }
    return { s, why, hard };
  }

  function urgent(msgs, cfg, n, now) {
    return (msgs || []).filter((m) => !m.isRead)
      .map((m) => Object.assign({ m }, scoreMail(m, cfg, now))).filter((o) => o.s > 0)
      .sort((a, b) => b.s - a.s || new Date(b.m.receivedDateTime) - new Date(a.m.receivedDateTime)).slice(0, n || 6);
  }

  /* ---------- Mapper ---------- */
  // folders: flad liste [{id, displayName, path, ...}]
  function findFolder(folders, name) {
    const n = lc(name).trim(); if (!n) return null;
    return (folders || []).find((f) => lc(f.path) === n) || (folders || []).find((f) => lc(f.displayName) === n) || null;
  }
  const DELETED_RE = /^(slettet post|slettede elementer|deleted items|papirkurv|trash|recoverable items|elementer der kan gendannes)$/i;
  const isDeletedName = (name) => DELETED_RE.test(String(name || "").trim());

  /* ---------- Regler -> bunker ---------- */
  function ruleMatches(rule, m) {
    const f = fromStr(m), t = lc(m.subject);
    if (rule.contains) { const c = lc(rule.contains); return !!c && (f.includes(c) || t.includes(c)); }
    const mt = rule.match || {};
    return (mt.from || []).some((x) => f.includes(lc(x))) || (mt.subject || []).some((x) => t.includes(lc(x)));
  }

  // Bunker er forslag. Intet flyttes her. Mails med 'hard'-grund (VIP, nøgleord, vigtig, markeret) udelades altid.
  function proposePiles(msgs, folders, rules, cfg, opts) {
    opts = opts || {}; const now = opts.now || Date.now(), max = opts.maxPerPile || 60;
    const piles = new Map(), used = new Set();
    for (const rule of (rules || []).filter((r) => r.on !== false)) {
      for (const m of msgs || []) {
        if (used.has(m.id) || !ruleMatches(rule, m)) continue;
        if (scoreMail(m, cfg, now).hard) continue;
        if (isDeletedName(rule.folder)) continue;
        const key = rule.id;
        if (!piles.has(key)) {
          const f = findFolder(folders, rule.folder);
          piles.set(key, { key, name: rule.name || rule.folder, folderName: rule.folder, folderId: f ? f.id : null, isNew: !f, items: [], total: 0 });
        }
        const p = piles.get(key); p.total++;
        if (p.items.length < max) { p.items.push({ id: m.id, fra: fromOf(m).name || fromOf(m).address, emne: m.subject, modtaget: m.receivedDateTime, fromFolder: m.parentFolderId }); used.add(m.id); }
      }
    }
    return [...piles.values()].filter((p) => p.items.length);
  }

  /* ---------- Lær brugerens vaner: hvor ligger mails fra en afsender plejer at ende? ---------- */
  const GENERIC_DOMAINS = /^(gmail|hotmail|outlook|live|icloud|yahoo|msn|me|mail|jubii|tdc|youmail|protonmail|post\.tele|privat|stofanet|webspeed)\./i;
  const SYS_FOLDER = /^(indbakke|inbox|kladder|drafts|sendt post|sendte elementer|sent items|slettet post|slettede elementer|deleted items|uønsket mail|uønsket e-mail|junk email|junk e-mail|spam|udbakke|outbox|arkiv|archive|notater|notes|conversation history|samtalehistorik)$/i;
  const domainOf = (a) => { const m = String(a || "").toLowerCase().match(/@([^@\s>]+)$/); return m ? m[1] : ""; };
  function learnHabits(samples) { // samples: [{ addr, folderId, folderPath }]
    const byAddr = {}, byDom = {};
    const add = (map, k, s) => { if (!k) return; const e = map[k] || (map[k] = { n: 0, f: {} }); e.n++; const f = e.f[s.folderId] || (e.f[s.folderId] = { n: 0, path: s.folderPath, id: s.folderId }); f.n++; };
    for (const s of samples || []) { if (!s.addr || !s.folderId || SYS_FOLDER.test(String(s.folderPath || "").split("/").pop())) continue; add(byAddr, s.addr.toLowerCase(), s); const d = domainOf(s.addr); if (d && !GENERIC_DOMAINS.test(d)) add(byDom, d, s); }
    return { byAddr, byDom };
  }
  function bestFolder(entry, minN, minShare) {
    if (!entry || entry.n < minN) return null;
    const top = Object.values(entry.f).sort((x, y) => y.n - x.n)[0];
    return top && top.n / entry.n >= minShare && top.n >= minN ? { id: top.id, path: top.path, n: top.n, of: entry.n } : null;
  }
  // Forslag ud fra vaner. Intet flyttes her. Allerede brugte mails (used) og 'hard'-mails springes over.
  function habitPiles(msgs, habits, folders, cfg, opts) {
    opts = opts || {}; const now = opts.now || Date.now(), used = opts.used || new Set(), max = opts.maxPerPile || 60;
    const piles = new Map(), rest = [];
    const item = (m) => ({ id: m.id, fra: fromOf(m).name || fromOf(m).address, emne: m.subject, modtaget: m.receivedDateTime, fromFolder: m.parentFolderId });
    for (const m of msgs || []) {
      if (used.has(m.id) || scoreMail(m, cfg, now).hard) continue;
      const addr = String(fromOf(m).address || "").toLowerCase(), dom = domainOf(addr);
      const own = (cfg && cfg.ownDomains || []).map((x) => String(x).toLowerCase()), internal = own.includes(dom); // kolleger fra eget firma sorteres kun ud fra den enkelte afsender, aldrig på firmadomæne
      const hit = bestFolder(habits.byAddr[addr], internal ? 3 : 2, 0.7) || (dom && !internal && !GENERIC_DOMAINS.test(dom) ? bestFolder(habits.byDom[dom], 3, 0.8) : null);
      if (hit && hit.id !== m.parentFolderId && !isDeletedName(hit.path)) {
        const key = "habit:" + hit.id;
        if (!piles.has(key)) piles.set(key, { key, name: "Som du plejer: " + hit.path, folderName: hit.path, folderId: hit.id, isNew: false, habit: true, items: [], total: 0 });
        const p = piles.get(key); p.total++; if (p.items.length < max) p.items.push(item(m)); continue;
      }
      rest.push(m);
    }
    // Intet passer: foreslå en ny mappe, når mindst 3 mails kommer fra samme (ikke-generiske) domæne
    const doms = {};
    const ownD = (cfg && cfg.ownDomains || []).map((x) => String(x).toLowerCase());
    for (const m of rest) { const d = domainOf(fromOf(m).address); if (d && !GENERIC_DOMAINS.test(d) && !ownD.includes(d)) (doms[d] = doms[d] || []).push(m); }
    for (const [d, list] of Object.entries(doms)) {
      if (list.length < 5) continue;
      const nmn = String(fromOf(list[0]).name || ""), after = nmn.includes(",") ? nmn.split(",").pop().trim() : "";
      const label = after || d.split(".")[0].replace(/[-_]+/g, " "), nm = after || label.charAt(0).toUpperCase() + label.slice(1);
      if (findFolder(folders, nm)) continue;
      piles.set("newdom:" + d, { key: "newdom:" + d, name: "Ny mappe: " + nm, folderName: nm, folderId: null, isNew: true, habit: true, items: list.slice(0, max).map(item), total: list.length });
    }
    return [...piles.values()].filter((p) => p.items.length);
  }

  /* ---------- Statistik ---------- */
  function hourHistogram(msgs, dayStart, dayEnd) {
    const h = new Array(24).fill(0);
    for (const m of msgs || []) { const d = new Date(m.receivedDateTime); if (d >= dayStart && d < dayEnd) h[d.getHours()]++; }
    return h;
  }
  function byFolder(msgs, folderNameById) {
    const c = {};
    for (const m of msgs || []) { const n = (folderNameById && folderNameById[m.parentFolderId]) || "Andet"; c[n] = (c[n] || 0) + 1; }
    return Object.entries(c).sort((a, b) => b[1] - a[1]);
  }

  /* ---------- Stilanalyse af sendte mails (Lærer) ---------- */
  const SIGNOFF_RE = /^(mvh|m\.v\.h|med venlig hilsen|venlig hilsen|hilsen|bedste hilsen|best regards|kind regards|regards|mit freundlichen gr)/i;
  function analyzeStyle(sent) {
    const bodies = (sent || []).map((m) => String((m.body && m.body.content) || m.bodyPreview || "")).filter((t) => t.trim());
    const n = bodies.length; if (!n) return { n: 0 };
    let words = 0, short = 0, warm = 0, formal = 0, direct = 0; const sign = {}, greet = {};
    for (const raw of bodies) {
      const txt = raw.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ");
      const lines = txt.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
      const own = []; for (const l of lines) { if (/^(fra|from|sendt|sent):/i.test(l) || /^-{3,}|^_{5,}/.test(l)) break; own.push(l); }
      const w = own.join(" ").split(/\s+/).filter(Boolean).length; words += w;
      if (w < 60) short++;
      const joined = lc(own.join(" "));
      if (/\b(tak|gerne|glad|dejligt|hyggelig)/.test(joined)) warm++;
      if (/(kære|med venlig hilsen|venligst|hermed)/.test(joined)) formal++;
      const first = lc(own[0] || "");
      if (!/^(kære|goddag|god dag|hej)\b/.test(first) || w < 40) direct++;
      const so = own.find((l) => SIGNOFF_RE.test(l)); if (so) { const k = so.replace(/[,.!]+$/, ""); sign[k] = (sign[k] || 0) + 1; }
      const g = (own[0] || "").match(/^(hej|goddag|kære|hi|dear)\b/i); if (g) { const k = g[1][0].toUpperCase() + g[1].slice(1).toLowerCase(); greet[k] = (greet[k] || 0) + 1; }
    }
    const pct = (x) => Math.round((x / n) * 100), top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1])[0];
    return { n, avgWords: Math.round(words / n), kort: pct(short), direkte: pct(direct), varm: pct(warm), formel: pct(formal), afslutning: top(sign) ? top(sign)[0] : null, hilsen: top(greet) ? top(greet)[0] : null };
  }

  /* ---------- Agentens dagsrapport (mail fra agenten) ---------- */
  // Kontrakt: agenten lægger en JSON-blok i mailen, enten som <script type="application/json" id="alma-report">…</script>,
  // som <pre id="alma-report">…</pre>, som <!--ALMA-REPORT {…} --> eller som ```json … ``` efter ALMA-REPORT.
  function parseReport(content) {
    const s = String(content || ""); let j = null;
    let m = s.match(/<(?:script|pre)[^>]*id=["']alma-report["'][^>]*>([\s\S]*?)<\/(?:script|pre)>/i); if (m) j = m[1];
    if (!j) { m = s.match(/<!--\s*ALMA-REPORT\s*([\s\S]*?)-->/i); if (m) j = m[1]; }
    if (!j) { m = s.match(/ALMA-REPORT[\s\S]*?```(?:json)?\s*([\s\S]*?)```/i); if (m) j = m[1]; }
    if (!j) return null;
    try {
      j = j.replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
      const o = JSON.parse(j); if (!o || typeof o !== "object") return null;
      const num = (x) => (Number.isFinite(+x) ? +x : 0);
      const moved = {}; for (const [k, v] of Object.entries(o.flyttet || o.moved || {})) moved[String(k)] = num(v);
      return {
        dato: String(o.dato || o.date || ""), gennemgaaet: num(o.gennemgaaet != null ? o.gennemgaaet : o.reviewed), flyttet: moved,
        kladder: num(o.kladder != null ? o.kladder : o.drafts), sendt: num(o.sendt != null ? o.sendt : o.sent), slettet: 0, // slettet er ALTID 0 i visningen
        resume: String(o.resume || o.summary || ""),
      };
    } catch (e) { return null; }
  }

  /* ---------- Lokal briefing (gratis, ingen agent) ---------- */
  function briefText(o, navn) {
    const p = [];
    const h = new Date().getHours();
    p.push((h < 10 ? "Godmorgen" : h < 18 ? "Goddag" : "Godaften") + ", " + navn + ".");
    if (o.haster.length) {
      p.push("Du har " + o.haster.length + (o.haster.length === 1 ? " mail" : " mails") + ", der kræver dig. Øverst: " +
        o.haster.slice(0, 3).map((x) => "«" + x.emne + "» fra " + x.fra).join("; ") + ".");
    } else p.push("Intet i indbakken peger på, at noget haster.");
    p.push("Der er " + o.ulaeste + " ulæste i indbakken, og " + o.i_dag + " er kommet i dag.");
    if (o.moeder.length) p.push("I kalenderen har du " + o.moeder.length + (o.moeder.length === 1 ? " møde" : " møder") + " i dag, første kl. " + o.moeder[0].start + ": " + o.moeder[0].emne + ".");
    else p.push("Ingen møder i dag.");
    if (o.kladder) p.push(o.kladder + (o.kladder === 1 ? " kladde venter" : " kladder venter") + " på dit ok under Godkend.");
    return p.join(" ");
  }


  /* Vejr-vurdering for montage (udendørs, kran, tag) og transport af gods. d = Open-Meteo "daily" med arrays. */
  function weatherAdvice(d, i) {
    i = i || 0;
    const g = (k) => (d[k] && d[k][i] != null ? d[k][i] : null);
    const tmax = g("temperature_2m_max"), tmin = g("temperature_2m_min"), rain = g("precipitation_sum"), snow = g("snowfall_sum"), wind = g("wind_speed_10m_max"), gust = g("wind_gusts_10m_max");
    const m = [], t = [];
    let mLvl = 0, tLvl = 0; // 0 grøn, 1 gul, 2 rød
    const up = (arr, lvl, txt, which) => { arr.push(txt); if (which === "m") mLvl = Math.max(mLvl, lvl); else tLvl = Math.max(tLvl, lvl); };
    if (gust != null && gust >= 15) { up(m, 2, "kraftige vindstød (" + Math.round(gust) + " m/s): ingen løft med kran eller liftning af spa/sauna", "m"); up(t, 2, "kraftig sidevind: høj last og presenning på anhænger frarådes", "t"); }
    else if (gust != null && gust >= 11) { up(m, 1, "friske vindstød (" + Math.round(gust) + " m/s): vær forsigtig ved løft og med paneler", "m"); up(t, 1, "mærkbar sidevind (" + Math.round(gust) + " m/s) med høj last", "t"); }
    if (rain != null && rain >= 8) { up(m, 2, "meget regn (" + Math.round(rain) + " mm): udendørs montage og elarbejde bør udskydes", "m"); up(t, 1, "kraftig regn: længere bremselængde, dæk gods", "t"); }
    else if (rain != null && rain >= 2) { up(m, 1, "regn (" + Math.round(rain) + " mm): dæk fundament og el", "m"); }
    if (snow != null && snow >= 2) { up(m, 2, "sne (" + Math.round(snow) + " cm): glat adgang og fundament", "m"); up(t, 2, "snefald: regn med forsinkelser og glatte veje", "t"); }
    if (tmin != null && tmin <= 0) { up(m, tmin <= -3 ? 2 : 1, "frost (" + Math.round(tmin) + "°): vand i spa og rør fryser, undgå fyldning og tætning/limning", "m"); up(t, 1, "risiko for glatte veje om morgenen", "t"); }
    const lvl = (n) => (n === 2 ? "rød" : n === 1 ? "gul" : "grøn");
    return { tmax, tmin, rain, snow, wind, gust, montage: { niveau: lvl(mLvl), tekst: m.length ? m.join("; ") + "." : "gode forhold." }, transport: { niveau: lvl(tLvl), tekst: t.length ? t.join("; ") + "." : "ingen vejrhindringer." } };
  }

  const clip = (s, n) => { s = String(s == null ? "" : s).replace(/[\r\n\u0000-\u001f]+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };

  /* ---------- Oplæsning: vælg bedste danske stemme (gratis, browserens egne stemmer) ---------- */
  // Naturlige/neurale stemmer (fx Edge "Microsoft Christel Online (Natural)") scorer højest, så de vælges automatisk.
  function voiceScore(v) {
    const n = lc(v.name), l = lc(v.lang).replace("_", "-");
    if (!/^da(-|$)/.test(l) && !/danish|dansk/.test(n)) return -1;
    let s = 10;
    if (/natural|neural/.test(n)) s += 100;
    if (/online/.test(n)) s += 40;
    if (/christel|jeppe/.test(n)) s += 20;
    if (/google/.test(n)) s += 30;
    if (/microsoft/.test(n) && /online|natural/.test(n)) s += 10;
    if (/espeak|compact/.test(n)) s -= 8;
    if (v.localService === false) s += 5;
    return s;
  }
  function pickVoice(voices, prefName) {
    voices = voices || [];
    if (prefName) { const f = voices.find((v) => v.name === prefName); if (f) return f; }
    let best = null, bs = 0;
    for (const v of voices) { const s = voiceScore(v); if (s > bs) { best = v; bs = s; } }
    return best;
  }
  function danishVoices(voices) { return (voices || []).filter((v) => voiceScore(v) >= 0).sort((a, b) => voiceScore(b) - voiceScore(a)); }

  return { pickVoice, danishVoices, voiceScore, scoreMail, urgent, findFolder, isDeletedName, ruleMatches, proposePiles, learnHabits, habitPiles, hourHistogram, byFolder, analyzeStyle, parseReport, briefText, weatherAdvice, clip, fromOf };
});
