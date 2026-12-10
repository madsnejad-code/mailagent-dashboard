/* Reserve-login for Outlook-klienter uden NAA. Kører i Office-dialogvindue, sender token tilbage til sidepanelet. */
(function () {
  "use strict";
  const cfg = window.APP_CONFIG, scopes = (new URLSearchParams(location.search).get("scopes") || "User.Read").split(" ");
  const say = (t) => (document.getElementById("m").textContent = t);
  Office.onReady(async () => {
    try {
      const pca = new msal.PublicClientApplication({ auth: { clientId: cfg.clientId, authority: "https://login.microsoftonline.com/" + cfg.tenant, redirectUri: location.origin + location.pathname, navigateToLoginRequestUrl: false }, cache: { cacheLocation: "sessionStorage" } });
      await pca.initialize();
      let r = await pca.handleRedirectPromise();
      if (!r) {
        const acc = pca.getAllAccounts()[0];
        if (!acc) { await pca.loginRedirect({ scopes }); return; }
        try { r = await pca.acquireTokenSilent({ scopes, account: acc }); } catch (e) { await pca.acquireTokenRedirect({ scopes, account: acc }); return; }
      }
      Office.context.ui.messageParent(JSON.stringify({ token: r.accessToken, exp: +r.expiresOn || Date.now() + 3000000 }));
    } catch (e) { say("Login fejlede: " + e.message); Office.context.ui.messageParent(JSON.stringify({ error: e.message })); }
  });
})();
