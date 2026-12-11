/* Graph-lag med indbygget sikkerhedshvidliste.
 * Altid tilladt: GET under /me.
 * Kun hvis allowMove=true (valgfri funktion, kræver Mail.ReadWrite): POST /me/messages/{id}/move og POST /me/mailFolders.
 * ALDRIG tilladt, uanset hvad: DELETE, PATCH, PUT, send, svar, videresend, flyt til Slettet post.
 * Hvidlisten er kode, ikke indstilling: kun en kodeændring kan åbne for mere. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./logic.js"));
  else root.GraphLib = factory(root.Logic);
})(typeof self !== "undefined" ? self : this, function (Logic) {
  "use strict";
  const BASE = "https://graph.microsoft.com/v1.0";
  const MOVE_RE = /^\/me\/messages\/[^/?#]+\/move$/;

  function check(method, path, body, ctx) {
    const p = path.split("?")[0];
    if (/\.\.|%2e|\/\/|\\|%2f|%5c/i.test(p)) throw new Error("Blokeret: ugyldig sti");
    if (method === "GET") { if (!/^\/me(\/|\?|$)/.test(path)) throw new Error("Blokeret: GET uden for /me"); return; }
    if (!ctx.allowMove) throw new Error("Blokeret af sikkerhedsregel: " + method + " " + p + " (kun læsning er slået til)");
    if (method === "POST" && MOVE_RE.test(p)) {
      if (!body || typeof body.destinationId !== "string" || !body.destinationId) throw new Error("Blokeret: flyt uden destinationId");
      if (ctx.deletedIds.has(body.destinationId) || /^(deleteditems|recoverableitemsdeletions)$/i.test(body.destinationId)) throw new Error("Blokeret: flytning til Slettet post er forbudt");
      return;
    }
    if (method === "POST" && p === "/me/mailFolders") {
      if (!body || typeof body.displayName !== "string" || !body.displayName.trim() || Object.keys(body).some((k) => k !== "displayName")) throw new Error("Blokeret: ugyldig mappeoprettelse");
      if (Logic.isDeletedName(body.displayName)) throw new Error("Blokeret: mappenavn ligner Slettet post");
      return;
    }
    if (method === "POST" && p === "/me/messages") { // kun en rapport-kladde: aldrig modtagere, aldrig afsendelse
      const ok = body && typeof body.subject === "string" && /^\[Saga-rapport\]/.test(body.subject) && !body.toRecipients && !body.ccRecipients && !body.bccRecipients && Object.keys(body).every((k) => k === "subject" || k === "body");
      if (!ok) throw new Error("Blokeret: kun [Saga-rapport]-kladder uden modtagere må oprettes");
      return;
    }
    throw new Error("Blokeret af sikkerhedsregel: " + method + " " + p);
  }

  function createGraph(opts) {
    const f = opts.fetchImpl || fetch.bind(globalThis), base = opts.base || BASE;
    const ctx = { allowMove: !!opts.allowMove, deletedIds: new Set() };
    const log = [];
    async function call(method, path, body, headers) {
      check(method, path, body, ctx);
      log.push(method + " " + path.split("?")[0]);
      for (let attempt = 0; ; attempt++) {
        const res = await f(base + path, {
          method,
          headers: Object.assign({ Authorization: "Bearer " + (await opts.getToken()), Prefer: 'outlook.timezone="Europe/Copenhagen"' }, body ? { "Content-Type": "application/json" } : {}, headers || {}),
          body: body ? JSON.stringify(body) : undefined,
        });
        if (res.status === 429 && attempt < 2) { await new Promise((r) => setTimeout(r, Math.min(5000, (+res.headers.get("Retry-After") || 1) * 1000))); continue; }
        if (!res.ok) throw new Error("Graph " + res.status + " " + path.split("?")[0] + ": " + (await res.text()).slice(0, 200));
        return res.status === 204 ? null : res.json();
      }
    }
    const get = (p, h) => call("GET", p, null, h);
    async function getAll(path, max, h) {
      let out = [], url = path;
      while (url && out.length < (max || 200)) {
        const r = await get(url, h); out = out.concat(r.value || []);
        url = r["@odata.nextLink"] ? r["@odata.nextLink"].replace(base, "") : null;
      }
      return out.slice(0, max || 200);
    }
    async function init() { // lær Slettet post-id'er at kende, så de kan blokeres
      try { const d = await get("/me/mailFolders/deleteditems?$select=id"); if (d && d.id) ctx.deletedIds.add(d.id); } catch (e) { /* ikke kritisk: navnetjek findes også */ }
      try { const d = await get("/me/mailFolders/recoverableitemsdeletions?$select=id"); if (d && d.id) ctx.deletedIds.add(d.id); } catch (e) { /* */ }
    }
    return { call, get, getAll, init, log, allowMove: ctx.allowMove, _ctx: ctx };
  }

  /* ---------- Hentning ---------- */
  const MSG_SEL = "id,subject,from,receivedDateTime,isRead,importance,flag,hasAttachments,parentFolderId,bodyPreview,webLink";

  // Flad mappeliste med sti ("Kunder/Hansen"). Begrænset antal kald.
  async function loadFolders(g, maxCalls) {
    let calls = maxCalls || 60;
    const out = [];
    async function walk(parentPath, path) {
      if (calls-- <= 0) return;
      const list = await g.getAll(path + (path.includes("?") ? "&" : "?") + "$top=100&$select=id,displayName,childFolderCount,unreadItemCount,totalItemCount", 400);
      for (const f of list) {
        const full = parentPath ? parentPath + "/" + f.displayName : f.displayName;
        out.push({ id: f.id, displayName: f.displayName, path: full, unread: f.unreadItemCount || 0, total: f.totalItemCount || 0 });
        if (f.childFolderCount > 0) await walk(full, "/me/mailFolders/" + f.id + "/childFolders");
      }
    }
    await walk("", "/me/mailFolders");
    return out;
  }

  async function loadOverview(g, cfg, now) {
    now = now || new Date();
    const s0 = new Date(now); s0.setHours(0, 0, 0, 0);
    const [me, inbox, msgs, cal, drafts] = await Promise.all([
      g.get("/me?$select=displayName,givenName,userPrincipalName"),
      g.get("/me/mailFolders/inbox?$select=unreadItemCount,totalItemCount"),
      g.getAll("/me/mailFolders/inbox/messages?$top=100&$orderby=receivedDateTime desc&$select=" + MSG_SEL, 100),
      g.get("/me/calendarView?startDateTime=" + s0.toISOString() + "&endDateTime=" + new Date(s0.getTime() + 864e5).toISOString() + "&$orderby=start/dateTime&$top=20&$select=subject,start,end,location,isOnlineMeeting"),
      g.getAll("/me/mailFolders/drafts/messages?$top=50&$orderby=lastModifiedDateTime desc&$select=id,subject,toRecipients,bodyPreview,webLink,lastModifiedDateTime,isDraft", 50).then((l) => l.filter((d) => d.isDraft !== false)),
    ]);
    const prof = (cfg.profiles || {})[String(me.userPrincipalName || "").toLowerCase()] || {};
    cfg = Object.assign({}, cfg, prof); // personlige VIP/nøgleord pr. bruger (config.js: profiles)
    const haster = Logic.urgent(msgs, cfg, 6, now.getTime()).map((o) => ({
      id: o.m.id, fra: Logic.fromOf(o.m).name || Logic.fromOf(o.m).address, adresse: Logic.fromOf(o.m).address, emne: o.m.subject || "(uden emne)", hvorfor: o.why, modtaget: o.m.receivedDateTime, link: o.m.webLink,
    }));
    return {
      navn: me.givenName || me.displayName, fuldtNavn: me.displayName, upn: me.userPrincipalName,
      ulaeste: inbox.unreadItemCount, i_alt: inbox.totalItemCount, i_dag: msgs.filter((m) => new Date(m.receivedDateTime) >= s0).length,
      haster, inbox: msgs, cfgUsed: cfg,
      moeder: (cal.value || []).map((x) => ({ emne: x.subject, start: x.start.dateTime.slice(11, 16), slut: x.end && x.end.dateTime.slice(11, 16), sted: (x.location && x.location.displayName) || (x.isOnlineMeeting ? "Teams" : "") })),
      kladder: drafts.length, kladdeliste: drafts.map((d) => ({ id: d.id, emne: d.subject || "(uden emne)", til: (d.toRecipients || []).map((r) => r.emailAddress.name || r.emailAddress.address).join(", "), udkast: d.bodyPreview, link: d.webLink, ændret: d.lastModifiedDateTime })),
    };
  }

  const q = (s) => String(s).replace(/'/g, "''");
  async function loadPerson(g, address) {
    const a = q(address);
    const [fra, til] = await Promise.all([
      g.getAll("/me/messages?$filter=from/emailAddress/address eq '" + a + "'&$top=25&$select=" + MSG_SEL, 25),
      g.getAll("/me/messages?$filter=toRecipients/any(r:r/emailAddress/address eq '" + a + "')&$top=15&$select=id,subject,receivedDateTime,sentDateTime,parentFolderId", 15).catch(() => []),
    ]);
    const tl = fra.map((m) => ({ t: m.receivedDateTime, dir: "fra", emne: m.subject, ulaest: !m.isRead, link: m.webLink, vedhæftning: m.hasAttachments }))
      .concat(til.map((m) => ({ t: m.sentDateTime || m.receivedDateTime, dir: "til", emne: m.subject })))
      .filter((x) => x.t).sort((x, y) => new Date(y.t) - new Date(x.t));
    return { adresse: address, navn: fra[0] ? Logic.fromOf(fra[0]).name : address, antalFra: fra.length, ulaeste: fra.filter((m) => !m.isRead).length, seneste: tl[0] ? tl[0].t : null, tidslinje: tl.slice(0, 10) };
  }

  async function loadSent(g, n) {
    return g.getAll("/me/mailFolders/sentitems/messages?$top=" + (n || 30) + "&$orderby=sentDateTime desc&$select=id,subject,bodyPreview,body", n || 30, { Prefer: 'outlook.body-content-type="text"' });
  }

  // Mails modtaget siden 'since' i alle mapper (kun lette felter)
  async function loadSince(g, since, max) {
    return g.getAll("/me/messages?$filter=receivedDateTime ge " + since.toISOString() + "&$top=100&$select=id,receivedDateTime,parentFolderId,isRead", max || 500);
  }

  async function findReport(g, subjectTag) {
    const t = q(subjectTag || "[Alma-rapport]");
    const r = await g.get("/me/messages?$search=\"" + t.replace(/"/g, "") + "\"&$top=5&$select=id,subject,receivedDateTime,body", { ConsistencyLevel: "eventual" }).catch(() => ({ value: [] }));
    return (r.value || []).filter((m) => (m.subject || "").includes(subjectTag || "[Alma-rapport]")).sort((a, b) => new Date(b.receivedDateTime) - new Date(a.receivedDateTime))[0] || null;
  }

  /* ---------- Handlinger (kun hvis allowMove) ---------- */
  async function createFolder(g, name) { return g.call("POST", "/me/mailFolders", { displayName: name }); }
  async function saveReportDraft(g, subject, html) { return g.call("POST", "/me/messages", { subject, body: { contentType: "html", content: html } }); }
  // Læser afsendere i dine egne mapper (kun læsning) for at lære, hvor mails fra hver afsender plejer at ligge.
  async function loadHabits(g, folders) {
    const sys = /^(indbakke|inbox|kladder|drafts|sendt post|sendte elementer|sent items|slettet post|slettede elementer|deleted items|uønsket mail|uønsket e-mail|junk email|junk e-mail|spam|udbakke|outbox|arkiv|archive)$/i;
    const fl = (folders || []).filter((f) => !sys.test(f.displayName) && f.total !== 0).slice(0, 40), samples = [];
    for (let i = 0; i < fl.length; i += 4) {
      await Promise.all(fl.slice(i, i + 4).map(async (f) => {
        try {
          const r = await g.get("/me/mailFolders/" + encodeURIComponent(f.id) + "/messages?$top=40&$select=from&$orderby=receivedDateTime desc");
          for (const m of r.value || []) { const a = m.from && m.from.emailAddress && m.from.emailAddress.address; if (a) samples.push({ addr: a, folderId: f.id, folderPath: f.path }); }
        } catch (e) { /* en mappe der ikke kan læses, springes over */ }
      }));
    }
    return Logic.learnHabits(samples);
  }
    async function moveMessage(g, id, destinationId) { return g.call("POST", "/me/messages/" + encodeURIComponent(id) + "/move", { destinationId }); }

  return { createGraph, check, loadFolders, loadOverview, loadPerson, loadSent, loadSince, findReport, createFolder, moveMessage, saveReportDraft, loadHabits, MSG_SEL };
});
