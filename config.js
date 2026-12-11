// Udfyld disse værdier (guiden, trin 3 og 4). Ingen hemmeligheder her: kun id'er.
window.APP_CONFIG = {
  clientId: "96464be0-d57b-427f-ad46-38a85ecc222b",            // Entra app-registrering (SPA)
  tenant: "34ad0193-12b6-4c78-a011-f9d150dc532d",                // Mappe-id (eller "organizations")
  copilot: {
    environmentId: "Default-34ad0193-12b6-4c78-a011-f9d150dc532d", // Copilot Studio → agent → Indstillinger → Avanceret → Metadata
    speechEndpoint: "https://mailagent-tale-spakompagniet.cognitiveservices.azure.com/",
    speechResourceId: "/subscriptions/78536730-10b6-4e12-8cab-7eca91918642/resourceGroups/rg-mailagent/providers/Microsoft.CognitiveServices/accounts/mailagent-tale-spakompagniet",  // nøglefri stemme (Entra-rolle)
    agentIdentifier: "creeb_minmailagent_rZWINs",  // samme sted ("Schema name")
  },
  // false = dashboardet kan KUN læse. Alle flytninger går via agenten (godkendelseskort, via agenten).
  // true  = dashboardet må selv FLYTTE mails mellem mapper (kræver Mail.ReadWrite-tilladelse, skriver i din postkasse).
  //         Sletning, afsendelse og flytning til Slettet post er stadig spærret i koden.
  directMove: true,
  agentName: "Saga",                   // navnet i toppen af panelet (frit, fx "Min mailagent")
  reportSubject: "[Alma-rapport]",          // agentens dagsrapport-mail (se GUIDE, bilag B)
  ownDomains: ["spakompagniet.dk"], // kollegers mails sorteres aldrig efter firmadomæne
  vip: ["morten", "tina", "revisor", "bank"],
  keywords: ["reklamation", "haster", "faktura", "forsinket", "klage", "tilbud", "levering", "service"],
  // Valgfrit: egne VIP/nøgleord pr. person (nøgle = brugerens e-mail med små bogstaver). Overskriver listerne ovenfor.
  profiles: {
    // "tina@spakompagniet.dk": { vip: ["morten", "revisor"], keywords: ["reklamation", "levering"] },
    // "morten@spakompagniet.dk": { vip: ["tina", "bank", "revisor"] },
  },
  // Saga Runde 1. Virksomheder kan også tilføjes under fanen "Virksomheder" (gemmes i browseren). Her kan der sættes en startliste:
  // { id: "firma-a", name: "Firma A", domains: ["firma-a.dk"], keywords: ["ord i emnet"] }
  companies: [],
  neverTouch: ["advokat", "juridisk", "opsigelse", "ansættelse", "sygemelding", "fusion", "opkøb"], // Saga sætter aldrig kategori på og flytter aldrig mails med disse ord (kan ændres under Journal)
  journalKeepDays: 730,   // hvor længe journalen gemmes
  resetFolder: "Saga arkiv", // hvor postkasse-nulstilling lægger gamle mails (aldrig slet)
  // Oprydningsregler (standard). Mails med VIP/nøgleord/vigtig/markeret flyttes aldrig. Egne regler tilføjes under "Lærer".
  rules: [
    { id: "nyhedsbreve", name: "Nyhedsbreve", folder: "Nyhedsbreve", match: { from: ["nyhedsbrev", "newsletter", "mailchimp"], subject: ["nyhedsbrev", "newsletter", "webinar"] } },
    { id: "ordrer", name: "Ordrebekræftelser", folder: "Ordrebekræftelser", match: { subject: ["ordrebekræftelse", "order confirmation", "kvittering"] } },
    { id: "fragt", name: "Fragt og pakker", folder: "Leverandører", match: { from: ["postnord", "gls.", "dao.", "dhl"], subject: ["trackingnummer", "din pakke"] } },
  ],
};
