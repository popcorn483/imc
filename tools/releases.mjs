// UK release calendar for the hub's Foyer trailers page: the Film Distributors' Association's public release
// schedule (the UK industry's own list: dates, distributor, BBFC certificate, trailer link, how wide the release is).
// Reads last month, this month and the next four, and writes data/releases.json. Run daily by .github/workflows/releases.yml.
//   node tools/releases.mjs            (or with a saved page: node tools/releases.mjs page.html)
// (IMDb's release calendar can't be used: IMDb doesn't allow automatic reading of it.)
import fs from "node:fs/promises";
import * as cheerio from "cheerio";

const BASE = "https://filmdistributorsassociation.com/release-schedule/past-present-and-future-releases/";
const FUTURE = "https://filmdistributorsassociation.com/release-schedule/all-future-releases/";
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36 (IMC Enniskillen foyer TVs; daily)";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const slug = (t) => String(t).toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const ytId = (u) => { const m = /(?:v=|youtu\.be\/|embed\/|shorts\/)([\w-]{11})/.exec(u || ""); return m ? m[1] : "" };
const iso = (s) => { const m = /(\d{1,2}) (\w+) (\d{4})/.exec(s || ""); if (!m) return ""; const mo = MONTHS.indexOf(m[2]); return mo < 0 ? "" : `${m[3]}-${String(mo + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}` };

export function parse(html) {
  const $ = cheerio.load(html), out = []; let day = "";
  $(".films-container").first().children().each((_, el) => {
    const e = $(el);
    if (e.hasClass("release-date-row")) { day = iso(e.text().trim()); return }
    if (!e.hasClass("film-summary-row") || !day) return;
    const t = e.find(".film-title").first().text().replace(/\s+/g, " ").trim().replace(/^(.*), (The|A)$/i, "$2 $1"); if (!t) return;   // "Hunger Games: ..., The" → "The Hunger Games: ..."
    const certImg = e.find(".title img").attr("alt") || "", cert = (/bbfc_([a-z0-9]+)/i.exec(certImg) || [])[1] || "";
    const dImg = e.find(".distributor img").attr("alt"), dist = (dImg ? dImg.replace(/\s*Logo$/i, "") : e.find(".distributor").text()).replace(/\s+/g, " ").trim();
    let yt = ""; e.find(".title-links a").each((_, a) => { if (/trailer/i.test($(a).text()) && !yt) yt = ytId($(a).attr("href")) });
    const poster = e.find(".poster img").attr("src") || "", txt = e.find(".people").text().replace(/\s+/g, " ");
    const loc = (/Locations:\s*([^A-Z]*?\+|Less than 25)/.exec(txt) || [])[1] || "";
    out.push({ id: slug(t) + "-" + day.slice(0, 4), t, d: day, dist, cert: cert.toUpperCase(), yt,
      poster: /PosterComingSoon/i.test(poster) ? "" : poster.replace(/^\//, "https://filmdistributorsassociation.com/"),
      loc: loc.trim(), event: e.hasClass("event-cinema") || /\((concert|theatre|opera|ballet|live)\)|nt live|met opera|royal ballet/i.test(t) || undefined,
      oneDay: /one day only/i.test(txt) || undefined });
  });
  return out;
}

async function main() {
  const local = process.argv[2];
  if (local) { console.log(JSON.stringify(parse(await fs.readFile(local, "utf8")).slice(0, 5), null, 1)); return }
  const now = new Date(), items = [], months = [];
  // the next 4 months in full, one page each (as before)
  for (let k = -1; k <= 4; k++) { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + k, 1)); months.push([d.getUTCFullYear(), MONTHS[d.getUTCMonth()], false]) }
  let ok = 0;
  for (const [y, m, onlyTrailers] of months) {
    try {
      const r = await fetch(`${BASE}?showYear=${y}&showMonth=${m}`, { headers: { "User-Agent": UA } });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const html = await r.text(); let got = parse(html); if (!got.length && /sgcaptcha/.test(html)) console.log("(blocked by the site's bot check today)"); if (onlyTrailers) got = got.filter((x) => !x.event && !x.oneDay).map((x) => ({ ...x, far: true })); items.push(...got); ok++; console.log(m, y, got.length, onlyTrailers ? "films (kept only if a trailer is found)" : "films");
    } catch (e) { console.log(m, y, "failed:", e.message) }
    await new Promise((res) => setTimeout(res, 1500));
  }
  // after that, to the end of next year: one request for the "all future releases" page, keeping only films with a trailer
  // (the site has a bot check, so it is asked as few times as possible)
  try {
    const end4 = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 5, 1)).toISOString().slice(0, 10), endNext = (now.getUTCFullYear() + 1) + "-12-31";
    const r = await fetch(FUTURE, { headers: { "User-Agent": UA } }); if (!r.ok) throw new Error("HTTP " + r.status);
    const html = await r.text(), got = parse(html).filter((x) => x.d >= end4 && x.d <= endNext && !x.event && !x.oneDay).map((x) => ({ ...x, far: true }));
    items.push(...got); console.log("After", end4, "to the end of next year:", got.length, "films (kept only if a trailer is found)", /sgcaptcha/.test(html) ? "(blocked by the site's bot check today)" : "");
  } catch (e) { console.log("future releases failed:", e.message) }
  if (ok < 3 || items.length < 20) { console.log("Too little came back; keeping the last calendar"); return }
  const seen0 = new Set(), list0 = items.filter((x) => !seen0.has(x.id + x.d) && seen0.add(x.id + x.d));
  await addGenres(list0);
  const seen = new Set(), list = items.filter((x) => (!x.far || x.yt) && !seen.has(x.id + x.d) && seen.add(x.id + x.d)).map((x) => { delete x.far; return x }).sort((a, b) => a.d.localeCompare(b.d) || a.t.localeCompare(b.t));
  await fs.writeFile("data/releases.json", JSON.stringify({ updated: new Date().toISOString(), source: "Film Distributors' Association UK release schedule", items: list }));
  console.log("wrote", list.length, "releases;", list.filter((x) => x.d.slice(0, 4) > String(now.getUTCFullYear()) && x.yt).length, "next-year films with trailers");
}
/* genres from Wikidata (free, no key): the film whose English name matches and whose release year is close.
   Kept in data/genres.json so each film is looked up once (films with none found are tried again after a week). */
const WD = "https://www.wikidata.org/w/api.php", WUA = { "User-Agent": "IMC-Enniskillen-foyer/1.0 (https://github.com/popcorn483/imc)" };
const GMAP = [[/animat/i, "Animation"], [/famil|children/i, "Family"], [/comedy/i, "Comedy"], [/action|superhero|martial/i, "Action"], [/adventure/i, "Adventure"],
  [/horror|slasher|supernatural/i, "Horror"], [/thriller|suspense/i, "Thriller"], [/science fiction|sci-fi/i, "Sci-fi"], [/fantasy/i, "Fantasy"], [/romanc|romantic/i, "Romance"],
  [/crime|gangster|heist|detective/i, "Crime"], [/musical|music film|concert/i, "Music"], [/documentary/i, "Documentary"], [/war film/i, "War"], [/western/i, "Western"],
  [/biographical|biopic/i, "Biopic"], [/sports/i, "Sport"], [/drama/i, "Drama"]];
const wd = async (q) => { const r = await fetch(WD + "?format=json&" + q, { headers: WUA, signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error("wikidata " + r.status); return r.json() };
const norm = (t) => String(t).toLowerCase().replace(/[’']/g, "").replace(/\(.*?\)/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const DEBUG = [];
async function addGenres(list) {
  let cache = {}; try { cache = JSON.parse(await fs.readFile("data/genres.json", "utf8")) } catch (e) {}
  const now = Date.now(), labels = {};
  const todo = list.filter((x) => !x.event && !/anniversary|re-?issue|restoration|\(concert|\(theatre|nt live|live in /i.test(x.t) && (!cache[x.id] || !("yt" in cache[x.id]) || ((!cache[x.id].g.length || (!cache[x.id].yt && !x.yt && Date.parse(x.d) > now)) && now - Date.parse(cache[x.id].at) > 7 * 864e5))).sort((a, b) => (a.far ? 0 : 1) - (b.far ? 0 : 1) || Math.abs(Date.parse(a.d) - now) - Math.abs(Date.parse(b.d) - now)).slice(0, 150);   // next year's films first (their trailers are what's missing)
  const stopAt = Date.now() + 8 * 60 * 1000;   // at most 8 minutes a day: the rest are looked up tomorrow
  for (const x of todo) {
    if (Date.now() > stopAt) break;
    try {
      const name = x.t.replace(/\(.*?\)/g, "").replace(/^(disney|pixar|dreamworks)[’']s\s+/i, "").trim(), yr = +x.d.slice(0, 4);
      const s = await wd("action=wbsearchentities&language=en&type=item&limit=7&search=" + encodeURIComponent(name));
      const ids = (s.search || []).map((h) => h.id); let g = [], yt = "";
      if (ids.length) {
        const e = await wd("action=wbgetentities&props=claims|labels&languages=en&ids=" + ids.join("|"));
        const pick = ids.map((id) => e.entities[id]).find((en) => { if (!en || !en.claims) return false;
          const isFilm = (en.claims.P31 || []).some((c) => ["Q11424", "Q202866", "Q24862", "Q506240", "Q229390", "Q93204"].includes(c.mainsnak?.datavalue?.value?.id));
          const yrs = (en.claims.P577 || []).map((c) => +String(c.mainsnak?.datavalue?.value?.time || "").slice(1, 5)).filter(Boolean);
          const lab = norm(en.labels?.en?.value || "");
          return isFilm && (lab === norm(name) || lab.startsWith(norm(name))) && (!yrs.length || yrs.some((y) => Math.abs(y - yr) <= 1)) });
        if (pick) {
          const gq = (pick.claims.P136 || []).map((c) => c.mainsnak?.datavalue?.value?.id).filter(Boolean);
          const need = gq.filter((q) => !labels[q]);
          if (need.length) { const ge = await wd("action=wbgetentities&props=labels&languages=en&ids=" + need.slice(0, 50).join("|")); for (const q of need) labels[q] = ge.entities?.[q]?.labels?.en?.value || "" }
          const L = gq.map((q) => labels[q]).join(" | ");
          g = GMAP.filter(([re]) => re.test(L)).map(([, n]) => n);
          if (g.includes("Animation") && !g.includes("Family")) g.push("Family");
          g = [...new Set(g)].slice(0, 4);
          // the film's trailer on YouTube, when Wikidata records one (property P1651)
          yt = String((pick.claims.P1651 || []).map((c) => c.mainsnak?.datavalue?.value).find((v) => /^[\w-]{11}$/.test(v || "")) || "");
        }
      }
      cache[x.id] = { g, yt, at: new Date().toISOString() };
      if (DEBUG.length < 40) DEBUG.push(`${x.t} | search: ${ids.join(",")} | genres: ${g.join(",")}`);
    } catch (e) { console.log("genre lookup failed for", x.t, e.message); if (DEBUG.length < 40) DEBUG.push(`${x.t} | ERROR ${e.message}`) }
    await new Promise((r) => setTimeout(r, 250));
  }
  for (const x of list) {
    let g = (cache[x.id] && cache[x.id].g) || [];
    if (x.event) g = [/concert|live in|music/i.test(x.t) ? "Concert" : "Event"];
    else if (/anniversary|re-?issue|restoration/i.test(x.t)) g = ["Re-release", ...g];
    if (g.length) x.g = g;
    if (!x.yt && cache[x.id] && cache[x.id].yt) { x.yt = cache[x.id].yt; x.ytFrom = "wikidata" }
  }
  await fs.writeFile("data/genres.json", JSON.stringify(cache));
  console.log("genres:", todo.length, "looked up,", list.filter((x) => x.g).length, "of", list.length, "have one;", list.filter((x) => x.ytFrom).length, "trailers found on Wikidata");
}
if (import.meta.url === `file://${process.argv[1]}`) main();
