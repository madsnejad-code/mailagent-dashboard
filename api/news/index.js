// Henter offentlige danske erhvervs-/pengeoverskrifter (RSS) server-side, så browseren slipper for CORS. Ingen nøgler, ingen persondata.
const FEEDS = [
  { kilde: "DR Penge", url: "https://www.dr.dk/nyheder/service/feeds/penge" },
  { kilde: "DR Indland", url: "https://www.dr.dk/nyheder/service/feeds/indland" },
];
const dec = (s) => s.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/<[^>]+>/g, "").trim();
module.exports = async function (context) {
  const out = [];
  for (const f of FEEDS) {
    try {
      const r = await fetch(f.url, { headers: { "User-Agent": "Saga/1.0" } });
      if (!r.ok) continue;
      const xml = await r.text();
      const items = xml.split(/<item[ >]/).slice(1, 9);
      for (const it of items) {
        const t = (it.match(/<title>([\s\S]*?)<\/title>/) || [])[1], l = (it.match(/<link>([\s\S]*?)<\/link>/) || [])[1], d = (it.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1];
        if (t && l) out.push({ kilde: f.kilde, titel: dec(t), link: dec(l), tid: d ? dec(d) : "" });
      }
    } catch (e) { /* spring feed over */ }
  }
  context.res = { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=600" }, body: { hentet: new Date().toISOString(), items: out.slice(0, 12) } };
};
