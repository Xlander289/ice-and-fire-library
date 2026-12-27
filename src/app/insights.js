/* insights.js — local reading insights for the Reader: totals, streaks, pace, a daily heatmap,
   a daily goal, and Markdown export of highlights/notes. Everything stays in this browser
   (localStorage key `reader.stats`, `reader.goal`). */
import { esc, cfg, num, clamp } from "./core.js";

export const WPM = 230;                            // fallback reading speed for time estimates
export const GOALS = [15, 30, 45, 60];
const DEF_GOAL = 30;

/** Local UTC day key, matching the format already stored in `reader.stats.days`. */
export const dayKey = (d = new Date()) => new Date(d).toISOString().slice(0, 10);

export function timeStr(m) {
  m = Math.round(m);
  if (m < 60) return m + " min";
  const h = Math.floor(m / 60), r = m % 60;
  return h + " h" + (r ? " " + r + " min" : "");
}

export function readStats() {
  const s = cfg.get("reader.stats", null);
  const st = Object.assign({ ms: 0, days: [], last: 0, byDay: {}, words: 0, fin: {} }, s && typeof s === "object" ? s : {});
  if (!Array.isArray(st.days)) st.days = [];
  if (!st.byDay || typeof st.byDay !== "object") st.byDay = {};
  if (!st.fin || typeof st.fin !== "object") st.fin = {};
  if (!(st.ms > 0)) st.ms = 0;
  if (!(st.words > 0)) st.words = 0;
  return st;
}
export const saveStats = st => cfg.set("reader.stats", st);

export function streakOf(days) {
  const set = new Set(days || []);
  let n = 0;
  const d = new Date();
  if (!set.has(d.toISOString().slice(0, 10))) d.setDate(d.getDate() - 1);
  while (set.has(d.toISOString().slice(0, 10))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
export function bestStreak(days) {
  const list = [...new Set(days || [])].sort();
  let best = 0, run = 0, prev = "";
  for (const k of list) {
    if (prev) {
      const p = new Date(prev + "T00:00:00Z"), c = new Date(k + "T00:00:00Z");
      run = Math.round((c - p) / 86400000) === 1 ? run + 1 : 1;
    } else run = 1;
    if (run > best) best = run;
    prev = k;
  }
  return best;
}

export function goalMin() {
  const g = Number(cfg.get("reader.goal", DEF_GOAL));
  return GOALS.includes(g) ? g : DEF_GOAL;
}
export function setGoal(g) {
  g = Number(g);
  if (!GOALS.includes(g)) g = DEF_GOAL;
  cfg.set("reader.goal", g === DEF_GOAL ? undefined : g);
}

export function todayMs(st = readStats()) {
  return Math.max(0, Number(st.byDay[dayKey()]) || 0);
}
/** Measured words-per-minute, or null when there isn't enough data (or the figure is implausible). */
export function paceWpm(st = readStats()) {
  if (!(st.ms > 180000) || !(st.words > 800)) return null;
  const v = st.words / (st.ms / 60000);
  return v >= 120 && v <= 520 ? v : null;
}

function heatHtml(st, activeDays) {
  const weeks = 12;
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const start = new Date(today);
  start.setUTCDate(start.getUTCDate() - (weeks * 7 - 1));
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));   // back to Monday
  let html = "", cells = 0;
  for (let i = 0; i < weeks * 7 + 7; i++) {
    const d = new Date(start); d.setUTCDate(start.getUTCDate() + i);
    if (d > today) break;
    const k = d.toISOString().slice(0, 10);
    const min = Math.round((st.byDay[k] || 0) / 60000);
    const lv = min <= 0 ? 0 : min < 5 ? 1 : min < 15 ? 2 : min < 30 ? 3 : 4;
    html += `<i class="hl l${lv}" title="${k} · ${min ? min + " min" : "no reading"}"></i>`;
    cells++;
  }
  const key = [["l1", "under 5 min"], ["l2", "5 to 15 min"], ["l3", "15 to 30 min"], ["l4", "30 min or more"]]
    .map(([c, t]) => `<i class="hl ${c}" title="${t}" aria-label="${t}"></i>`).join("");
  return `<details class="acc ins-heat-d">
    <summary><span>Last ${weeks} weeks</span><span class="count">${activeDays} ${activeDays === 1 ? "day" : "days"}</span></summary>
    <div class="accbody">
      <div class="ins-heat" role="img" aria-label="Reading heatmap for the last ${weeks} weeks">${html}</div>
      <div class="ins-key">${key}</div>
    </div>
  </details>`;
}

/** Reading insights block. `data-g` buttons are wired by the caller via bindInsights(). */
export function insightsHtml(st = readStats()) {
  const streak = streakOf(st.days), best = bestStreak(st.days);
  const goal = goalMin(), today = todayMs(st);
  const min = st.ms / 60000;
  const words = st.words || 0;
  const fin = Object.keys(st.fin || {}).length;
  const pace = paceWpm(st);
  const daysN = new Set(st.days || []).size;
  const tiles = [];
  if (min >= 1) tiles.push(["Time read", timeStr(min), ""]);
  if (streak) tiles.push(["Streak", streak + (streak === 1 ? " day" : " days"), best > streak ? "best " + best : ""]);
  if (words >= 1) tiles.push(["Words read", num(Math.round(words)), ""]);
  if (pace) tiles.push(["Pace", Math.round(pace) + " wpm", ""]);
  if (fin) tiles.push(["Chapters finished", num(fin), ""]);
  if (daysN) tiles.push(["Days read", num(daysN), ""]);
  const pct = clamp(Math.round(today / (goal * 60000) * 100), 0, 100);
  return `${tiles.length ? `<div class="ins-tiles">${tiles.map(([l, v, s]) => `<div class="ins-tile"><b>${esc(String(v))}</b><span>${esc(l)}</span>${s ? `<i>${esc(s)}</i>` : ""}</div>`).join("")}</div>` : ""}
    <div class="ins-goal">
      <div class="ins-goal-top"><b>Today</b><span>${today ? Math.round(today / 60000) : 0} of ${goal} min</span></div>
      <div class="ins-bar"><i style="width:${pct}%"></i></div>
      <div class="ins-goal-opts"><span class="small">Daily goal</span><div class="seg sm" role="group" aria-label="Daily reading goal">${GOALS.map(g => `<button type="button" data-g="${g}" class="${goal === g ? "on" : ""}">${g} min</button>`).join("")}</div></div>
    </div>
    ${daysN ? heatHtml(st, daysN) : ""}`;
}

/** Wire the goal buttons inside a container that holds insightsHtml(). */
export function bindInsights(box) {
  if (!box) return;
  box.querySelectorAll("[data-g]").forEach(b => {
    b.onclick = () => { setGoal(Number(b.dataset.g)); box.innerHTML = insightsHtml(); bindInsights(box); };
  });
}

export function exportMarkdown({ book, chs = [], marks = [], bms = [] }) {
  const out = [];
  out.push(`# ${book.title || "Book"}${book.author ? " — " + book.author : ""}`, "");
  const charset = chs.map(c => c.t || "");
  const bm = bms.slice().sort((a, b) => a.ch - b.ch);
  if (bm.length) {
    out.push("## Bookmarks", "");
    for (const b of bm) out.push(`- Chapter ${b.ch + 1}${charset[b.ch] ? " — " + charset[b.ch] : ""}`);
    out.push("");
  }
  out.push("## Highlights & notes", "");
  const ms = marks.slice().sort((a, b) => (a.ch - b.ch) || (a.sp - b.sp));
  if (!ms.length) out.push("_No highlights yet._", "");
  for (const m of ms) {
    const q = String(m.quote || "").replace(/\s+/g, " ").trim();
    out.push(`> ${q}`, "");
    out.push(`— Chapter ${m.ch + 1}${charset[m.ch] ? " · " + charset[m.ch] : ""}`, "");
    if (m.note) out.push(`Note: ${String(m.note).replace(/\s+/g, " ").trim()}`, "");
  }
  return out.join("\n");
}

/** One-line reading summary for the library header: time read · streak · chapters finished. */
export function statsLine() {
  const s = readStats();
  if (!s.ms || s.ms < 60000) return "";
  const bits = [timeStr(s.ms / 60000) + " read"];
  const st = streakOf(s.days);
  if (st > 1) bits.push(st + "-day streak");
  const fin = Object.keys(s.fin || {}).length;
  if (fin) bits.push(fin + (fin === 1 ? " chapter" : " chapters") + " finished");
  return bits.join(" · ");
}

export function downloadText(name, text, mime = "text/markdown") {
  try {
    const blob = new Blob([text], { type: mime + ";charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return true;
  } catch (e) { return false; }
}
