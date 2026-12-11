/* Saga Runde 1: ren logik (ingen DOM, ingen netværk). Bruges i browseren (window.Saga) og i testene (require).
 * Indhold: virksomheder, fem tilstande, "venter på svar", postkasse-nulstilling, opfølgningsflag, aftenlukning, journal. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./logic.js"));
  else root.Saga = factory(root.Logic);
})(typeof self !== "undefined" ? self : this, function (Logic) {
  "use strict";
  const lc = (s) => String(s == null ? "" : s).toLowerCase();
  const DAY = 864e5;

  /* ---------- Virksomheder ---------- */
  // company = { id, name, domains: ["firma.dk"], keywords: ["ord"], color }
  const domainOf = (a) => { const m = lc(a).match(/@([^@\s>]+)$/); return m ? m[1] : ""; };
  const domMatch = (dom, list) => (list || []).some((d) => { d = lc(d).replace(/^@/, "").trim(); return d && (dom === d || dom.endsWith("." + d)); });
  // side "from": afsenderen bestemmer. side "to": modtagerne bestemmer (sendte mails).
  function companyOf(m, companies, side) {
    const cs = companies || []; if (!cs.length) return null;
    const addrs = side === "to" ? (m.toRecipients || []).map((r) => lc(r.emailAddress && r.emailAddress.address)) : [lc(Logic.fromOf(m).address)];
    for (const c of cs) if (addrs.some((a) => domMatch(domainOf(a), c.domains))) return c.id;
    const text = lc(m.subject) + " " + lc(Logic.fromOf(m).name);
    for (const c of cs) if ((c.keywords || []).some((k) => { k = lc(k).trim(); return k && text.includes(k); })) return c.id;
    return null;
  }
  const splitList = (s) => String(s || "").split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
  const slug = (s) => lc(s).replace(/[^a-z0-9æøå]+/g, "-").replace(/^-|-$/g, "") || "virksomhed";
  function makeCompany(name, domains, keywords, existing) {
    name = String(name || "").trim().slice(0, 60); if (!name) return null;
    let id = slug(name), n = 2; const ids = new Set((existing || []).map((c) => c.id)); while (ids.has(id)) id = slug(name) + "-" + n++;
    return { id, name, domains: splitList(domains).map((d) => lc(d).replace(/^@/, "")), keywords: splitList(keywords).slice(0, 20), color: ["#22d3ee", "#a78bfa", "#f472b6", "#fbbf24", "#34d399", "#60a5fa", "#fb923c", "#e879f9", "#a3e635"][(existing || []).length % 9] };
  }

  /* ---------- "Rør aldrig" ---------- */
  function touchesNever(m, terms) {
    const t = (terms || []).map(lc).map((x) => x.trim()).filter(Boolean); if (!t.length) return false;
    const hay = lc(m.subject) + " " + lc(Logic.fromOf(m).address) + " " + lc(Logic.fromOf(m).name);
    return t.some((x) => hay.includes(x));
  }

  /* ---------- Fem tilstande (B1) ---------- */
  const STATES = ["Gør", "Svar", "Venter", "Læs", "Arkivér"];
  const catName = (s) => "Saga: " + s;
  const isSagaCat = (c) => /^Saga: /.test(String(c));
  const hasSagaCat = (m) => (m.categories || []).some(isSagaCat);
  const NOISE = /no-?reply|donotreply|nyhedsbrev|newsletter|mailchimp|notification|mailer-daemon/;
  const RECEIPT = /ordrebekræftelse|order confirmation|kvittering|receipt|trackingnummer|din pakke|leveringsbekræftelse/;
  const FYI = /til orientering|\bfyi\b|referat|rapport|opsummering|webinar|katalog|nyhedsbrev|newsletter/;
  const ACTION = /betal|godkend|underskriv|signér|bekræft|frist|deadline|senest|forfald|bestil|haster|inden kl/;
  const QUESTION = /\?|kan du|kan i |har du|har i |hvornår|vil du|vil i |please|could you|hvad synes/;
  // Returnerer { state, why } eller null (usikker: intet gættes)
  function triage(m, cfg, now) {
    const w = lc(Logic.fromOf(m).name + " " + Logic.fromOf(m).address), subj = lc(m.subject), body = lc(m.bodyPreview), text = subj + " " + body;
    const sc = Logic.scoreMail(m, cfg, now);
    if (NOISE.test(w)) return RECEIPT.test(text) ? { state: "Arkivér", why: "kvittering/ordre fra automatisk afsender" } : FYI.test(text) ? { state: "Læs", why: "nyhedsbrev/orientering" } : { state: "Arkivér", why: "automatisk afsender" };
    if (RECEIPT.test(subj)) return { state: "Arkivér", why: "kvittering" };
    if (ACTION.test(text)) return { state: "Gør", why: "handlingsord i mailen" };
    if (QUESTION.test(text) || sc.why.includes("VIP") || sc.why.includes("vigtig")) return { state: "Svar", why: sc.why.includes("VIP") ? "VIP" : sc.why.includes("vigtig") ? "markeret vigtig" : "stiller et spørgsmål" };
    if (FYI.test(text)) return { state: "Læs", why: "orientering" };
    return null;
  }
  // msgs: indbakke-mails. opts: { cfg, companies, never, now, company ("" = alle), ownDomains }
  function planTriage(msgs, opts) {
    const o = opts || {}, items = [], skipped = { never: 0, har: 0, usikker: 0, andenVirksomhed: 0 }, count = {};
    for (const m of msgs || []) {
      if (hasSagaCat(m)) { skipped.har++; continue; }
      if (touchesNever(m, o.never)) { skipped.never++; continue; }
      if (o.company) { const c = companyOf(m, o.companies, "from"); if ((o.company === "_andet" ? c : c !== o.company)) { skipped.andenVirksomhed++; continue; } }
      const t = triage(m, o.cfg, o.now); if (!t) { skipped.usikker++; continue; }
      const prev = (m.categories || []).filter((c) => !isSagaCat(c));
      items.push({ kind: "cat", id: m.id, state: t.state, why: t.why, fra: Logic.fromOf(m).name || Logic.fromOf(m).address, emne: m.subject || "(uden emne)", company: companyOf(m, o.companies, "from"), prev: m.categories || [], next: prev.concat([catName(t.state)]) });
      count[t.state] = (count[t.state] || 0) + 1;
    }
    return { items, skipped, count };
  }

  /* ---------- Venter på svar (D1) ---------- */
  // sent: sendte mails {id, conversationId, toRecipients, sentDateTime, subject, webLink, flag, categories}
  // received: modtagne mails {conversationId, from, receivedDateTime}
  function awaitingReply(sent, received, opts) {
    const o = opts || {}, now = o.now || Date.now(), me = lc(o.me), minDays = o.minDays == null ? 5 : o.minDays;
    const lastIn = {};
    for (const r of received || []) {
      if (!r.conversationId || lc(Logic.fromOf(r).address) === me) continue;
      const t = +new Date(r.receivedDateTime); if (!(lastIn[r.conversationId] >= t)) lastIn[r.conversationId] = t;
    }
    const latest = {};
    for (const s of sent || []) {
      if (!s.conversationId || !(s.toRecipients || []).length) continue;
      const t = +new Date(s.sentDateTime); if (!latest[s.conversationId] || t > +new Date(latest[s.conversationId].sentDateTime)) latest[s.conversationId] = s;
    }
    const out = [];
    for (const s of Object.values(latest)) {
      const t = +new Date(s.sentDateTime), days = Math.floor((now - t) / DAY);
      if (days < minDays || (lastIn[s.conversationId] && lastIn[s.conversationId] > t)) continue;
      if ((s.categories || []).includes(catName("Afsluttet"))) continue;
      if (touchesNever({ subject: s.subject, from: { emailAddress: { address: (s.toRecipients[0].emailAddress || {}).address, name: "" } } }, o.never)) continue;
      out.push({ id: s.id, conversationId: s.conversationId, emne: s.subject || "(uden emne)", til: s.toRecipients.map((r) => (r.emailAddress && (r.emailAddress.name || r.emailAddress.address)) || "").filter(Boolean), sendt: s.sentDateTime, dage: days, link: s.webLink, flagged: !!(s.flag && s.flag.flagStatus === "flagged"), prevFlag: s.flag || { flagStatus: "notFlagged" }, company: companyOf(s, o.companies, "to"), prev: s.categories || [] });
    }
    return out.sort((a, b) => b.dage - a.dage);
  }

  /* ---------- Opfølgningsflag (D2) ---------- */
  const pad = (n) => String(n).padStart(2, "0");
  const ymd = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  function flagBody(days, now) {
    const d0 = new Date(now || Date.now()), due = new Date(d0.getTime() + days * DAY), tz = "Europe/Copenhagen";
    return { flag: { flagStatus: "flagged", startDateTime: { dateTime: ymd(d0) + "T09:00:00", timeZone: tz }, dueDateTime: { dateTime: ymd(due) + "T09:00:00", timeZone: tz } } };
  }
  const clearFlagBody = () => ({ flag: { flagStatus: "notFlagged" } });
  // Gendan den tidligere markering (kun felter hvidlisten tillader)
  function restoreFlagBody(prev) {
    if (!prev || prev.flagStatus !== "flagged") return clearFlagBody();
    const b = { flagStatus: "flagged" };
    if (prev.startDateTime) b.startDateTime = prev.startDateTime; if (prev.dueDateTime) b.dueDateTime = prev.dueDateTime;
    return { flag: b };
  }
  const flagDue = (m) => (m.flag && m.flag.dueDateTime && m.flag.dueDateTime.dateTime ? new Date(m.flag.dueDateTime.dateTime.slice(0, 19)) : null);

  /* ---------- Postkasse-nulstilling (B4) ---------- */
  // old: indbakke-mails ældre end cutoff. sentConvIds: samtaler du selv har skrevet i inden for perioden = aktive tråde.
  function planReset(old, opts) {
    const o = opts || {}, active = new Set(o.sentConvIds || []), items = [], skipped = { hard: 0, aktiv: 0, never: 0, andenVirksomhed: 0 };
    for (const m of old || []) {
      if (Logic.scoreMail(m, o.cfg, o.now).hard) { skipped.hard++; continue; }
      if (m.conversationId && active.has(m.conversationId)) { skipped.aktiv++; continue; }
      if (touchesNever(m, o.never)) { skipped.never++; continue; }
      if (o.company) { const c = companyOf(m, o.companies, "from"); if ((o.company === "_andet" ? c : c !== o.company)) { skipped.andenVirksomhed++; continue; } }
      items.push({ kind: "move", id: m.id, from: m.parentFolderId, fra: Logic.fromOf(m).name || Logic.fromOf(m).address, emne: m.subject || "(uden emne)", modtaget: m.receivedDateTime, company: companyOf(m, o.companies, "from") });
    }
    return { items, skipped };
  }

  /* ---------- Overblik pr. virksomhed (A2) ---------- */
  function perCompany(inbox, waiting, companies, cfg, now) {
    const rows = {}, key = (c) => c || "_andet";
    const row = (c) => rows[key(c)] || (rows[key(c)] = { id: key(c), ulaeste: 0, kraever: 0, aeldste: null, venter: 0, total: 0 });
    for (const m of inbox || []) {
      const r = row(companyOf(m, companies, "from")); r.total++;
      if (!m.isRead) { r.ulaeste++; const t = +new Date(m.receivedDateTime); if (r.aeldste == null || t < r.aeldste) r.aeldste = t; }
      if (!m.isRead && Logic.scoreMail(m, cfg, now).s > 0) r.kraever++;
    }
    for (const w of waiting || []) row(w.company).venter++;
    return rows;
  }

  /* ---------- Aftenlukning (A4) ---------- */
  function closing(o) {
    const now = o.now || Date.now(), d0 = new Date(now); d0.setHours(0, 0, 0, 0);
    const today = (o.journal || []).filter((j) => j.ts >= +d0 && j.result === "ok");
    const done = { flyttet: today.filter((j) => j.action === "flyttet").length, kategorier: today.filter((j) => j.action === "kategori").length, opfoelgning: today.filter((j) => j.action === "opfølgning").length };
    const overdueWaiting = (o.waiting || []).filter((w) => w.dage >= (o.waitDays || 5));
    const overdueFlags = (o.flagged || []).filter((m) => { const d = flagDue(m); return d && +d <= now + DAY - 1; });
    const vipUnread = (o.inbox || []).filter((m) => !m.isRead && Logic.scoreMail(m, o.cfg, now).s >= 4);
    const tomorrow = (o.tomorrow || []).slice(0, 8);
    const top = [];
    for (const m of overdueFlags.slice(0, 2)) top.push("Følg op: " + Logic.clip(m.subject, 60));
    for (const w of overdueWaiting.slice(0, 2)) top.push("Ingen svar endnu (" + w.dage + " dage): " + Logic.clip(w.emne, 60));
    for (const m of vipUnread.slice(0, 2)) top.push("Besvar " + (Logic.fromOf(m).name || Logic.fromOf(m).address) + ": " + Logic.clip(m.subject, 60));
    if (tomorrow[0]) top.push("Første møde kl. " + tomorrow[0].start + ": " + tomorrow[0].emne);
    return { done, overdueWaiting, overdueFlags, vipUnread, tomorrow, top3: top.slice(0, 3) };
  }
  function closingText(c, navn) {
    const p = ["Aftenlukning for " + navn + "."];
    p.push("I dag har Saga flyttet " + c.done.flyttet + " mails, sat " + c.done.kategorier + " kategorier og " + c.done.opfoelgning + " opfølgninger. Intet er slettet.");
    p.push(c.overdueWaiting.length ? c.overdueWaiting.length + " mails venter på svar fra andre." : "Intet venter på svar fra andre.");
    if (c.overdueFlags.length) p.push(c.overdueFlags.length + " markeringer forfalder i dag eller er overskredet.");
    if (c.vipUnread.length) p.push(c.vipUnread.length + " ulæste fra VIP eller vigtige afsendere.");
    if (c.top3.length) p.push("I morgen først: " + c.top3.join("; ") + ".");
    return p.join(" ");
  }

  /* ---------- Journal (F1) ---------- */
  // Én post pr. handling. Gemmer kun metadata (afsender, emne), aldrig mailens indhold.
  // { id, ts, action, source, company, fra, emne, detail, result: "ok"|"fejl"|"tørkørsel"|"fortrudt", undo, undone }
  const ACTIONS = ["flyttet", "kategori", "opfølgning", "fortryd", "tørkørsel", "pause", "fejl"];
  function createJournal(store, opts) {
    const o = opts || {}, max = o.max || 5000, keepDays = o.keepDays || 730, KEY = o.key || "saga.journal.v2";
    const read = () => { const a = store.get(KEY, []); return Array.isArray(a) ? a : []; };
    let seq = 0;
    const mk = (e, now) => {
      const entry = Object.assign({ id: "j" + now.toString(36) + (++seq).toString(36) + Math.random().toString(36).slice(2, 5), ts: now, result: "ok", source: "knap" }, e);
      for (const k of ["fra", "emne", "detail"]) if (entry[k] != null) entry[k] = String(entry[k]).replace(/[\u0000-\u001f]+/g, " ").slice(0, 200);
      return entry;
    };
    return {
      add(e) { return this.addMany([e])[0]; },
      addMany(list) { // én skrivning for hele puljen
        const now = o.now ? o.now() : Date.now(), entries = (list || []).map((e) => mk(e, now)), cutoff = now - keepDays * DAY;
        if (entries.length) store.set(KEY, read().filter((x) => x.ts >= cutoff).concat(entries).slice(-max));
        return entries;
      },
      all: read,
      patch(id, p) { const a = read(), e = a.find((x) => x.id === id); if (e) { Object.assign(e, p); store.set(KEY, a); } return e; },
      query(f) { return query(read(), f); },
    };
  }
  function query(list, f) {
    f = f || {}; const q = lc(f.q).trim();
    return (list || []).filter((e) => (!f.since || e.ts >= f.since) && (!f.until || e.ts < f.until) && (!f.company || (f.company === "_andet" ? !e.company : e.company === f.company)) && (!f.action || e.action === f.action) &&
      (!q || lc([e.fra, e.emne, e.detail, e.action].join(" ")).includes(q))).sort((a, b) => b.ts - a.ts);
  }
  const csvCell = (v) => { let s = String(v == null ? "" : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; }; // undgå formel-indsprøjtning i Excel
  function toCSV(list, companyName) {
    const head = ["Tidspunkt", "Handling", "Udløst af", "Virksomhed", "Afsender/modtager", "Emne", "Detalje", "Resultat", "Fortrudt"];
    return "﻿" + [head].concat((list || []).map((e) => [new Date(e.ts).toISOString(), e.action, e.source, (companyName && companyName(e.company)) || e.company || "", e.fra, e.emne, e.detail, e.result, e.undone ? "ja" : ""])).map((r) => r.map(csvCell).join(";")).join("\r\n");
  }
  const toJSONL = (list) => (list || []).map((e) => JSON.stringify(e)).join("\n");

  /* ---------- Fortryd ---------- */
  // Giver {method, path, body} for at rulle en journalpost tilbage, eller null hvis den ikke kan fortrydes.
  function undoRequest(e) {
    if (!e || e.undone || e.result !== "ok" || !e.undo) return null;
    const u = e.undo;
    if (u.kind === "move" && u.id && u.to) return { method: "POST", path: "/me/messages/" + encodeURIComponent(u.id) + "/move", body: { destinationId: u.to } };
    if (u.kind === "cats" && u.id) return { method: "PATCH", path: "/me/messages/" + encodeURIComponent(u.id), body: { categories: u.prev || [] } };
    if (u.kind === "flag" && u.id) return { method: "PATCH", path: "/me/messages/" + encodeURIComponent(u.id), body: restoreFlagBody(u.prev) };
    return null;
  }

  return { STATES, catName, isSagaCat, hasSagaCat, companyOf, makeCompany, splitList, touchesNever, triage, planTriage, awaitingReply, flagBody, clearFlagBody, restoreFlagBody, flagDue, planReset, perCompany, closing, closingText, createJournal, query, toCSV, toJSONL, undoRequest, ACTIONS, domainOf };
});
