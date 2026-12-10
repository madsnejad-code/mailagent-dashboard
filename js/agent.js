/* Klient til Copilot Studio-agenten ("Min mailagent") via Microsoft Agents SDK (bundlet: vendor/copilot-client.min.js).
 * Al handling i mailen (flyt, kladder, send) sker i agenten, hvor platformen viser godkendelseskort.
 * Dette lag tæller kald, så forbruget af Copilot Credits er synligt. Intet kald sker automatisk. */
(function () {
  "use strict";

  const dayKey = () => "alma.calls." + new Date().toISOString().slice(0, 10);
  const calls = () => +(localStorage.getItem(dayKey()) || 0);
  const bump = () => localStorage.setItem(dayKey(), String(calls() + 1));

  function createAgent({ getToken, cfg }) {
    const ph = (v) => !v || /^INDSÆT/.test(v);
    const ready = !!(cfg.copilot && !ph(cfg.copilot.environmentId) && !ph(cfg.copilot.agentIdentifier));
    const settings = () => ({ environmentId: cfg.copilot.environmentId, agentIdentifier: cfg.copilot.agentIdentifier, cloud: "Prod" });
    let convId = "";

    async function client() {
      const { CopilotStudioClient } = window.CopilotLib;
      const token = await getToken([CopilotStudioClient.scopeFromSettings(settings())]);
      return new CopilotStudioClient(settings(), token);
    }
    async function ask(text) {
      if (!ready) throw new Error("Agenten er ikke koblet på endnu (config.js: copilot.environmentId og agentIdentifier).");
      const c = await client(), out = [];
      if (!convId) {
        const first = await c.startConversationAsync(true);
        for (const a of first) { if (a.conversation && a.conversation.id && !convId) convId = a.conversation.id; if (a.type === "message" && a.text && !/^\s*Hello!?\s+I.?m\b/i.test(a.text)) out.push(a); }
      }
      bump();
      const acts = await c.askQuestionAsync(text, convId);
      for (const a of acts) if (a.conversation && a.conversation.id && !convId) convId = a.conversation.id;
      return out.concat(acts);
    }
    async function submit(value) {
      if (!ready) throw new Error("Agenten er ikke koblet på endnu.");
      const c = await client(); bump();
      return c.sendActivity(window.CopilotLib.Activity.fromObject({ type: "message", value, conversation: { id: convId } }), convId);
    }
    return { ask, submit, ready, calls, reset() { convId = ""; }, kind: "copilot-studio" };
  }
  window.AgentLib = { createAgent, calls };
})();
