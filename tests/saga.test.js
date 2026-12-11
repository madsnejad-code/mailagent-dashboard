// Kør: node --test tests/
const test = require("node:test"), assert = require("node:assert/strict");
const Logic = require("../js/logic.js"), Saga = require("../js/saga.js"), GraphLib = require("../js/graph.js");
const P = (n, a) => ({ emailAddress: { name: n, address: a } });
const NOW = new Date("2026-12-11T12:00:00Z").getTime(), H = 36e5, ago = (h) => new Date(NOW - h * H).toISOString();
const mail = (o) => Object.assign({ id: "m" + Math.random().toString(36).slice(2, 7), subject: "x", from: P("A", "a@x.dk"), receivedDateTime: ago(1), isRead: false, importance: "normal", flag: { flagStatus: "notFlagged" }, bodyPreview: "", categories: [] }, o);
const cfg = { vip: ["morten"], keywords: ["reklamation"] };
const store = () => { let d = {}; return { get: (k, f) => (k in d ? d[k] : f), set: (k, v) => { d[k] = JSON.parse(JSON.stringify(v)); } }; };

test("virksomhed genkendes på domæne (også underdomæne) og nøgleord", () => {
  const cs = [Saga.makeCompany("Firma A", "firma-a.dk", "projekt alfa", [])];
  assert.equal(Saga.companyOf(mail({ from: P("x", "a@firma-a.dk") }), cs, "from"), "firma-a");
  assert.equal(Saga.companyOf(mail({ from: P("x", "a@mail.firma-a.dk") }), cs, "from"), "firma-a");
  assert.equal(Saga.companyOf(mail({ from: P("x", "a@notfirma-a.dk") }), cs, "from"), null);
  assert.equal(Saga.companyOf(mail({ subject: "Status Projekt Alfa" }), cs, "from"), "firma-a");
  assert.equal(Saga.companyOf(mail({ toRecipients: [P("y", "z@firma-a.dk")] }), cs, "to"), "firma-a");
  assert.equal(Saga.companyOf(mail(), [], "from"), null);
});

test("fem tilstande: forventede udfald, usikre mails får intet", () => {
  const t = (o) => Saga.triage(mail(o), cfg, NOW);
  assert.equal(t({ from: P("W", "noreply@shop.dk"), subject: "Ordrebekræftelse #1" }).state, "Arkivér");
  assert.equal(t({ from: P("N", "nyhedsbrev@x.dk"), subject: "Nyhedsbrev: vinter" }).state, "Læs");
  assert.equal(t({ subject: "Godkend tilbud senest fredag" }).state, "Gør");
  assert.equal(t({ subject: "Kan du ringe til mig?" }).state, "Svar");
  assert.equal(t({ from: P("Morten V", "m@x.dk"), subject: "Hej" }).state, "Svar");
  assert.equal(t({ subject: "Hej" }), null);
});

test("planTriage: bevarer egne kategorier, springer Saga-mærkede og 'rør aldrig' over", () => {
  const msgs = [mail({ id: "1", subject: "Kan du svare?", categories: ["Rød kategori"] }), mail({ id: "2", subject: "Kan du svare?", categories: ["Saga: Svar"] }), mail({ id: "3", subject: "Kan du svare? advokat" }), mail({ id: "4", subject: "Hej" })];
  const p = Saga.planTriage(msgs, { cfg, never: ["advokat"], now: NOW });
  assert.equal(p.items.length, 1); assert.deepEqual(p.items[0].next, ["Rød kategori", "Saga: Svar"]);
  assert.deepEqual(p.skipped, { never: 1, har: 1, usikker: 1, andenVirksomhed: 0 });
});

test("venter på svar: kun uden nyere svar, og kun efter grænsen", () => {
  const sent = [
    { id: "s1", conversationId: "c1", subject: "A", toRecipients: [P("K", "k@x.dk")], sentDateTime: ago(24 * 8) },
    { id: "s2", conversationId: "c2", subject: "B", toRecipients: [P("K", "k@x.dk")], sentDateTime: ago(24 * 8) },
    { id: "s3", conversationId: "c3", subject: "C", toRecipients: [P("K", "k@x.dk")], sentDateTime: ago(24 * 1) },
    { id: "s4", conversationId: "c4", subject: "D", toRecipients: [], sentDateTime: ago(24 * 9) },
  ];
  const recv = [{ conversationId: "c2", from: P("K", "k@x.dk"), receivedDateTime: ago(24 * 2) }, { conversationId: "c1", from: P("Mig", "me@x.dk"), receivedDateTime: ago(24 * 2) }];
  const w = Saga.awaitingReply(sent, recv, { me: "me@x.dk", minDays: 5, now: NOW });
  assert.deepEqual(w.map((x) => x.id), ["s1"]); assert.equal(w[0].dage, 8);
});

test("opfølgningsflag og gendannelse", () => {
  const f = Saga.flagBody(3, NOW).flag; assert.equal(f.flagStatus, "flagged"); assert.ok(f.dueDateTime.dateTime.startsWith("2026-12-14"));
  assert.deepEqual(Saga.restoreFlagBody({ flagStatus: "notFlagged" }), { flag: { flagStatus: "notFlagged" } });
  assert.equal(Saga.restoreFlagBody({ flagStatus: "flagged", dueDateTime: f.dueDateTime }).flag.dueDateTime, f.dueDateTime);
});

test("nulstilling: VIP, markerede, aktive tråde, rør aldrig og andre virksomheder springes over", () => {
  const old = [mail({ id: "a" }), mail({ id: "b", from: P("Morten", "m@x.dk") }), mail({ id: "c", flag: { flagStatus: "flagged" } }), mail({ id: "d", conversationId: "C1" }), mail({ id: "e", subject: "advokat" })];
  const p = Saga.planReset(old, { cfg, never: ["advokat"], sentConvIds: ["C1"], now: NOW });
  assert.deepEqual(p.items.map((x) => x.id), ["a"]); assert.deepEqual(p.skipped, { hard: 2, aktiv: 1, never: 1, andenVirksomhed: 0 });
});

test("journal: gemmer, filtrerer, begrænser, eksporterer sikkert", () => {
  let t = NOW; const j = Saga.createJournal(store(), { max: 3, now: () => t++ });
  j.add({ action: "flyttet", emne: "=HYPERLINK(\"x\")", fra: "A", detail: "til X", company: "firma-a" });
  j.addMany([{ action: "kategori" }, { action: "kategori" }, { action: "fortryd" }]);
  assert.equal(j.all().length, 3, "maks 3 poster");
  assert.equal(j.query({ action: "kategori" }).length, 2);
  j.add({ action: "flyttet", emne: "=HYPERLINK(\"x\")" });
  const csv = Saga.toCSV(j.all()); assert.ok(csv.includes("\"'=HYPERLINK"), "formel-indsprøjtning afværget"); assert.ok(csv.startsWith("﻿"));
});

test("fortryd: korrekt anmodning, kun for udførte og ikke-fortrudte", () => {
  assert.deepEqual(Saga.undoRequest({ result: "ok", undo: { kind: "move", id: "n1", to: "F1" } }), { method: "POST", path: "/me/messages/n1/move", body: { destinationId: "F1" } });
  assert.deepEqual(Saga.undoRequest({ result: "ok", undo: { kind: "cats", id: "m", prev: ["X"] } }).body, { categories: ["X"] });
  assert.equal(Saga.undoRequest({ result: "ok", undone: true, undo: { kind: "move", id: "n1", to: "F1" } }), null);
  assert.equal(Saga.undoRequest({ result: "tørkørsel", undo: { kind: "move", id: "n1", to: "F1" } }), null);
});

test("aftenlukning: samler dagens, forfaldent og tre ting", () => {
  const c = Saga.closing({ now: NOW, journal: [{ ts: NOW - H, action: "flyttet", result: "ok" }, { ts: NOW - H, action: "tørkørsel", result: "tørkørsel" }], waiting: [{ dage: 7, emne: "Tilbud" }], flagged: [{ subject: "Svar", flag: { flagStatus: "flagged", dueDateTime: { dateTime: "2026-12-10T09:00:00" } } }], inbox: [], cfg, tomorrow: [{ start: "09:00", emne: "Møde" }] });
  assert.equal(c.done.flyttet, 1); assert.equal(c.overdueWaiting.length, 1); assert.equal(c.overdueFlags.length, 1); assert.equal(c.top3.length, 3);
});

/* ---------- Sikkerhedshvidliste i graph.js ---------- */
const chk = (method, path, body, ctx) => GraphLib.check(method, path, body, Object.assign({ allowMove: true, deletedIds: new Set() }, ctx));
test("hvidliste: kategori og flag tilladt, alt andet på en mail afvist", () => {
  assert.doesNotThrow(() => chk("PATCH", "/me/messages/abc", { categories: ["Saga: Svar"] }));
  assert.doesNotThrow(() => chk("PATCH", "/me/messages/abc", Saga.flagBody(1, NOW)));
  assert.doesNotThrow(() => chk("PATCH", "/me/messages/abc", Saga.clearFlagBody()));
  for (const bad of [{ subject: "x" }, { body: { content: "x" } }, { isRead: true }, { categories: "x" }, { categories: [1] }, { flag: { flagStatus: "bogus" } }, { flag: { flagStatus: "flagged", foo: 1 } }, { categories: [], toRecipients: [] }, {}, null]) assert.throws(() => chk("PATCH", "/me/messages/abc", bad), /Blokeret/, JSON.stringify(bad));
  assert.throws(() => chk("PATCH", "/me/messages/abc", { categories: [] }, { allowMove: false }));
  assert.throws(() => chk("PATCH", "/me/mailFolders/x", { categories: [] }));
  assert.throws(() => chk("DELETE", "/me/messages/abc"), /Blokeret/);
  assert.throws(() => chk("POST", "/me/messages/abc/send", {}), /Blokeret/);
  assert.throws(() => chk("POST", "/me/sendMail", {}), /Blokeret/);
  assert.throws(() => chk("POST", "/me/messages/abc/move", { destinationId: "deleteditems" }), /Slettet/);
  assert.throws(() => chk("PUT", "/me/messages/abc", { categories: [] }), /Blokeret/);
});
test("pause blokerer ALLE skrivninger, men ikke læsning", () => {
  const paused = { isPaused: () => true };
  assert.throws(() => chk("PATCH", "/me/messages/abc", { categories: [] }, paused), /pause/);
  assert.throws(() => chk("POST", "/me/messages/abc/move", { destinationId: "F1" }, paused), /pause/);
  assert.throws(() => chk("POST", "/me/mailFolders", { displayName: "X" }, paused), /pause/);
  assert.doesNotThrow(() => chk("GET", "/me/messages", null, paused));
});
