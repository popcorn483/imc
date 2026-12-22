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
const onTv = [...films.values()].filter((f) => !hidden.has(f.key) && (f.extra || f.sessions.some((d) => d >= today) || (f.releaseDate || "") >= today));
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
const tvTitles = new Set(onTv.map((f) => tnorm(f.title)));
for (const x of official) {
  if (x.at < since || x.us || isRed(x.id)) continue; const t = tnorm(x.film || x.title);
  if ([...tvTitles].some((v) => v === t || (v.length >= 6 && t.startsWith(v + " ")))) continue;
  if ((x.releaseDate || "9999") < today) continue;
  notOnTv.push(x);
}

/* ---- the email ---- */
const when = `${day(since.toISOString())} – ${day(today)}`;
const btn = (href, label) => `<a href="${esc(href)}" style="display:inline-block;background:#1557c0;color:#fff;text-decoration:none;font-weight:700;padding:6px 12px;border-radius:6px;font-size:13px">${esc(label)}</a>`;
const row = (title, meta, body) => `<tr><td style="padding:12px 14px;border-bottom:1px solid #e6e8f0;vertical-align:top"><div style="font-weight:800;font-size:15px;color:#101436">${esc(title)}</div><div style="color:#667;font-size:12.5px;margin:2px 0 6px">${meta}</div>${body}</td></tr>`;
const section = (h, sub, rows, empty) => `<h2 style="font-size:18px;color:#101436;margin:26px 0 4px">${h}</h2><p style="color:#556;font-size:13px;margin:0 0 8px">${sub}</p>` +
  (rows.length ? `<table style="width:100%;border-collapse:collapse;background:#fff;border:1px solid #e6e8f0;border-radius:8px">${rows.join("")}</table>` : `<p style="color:#889;font-size:13px;font-style:italic">${empty}</p>`);
const rel = (f) => f.releaseDate && f.releaseDate >= today ? "Opens " + day(f.releaseDate) : f.sessions.some((d) => d >= today) ? "Showing now" : "";

const s1 = noFile.map(({ f, cur, curTitle, best, isNew, none }) => row(f.title, [rel(f), f.cert && "Cert " + esc(f.cert), isNew && "<b style='color:#c0392b'>New trailer this week</b>"].filter(Boolean).join(" · "),
  none ? `<div style="font-size:13px;color:#a33">No trailer found yet: not on the TVs until there is one.</div>` :
  (best ? `<div style="font-size:13px;margin-bottom:6px">Newest official trailer: ${esc(best.title)} <span style="color:#889">(${esc(best.dist || "")}, ${day(best.published)})</span></div>${btn(yt(best.id), "Watch / download")}` : "") +
  (cur ? `<div style="font-size:13px;margin:${best ? "10px" : "0"} 0 6px">${best ? "The TVs are playing this one from YouTube at the moment" : "The TVs play this from YouTube"}: ${esc(curTitle || "trailer")}</div>${btn(yt(cur), best ? "Current YouTube trailer" : "Watch / download")}` : "")));
const s2 = updated.map(({ f, x, files, len }) => row(f.title, [rel(f), `${esc(x.dist || "")} · released ${day(x.published)}`].filter(Boolean).join(" · "),
  `<div style="font-size:13px;margin-bottom:6px">New: <b>${esc(x.title)}</b>${len ? ` (${Math.floor(len / 60)}:${String(len % 60).padStart(2, "0")})` : ""}</div><div style="font-size:12.5px;color:#667;margin-bottom:6px">In the trailers folder now: ${files.map((d) => esc(d.name)).join("; ")}</div>${btn(yt(x.id), "Watch / download")}`));
const s3 = notOnTv.slice(0, 15).map((x) => row(x.film || x.title, [x.releaseDate ? "Opens " + day(x.releaseDate) : esc(x.release || ""), esc(x.dist || ""), "released " + day(x.published)].filter(Boolean).join(" · "),
  `<div style="font-size:13px;margin-bottom:6px">${esc(x.title)}</div>${btn(yt(x.id), "Watch")}`));
const html = `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:680px;margin:0 auto;background:#f5f6fa;padding:20px;color:#223">
<div style="background:linear-gradient(135deg,#0a1f5c,#1557c0);color:#fff;border-radius:10px;padding:18px 20px"><div style="font-size:12px;letter-spacing:.2em;color:#ffd84a;font-weight:700">IMC ENNISKILLEN · FOYER TVS</div><div style="font-size:22px;font-weight:800;margin-top:4px">Weekly trailer check</div><div style="font-size:13px;opacity:.85;margin-top:2px">${when}</div></div>
<p style="font-size:14px;margin:16px 0 0">${noFile.length} film${noFile.length === 1 ? "" : "s"} on the TVs with no trailer file, ${updated.length} updated trailer${updated.length === 1 ? "" : "s"} this week, and ${notOnTv.length} new trailer${notOnTv.length === 1 ? "" : "s"} for films not on the TVs yet.</p>
${section("1. Films with no trailer in the IMC Trailers folder", "These play from YouTube on the TVs (or not at all). Download the trailer and put it in the IMC TRAILERS folder so it plays reliably.", s1, "Every film on the TVs has a trailer file. 🎉")}
${section("2. Updated trailers this week", "A new official trailer came out for a film you already have a file for. Swap the file if the new one is better.", s2, "No new trailers this week for films you already have files for.")}
${section("3. New trailers for films not on the TVs yet", "Released this week by UK distributors, for films that aren't on IMC's listings yet. Useful if you're adding them as extras.", s3, "None this week.")}
<p style="font-size:11.5px;color:#889;margin-top:24px">Trailer files are checked against the list the foyer PC last sent to the hub (${esc(day((foyer.updated || "").slice(0, 10)) || "unknown")}). Red-band trailers are left out. Sent automatically each week by the IMC hub.</p></div>`;
const text = [`IMC Enniskillen foyer TVs: weekly trailer check (${when})`, "",
  "1. FILMS WITH NO TRAILER IN THE IMC TRAILERS FOLDER", ...(noFile.length ? noFile.map(({ f, cur, best, none }) => `- ${f.title}${rel(f) ? " (" + rel(f) + ")" : ""}: ${none ? "no trailer found yet" : [best && "newest official " + yt(best.id), cur && "on the TVs now " + yt(cur)].filter(Boolean).join(" | ")}`) : ["- none"]), "",
  "2. UPDATED TRAILERS THIS WEEK", ...(updated.length ? updated.map(({ f, x }) => `- ${f.title}: ${x.title} ${yt(x.id)}`) : ["- none"]), "",
  "3. NEW TRAILERS FOR FILMS NOT ON THE TVS YET", ...(notOnTv.length ? notOnTv.slice(0, 15).map((x) => `- ${x.film || x.title}: ${x.title} ${yt(x.id)}`) : ["- none"])].join("\n");
await fs.mkdir(OUT, { recursive: true });
await fs.writeFile(path.join(OUT, "trailer-report.html"), html);
await fs.writeFile(path.join(OUT, "trailer-report.txt"), text);
console.log(JSON.stringify({ subject: `Foyer TVs: weekly trailer check (${when})`, noFile: noFile.length, updated: updated.length, notOnTv: notOnTv.length, filesReported: files.length, foyerUpdated: foyer.updated || null }));
