/* Oversætter Copilot Studio-aktiviteter til tekst + knapper.
 * Understøtter forslagsknapper og simple Adaptive Cards (TextBlock, FactSet, Container, ColumnSet, Action.Submit/Execute),
 * bl.a. agentens "Skal jeg køre dette værktøj?"-kort. Alt andet markeres som 'unsupported'. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Cards = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  function walk(body, out) {
    for (const el of body || []) {
      switch (el.type) {
        case "TextBlock": if (el.text) out.lines.push(el.text); break;
        case "RichTextBlock": out.lines.push((el.inlines || []).map((i) => (typeof i === "string" ? i : i.text)).join("")); break;
        case "FactSet": for (const f of el.facts || []) out.lines.push(f.title + ": " + f.value); break;
        case "Container": walk(el.items, out); break;
        case "ColumnSet": for (const c of el.columns || []) walk(c.items, out); break;
        case "Image": break;
        default: out.unsupported = true;
      }
    }
  }
  function activityToView(a) {
    const v = { text: "", lines: [], buttons: [], unsupported: false };
    if (!a || a.type !== "message") return v;
    v.text = a.text || "";
    for (const s of (a.suggestedActions && a.suggestedActions.actions) || []) v.buttons.push({ title: s.title || String(s.value), value: s.value, kind: "text" });
    for (const at of a.attachments || []) {
      if (at.contentType !== "application/vnd.microsoft.card.adaptive" || !at.content) { if (at.contentType && !/image/.test(at.contentType)) v.unsupported = true; continue; }
      const out = { lines: [], unsupported: false };
      walk(at.content.body, out);
      if (out.unsupported) v.unsupported = true;
      v.lines.push(...out.lines);
      for (const ac of at.content.actions || []) {
        if (ac.type === "Action.Submit" || ac.type === "Action.Execute") v.buttons.push({ title: ac.title || "OK", value: ac.data !== undefined ? ac.data : ac.verb, kind: "submit" });
        else v.unsupported = true;
      }
    }
    return v;
  }
  // et kort med submit-knapper er noget, brugeren skal tage stilling til
  const needsDecision = (v) => v.buttons.some((b) => b.kind === "submit");
  return { activityToView, needsDecision };
});
