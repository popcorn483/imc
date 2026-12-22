// Weekly foyer trailer report for IMC Enniskillen.
// Works out which films on the foyer TVs have no trailer file in the IMC TRAILERS folder, which have had a new official
// trailer released this week, and which brand-new trailers are out for films not on the TVs yet, with YouTube links.
// Reads only public data: the hub's film listings (data/imc.json), the newest official trailers from the distributors'
// YouTube channels (data/recommended.json, data/trailers.json), trailer lengths (data/durations.json) and the foyer TV
// settings, which include the list of trailer files the foyer PC reports (foyer-settings branch).
//   node tools/trailer-report.mjs [--days 7] [--out DIR]
// Writes DIR/trailer-report.html and DIR/trailer-report.txt and prints a one-line JSON summary.
import fs from "node:fs/promises";
import path from "node:path";

const RAW = "https://raw.githubusercontent.com/popcorn483/imc/";
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const DAYS = +opt("--days", 7), OUT = opt("--out", "."), SITE = "enniskillen";
const get = async (p, ref = "main") => { const r = await fetch(RAW + ref + "/" + p + "?t=" + Date.now()); if (!r.ok) throw new Error(p + " " + r.status); return r.json(); };
const soft = (p, ref) => get(p, ref).catch(() => null);

const imc = await get("data/imc.json");
const rec = (await soft("data/recommended.json")) || { items: [] };
const trl = (await soft("data/trailers.json")) || {};
const dur = (await soft("data/durations.json")) || {};
const tsafe = (await soft("data/trailer-safety.json")) || {};
const ukrel = (await soft("data/releases.json")) || { items: [] };
const foyer = (await soft(`data/foyer/${SITE}.json`, "foyer-settings")) || (await soft(`data/foyer/${SITE}.json`)) || {};

const now = new Date(), today = now.toISOString().slice(0, 10), since = new Date(now - DAYS * 864e5);
const ytId = (u) => (/(?:v=|youtu\.be\/|embed\/|shorts\/)([\w-]{11})/.exec(u || "") || [])[1] || (/^[\w-]{11}$/.test(u || "") ? u : null);
const yt = (id) => "https://www.youtube.com/watch?v=" + id;
const cleanTitle = (t) => String(t || "").replace(/^sensory\s*:?\s*/i, "").replace(/\s+-\s+luxx$/i, "").trim();
// the same file-name matching the foyer player uses
const dnorm = (t) => " " + String(t || "").toLowerCase().replace(/\.(mp4|mov|m4v|webm|mkv)$/, "").replace(/[._]/g, " ").replace(/\(.*?\)|\[.*?\]/g, " ").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim() + " ";
const tnorm = (t) => dnorm(cleanTitle(t)).trim();
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const day = (d) => d ? new Date(d.slice(0, 10) + "T12:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) : "";

/* ---- the films the TVs play trailers for: showing or coming soon at IMC, plus films added in the hub ---- */
const Q = new URLSearchParams(foyer.q || "");
const hidden = new Set((Q.get("hide") || "").split("|").filter(Boolean));
const myTr = Object.fromEntries((Q.get("tl") || "").split("|").map((x) => x.split("~")).filter((x) => x[0] && x[1]));
let gm = {}; try { const g = Q.get("gm"); if (g) gm = JSON.parse(Buffer.from(g.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")); } catch {}
const films = new Map();
for (const list of [imc.today || [], imc.comingSoon || [], imc.kidsClub || [], imc.luxx || [], ...(imc.days || []).map((d) => d.films || [])])
  for (const f of list) {
    if (!f.title) continue; const key = f.slug || f.title.toLowerCase(), o = films.get(key) || { key, title: cleanTitle(f.title), sessions: [] };
    o.trailer = o.trailer || f.trailer; o.releaseDate = o.releaseDate || f.releaseDate; o.cert = o.cert || f.cert;
    for (const s of f.sessions || []) o.sessions.push(s.date); films.set(key, o);
  }
for (const x of (Q.get("x") || "").split("|").filter(Boolean)) { const [id, t, d] = x.split("~"); if (!t) continue; const key = "x:" + id;
  if (![...films.values()].some((f) => tnorm(f.title) === tnorm(t))) films.set(key, { key, title: cleanTitle(t), trailer: yt(id), releaseDate: d || "", sessions: [], extra: true }); }
const current = [...films.values()].filter((f) => f.extra || f.sessions.some((d) => d >= today) || (f.releaseDate || "") >= today);
const onTv = current.filter((f) => !hidden.has(f.key));
for (const f of onTv) if (myTr[f.key]) f.trailer = yt(myTr[f.key]);

/* ---- trailer files the foyer PC has (it reports them to the hub), matched to films the way the player does ---- */
const files = (foyer.files || []).map((x) => ({ name: x.n, len: x.d })).filter((x) => x.name && !/\.part\.mp4$/i.test(x.name));
const titled = onTv.map((f) => ({ f, t: tnorm(f.title) })).filter((x) => x.t.length >= 3).sort((a, b) => b.t.length - a.t.length);
const have = new Map();
for (const d of files) {
  const m = gm["lf:" + d.name]; if (m === "-") continue;
  let f = m && onTv.find((x) => x.key === m);
  if (!f) { const n = dnorm(d.name), hit = titled.find((x) => n.includes(" " + x.t + " ")) || titled.find((x) => x.t.length >= 6 && n.replace(/ /g, "").includes(x.t.replace(/ /g, ""))); f = hit && hit.f; }
  if (f) { if (!have.has(f.key)) have.set(f.key, []); have.get(f.key).push(d); }
}

/* ---- official trailers from the distributors' channels, newest first ---- */
const official = (rec.items || []).filter((x) => x.id && x.published).map((x) => ({ ...x, at: new Date(x.published) })).sort((a, b) => b.at - a.at);
const forFilm = (f) => official.filter((x) => { const a = tnorm(x.film || x.title), b = tnorm(f.title); return a === b || (b.length >= 6 && (a.startsWith(b + " ") || dnorm(x.title).includes(" " + b + " "))); });
const isRed = (id) => { const t = trl[yt(id)]; return !!(t && t.red) || /red.?band|restricted/i.test((t && t.title) || ""); };

const noFile = [], updated = [], notOnTv = [];
for (const f of onTv.sort((a, b) => (a.releaseDate || "").localeCompare(b.releaseDate || ""))) {
  const offs = forFilm(f).filter((x) => !isRed(x.id)), fresh = offs.filter((x) => x.at >= since), cur = ytId(f.trailer);
  const mine = have.get(f.key);
  if (!mine) {
    // no file: the trailer the TVs fall back to (YouTube), plus any newer official one
    const best = offs[0] && offs[0].id !== cur ? offs[0] : null;
    if (!cur && !best) { noFile.push({ f, none: true }); continue; }
    noFile.push({ f, cur, curTitle: (trl[yt(cur)] || {}).title || "", best, isNew: !!fresh.length });
  } else if (fresh.length) {
    // has a file, but a new official trailer came out this week; a different length means the file isn't that trailer
    for (const x of fresh) { const len = dur[x.id], same = len && mine.some((d) => Math.abs((d.len || 0) - len) <= 2);
      if (!same) updated.push({ f, x, files: mine, len }); }
  }
}
// trailers the TVs won't play because YouTube age-restricts them or their captions have strong language
const okd = new Set((Q.get("ok") || "").split(",").filter(Boolean)), flagged = [];
for (const f of onTv) { if (okd.has(f.key)) continue; const id = ytId(f.trailer), s = id && tsafe[id]; if (s && (s.age || (s.swears || []).length)) flagged.push({ f, id, s }); }
// what each film is doing on the TVs, using the same rules as the foyer player
const SAFE = ["U", "PG", "12A", "12"], RED = /red[\s-]?band|uncensored|unrated|explicit|nsfw|restricted|\b18\+|age[\s-]?restricted/i;
const status = (f) => {
  if (hidden.has(f.key)) return { on: false, why: "Taken off in the hub" };
  const c = String(f.cert || "").toUpperCase(), mine = have.get(f.key), id = ytId(f.trailer), t = trl[yt(id)] || {}, sf = (id && tsafe[id]) || {};
  if (mine && mine.some((d) => RED.test(d.name)) || t.red || RED.test(t.title || "")) return { on: false, why: "Red-band trailer" };
  if (!okd.has(f.key) && sf.age) return { on: false, why: "Trailer is age-restricted on YouTube" };
  if (!okd.has(f.key) && (sf.swears || []).length) return { on: false, why: "Strong language in the trailer" };
  const src = mine ? "Trailer file" : "YouTube";
  if (!mine && !id) return { on: false, why: "No trailer yet" };
  if (!mine && t.unavailable) return { on: false, why: "YouTube trailer unavailable" };
  if (f.extra || SAFE.includes(c)) return { on: true, src };
  if (!c || c === "TBC") return okd.has(f.key) || (mine && sf.caps) ? { on: true, src } : { on: false, why: "No certificate yet: approve the trailer in the hub to play it" };
  return { on: false, why: `Rated ${c}: too old for the foyer` };
};
const st = current.map((f) => ({ f, ...status(f) })), playing = st.filter((x) => x.on), notPlaying = st.filter((x) => !x.on);
const tvTitles = new Set(onTv.map((f) => tnorm(f.title)));
for (const x of official) {
  if (x.at < since || x.us || isRed(x.id)) continue; const t = tnorm(x.film || x.title);
  if ([...tvTitles].some((v) => v === t || (v.length >= 6 && t.startsWith(v + " ")))) continue;
  if ((x.releaseDate || "9999") < today) continue;
  notOnTv.push(x);
}

/* ---- the email ---- */
const when = `${day(since.toISOString())} – ${day(today)}`;
const btn = (href, label) => `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="display:inline-table;margin:2px 6px 2px 0"><tr><td bgcolor="#ffd84a" style="background:#ffd84a;border:2px solid #0a1f5c;border-radius:6px"><a href="${esc(href)}" style="display:inline-block;padding:7px 14px;font:700 13px Segoe UI,Arial,sans-serif;color:#0a1f5c;text-decoration:underline">▶ ${esc(label)}</a></td></tr></table>`;
const certBadge = (c) => { c = String(c || "TBC").toUpperCase(); const col = { U: "#1a9a3c", PG: "#e0a100", "12A": "#e0581f", "12": "#e0581f", "15": "#e2157a", "18": "#c8102e" }[c] || "#778";
  return `<span style="display:inline-block;min-width:26px;text-align:center;padding:1px 6px;border-radius:4px;border:2px solid ${col};color:${col};font:800 12px Arial,sans-serif;margin-right:6px">${esc(c)}</span>`; };
const row = (title, meta, body, cert) => `<tr><td style="padding:12px 14px;border-bottom:1px solid #e6e8f0;vertical-align:top"><div style="font-weight:800;font-size:15px;color:#101436">${cert !== undefined ? certBadge(cert) : ""}${esc(title)}</div><div style="color:#667;font-size:12.5px;margin:2px 0 6px">${meta}</div>${body}</td></tr>`;
const section = (h, sub, rows, empty) => `<h2 style="font-size:18px;color:#101436;margin:26px 0 4px">${h}</h2><p style="color:#556;font-size:13px;margin:0 0 8px">${sub}</p>` +
  (rows.length ? `<table style="width:100%;border-collapse:collapse;background:#fff;border:1px solid #e6e8f0;border-radius:8px">${rows.join("")}</table>` : `<p style="color:#889;font-size:13px;font-style:italic">${empty}</p>`);
const ukBy = new Map(); for (const r of ukrel.items || []) if (r.t && r.d) { const k = tnorm(r.t); if (!ukBy.has(k)) ukBy.set(k, r.d); }
const ukDate = (f) => ukBy.get(tnorm(f.title)) || f.releaseDate || "";
const dayY = (d) => d ? new Date(d.slice(0, 10) + "T12:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";
const ukTxt = (f) => ukDate(f) ? "UK release " + dayY(ukDate(f)) : "UK release date TBC";
const rel = (f) => f.releaseDate && f.releaseDate >= today ? "Opens " + day(f.releaseDate) : f.sessions.some((d) => d >= today) ? "Showing now" : "";

const stOf = (f) => st.find((x) => x.f === f) || {};
const rowF = (f, meta, body) => row(f.title, meta, body, f.cert || "TBC");
const mini = (href, label, strong) => `<a href="${esc(href)}" style="display:inline-block;margin:2px 0 2px 4px;padding:3px 9px;border-radius:5px;border:1.5px solid #0a1f5c;background:${strong ? "#ffd84a" : "#ffffff"};color:#0a1f5c;font:700 12px Arial,sans-serif;text-decoration:underline;white-space:nowrap">▶ ${esc(label)}</a>`;
const s1rows = noFile.map(({ f, cur, best, isNew, none }) => { const so = stOf(f);
  return `<tr><td style="padding:8px 10px;border-bottom:1px solid #eef0f5;vertical-align:top">${certBadge(f.cert || "TBC")}<b style="color:#101436;font-size:13.5px">${esc(f.title)}</b>${isNew ? ` <span style="color:#c0392b;font-size:11px;font-weight:800">NEW TRAILER</span>` : ""}
    <div style="font-size:11.5px;color:#778;margin:2px 0 0 40px">${esc(ukTxt(f))} · <span style="color:${so.on ? "#1a7a35" : "#a33"}">${so.on ? "playing from YouTube" : "not playing" + (so.why ? ": " + esc(so.why.replace(/:.*$/, "")) : "")}</span></div></td>
    <td style="padding:8px 10px;border-bottom:1px solid #eef0f5;text-align:right;vertical-align:top">${none ? `<span style="font-size:12px;color:#a33">No trailer yet</span>` : (best ? mini(yt(best.id), "Newest trailer", true) : "") + (cur ? mini(yt(cur), best ? "TV trailer" : "Trailer", !best) : "")}</td></tr>`; });
const s1 = s1rows.length ? [`<tr><td colspan="2" style="padding:0"></td></tr>${s1rows.join("")}`] : [];
const s2 = updated.map(({ f, x, files, len }) => rowF(f, [esc(ukTxt(f)), `${esc(x.dist || "")} · released ${day(x.published)}`].filter(Boolean).join(" · "),
  `<div style="font-size:13px;margin-bottom:6px">New: <b>${esc(x.title)}</b>${len ? ` (${Math.floor(len / 60)}:${String(len % 60).padStart(2, "0")})` : ""}</div><div style="font-size:12.5px;color:#667;margin-bottom:6px">In the trailers folder now: ${files.map((d) => esc(d.name)).join("; ")}</div>${btn(yt(x.id), "Watch / download")}`));
const stars = (w) => /^\[/.test(w) ? "bleeped word" : w.replace(/^(.).*(.)$/, (m, a, b) => a + "*".repeat(Math.max(1, m.length - 2)) + b);
const s4 = flagged.map(({ f, id, s }) => rowF(f, [esc(ukTxt(f))].filter(Boolean).join(" · "),
  `<div style="font-size:13px;color:#a33;margin-bottom:6px">${s.age ? "Age-restricted on YouTube. " : ""}${(s.swears || []).length ? "Strong language in the captions: " + esc(s.swears.map(stars).join(", ")) : ""}</div><div style="font-size:12.5px;color:#667;margin-bottom:6px">Not playing on the TVs. Find a clean (all-audiences) trailer and put it in the IMC TRAILERS folder, or approve this one in the hub if you've watched it and it's fine.</div>${btn(yt(id), "Check this trailer")}`));
const tvRow = (x) => `<tr><td style="padding:7px 10px;border-bottom:1px solid #eef0f5;font-size:13.5px">${certBadge(x.f.cert || "TBC")}<b style="color:#101436">${esc(x.f.title)}</b><div style="font-size:11.5px;color:#778;margin:2px 0 0 40px">${esc(ukTxt(x.f))}</div></td><td style="padding:7px 10px;border-bottom:1px solid #eef0f5;font-size:12.5px;color:${x.on ? "#1a7a35" : "#a33"};text-align:right">${esc(x.on ? x.src : x.why)}</td></tr>`;
const tvTable = (h, list, col) => `<div style="font-weight:800;font-size:14px;color:${col};margin:12px 0 4px">${h} (${list.length})</div>` + (list.length ? `<table style="width:100%;border-collapse:collapse;background:#fff;border:1px solid #e6e8f0">${list.map(tvRow).join("")}</table>` : `<p style="color:#889;font-size:13px;font-style:italic;margin:0">None</p>`);
const s0 = tvTable("✅ Playing on the foyer TVs", playing, "#1a7a35") + tvTable("⛔ Not playing", notPlaying, "#a33");
const s3 = notOnTv.slice(0, 15).map((x) => row(x.film || x.title, [esc(ukBy.get(tnorm(x.film || x.title)) ? "UK release " + dayY(ukBy.get(tnorm(x.film || x.title))) : x.releaseDate ? "UK release " + dayY(x.releaseDate) : x.release || ""), esc(x.dist || ""), "released " + day(x.published)].filter(Boolean).join(" · "),
  `<div style="font-size:13px;margin-bottom:6px">${esc(x.title)}</div>${btn(yt(x.id), "Watch")}`));
const html = `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:680px;margin:0 auto;background:#f5f6fa;padding:20px;color:#223">
<div style="background:linear-gradient(135deg,#0a1f5c,#1557c0);color:#fff;border-radius:10px;padding:18px 20px"><div style="font-size:12px;letter-spacing:.2em;color:#ffd84a;font-weight:700">IMC ENNISKILLEN · FOYER TVS</div><div style="font-size:22px;font-weight:800;margin-top:4px">Weekly trailer check</div><div style="font-size:13px;opacity:.85;margin-top:2px">${when}</div></div>
<p style="font-size:14px;margin:16px 0 0">${noFile.length} film${noFile.length === 1 ? "" : "s"} on the TVs with no trailer file, ${updated.length} updated trailer${updated.length === 1 ? "" : "s"} this week, and ${notOnTv.length} new trailer${notOnTv.length === 1 ? "" : "s"} for films not on the TVs yet.</p>
<h2 style="font-size:18px;color:#101436;margin:26px 0 4px">What's on the foyer TVs</h2><p style="color:#556;font-size:13px;margin:0 0 4px">Every film showing or coming soon, with its BBFC certificate. Only U, PG, 12A and 12 trailers play in the foyer.</p>${s0}
${section("1. Films with no trailer in the IMC Trailers folder", "Download the trailer and put it in the IMC TRAILERS folder so it plays reliably. “Newest trailer” is the latest official one; “TV trailer” is what the TVs use now.", s1, "Every film on the TVs has a trailer file. 🎉")}
${section("2. Updated trailers this week", "A new official trailer came out for a film you already have a file for. Swap the file if the new one is better.", s2, "No new trailers this week for films you already have files for.")}
${flagged.length ? section("⚠ Trailers kept off the TVs for children's safety", "YouTube age-restricts these, or their captions contain strong language, so the TVs skip them.", s4, "") : ""}
${section("3. New trailers for films not on the TVs yet", "Released this week by UK distributors, for films that aren't on IMC's listings yet. Useful if you're adding them as extras.", s3, "None this week.")}
<p style="font-size:11.5px;color:#889;margin-top:24px">Trailer files are checked against the list the foyer PC last sent to the hub (${esc(day((foyer.updated || "").slice(0, 10)) || "unknown")}). Red-band trailers are left out, and trailers are checked for age restrictions and strong language. Sent automatically each week by the IMC hub.</p></div>`;
const text = [`IMC Enniskillen foyer TVs: weekly trailer check (${when})`, "",
  "PLAYING ON THE FOYER TVS", ...(playing.length ? playing.map((x) => `- [${x.f.cert || "TBC"}] ${x.f.title} (${x.src}; ${ukTxt(x.f)})`) : ["- none"]), "",
  "NOT PLAYING", ...(notPlaying.length ? notPlaying.map((x) => `- [${x.f.cert || "TBC"}] ${x.f.title} (${ukTxt(x.f)}): ${x.why}`) : ["- none"]), "",
  "1. FILMS WITH NO TRAILER IN THE IMC TRAILERS FOLDER", ...(noFile.length ? noFile.map(({ f, cur, best, none }) => `- [${f.cert || "TBC"}] ${f.title} (${ukTxt(f)}): ${none ? "no trailer found yet" : [best && "newest official " + yt(best.id), cur && (stOf(f).on ? "playing on the TVs from YouTube " : "YouTube (not playing: " + stOf(f).why + ") ") + yt(cur)].filter(Boolean).join(" | ")}`) : ["- none"]), "",
  "2. UPDATED TRAILERS THIS WEEK", ...(updated.length ? updated.map(({ f, x }) => `- ${f.title}: ${x.title} ${yt(x.id)}`) : ["- none"]), "",
  ...(flagged.length ? ["KEPT OFF THE TVS FOR CHILDREN'S SAFETY", ...flagged.map(({ f, id, s }) => `- ${f.title}: ${s.age ? "age-restricted; " : ""}${(s.swears || []).map(stars).join(", ")} ${yt(id)}`), ""] : []),
  "3. NEW TRAILERS FOR FILMS NOT ON THE TVS YET", ...(notOnTv.length ? notOnTv.slice(0, 15).map((x) => `- ${x.film || x.title}: ${x.title} ${yt(x.id)}`) : ["- none"])].join("\n");
await fs.mkdir(OUT, { recursive: true });
await fs.writeFile(path.join(OUT, "trailer-report.html"), html);
await fs.writeFile(path.join(OUT, "trailer-report.txt"), text);
console.log(JSON.stringify({ subject: `Foyer TVs: weekly trailer check (${when})`, noFile: noFile.length, updated: updated.length, notOnTv: notOnTv.length, flagged: flagged.length, playing: playing.length, notPlaying: notPlaying.length, filesReported: files.length, foyerUpdated: foyer.updated || null }));
