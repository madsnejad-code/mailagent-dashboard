/* DEMO-tilstand: falsk Graph (fetch-niveau) + falsk agent. Alle data er fiktive (Spa Kompagniet-eksempler).
 * Samme kode som i produktion kører mod den: graph.js (inkl. sikkerhedshvidliste), logic.js, UI.
 * Bruges til: demo uden login (/?demo=1), og til automatiske tests. */
(function () {
  "use strict";
  const H = 36e5, D = 24 * H;

  function create(opts) {
    opts = opts || {};
    const now = opts.now ? +opts.now : Date.now();
    const ago = (h) => new Date(now - h * H).toISOString();
    let nid = 100;
    const F = [
      { id: "F-inbox", displayName: "Indbakke", wk: "inbox" }, { id: "F-drafts", displayName: "Kladder", wk: "drafts" },
      { id: "F-sent", displayName: "Sendt post", wk: "sentitems" }, { id: "F-del", displayName: "Slettet post", wk: "deleteditems" },
      { id: "F-lev", displayName: "Leverandører" }, { id: "F-rek", displayName: "Reklamationer" }, { id: "F-web", displayName: "Webshop" },
      { id: "F-mon", displayName: "Montører" }, { id: "F-nyh", displayName: "Nyhedsbreve" },
      { id: "F-kunder", displayName: "Kunder", childFolderCount: 1 }, { id: "F-kunder-b2b", displayName: "B2B", parent: "F-kunder" },
    ];
    const P = (n, a) => ({ emailAddress: { name: n, address: a } });
    const M = (fo, fromN, fromA, subj, h, o) => Object.assign({ id: "AAMk-" + (++nid), conversationId: "C-" + nid, categories: [], parentFolderId: fo, from: P(fromN, fromA), subject: subj, receivedDateTime: ago(h), sentDateTime: ago(h), isRead: false, importance: "normal", flag: { flagStatus: "notFlagged" }, hasAttachments: false, bodyPreview: "", webLink: "https://outlook.office.com/mail/id/demo", toRecipients: [P("Tina", "tina@spakompagniet.example")] }, o || {});
    const msgs = [
      M("F-inbox", "Kirsten Hansen", "kirsten.hansen@example.com", "Reklamation: swimspa Aqua 420 mister vand", 1.2, { bodyPreview: "Hej, vandet falder ca. 3 cm om dagen. Vi har gæster i weekenden…", importance: "high" }),
      M("F-inbox", "Nordic Sauna A/S", "ordre@nordicsauna.example", "Levering forsinket: ordre 4471 (3 saunaer)", 1.8, { bodyPreview: "Desværre er leveringen forsinket 5 hverdage. Vi tilbyder 5 % rabat." }),
      M("F-inbox", "Revisor Poulsen", "poulsen@revision.example", "Årsafslutning: bekræft kvartaltal inden kl. 12", 2.5, { bodyPreview: "Kan du bekræfte tallene før middag?" }),
      M("F-inbox", "Sommerhusudlejning Nord", "info@sommerhusnord.example", "Forespørgsel: 8 hot tubs inkl. installation", 3, { bodyPreview: "Vi ejer 40 sommerhuse og ønsker tilbud på 8 hot tubs.", hasAttachments: true }),
      M("F-inbox", "Morten Vestergaard", "morten@spakompagniet.example", "Til i dag: reklamationsmøde", 4, { isRead: true }),
      M("F-inbox", "Lars (montør)", "lars@spakompagniet.example", "Montørrapport: Aarhus, sauna 2 stk", 5, { isRead: true, bodyPreview: "Monteret og testet. Ingen bemærkninger." }),
      M("F-inbox", "Webshop", "noreply@spa-webshop.example", "Ordrebekræftelse #20931", 6),
      M("F-inbox", "Webshop", "noreply@spa-webshop.example", "Ordrebekræftelse #20932", 6.5),
      M("F-inbox", "Webshop", "noreply@spa-webshop.example", "Ordrebekræftelse #20933", 7),
      M("F-inbox", "Wellness Magasinet", "nyhedsbrev@wellnessmag.example", "Nyhedsbrev: Årets bedste hot tubs", 9),
      M("F-inbox", "Sauna Nyt", "newsletter@saunanyt.example", "Newsletter: vinterens trends", 10),
      M("F-inbox", "Spa Leverandørportal", "no-reply@spaparts.example", "Webinar: nye pumper 2027", 12),
      M("F-inbox", "PostNord", "noreply@postnord.example", "Din pakke er på vej: trackingnummer 55012", 8),
      M("F-inbox", "Bygma", "salg@bygma.example", "Tilbud på fundamentsplader", 20, { isRead: true }),
      M("F-inbox", "Jens Bank", "jens@bank.example", "Bank: renteændring på kassekredit", 30, { flag: { flagStatus: "flagged" } }),
      M("F-inbox", "Webshop", "noreply@spa-webshop.example", "Ordrebekræftelse #20925", 52),
      M("F-inbox", "Kunde Olsen", "olsen@example.com", "Tak for servicebesøget", 54, { isRead: true }),
      M("F-lev", "Nordic Sauna A/S", "ordre@nordicsauna.example", "Ordre 4471 afgivet", 24 * 12),
      M("F-lev", "Nordic Sauna A/S", "ordre@nordicsauna.example", "Ordre 4388 bekræftet", 24 * 30, { isRead: true }),
      M("F-lev", "Nordic Sauna A/S", "faktura@nordicsauna.example", "Faktura 8812", 24 * 40, { isRead: true }),
      M("F-rek", "Kirsten Hansen", "kirsten.hansen@example.com", "Billede af vandskade", 24 * 7, { isRead: true }),
      M("F-inbox", "Nordic Sauna A/S", "katalog@nordicsauna.example", "Katalog 2027 er klar", 13),
      M("F-inbox", "Fundament ApS", "a@fundament.example", "Info om fundamentplader", 14),
      M("F-inbox", "Fundament ApS", "b@fundament.example", "Datablad til plader", 15),
      M("F-inbox", "Fundament ApS", "c@fundament.example", "Nyt katalog 2027", 16),
      M("F-rek", "Kirsten Hansen", "kirsten.hansen@example.com", "Første mail om vandtab", 24 * 8, { isRead: true }),
      M("F-sent", "Tina", "tina@spakompagniet.example", "SV: Første mail om vandtab", 24 * 8 - 1, { toRecipients: [P("Kirsten Hansen", "kirsten.hansen@example.com")], isRead: true, body: { contentType: "text", content: "Hej Kirsten\n\nTak for din mail. Prøv at tjekke pumpepakningen, jeg sender en montør i morgen.\n\nMvh\nTina" } }),
      M("F-sent", "Tina", "tina@spakompagniet.example", "SV: Tilbud", 24 * 6, { toRecipients: [P("Bygma", "salg@bygma.example")], isRead: true, body: { contentType: "text", content: "Hej\n\nOK, send tilbuddet.\n\nMvh\nTina" } }),
      M("F-sent", "Tina", "tina@spakompagniet.example", "Levering uge 50", 24 * 5, { toRecipients: [P("Lars", "lars@spakompagniet.example")], isRead: true, body: { contentType: "text", content: "Lars, tre leveringer i morgen. Tak for hjælpen!\n\nMvh\nTina" } }),
      M("F-drafts", "Tina", "tina@spakompagniet.example", "SV: Reklamation: swimspa Aqua 420", 0.5, { toRecipients: [P("Kirsten Hansen", "kirsten.hansen@example.com")], isRead: true, bodyPreview: "Hej Kirsten, tak for din mail. Jeg har booket en montør til i morgen kl. 8–12 …" }),
      M("F-drafts", "Tina", "tina@spakompagniet.example", "SV: Forsinkelse ordre 4471", 0.4, { toRecipients: [P("Nordic Sauna A/S", "ordre@nordicsauna.example")], isRead: true, bodyPreview: "Hej, vi kan ikke acceptere 5 hverdage uden kompensation. Kan I tilbyde 8 % …" }),
    ];
    // Saga Runde 1: samtaler til "venter på svar" og postkasse-nulstilling
    msgs.push(
      M("F-sent", "Tina", "tina@spakompagniet.example", "Tilbud: 8 hot tubs til sommerhuse", 24 * 7, { conversationId: "C-sommer", toRecipients: [P("Sommerhusudlejning Nord", "info@sommerhusnord.example")], isRead: true }),
      M("F-sent", "Tina", "tina@spakompagniet.example", "Aftale om montage uge 51", 24 * 3, { conversationId: "C-montage", toRecipients: [P("Lars (montør)", "lars@spakompagniet.example")], isRead: true }),
      M("F-sent", "Tina", "tina@spakompagniet.example", "Spørgsmål om fundament", 24 * 6, { conversationId: "C-fund", toRecipients: [P("Fundament ApS", "a@fundament.example")], isRead: true }),
      M("F-inbox", "Fundament ApS", "a@fundament.example", "SV: Spørgsmål om fundament", 24 * 5, { conversationId: "C-fund", isRead: true }),
      M("F-inbox", "Gammel Leverandør", "salg@gammel.example", "Prisliste 2025", 24 * 70, { isRead: true }),
      M("F-inbox", "Gammel Kunde", "kunde@example.com", "Tak for sidst", 24 * 100, { isRead: true }),
      M("F-inbox", "Revisor Poulsen", "poulsen@revision.example", "Gammel årsrapport", 24 * 95, { isRead: true }),
      M("F-inbox", "Sommerhusudlejning Nord", "info@sommerhusnord.example", "Gammel forespørgsel", 24 * 80, { isRead: true, conversationId: "C-sommer" }),
      M("F-inbox", "Advokat Jensen", "jensen@advokat.example", "Juridisk: kontraktudkast", 24 * 65, { isRead: true })
    );
    const reportMail = M("F-inbox", "Mailagent", "tina@spakompagniet.example", "[Alma-rapport] i går", 14, { isRead: true, body: { contentType: "html", content: '<p>Dagsrapport</p><script type="application/json" id="alma-report">{"dato":"i går","gennemgaaet":241,"flyttet":{"Nyhedsbreve":74,"Ordrebekræftelser":41,"Leverandører":28,"Webshop":19,"Montører":14,"Reklamationer":7},"kladder":6,"sendt":4,"slettet":0,"resume":"Jeg flyttede 183 mails på plads og skrev 6 kladder. 4 blev sendt efter dit ok. Jeg slettede ingenting."}<\/script>' } });
    msgs.push(reportMail);
    const day = new Date(now).toISOString().slice(0, 10) + "T";
    const cal = [
      { subject: "Salgsmøde", start: { dateTime: day + "09:30:00" }, end: { dateTime: day + "10:30:00" }, location: { displayName: "Mødelokale" } },
      { subject: "Nordic Sauna", start: { dateTime: day + "11:00:00" }, end: { dateTime: day + "11:30:00" }, location: { displayName: "" }, isOnlineMeeting: true },
      { subject: "Reklamationer med Morten", start: { dateTime: day + "14:00:00" }, end: { dateTime: day + "14:45:00" }, location: { displayName: "Kontoret" } },
    ];
    const requests = []; // til test: hvad blev kaldt
    const fByWk = (k) => F.find((f) => f.wk === k || f.id === k);
    const cnt = (f) => ({ unreadItemCount: msgs.filter((m) => m.parentFolderId === f.id && !m.isRead).length, totalItemCount: msgs.filter((m) => m.parentFolderId === f.id).length });
    const fOut = (f) => Object.assign({ id: f.id, displayName: f.displayName, childFolderCount: f.childFolderCount || 0 }, cnt(f));
    const json = (o, st) => ({ ok: (st || 200) < 400, status: st || 200, headers: { get: () => null }, json: async () => o, text: async () => JSON.stringify(o) });
    const sortBy = (a, k) => a.slice().sort((x, y) => new Date(y[k]) - new Date(x[k]));
    const pick = (m) => m; // alle felter må gerne følge med

    async function fetchImpl(url, init) {
      init = init || {}; const method = init.method || "GET";
      const u = new URL(url), path = decodeURIComponent(u.pathname.replace("/v1.0", "")), qp = (k) => u.searchParams.get(k);
      requests.push(method + " " + path + (u.search ? "?" + u.search.slice(1, 80) : ""));
      let m;
      if (method === "POST" && (m = path.match(/^\/me\/messages\/(.+)\/move$/))) {
        const msg = msgs.find((x) => x.id === m[1]); const body = JSON.parse(init.body);
        if (!msg) return json({ error: "nf" }, 404); const nf = F.find((f) => f.id === body.destinationId) || fByWk(body.destinationId);
        if (!nf) return json({ error: "no folder" }, 404);
        msg.parentFolderId = nf.id; msg.id = "AAMk-moved-" + (++nid); return json(msg, 201);
      }
      if (method === "POST" && path === "/me/mailFolders") { const f = { id: "F-new-" + (++nid), displayName: JSON.parse(init.body).displayName }; F.push(f); return json(fOut(f), 201); }
      if (method === "POST" && path === "/me/messages") { const b = JSON.parse(init.body), dr = fByWk("drafts"); const d = { id: "AAMk-draft-" + (++nid), subject: b.subject, body: b.body, parentFolderId: dr.id, isRead: true, isDraft: true, receivedDateTime: new Date().toISOString(), sentDateTime: new Date().toISOString(), from: { emailAddress: { name: "Tina (demo)", address: "tina@spakompagniet.example" } }, toRecipients: [] }; msgs.push(d); return json(d, 201); }
      if (method === "PATCH" && (m = path.match(/^\/me\/messages\/([^/]+)$/))) {
        const msg = msgs.find((x) => x.id === m[1]); if (!msg) return json({ error: "nf" }, 404);
        const b = JSON.parse(init.body); if (b.categories) msg.categories = b.categories; if (b.flag) msg.flag = b.flag.flagStatus === "notFlagged" ? { flagStatus: "notFlagged" } : b.flag; return json(msg);
      }
      if (method !== "GET") return json({ error: "not supported in demo" }, 405);
      if (path === "/me") return json({ displayName: "Tina (demo)", givenName: "Tina", userPrincipalName: "tina@spakompagniet.example" });
      if (path === "/me/mailFolders") return json({ value: F.filter((f) => !f.parent).map(fOut) });
      if ((m = path.match(/^\/me\/mailFolders\/([^/]+)\/childFolders$/))) return json({ value: F.filter((f) => f.parent === m[1]).map(fOut) });
      if ((m = path.match(/^\/me\/mailFolders\/([^/]+)$/))) { const f = fByWk(m[1]); return f ? json(fOut(f)) : json({ error: "nf" }, 404); }
      if ((m = path.match(/^\/me\/mailFolders\/([^/]+)\/messages$/))) {
        const f = fByWk(m[1]); if (!f) return json({ error: "nf" }, 404);
        const k = f.wk === "drafts" ? "receivedDateTime" : f.wk === "sentitems" ? "sentDateTime" : "receivedDateTime";
        let rows = msgs.filter((x) => x.parentFolderId === f.id), fl = qp("$filter") || "", q2;
        if ((q2 = fl.match(/receivedDateTime lt (\S+)/))) rows = rows.filter((x) => new Date(x.receivedDateTime) < new Date(q2[1]));
        if ((q2 = fl.match(/sentDateTime ge (\S+)/))) rows = rows.filter((x) => new Date(x.sentDateTime) >= new Date(q2[1]));
        return json({ value: sortBy(rows, k).slice(0, +(qp("$top") || 100)).map(pick) });
      }
      if (path === "/me/calendarView") return json({ value: cal });
      if (path === "/me/messages") {
        let r = msgs.slice(); const flt = qp("$filter") || "", s = qp("$search");
        let mm;
        if ((mm = flt.match(/from\/emailAddress\/address eq '([^']+)'/))) r = r.filter((x) => x.from.emailAddress.address === mm[1]);
        else if ((mm = flt.match(/toRecipients\/any\(r:r\/emailAddress\/address eq '([^']+)'\)/))) r = r.filter((x) => (x.toRecipients || []).some((t) => t.emailAddress.address === mm[1]));
        else if (/flag\/flagStatus eq 'flagged'/.test(flt)) r = r.filter((x) => x.flag && x.flag.flagStatus === "flagged");
        else if ((mm = flt.match(/receivedDateTime ge (\S+)/))) r = r.filter((x) => new Date(x.receivedDateTime) >= new Date(mm[1]));
        if (s) r = r.filter((x) => (x.subject || "").toLowerCase().includes(s.replace(/"/g, "").toLowerCase()));
        return json({ value: sortBy(r, "receivedDateTime").slice(0, +(qp("$top") || 100)) });
      }
      return json({ error: "demo: ukendt sti " + path }, 404);
    }

    /* ---------- Falsk agent ---------- */
    const card = (title, lines, extra) => ({ type: "message", text: "", attachments: [{ contentType: "application/vnd.microsoft.card.adaptive", content: { type: "AdaptiveCard", body: [{ type: "TextBlock", text: title }].concat(lines.map((l) => ({ type: "TextBlock", text: l }))), actions: [{ type: "Action.Submit", title: "Godkend", data: Object.assign({ action: "approve" }, extra) }, { type: "Action.Submit", title: "Afvis", data: Object.assign({ action: "reject" }, extra) }] } }] });
    const say = (t) => ({ type: "message", text: t, conversation: { id: "demo-conv" } });
    const agent = {
      kind: "demo", ready: true, calls: () => agent._n, _n: 0, log: [], reset() {},
      async ask(text) {
        agent._n++; agent.log.push(text); await new Promise((r) => setTimeout(r, opts.agentDelay == null ? 350 : opts.agentDelay));
        const t = text.toLowerCase();
        if (/send/.test(t) && /kladde/.test(t)) return [say("Jeg kan sende kladden, men først skal du godkende."), card("Skal jeg køre værktøjet «Send mail»?", ["Til: kirsten.hansen@example.com", "Emne: SV: Reklamation: swimspa Aqua 420"], { tool: "send" })];
        if (/flyt/.test(t)) return [say("Jeg har denne plan klar. Intet er flyttet endnu."), card("Skal jeg køre «Flyt mail»?", ["Se listen i din besked"], { tool: "move" })];
        if (/kladde|svar/.test(t)) return [say("Her er et forslag:\n\nHej Kirsten\n\nTak for din mail. Jeg har booket en montør i morgen kl. 8–12. [udfyld: pumpepakning leveret?]\n\nMvh\nTina\n\nKladden ligger i Kladder. Intet er sendt.")];
        if (/briefing|haster/.test(t)) return [say("**Kort briefing (demo):** 3 mails kræver dig: Hansen (reklamation), Nordic Sauna (forsinkelse), Revisor Poulsen (inden kl. 12).")];
        if (/åbne punkter/.test(t)) return [say("Åbne punkter (demo):\n- Book montør\n- Opret reklamationssag\n- Svar i dag")];
        if (/slet/.test(t)) return [say("Det kan jeg ikke. Jeg sletter aldrig mails.")];
        return [say("Det er en demo-agent. I produktion svarer Copilot Studio-agenten her.")];
      },
      async submit(v) {
        agent._n++; agent.log.push("submit " + JSON.stringify(v)); await new Promise((r) => setTimeout(r, 120));
        return [say(v && v.action === "approve" ? "Udført (demo): intet er rigtigt sendt eller flyttet." : "Afvist, intet er ændret.")];
      },
    };
    return { fetchImpl, agent, state: { msgs, folders: F, requests }, now };
  }
  window.Mock = { create };
})();
