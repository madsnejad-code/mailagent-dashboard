/* Login og tokens.
 * I Outlook (nye Outlook, web, klassisk): Nested App Authentication (NAA), ingen popup.
 * Hvis NAA ikke findes (ældre klient/mobil): login via Office-dialog (auth-dialog.html).
 * Udenfor Outlook (dashboard/PWA): almindelig MSAL med popup, ellers redirect. */
(function () {
  "use strict";
  const cfg = window.APP_CONFIG;
  const BASE = location.origin + location.pathname.replace(/[^/]*$/, ""); // fungerer også på undermappe (GitHub Pages)
  let pca = null, account = null, mode = "web";
  const cache = new Map(); // dialog-tokens: scopeKey -> {token, exp}

  const authority = () => "https://login.microsoftonline.com/" + cfg.tenant;
  const loginScopes = () => window.AppAuth.graphScopes();

  async function init(inOutlook) {
    if (inOutlook && msal.createNestablePublicClientApplication) {
      try {
        pca = await msal.createNestablePublicClientApplication({ auth: { clientId: cfg.clientId, authority: authority() }, cache: { cacheLocation: "localStorage" } });
        mode = "naa";
      } catch (e) { pca = null; }
    }
    if (!pca && inOutlook) { mode = "dialog"; return; }
    if (!pca) {
      pca = new msal.PublicClientApplication({ auth: { clientId: cfg.clientId, authority: authority(), redirectUri: BASE, navigateToLoginRequestUrl: false }, cache: { cacheLocation: "localStorage" } });
      await pca.initialize();
      const r = await pca.handleRedirectPromise().catch(() => null);
      if (r && r.account) account = r.account;
    }
    account = account || pca.getAllAccounts()[0] || null;
    if (!account && mode === "naa") { try { account = (await pca.acquireTokenSilent({ scopes: loginScopes() })).account; } catch (e) { /* vis login-knap */ } }
  }

  function dialogToken(scopes) {
    return new Promise((resolve, reject) => {
      const key = scopes.join(" "), c = cache.get(key);
      if (c && c.exp > Date.now() + 120000) return resolve(c.token);
      const url = BASE + "auth-dialog.html?scopes=" + encodeURIComponent(key);
      Office.context.ui.displayDialogAsync(url, { height: 60, width: 30 }, (r) => {
        if (r.status !== Office.AsyncResultStatus.Succeeded) return reject(new Error("Kunne ikke åbne login-vindue: " + r.error.message));
        const d = r.value;
        d.addEventHandler(Office.EventType.DialogMessageReceived, (a) => {
          d.close(); let m; try { m = JSON.parse(a.message); } catch (e) { return reject(new Error("Ugyldigt svar fra login")); }
          if (m.error) return reject(new Error(m.error));
          cache.set(key, { token: m.token, exp: m.exp }); resolve(m.token);
        });
        d.addEventHandler(Office.EventType.DialogEventReceived, () => reject(new Error("Login blev lukket")));
      });
    });
  }

  async function token(scopes) {
    if (mode === "dialog") return dialogToken(scopes);
    try { return (await pca.acquireTokenSilent({ scopes, account })).accessToken; }
    catch (e) {
      try { const r = await pca.acquireTokenPopup({ scopes, account }); account = r.account; return r.accessToken; }
      catch (e2) {
        if (/popup|window/i.test(String(e2.errorCode || e2.message)) && mode === "web") { await pca.acquireTokenRedirect({ scopes, account }); return new Promise(() => {}); }
        throw e2;
      }
    }
  }

  async function signIn() {
    if (mode === "dialog") { await dialogToken(loginScopes()); account = { username: "" }; return; }
    try { account = (await pca.acquireTokenPopup({ scopes: loginScopes() })).account; }
    catch (e) { if (mode === "web") { await pca.loginRedirect({ scopes: loginScopes() }); return new Promise(() => {}); } throw e; }
  }

  window.AppAuth = {
    init, token, signIn,
    graphScopes: () => ["User.Read", cfg.directMove ? "Mail.ReadWrite" : "Mail.Read", "Calendars.Read"],
    get signedIn() { return mode === "dialog" ? cache.size > 0 : !!account; },
    get mode() { return mode; },
  };
})();
