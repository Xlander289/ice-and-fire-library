/* craft.js — promoted from night/fanfictions/craft.js. the critique engine: specific, countable notes a writer can act on.
   Nothing here calls a model. Every finding points at the words that caused it, so the studio can
   underline them or jump the editor to the line.

   analyse(text, { pov, cast }) → report {
     stats:   { words, sentences, paragraphs, avgSentence, sentenceSD, dialogueShare, longWordShare }
     voice:   { bookisms:[], adverbTags:[], tagless, tags, saidShare }   — attribution
     clarity: { filter:[], hedge:[], start:[], passive:[] }               — tell / hedge / passive flags
     rhythm:  { paras:[…], monotone:[], walls:[], staccato:[], heavy:[] } — pacing map
     pov:     { hops:[] }                                                 — head-hops vs the POV
     score:   0–100, subs: { voice, clarity, rhythm, pov, show }
     notes:   [{ kind, severity, count, advice, examples:[{ at, text }] }]
   }
   Also exported piecemeal: quotes(), attribution(), tellFlags(), headHop(), pacing(), score(). */

import { splitSentences } from "./paginate.js";

const SAY = ["said", "says", "asked", "asks", "replied", "answered", "added", "told", "called", "murmured", "whispered", "shouted", "cried", "sighed", "breathed", "muttered", "snapped", "growled", "laughed", "grunted", "warned", "admitted", "agreed", "refused", "offered", "suggested", "pleaded", "begged", "teased", "noted", "observed", "continued", "answered back"];
const BOOKISM = ["exclaimed", "declared", "stated", "uttered", "protested", "insisted", "snarled", "barked", "hissed", "spat", "roared", "fumed", "retorted", "quipped", "opined", "averred", "ejaculated", "vociferated"];
const FILTER = [
  ["felt", /\b(?:felt|feels|feeling)\b/gi],
  ["saw that", /\bsaw (?:that|how)\b/gi],
  ["heard that", /\bheard (?:that|how)\b/gi],
  ["noticed", /\b(?:noticed|noticing)\b/gi],
  ["realised", /\b(?:realised|realized|realising|realizing)\b/gi],
  ["wondered", /\bwondered\b/gi],
  ["knew", /\bknew (?:that|how)\b/gi],
  ["watched", /\bwatched (?:as|while)\b/gi],
];
const HEDGE = [
  ["seemed", /\b(?:seemed|seems|seeming)\b/gi],
  ["appeared", /\bappeared to\b/gi],
  ["as if", /\bas if\b/gi],
  ["almost", /\balmost\b/gi],
  ["somehow", /\bsomehow\b/gi],
];
const START = [
  ["began to", /\b(?:began|begun) to\b/gi],
  ["started to", /\bstarted to\b/gi],
  ["proceeded to", /\bproceeded to\b/gi],
  ["set about", /\bset about\b/gi],
];
const PASSIVE = /\b(?:was|were|been|being|is|are)\s+(?:\w+ly\s+)?\w+(?:ed|en|wn|ght)\b(?:\s+by\b)?/gi;
const INTERIOR = /\b(?:thought|knew|felt|wondered|realised|realized|remembered|hoped|feared|wanted|wished|understood|decided)\b/i;
const ADV = /\b(\w+ly)\b/i;

const words = s => (String(s || "").match(/\S+/g) || []).length;
const lines = s => String(s || "").split(/\n+/);
const parasOf = s => String(s || "").split(/\n{2,}/).map(p => p.replace(/\{.*?\}/g, "").trim()).filter(Boolean);
const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const sd = a => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) * (x - m)))); };
const round = n => Math.round(n * 100) / 100;
const clip = (s, n = 90) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };

/* ---------- quotes ---------- */
export function quotes(line) {
  const out = [];
  const s = String(line || "");
  const re = /["\u201c]([^"\u201d]{2,})["\u201d]/g;
  let m;
  while ((m = re.exec(s))) out.push({ text: m[1], start: m.index, end: m.index + m[0].length });
  return out;
}
const outside = (line, qs) => { let s = String(line || ""); for (let i = qs.length - 1; i >= 0; i--) s = s.slice(0, qs[i].start) + " " + s.slice(qs[i].end); return s; };

/* ---------- attribution: who is speaking, and how the writer says so ---------- */
export function attribution(text) {
  const all = lines(text);
  const res = { lines: 0, tagged: 0, tagless: 0, said: 0, saidShare: 1, bookisms: [], adverbTags: [], verbs: {} };
  all.forEach((line, li) => {
    const qs = quotes(line);
    if (!qs.length) return;
    res.lines++;
    const out = outside(line, qs);
    const found = [];
    for (const v of SAY) {
      const re = new RegExp("\\b" + v + "\\b", "i");
      if (re.test(out)) found.push(v);
    }
    for (const v of BOOKISM) {
      const re = new RegExp("\\b" + v + "\\b", "i");
      const m = re.exec(out);
      if (m) { found.push(v); res.bookisms.push({ line: li, verb: v, at: m.index, text: clip(line) }); }
    }
    if (!found.length) { res.tagless++; return; }
    res.tagged++;
    const verb = found[0];
    res.verbs[verb] = (res.verbs[verb] || 0) + 1;
    if (/^said|^says$|^asked|^asks$/.test(verb)) res.said++;
    // "he said quietly" — an adverb propping up the verb, unless it is a negation like "hardly"
    const m = new RegExp("\\b" + verb + "\\b\\s+(?:\\w+\\s+){0,2}?(\\w+ly)\\b", "i").exec(out);
    if (m && !/^(only|hardly|nearly|really|finally|quietly)$/.test(m[1]) || (m && m[1] === "quietly")) {
      res.adverbTags.push({ line: li, verb, adverb: m[1], at: m.index, text: clip(line) });
    }
  });
  res.saidShare = res.lines ? round(res.said / Math.max(1, res.lines) , 2) : 1;
  return res;
}

/* ---------- clarity: tells, hedges, false starts, passive voice ---------- */
export function tellFlags(text) {
  const s = String(text || "").replace(/\{.*?\}/g, "");
  const grab = (list) => list.flatMap(([label, re]) => {
    const out = [];
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(s))) {
      const at = m.index;
      out.push({ flag: label, at, text: clip(s.slice(Math.max(0, at - 30), at + 60)) });
      if (out.length > 200) break;
    }
    return out;
  });
  const passive = [];
  PASSIVE.lastIndex = 0;
  let pm;
  while ((pm = PASSIVE.exec(s))) { passive.push({ flag: pm[0], at: pm.index, text: clip(s.slice(Math.max(0, pm.index - 20), pm.index + 60)) }); if (passive.length > 200) break; }
  return { filter: grab(FILTER), hedge: grab(HEDGE), start: grab(START), passive };
}

/* ---------- POV: interior life that is not the POV's ---------- */
export function headHop(text, opts = {}) {
  const pov = String(opts.pov || "").trim().toLowerCase();
  const cast = (opts.cast || []).map(n => String(n || "").trim()).filter(Boolean);
  if (!cast.length) return [];
  const hops = [];
  const paras = parasOf(text);
  paras.forEach((p, pi) => {
    const ss = splitSentences(p);
    ss.forEach(s => {
      const low = s.text.toLowerCase();
      if (!INTERIOR.test(s.text)) return;
      const name = cast.find(n => n && n.toLowerCase() !== pov && low.includes(n.toLowerCase()));
      if (!name) return;
      const m = /\b(thought|knew|felt|wondered|realised|realized|remembered|hoped|feared|wanted|wished|understood|decided)\b/i.exec(s.text);
      hops.push({ name, signal: (m ? m[0] : "interior").toLowerCase(), para: pi, text: clip(s.text, 110) });
    });
  });
  return hops;
}

/* ---------- rhythm: a pacing map of the chapter ---------- */
export function pacing(text) {
  const paras = parasOf(text).map((p, i) => {
    const ss = splitSentences(p).map(x => x.text.trim()).filter(Boolean);
    const lens = ss.map(words);
    const w = lens.reduce((a, b) => a + b, 0);
    const qs = quotes(p);
    const qw = qs.reduce((n, q) => n + words(q.text), 0);
    return { i, words: w, sentences: ss.length, avg: ss.length ? round(w / ss.length) : 0, sd: round(sd(lens)), dialogue: w ? round(qw / w, 2) : 0, first: clip(p, 46) };
  });
  const monotone = paras.filter(p => p.sentences >= 4 && p.sd < 2.4).map(p => p.i);
  const walls = paras.filter(p => p.sentences && p.avg > 32).map(p => p.i);
  const staccato = paras.filter(p => p.sentences >= 5 && p.avg < 7).map(p => p.i);
  const heavy = paras.filter(p => p.words > 150).map(p => p.i);
  return { paras, monotone, walls, staccato, heavy };
}

/* ---------- the whole report ---------- */
export function analyse(text, opts = {}) {
  const raw = String(text || "").replace(/\{.*?\}/g, "");
  const paras = parasOf(text);
  const allSentences = paras.flatMap(p => splitSentences(p).map(s => s.text.trim()).filter(Boolean));
  const lens = allSentences.map(words);
  const w = lens.reduce((a, b) => a + b, 0);
  const qw = paras.reduce((n, p) => n + quotes(p).reduce((k, q) => k + words(q.text), 0), 0);
  const longWords = (raw.match(/\b\w{9,}\b/g) || []).length;
  const stats = {
    words: w, sentences: allSentences.length, paragraphs: paras.length,
    avgSentence: round(mean(lens)), sentenceSD: round(sd(lens)),
    dialogueShare: w ? round(qw / w, 2) : 0, longWordShare: w ? round(longWords / w, 3) : 0,
  };
  const voice = attribution(text);
  const clarity = tellFlags(text);
  const rhythm = pacing(text);
  const hops = headHop(text, opts);
  const per1k = n => (w ? round((n / w) * 1000, 1) : 0);

  const notes = [];
  const note = (kind, severity, count, advice, examples) => { if (count > 0) notes.push({ kind, severity, count, advice, examples: (examples || []).slice(0, 4) }); };
  note("bookism", "warn", voice.bookisms.length, "Plain “said” and “asked” disappear on the page; a shouted verb pulls attention to the writer.", voice.bookisms.map(b => b.text));
  note("adverb-tag", "soft", voice.adverbTags.length, "Cut the adverb or let the line itself carry the tone (“he said quietly” → the quiet is in the words).", voice.adverbTags.map(b => b.text));
  note("filter-word", "warn", clarity.filter.length, "“She felt the cold” tells the feeling; “the cold bit her fingers” shows it.", clarity.filter.map(f => f.text));
  note("hedge", "soft", clarity.hedge.length, "“Seemed”, “almost”, “as if” soften every image — say the thing once, plainly.", clarity.hedge.map(f => f.text));
  note("false-start", "soft", clarity.start.length, "“Began to walk” → “walked”.", clarity.start.map(f => f.text));
  note("passive", "soft", per1k(clarity.passive.length) > 4 ? clarity.passive.length : 0, "Passive verbs hide who acted. Name the actor unless the actor is unknown on purpose.", clarity.passive.map(f => f.text));
  note("head-hop", "warn", hops.length, "This POV cannot know what someone else is thinking — move the thought next chapter, or show it from outside.", hops.map(h => h.name + ": " + h.text));
  note("monotone-rhythm", "soft", rhythm.monotone.length, "Every sentence in these paragraphs is the same length. Break one in two, or join two.", rhythm.monotone.map(i => rhythm.paras[i] && rhythm.paras[i].first));
  note("wall-of-text", "warn", rhythm.walls.length, "Average sentence over 32 words. Split at the first natural stop.", rhythm.walls.map(i => rhythm.paras[i] && rhythm.paras[i].first));
  note("staccato", "soft", rhythm.staccato.length, "Five short sentences in a row read as a list; let one breathe.", rhythm.staccato.map(i => rhythm.paras[i] && rhythm.paras[i].first));
  note("heavy-paragraph", "soft", rhythm.heavy.length, "Over 150 words in one paragraph — a break gives the reader air.", rhythm.heavy.map(i => rhythm.paras[i] && rhythm.paras[i].first));

  const sub = {
    voice: Math.max(0, Math.min(100, Math.round(100 - voice.bookisms.length * 6 - voice.adverbTags.length * 4 - Math.max(0, (0.5 - voice.saidShare)) * 20))),
    clarity: Math.max(0, Math.min(100, Math.round(100 - per1k(clarity.filter.length + clarity.hedge.length + clarity.start.length) * 2.2 - per1k(clarity.passive.length) * 1.4))),
    rhythm: Math.max(0, Math.min(100, Math.round(100 - rhythm.monotone.length * 5 - rhythm.walls.length * 6 - rhythm.staccato.length * 4 - rhythm.heavy.length * 3))),
    pov: Math.max(0, Math.min(100, Math.round(100 - hops.length * 12))),
  };
  sub.show = Math.round((sub.clarity * 0.6) + (Math.min(100, stats.dialogueShare * 100 * 1.6) * 0.2) + (Math.min(100, (stats.avgSentence ? 40 / stats.avgSentence : 1) * 45)) * 0.2);
  const score = w < 40 ? null : Math.round((sub.voice + sub.clarity + sub.rhythm + sub.pov) / 4);
  return { stats, voice, clarity, rhythm, pov: { hops }, score, subs: sub, notes };
}

export const severityRank = s => (s === "warn" ? 2 : s === "soft" ? 1 : 0);
export const topNotes = (report, n = 4) => (report.notes || []).slice().sort((a, b) => severityRank(b.severity) - severityRank(a.severity) || b.count - a.count).slice(0, n);
