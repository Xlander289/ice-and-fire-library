/* writer.js — the writing brain behind Fanfictions: the story record (normalise, defaults), word counting,
   goals, streaks, day logs, text snapshots, mentions (the story-bible X-Ray), find & replace, compiled
   exports (Markdown, text, HTML, backup JSON) and cover images. Pure logic — no views, no chrome.
   Everything stays on this device (IndexedDB key-value store for stories, localStorage `writer.*` for the day log). */
import { cfg, searchIndex, clamp } from "./core.js";
import { stripMediaMarkdown } from "./media.js";
import { getRoster, warmEntities, scan, scanText, indexStory, resolveName } from "./entities.js";
import { FANDOMS as AO3_FANDOMS, RATINGS as AO3_RATINGS, fandomList, fandomName, fandomLine, fanficMeta, ratingLabel, isNsfwRating } from "./fanfic-tags.js";

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const today = (d = new Date()) => new Date(d).toISOString().slice(0, 10);

export const STATUSES = [["draft", "Draft"], ["ongoing", "Ongoing"], ["complete", "Complete"], ["hiatus", "Hiatus"]];
// AO3's rating scale (Mature + Explicit are the adult ratings)
export const RATINGS = AO3_RATINGS;
export const CH_STATUS = [["outline", "Outline"], ["draft", "Draft"], ["revised", "Revised"], ["final", "Final"]];
export const PLOT_STATUS = [["idea", "Idea"], ["planned", "Planned"], ["drafted", "Drafted"], ["done", "Done"]];
export const ROLE_HINTS = ["POV character", "Protagonist", "Antagonist", "Supporting", "Love interest", "Mentor", "Rival", "Original character"];
export const FANDOM_HINTS = AO3_FANDOMS.map(f => f[2]);
export { ratingLabel, isNsfwRating, fanficMeta, fandomLine };
export const TEMPLATES = [["blank", "Blank — one empty chapter"], ["short", "Short story — one chapter, no outline"], ["novella", "Novella — 5 chapters, three acts"], ["novel", "Novel — 10 chapters, three acts"]];

export const label = (pairs, v) => (pairs.find(p => p[0] === v) || pairs[0])[1];

/* ---------- counting ---------- */
export const countWords = x => (String(stripMediaMarkdown(x || "")).match(/\S+/g) || []).length;
export const wordsOf = ch => countWords(ch && ch.x);
export const readingMin = words => Math.max(0, Math.round((words || 0) / 230));

export function ago(ts) {
  if (!ts) return "";
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return m + " min ago";
  const h = Math.round(m / 60);
  if (h < 24) return h + (h === 1 ? " hour ago" : " hours ago");
  const d = Math.round(h / 24);
  if (d === 1) return "yesterday";
  if (d < 30) return d + " days ago";
  return new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
export const hhmm = ts => new Date(ts).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });

/* ---------- records ---------- */
export const blankBible = () => ({ characters: [], places: [], plotlines: [], timeline: [], notes: "" });
export const newChapter = (t = "Untitled chapter") => ({ id: uid(), t, x: "", notes: "", status: "draft", target: 0, updated: Date.now() });

export function blankStory(o = {}) {
  const s = {
    id: "", kind: "fanfic", title: "", author: "", summary: "", fandom: "A Song of Ice and Fire", rating: "", adult: "", status: "draft",
    fandoms: ["a song of ice and fire"],
    tags: [], chapters: [newChapter("Chapter 1")], cats: ["Act I", "Act II", "Act III"], bible: blankBible(), outline: [],
    goal: { daily: 0, total: 0, deadline: "" }, snapshots: [], wordsByDay: {}, lastChId: "", source: "fanfic", ...o,
  };
  if (!Array.isArray(s.fandoms) || !s.fandoms.length) s.fandoms = fandomList(s.fandom || "A Song of Ice and Fire");
  if (!s.fandom && s.fandoms.length) s.fandom = fandomName(s.fandoms[0]);
  return s;
}
/** A new story from a template: chapter stubs and the outline board's acts. */
export function templateStory(tpl, o = {}) {
  const s = blankStory(o);
  const n = tpl === "novel" ? 10 : tpl === "novella" ? 5 : 1;
  s.chapters = Array.from({ length: n }, (_, i) => newChapter("Chapter " + (i + 1)));
  s.cats = tpl === "novel" || tpl === "novella" ? ["Act I", "Act II", "Act III"] : ["Scenes"];
  return s;
}

export const splitTags = str => [...new Set(String(str || "").split(",").map(t => t.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 40)).filter(Boolean))].slice(0, 16);
export const tagsToText = tags => (tags || []).join(", ");

const arr = v => (Array.isArray(v) ? v : []);
const oneOf = (pairs, v, d) => (pairs.some(p => p[0] === v) ? v : d);

/** getBook()'s record → a complete, mutable story (fills every field the workspace expects, also for old stories). */
export function normalizeStory(b) {
  const s = { ...b, kind: "fanfic" };
  s.title = b.title || "";
  s.author = b.author || "";
  s.summary = b.summary || "";
  // AO3-style fandoms: one or more (two or more = crossover); `fandom` mirrors the first for old code paths
  s.fandoms = fandomList(Array.isArray(b.fandoms) && b.fandoms.length ? b.fandoms : (b.fandom || ""));
  s.fandom = s.fandoms.length ? fandomName(s.fandoms[0]) : (b.fandom || "");
  s.rating = AO3_RATINGS.some(r => r[0] === b.rating) ? (b.rating || "") : "";
  s.adult = b.adult === "yes" || b.adult === "no" ? b.adult : "";
  s.status = oneOf(STATUSES, b.status, "draft");
  s.tags = Array.isArray(b.tags) ? b.tags : splitTags(b.tags);
  s.chapters = arr(b.chapters).map(c => ({
    id: c.id || uid(), t: c.t || "", x: c.x || "", notes: c.notes || "",
    status: oneOf(CH_STATUS, c.status, "draft"), target: Math.max(0, Number(c.target) || 0), updated: Number(c.updated) || Number(b.updated) || Date.now(),
  }));
  if (!s.chapters.length) s.chapters.push(newChapter("Chapter 1"));
  s.cats = arr(b.cats).filter(x => typeof x === "string" && x.trim()).length ? arr(b.cats).filter(x => typeof x === "string" && x.trim()) : ["Act I", "Act II", "Act III"];
  const bl = b.bible && typeof b.bible === "object" ? b.bible : {};
  s.bible = {
    characters: arr(bl.characters).map(c => ({ id: c.id || uid(), name: c.name || "", role: c.role || "", traits: c.traits || "", desc: c.desc || "", arc: c.arc || "" })),
    places: arr(bl.places).map(p => ({ id: p.id || uid(), name: p.name || "", desc: p.desc || "" })),
    plotlines: arr(bl.plotlines).map(p => ({ id: p.id || uid(), name: p.name || "", status: oneOf(PLOT_STATUS, p.status, "idea"), desc: p.desc || "" })),
    timeline: arr(bl.timeline).map(e => ({ id: e.id || uid(), when: e.when || "", name: e.name || "", desc: e.desc || "" })),
    notes: String(bl.notes || ""),
  };
  s.outline = arr(b.outline).map(o => ({
    id: o.id || uid(), cat: s.cats.includes(o.cat) ? o.cat : s.cats[0], title: o.title || "", summary: o.summary || "",
    notes: o.notes || "", status: oneOf(PLOT_STATUS, o.status, "idea"), chId: o.chId || null,
  }));
  const g = b.goal && typeof b.goal === "object" ? b.goal : {};
  s.goal = { daily: Math.max(0, Number(g.daily) || 0), total: Math.max(0, Number(g.total) || 0), deadline: /^\d{4}-\d{2}-\d{2}$/.test(g.deadline || "") ? g.deadline : "" };
  s.snapshots = arr(b.snapshots).map(x => ({ id: x.id || uid(), at: Number(x.at) || 0, label: x.label || "Snapshot", chapters: arr(x.chapters).map(c => ({ t: c.t || "", x: c.x || "" })) })).slice(0, 15);
  s.wordsByDay = b.wordsByDay && typeof b.wordsByDay === "object" ? { ...b.wordsByDay } : {};
  s.lastChId = b.lastChId || "";
  return s;
}

/* ---------- the day log + global writing goal (localStorage `writer.*`) ---------- */
const WS = "writer.stats";
export function writerStats() {
  const v = cfg.get(WS, null);
  const st = { total: 0, ms: 0, byDay: {}, days: [], ...(v && typeof v === "object" ? v : {}) };
  if (!st.byDay || typeof st.byDay !== "object") st.byDay = {};
  if (!Array.isArray(st.days) || !st.days.length) st.days = Object.keys(st.byDay).filter(d => st.byDay[d] > 0);
  return st;
}
export const saveWriterStats = st => cfg.set(WS, st);
export const dailyGoal = () => { const n = Number(cfg.get("writer.daily", 500)); return n > 0 ? n : 500; };
export function setDailyGoal(n) {
  n = clamp(Math.round(Number(n) || 500), 50, 20000);
  cfg.set("writer.daily", n === 500 ? undefined : n);
  return n;
}
export const penName = () => String(cfg.get("writer.pen", "") || "");
export const rememberPen = name => cfg.set("writer.pen", name ? String(name).trim() : undefined);

/** Net words added (or removed) today: kept on the story AND in the global day log. */
export function bumpWordDay(story, delta) {
  if (!delta) return;
  const k = today();
  story.wordsByDay = story.wordsByDay || {};
  story.wordsByDay[k] = Math.max(0, Math.round((story.wordsByDay[k] || 0) + delta));
  if (!story.wordsByDay[k]) delete story.wordsByDay[k];
  const st = writerStats();
  st.byDay[k] = Math.max(0, Math.round((st.byDay[k] || 0) + delta));
  if (!st.byDay[k]) delete st.byDay[k];
  st.total = Math.max(0, Math.round((st.total || 0) + delta));
  st.days = Object.keys(st.byDay).filter(d => st.byDay[d] > 0);
  saveWriterStats(st);
}
export const todayWords = byDay => Math.max(0, Math.round(Number((byDay || {})[today()]) || 0));
export function lastDays(byDay, n) {
  const out = [];
  const d = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const x = new Date(d); x.setDate(x.getDate() - i);
    const k = today(x);
    out.push([k, Math.max(0, Math.round(Number((byDay || {})[k]) || 0))]);
  }
  return out;
}
export function streakOf(byDay) {
  const has = k => (Number((byDay || {})[k]) || 0) > 0;
  let n = 0; const d = new Date();
  if (!has(today(d))) d.setDate(d.getDate() - 1);
  while (has(today(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
export function bestStreakOf(byDay) {
  const keys = Object.keys(byDay || {}).filter(k => byDay[k] > 0).sort();
  let best = 0, run = 0, prev = null;
  for (const k of keys) {
    const d = new Date(k + "T00:00:00Z");
    run = prev && Math.round((d - prev) / 86400000) === 1 ? run + 1 : 1;
    if (run > best) best = run;
    prev = d;
  }
  return best;
}

/* ---------- story analytics ---------- */
const paraBlocks = x => String(x || "").replace(/\r\n?/g, "\n").split(/\n{2,}/).map(b => b.trim()).filter(Boolean);
export function storyStats(story) {
  const chs = story.chapters || [];
  let words = 0, longest = 0, longestT = "", paragraphs = 0, dialogue = 0, written = 0;
  for (const c of chs) {
    const w = countWords(c.x);
    words += w; if (w) written++;
    if (w > longest) { longest = w; longestT = c.t || "Untitled chapter"; }
    for (const b of paraBlocks(c.x)) {
      paragraphs++;
      if (/^[“"']/.test(b.replace(/\n/g, " "))) dialogue++;
    }
  }
  return {
    words, chapters: chs.length, written, avg: written ? Math.round(words / written) : 0, longest, longestT, paragraphs,
    readMin: readingMin(words), dialoguePct: paragraphs ? Math.round(dialogue / paragraphs * 100) : 0,
  };
}
/** Progress toward the story's overall word goal / deadline. */
export function goalInfo(story) {
  const g = story.goal || {};
  const words = storyStats(story).words;
  const total = Math.max(0, Number(g.total) || 0);
  const info = { total, words, pct: total ? clamp(Math.round(words / total * 100), 0, 100) : 0, left: Math.max(0, total - words), daysLeft: null, perDay: 0, overdue: false };
  if (g.deadline) {
    const end = new Date(g.deadline + "T23:59:59");
    const ms = end - Date.now();
    info.daysLeft = Math.max(0, Math.ceil(ms / 86400000));
    info.overdue = ms < 0;
    if (total && info.left > 0 && info.daysLeft > 0) info.perDay = Math.ceil(info.left / info.daysLeft);
  }
  return info;
}

/* ---------- snapshots (revision history) ---------- */
export function takeSnapshot(story, label) {
  story.snapshots = story.snapshots || [];
  story.snapshots.unshift({ id: uid(), at: Date.now(), label: label || "Snapshot", chapters: story.chapters.map(c => ({ t: c.t || "", x: c.x || "" })) });
  if (story.snapshots.length > 15) story.snapshots.length = 15;
  return story.snapshots[0];
}
export function restoreSnapshot(story, sid) {
  const s = (story.snapshots || []).find(x => x.id === sid);
  if (!s) return false;
  const cur = story.chapters || [];
  story.chapters = s.chapters.map((c, i) => {
    const base = cur[i] ? { ...cur[i] } : newChapter(c.t || "Chapter " + (i + 1));
    return { ...base, t: c.t || "", x: c.x || "" };
  });
  if (!story.chapters.length) story.chapters.push(newChapter("Chapter 1"));
  return true;
}
export const snapshotWords = s => (s.chapters || []).reduce((a, c) => a + countWords(c.x), 0);

/* ---------- mentions: your story bible + the canon library (X-Ray for writers) ---------- */
const escRe = t => String(t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const wordIn = (text, name) => {
  name = String(name || "").trim();
  if (name.length < 3 || !text) return false;
  try { return new RegExp("(^|[^\\p{L}])" + escRe(name) + "([^\\p{L}]|$)", "iu").test(text); } catch (e) { return text.toLowerCase().includes(name.toLowerCase()); }
};
let canonP = null;
export const canonChars = () => (canonP ||= searchIndex().then(ix => (ix.chars || []).map(c => ({ n: c.n, i: c.i }))).catch(() => []));
export const canonCharByName = async name => {
  const l = String(name || "").trim().toLowerCase();
  if (!l) return null;
  return (await canonChars()).find(c => String(c.n || "").toLowerCase() === l) || null;
};
/** Canon id for a written name — full name, nickname or epithet ("Ned", "the Imp", "Dany"). Null if ambiguous or unknown. */
export async function canonIdFor(name) {
  try { return resolveName(await getRoster(), name); } catch (e) { return null; }
}
/** Synchronous canon id lookup — only answers once the roster has been loaded (storyCast/mentions do that). */
export function canonIdNow(name) {
  const r = castCache.data && castCache.data.roster;
  return r ? resolveName(r, name) : null;
}
export { warmEntities };
export async function mentions(text, story) {
  const t = String(text || "");
  const bl = (story && story.bible) || {};
  const chars = (bl.characters || []).filter(c => c.name && wordIn(t, c.name));
  const places = (bl.places || []).filter(p => p.name && wordIn(t, p.name));
  const seen = new Set(chars.map(c => c.name.toLowerCase()));
  const canon = [];
  // the library's own name resolver: full names, nicknames and epithets, with shared first names
  // ("Jon", "Brandon", "Walder") settled from the surrounding prose
  if (t.trim().length > 24) {
    try {
      const roster = await getRoster();
      const mine = new Set();                       // bible entries that are canon figures ("Ned" → Eddard Stark)
      for (const c of chars) { const id = resolveName(roster, c.name); if (id != null) mine.add(id); }
      const res = await scan(roster, t);
      for (const c of res.cast) {
        if (seen.has(String(c.n).toLowerCase()) || mine.has(c.i)) continue;
        canon.push(c);
        if (canon.length >= 24) break;
      }
    } catch (e) { /* roster unavailable — the bible scan above still stands */ }
  }
  return { chars, places, canon };
}
/** Chapter titles in which a bible name appears (for the bible cards). */
export function appearsIn(name, story, cast) {
  const nm = String(name || "").trim();
  if (nm && cast && cast.roster) {
    const id = resolveName(cast.roster, nm);
    if (id != null) {
      const titles = cast.titles.get(id);
      if (titles) return titles.slice();
    }
  }
  return (story.chapters || []).filter(c => wordIn(c.x, nm)).map(c => c.t || "Untitled chapter");
}

/* ---------- the story-wide cast: who appears in which chapter, and who is new ---------- */
let castCache = { sig: "", data: null };
/** Index every chapter of a story (cached until the chapters change). Feeds X-Ray "first appearance"
    badges and alias-aware "appears in" lines in the Story Bible. */
export async function storyCast(story) {
  const chs = (story && story.chapters) || [];
  const sig = String((story && story.id) || "") + "|" + chs.map(c => c.id + ":" + String(c.x || "").length + ":" + String(c.t || "").length).join(",");
  if (castCache.sig === sig && castCache.data) return castCache.data;
  const ix = await indexStory(chs.map(c => ({ id: c.id, text: c.x || "" })));
  const titleOf = new Map(chs.map(c => [String(c.id), c.t || "Untitled chapter"]));
  const titles = new Map(), count = new Map();
  for (const [id, list] of ix.titles) {
    const names = list.map(cid => titleOf.get(cid) || "Untitled chapter");
    titles.set(id, names);
    count.set(id, names.length);
  }
  const data = { roster: ix.roster, firstAt: ix.firstAt, titles, count, byCh: ix.byCh };
  castCache = { sig, data };
  return data;
}

/* ---------- find & replace ---------- */
export function findReplace(text, find, rep) {
  if (!find) return { text: String(text || ""), count: 0 };
  const re = new RegExp(escRe(find), "gi");
  const src = String(text || "");
  const count = (src.match(re) || []).length;
  return { text: src.replace(re, () => rep), count };
}

/* ---------- exports ---------- */
const escHtml = s => String(s ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
const DEMO_CSS = `.xpbook{max-width:40em;margin:0 auto;padding:2.4em 1.2em 4em;font-family:"Iowan Old Style",Palatino,Georgia,serif;line-height:1.68;color:#2a2113;background:#fbf7ee}
.xpbook h1{font-size:2.1em;line-height:1.15;margin:.2em 0 .3em;text-align:center}
.titlepage{text-align:center;padding:3em 0 2.4em;border-bottom:1px solid #d8cbb0;margin-bottom:2.2em}
.titlepage .by{font-style:italic;font-size:1.15em;margin:.2em 0 1em}
.titlepage .sum{max-width:30em;margin:0 auto 1em}
.titlepage .meta{font-size:.82em;color:#7a6c53;margin:.15em 0;font-family:system-ui,sans-serif}
.toc{max-width:30em;margin:0 auto 2.4em;font-family:system-ui,sans-serif;font-size:.92em}
.toc h2{font-size:.95em;text-transform:uppercase;letter-spacing:.14em;color:#7a6c53}
.toc ol{padding-left:1.4em;line-height:1.9}
.ch{margin:0 0 3em}
.ch h2{font-size:1.5em;text-align:center;margin:2.2em 0 1.1em}
.ch h2 small{display:block;font-family:system-ui,sans-serif;font-size:.55em;font-weight:400;letter-spacing:.16em;text-transform:uppercase;color:#7a6c53;margin-bottom:.5em}
.ch h3{font-size:1.05em;font-style:italic;margin:1.6em 0 .7em;text-align:center;font-weight:500}
.ch p{margin:0 0 1em;text-indent:1.4em}
.ch p:first-of-type{text-indent:0}
.ch .empty{color:#7a6c53;font-style:italic;text-indent:0}
.end{text-align:center;font-family:system-ui,sans-serif;font-size:.78em;letter-spacing:.12em;text-transform:uppercase;color:#7a6c53;margin-top:3em}
@media print{body{margin:0;background:#fff}.xpbook{max-width:none}.ch{page-break-before:always}.ch:first-of-type{page-break-before:auto}}`;
export const COMPILED_CSS = DEMO_CSS;

/** The chapters of a story as a compiled book, ready to render in the preview layer or export as HTML. */
export function compiledBody(story, chapterId) {
  const chs = story.chapters || [];
  const picked = chapterId ? chs.filter(c => c.id === chapterId) : chs;
  return picked.map(c => {
    const n = chs.indexOf(c) + 1;
    const body = paraBlocks(c.x).map(b => b.startsWith("## ") ? `<h3>${escHtml(b.slice(3).trim())}</h3>` : `<p>${escHtml(b.replace(/\n/g, " "))}</p>`).join("\n");
    return `<section class="ch"><h2><small>Chapter ${n}</small>${escHtml(c.t || "Untitled chapter")}</h2>\n${body || `<p class="empty">This chapter hasn't been written yet.</p>`}</section>`;
  }).join("\n");
}
export function compiledHtml(story, chapterId) {
  const st = storyStats(story);
  const meta = [fandomLine(story.fandoms || story.fandom, false), label(STATUSES, story.status), story.rating ? label(RATINGS, story.rating) : ""].filter(Boolean);
  const toc = chapterId ? "" : `<nav class="toc"><h2>Contents</h2><ol>${(story.chapters || []).map(c => `<li>${escHtml(c.t || "Untitled chapter")}</li>`).join("")}</ol></nav>`;
  return `<article class="xpbook"><header class="titlepage"><h1>${escHtml(story.title || "Untitled story")}</h1>${story.author ? `<p class="by">by ${escHtml(story.author)}</p>` : ""}${story.summary ? `<p class="sum">${escHtml(story.summary)}</p>` : ""}${meta.length ? `<p class="meta">${escHtml(meta.join(" · "))}</p>` : ""}<p class="meta">${st.words.toLocaleString("en-US")} words · ${st.chapters} chapter${st.chapters === 1 ? "" : "s"}</p></header>${toc}\n${compiledBody(story, chapterId)}\n<footer class="end">${escHtml(story.title || "Untitled story")}</footer></article>`;
}
export function htmlDocument(story, chapterId) {
  return `<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escHtml(story.title || "Story")}</title><style>body{margin:0;background:#fbf7ee}${DEMO_CSS}</style></head><body>\n${compiledHtml(story, chapterId)}\n</body></html>`;
}
export function storyMarkdown(story, chapterId) {
  const chs = chapterId ? (story.chapters || []).filter(c => c.id === chapterId) : (story.chapters || []);
  const out = [`# ${story.title || "Untitled story"}`, ""];
  if (story.author) out.push(`*by ${story.author}*`, "");
  if (story.summary) out.push(`> ${story.summary}`, "");
  const meta = [fandomLine(story.fandoms || story.fandom, false), label(STATUSES, story.status), story.rating ? label(RATINGS, story.rating) : ""].filter(Boolean);
  if (meta.length) out.push(meta.join(" · "), "");
  if (story.tags && story.tags.length) out.push(story.tags.map(t => "#" + t.replace(/\s+/g, "-")).join(" "), "");
  out.push("---", "");
  for (const c of chs) {
    out.push(`## ${c.t || "Untitled chapter"}`, "");
    for (const b of paraBlocks(c.x)) out.push(b.startsWith("## ") ? "### " + b.slice(3).trim() : b, "");
  }
  return out.join("\n");
}
export function storyText(story, chapterId) {
  const chs = chapterId ? (story.chapters || []).filter(c => c.id === chapterId) : (story.chapters || []);
  const out = [story.title || "Untitled story"];
  if (story.author) out.push("by " + story.author);
  out.push("");
  for (const c of chs) { out.push(c.t || "Untitled chapter", ""); out.push(String(c.x || "").trim(), ""); }
  return out.join("\n");
}
export function storyBackup(story) {
  const { id, ...rest } = story;
  return JSON.stringify({ app: "icefire-library", type: "fanfic", version: 1, exportedAt: new Date().toISOString(), story: rest }, null, 2);
}
export function exportStory(story, format, chapterId) {
  if (format === "md") return storyMarkdown(story, chapterId);
  if (format === "txt") return storyText(story, chapterId);
  if (format === "html") return htmlDocument(story, chapterId);
  return storyBackup(story);
}
export function parseBackup(text) {
  let j;
  try { j = JSON.parse(text); } catch (e) { throw new Error("That file isn't a story backup (not JSON)."); }
  const st = j && j.type === "fanfic" && j.story ? j.story : (j && j.story && Array.isArray(j.story.chapters) ? j.story : (j && Array.isArray(j.chapters) ? j : null));
  if (!st || !Array.isArray(st.chapters)) throw new Error("That file doesn't hold a story backup.");
  return normalizeStory({ ...st, id: "", kind: "fanfic", source: "fanfic", title: String(st.title || "Imported story"), added: 0, updated: 0 });
}

/* ---------- covers: any image → a small 2:3 WebP stored with the story (or a GIF kept as-is) ---------- */
const readDataUrl = file => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result || ""));
  r.onerror = () => rej(new Error("Couldn't read that file."));
  r.readAsDataURL(file);
});
const loadImg = src => new Promise((res, rej) => {
  const img = new Image();
  img.onload = () => res(img);
  img.onerror = () => rej(new Error("That image couldn't be opened."));
  img.src = src;
});
export async function coverFromFile(file) {
  if (!file) throw new Error("Choose an image file.");
  if (!/^image\/(png|jpeg|webp|gif|avif)$/i.test(file.type || "")) throw new Error("Choose an image (PNG, JPEG, WebP, GIF or AVIF).");
  if (file.size > 8 * 1024 * 1024) throw new Error("That image is over 8 MB.");
  if (/gif/i.test(file.type) && file.size <= 900 * 1024) return await readDataUrl(file);
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImg(url);
    const W = 360, H = 540;
    const k = Math.min(W / img.naturalWidth, H / img.naturalHeight);
    const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const g = c.getContext("2d");
    g.imageSmoothingQuality = "high";
    g.drawImage(img, 0, 0, w, h);
    return c.toDataURL("image/webp", 0.82);
  } finally { URL.revokeObjectURL(url); }
}

/* =====================================================================
   Posting a fanfic: pasted text (or a loaded file) → chapters.
   One paste, one click: chapter headings open a chapter,
   "***" / "---" become a scene break ("* * *"), everything else stays prose.
   ===================================================================== */
const NUMW = "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred";
const RE_CHAPTER = new RegExp("^(?:chapter|ch\\.?|chap\\.?|part)\\s+(?:[0-9]{1,3}|[ivxlcdm]{1,7}|" + NUMW + ")\\b", "i");
const RE_NAMED = /^(?:prologue|epilogue|interlude|afterword|appendix|introduction)\b/i;
const RE_MD = /^#{1,3}\s+(\S.*)$/;
const RE_BREAK = /^(?:\s*(?:\*|\-|–|—|_|~|•|·|=|\.)\s*){3,}$/;
const SMALL_WORDS = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "from", "in", "into", "nor", "of", "on", "or", "over", "the", "to", "up", "with", "yet"]);

/** ALL-CAPS titles read better in title case: "CHAPTER IV" → "Chapter IV", "THE WALL" → "The Wall". */
function titleCase(s) {
  if (!/[A-Za-z]{3}/.test(s) || s !== s.toUpperCase()) return s;
  const words = s.split(/\s+/);
  return words.map((w, i) => {
    if (/^(?:[IVXLCDM]{2,7}|[0-9]+|[A-Z])$/.test(w)) return w;      // numerals, roman numerals, initials
    const low = w.toLowerCase();
    if (i && SMALL_WORDS.has(low.replace(/[^a-z]/g, ""))) return low;
    return low.replace(/^([^a-z]*)([a-z])/, (m, a, b) => a + b.toUpperCase());
  }).join(" ");
}
function plainTitle(s) {
  const t = titleCase(String(s || "").replace(/^#{1,4}\s*/, "").replace(/\s+/g, " ").replace(/[\s:.\-–—]+$/, "").trim());
  return t.slice(0, 90);
}

/** The chapter title a line opens with, or null when it is ordinary prose. */
export function fanficHeading(line) {
  const s = String(line || "").trim();
  if (!s || s.length > 90 || RE_BREAK.test(s)) return null;
  const md = RE_MD.exec(s);
  if (md) return plainTitle(md[1]) || null;
  const m = RE_CHAPTER.exec(s);
  if (m) {
    // "Chapter 1" alone, "Chapter 1: The Wolf", "Chapter 1 - The Wolf" — but never a sentence that starts "Chapter 1 of the book…"
    const rest = s.slice(m[0].length).trim();
    if (!rest || /^[:.\-–—]/.test(rest) || /^[A-Z0-9"“'‘]/.test(rest)) return plainTitle(s) || null;
    return null;
  }
  const words = s.split(/\s+/).length;
  if (RE_NAMED.test(s) && words <= 6 && !(words > 2 && /\.$/.test(s))) return plainTitle(s) || null;
  // a standalone ALL-CAPS line is a title ("THE TOURNEY AT HARRENHAL"), never a shouted sentence
  const letters = s.replace(/[^A-Za-z]/g, "");
  if (letters.length >= 4 && words <= 8 && s === s.toUpperCase() && !/[.!?]$/.test(s) && /^[A-Z0-9 .,'’\-–—&:]+$/.test(s)) return plainTitle(s) || null;
  return null;
}

/** The pen name on a "by …" / "a fanfic by …" line of the title page, or "". */
function bylineOf(text) {
  for (const l of String(text || "").split(/\n+/)) {
    const m = /^(?:by|written by|a (?:fanfic|fic) by|fanfic by|fic by)\s+(.+)$/i.exec(l.trim());
    if (m) return m[1].replace(/\s+/g, " ").trim().slice(0, 60);
  }
  return "";
}

/** Pasted/loaded text → { chapters: [{ t, x }], title }. */
export function splitFanficText(raw) {
  const text = String(raw || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const blocks = [];
  const front = [];
  let cur = null;
  for (const rawLine of text.split("\n")) {
    const line = rawLine.replace(/\s+$/, "");
    const head = fanficHeading(line);
    if (head) { cur = { t: head, lines: [] }; blocks.push(cur); continue; }
    if (RE_BREAK.test(line.trim())) { (cur ? cur.lines : front).push("", "* * *", ""); continue; }
    (cur ? cur.lines : front).push(line);
  }
  const clean = arr => arr.join("\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  let title = "", author = "";
  const frontText = clean(front);
  let chapters = blocks.map((b, i) => ({ t: b.t || "Chapter " + (i + 1), x: clean(b.lines) }));

  if (frontText) {
    if (!chapters.length) chapters = [{ t: "Chapter 1", x: frontText }];
    else if (countWords(frontText) <= 20) {
      // a title page: the first line is the title, a "by …" line is the pen name
      const lines = frontText.split(/\n+/).map(l => l.trim()).filter(Boolean);
      title = plainTitle(lines[0] || "");
      author = bylineOf(lines.slice(1).join("\n"));
    } else chapters[0].x = frontText + "\n\n" + chapters[0].x;                                // real prose above the first heading
  }
  // a leading heading with almost nothing under it is the story's title, not a chapter
  if (chapters.length > 1 && countWords(chapters[0].x) < 8 && !RE_CHAPTER.test(chapters[0].t) && !RE_NAMED.test(chapters[0].t)) {
    if (!title) title = chapters[0].t;
    if (!author) author = bylineOf(chapters[0].x);
    chapters.shift();
  }
  chapters = chapters.filter(c => c.x);
  if (!chapters.length) chapters = [{ t: "Chapter 1", x: text.trim() }];
  chapters = chapters.map((c, i) => ({ t: c.t || "Chapter " + (i + 1), x: c.x }));
  return { chapters, title, author };
}

/** Best-effort title for a pasted fanfic: a front-matter line, else the first line when it reads like a title. */
export function guessFanficTitle(raw) {
  const text = String(raw || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
  if (!text) return "";
  const { title } = splitFanficText(text);
  if (title) return title;
  const first = text.split("\n").map(l => l.trim()).find(Boolean) || "";
  const t = plainTitle(first);
  if (t && t.length <= 70 && countWords(t) <= 9 && !RE_CHAPTER.test(t) && !RE_NAMED.test(t) && !/[.!?]$/.test(t) && !RE_BREAK.test(first)) return t;
  return "";
}
