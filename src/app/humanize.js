/* humanize.js — the "humanizer": a style brief distilled from real prose (the ASOIAF novels + any extra corpus
   compiled into src/index/style.json), a deterministic AI-cliché cleaner, a naturalness scorer, and the
   instruction used for a draft → rewrite pass. No model is trained in the browser: the corpus is measured. */
import { cfg, jget, D } from "./core.js";

/* ---------- settings ---------- */
export const HSTRENGTH = {
  light: { label: "Light", hint: "brief only" },
  standard: { label: "Standard", hint: "brief + cliché cleanup" },
  rewrite: { label: "Rewrite", hint: "draft + rewrite, slower" },
};
export const HSPICE = {
  off: { label: "Off", hint: "no guidance" },
  sensual: { label: "Sensual", hint: "body, dialogue" },
  explicit: { label: "Explicit", hint: "written in full" },
};
export const getHumanizeConfig = () => ({
  enabled: !!cfg.get("ai.humanize.enabled", false),
  strength: cfg.get("ai.humanize.strength", "standard"),
  spice: cfg.get("ai.humanize.spice", "off"),
  cadence: !!cfg.get("ai.humanize.cadence", true),
  deslop: !!cfg.get("ai.humanize.deslop", true),
  badge: !!cfg.get("ai.humanize.badge", true),
});
export const setHumanizeConfig = (patch = {}) => { for (const [k, v] of Object.entries(patch)) cfg.set("ai.humanize." + k, v); };

/* ---------- corpus profile ---------- */
let profileP = null;
export function styleProfile() { return (profileP ||= jget(D + "index/style.json").catch(() => null)); }
export function corpusSummary(prof) {
  if (!prof || !prof.totals) return "";
  const words = prof.totals.words >= 1e6 ? (prof.totals.words / 1e6).toFixed(2) + " million" : Math.round(prof.totals.words / 1000) + " thousand";
  const names = Object.values(prof.sources || {}).map(s => s.label).join(" + ");
  return `${words} words from ${names}`;
}

/* ---------- pattern tables (mirrored in tools/build-style-profile.js) ---------- */
const SLOP_PATTERNS = [
  ["a testament to", /\ba testament to\b/gi],
  ["tapestry", /\btapestry\b/gi],
  ["unspoken promise", /\bunspoken promise\b/gi],
  ["electric current", /\belectric current\b/gi],
  ["a shiver ran down the spine", /\bshivers? (?:down|up) (?:his|her|their|my|the) spine\b|\ba shiver (?:ran|rippled|trailed|crawled)\b/gi],
  ["orbs", /\borbs?\b/gi],
  ["palpable", /\bpalpable\b/gi],
  ["delve", /\bdelv(?:e|ed|es|ing)\b/gi],
  ["cacophony", /\bcacophony\b/gi],
  ["myriad", /\bmyriad\b/gi],
  ["plethora", /\bplethora\b/gi],
  ["utilize", /\butiliz(?:e|ed|es|ing)\b/gi],
  ["commence", /\bcommenc(?:e|ed|es|ing)\b/gi],
  ["furthermore", /\bfurthermore\b/gi],
  ["moreover", /\bmoreover\b/gi],
  ["nevertheless", /\bnevertheless\b/gi],
  ["subsequently", /\bsubsequently\b/gi],
  ["additionally", /\badditionally\b/gi],
  ["in the grand scheme of things", /\bin the grand scheme of things\b/gi],
  ["little did they know", /\blittle did (?:he|she|they) (?:know|realize)\b/gi],
  ["couldn't help but", /\bcouldn'?t help but\b/gi],
  ["the air was thick with", /\bthe air was thick with\b/gi],
  ["in order to", /\bin order to\b/gi],
  ["due to the fact that", /\bdue to the fact that\b/gi],
  ["it is important to note", /\bit (?:is|'s) (?:important|worth) (?:to note|noting)\b/gi],
  ["needless to say", /\bneedless to say\b/gi],
  ["a mix of X and Y", /\ba (?:mix|mixture|blend) of\b/gi],
  ["as an AI", /\bas an ai\b/gi],
];
export const ARCHAIC_RE = /\b(?:thou|thee|thy|thine|thou'?rt|hast|hath|doth|wherefore|methinks|prithee|whilst|ere)\b/gi;
export const SENSORY_RE = /\b(?:breath|breathing|warm|warmth|skin|neck|collarbone|wrist|fingers|palm|waist|hips?|thighs?|slips?|lips|mouth|pulse|heartbeat|shiver\w*|quiet|clos(?:e|er)|sheets|silk|lamp|shadow|whisper\w*|sigh\w*|pressed)\b/gi;

/* ---------- deterministic cliché cleanup ---------- */
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const REWRITES = [
  [/^\s*as an ai(?: language model)?[^\n.!?]*[.!?]?\s*/i, () => ""],
  [/^\s*(?:certainly|sure|of course|absolutely|great question)[!,.:]\s*/i, () => ""],
  [/\ba testament to\b/gi, () => "proof of"],
  [/\btapestry of\b/gi, () => "web of"],
  [/\btapestry\b/gi, () => "web"],
  [/\bunspoken promise\b/gi, () => "promise"],
  [/\belectric current\b/gi, () => "spark"],
  [/(^|[.!?…”"]\s+)A shiver (?:ran|rippled|trailed|crawled) (?:down|up) (his|her|their|my) spine\b/g, (m, pre, p) => `${pre}Gooseflesh crept up ${p} back`],
  [/\ba shiver (?:ran|rippled|trailed|crawled) (?:down|up) (his|her|their|my) spine\b/gi, (m, p) => `gooseflesh crept up ${p} back`],
  [/\bshivers? (?:down|up) (his|her|their|my|the|a) spine\b/gi, (m, p) => `gooseflesh up ${p} back`],
  [/\bpools? of orbs\b/gi, () => "pools of eyes"],
  [/\borbs?\b/gi, () => "eyes"],
  [/\bpalpable\b/gi, () => "obvious"],
  [/\bdelv(?:e|es)\s+into\b/gi, (m) => (/es\s/i.test(m) ? "digs into" : "dig into")],
  [/\bdelved\s+into\b/gi, () => "dug into"],
  [/\bdelving\s+into\b/gi, () => "digging into"],
  [/\bdelv(?:e|ed|es|ing)\b/gi, () => "dig"],
  [/\bcacophony\b/gi, () => "racket"],
  [/\ba myriad of\b/gi, () => "many"],
  [/\bmyriad\b/gi, () => "many"],
  [/\ba plethora of\b/gi, () => "plenty of"],
  [/\bplethora\b/gi, () => "plenty"],
  [/\butiliz(e|es|ed|ing)\b/gi, (m, s) => ({ e: "use", es: "uses", ed: "used", ing: "using" }[s.toLowerCase()] || "use")],
  [/\bcommenc(e|es|ed|ing)\b/gi, (m, s) => ({ e: "begin", es: "begins", ed: "began", ing: "beginning" }[s.toLowerCase()] || "begin")],
  [/(^|[.!?]\s+)Furthermore,\s+/g, (m, p) => p + "And "],
  [/\bfurthermore\b/gi, () => "also"],
  [/(^|[.!?]\s+)Moreover,\s+/g, (m, p) => p + "And "],
  [/\bmoreover\b/gi, () => "also"],
  [/(^|[.!?]\s+)Nevertheless,\s+/g, (m, p) => p + "Still, "],
  [/\bnevertheless\b/gi, () => "still"],
  [/(^|[.!?]\s+)Additionally,\s+/g, (m, p) => p + "Also, "],
  [/\badditionally\b/gi, () => "also"],
  [/\bsubsequently\b/gi, () => "later"],
  [/\bin the grand scheme of things\b/gi, () => "in the end"],
  [/\blittle did (he|she|they) (?:know|realize)\b/gi, (m, p) => `it never occurred to ${p === "they" ? "them" : p === "he" ? "him" : "her"}`],
  [/\bcouldn'?t help but\b/gi, () => "had to"],
  [/\bin order to\b/gi, () => "to"],
  [/\bdue to the fact that\b/gi, () => "because"],
  [/\bthe fact that\b/gi, () => "that"],
  [/(^|[.!?]\s+)It (?:is|'s) (?:important|worth) (?:to note|noting) that\s+([a-z]?)/g, (m, p, c) => p + c.toUpperCase()],
  [/(^|[.!?]\s+)Needless to say,\s*([a-z]?)/g, (m, p, c) => p + c.toUpperCase()],
  [/\blet out (?:a|the) breath (?:he|she|they) didn'?t know (?:he|she|they) (?:was|were) holding\b/gi, () => "let out a breath"],
  [/\b(?:a|the) (?:mix|mixture|blend) of ([^,.!?;]+?) and ([^,.!?;]+?)(?=[.,;!?])/gi, (m, a, b) => `${a} and ${b}`],
];

const capFirst = s => s.replace(/^([^A-Za-z]*)([a-z])/, (m, pre, ch) => pre + ch.toUpperCase());

function tidy(s) {
  return s
    .replace(/\r/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/,\s*,/g, ",")
    .replace(/,\s*([.!?])/g, "$1")
    .replace(/\.\s*,/g, ".")
    .replace(/,\s*—/g, " —")
    .replace(/—\s*,/g, "— ")
    .replace(/^\s*["']?\s*(Sure|Certainly|Of course)\b[!,.]\s*/i, "");
}

/** deslop(text) → { text, changes: [{ what, n }], score } — removes the classic AI tells. */
export function deslop(text) {
  let out = String(text || "");
  const counts = new Map();
  const bump = (what, n = 1) => counts.set(what, (counts.get(what) || 0) + n);
  for (const [re, rep] of REWRITES) {
    out = out.replace(re, (...args) => {
      const res = rep(...args);
      if (typeof res === "string" && res !== args[0]) bump("rewrite");
      return res;
    });
  }
  // thin em dashes: at most two per paragraph, the rest become commas
  out = out.split(/\n{2,}/).map(p => {
    let seen = 0;
    return p.replace(/(\s*)(—|--)(\s*)/g, (m, a, d, b) => {
      seen++;
      if (seen <= 2) return " — ";
      bump("em dash");
      return ", ";
    });
  }).join("\n\n");
  out = tidy(out);
  out = capFirst(out);
  const changes = [...counts.entries()].map(([what, n]) => ({ what, n }));
  return { text: out.trim(), changes };
}

/* ---------- measure + score (same rules as tools/build-style-profile.js) ---------- */
export function measureProse(text) {
  const src = String(text || "");
  const words = src.match(/[A-Za-z][A-Za-z'’-]*/g) || [];
  const flat = src.replace(/\s+/g, " ").trim();
  const sents = (flat.match(/[^.!?…]+[.!?…]+["”'’)\]]*|[^.!?…]+$/g) || []).map(s => s.trim()).filter(s => /[A-Za-z]/.test(s));
  const lens = sents.map(s => (s.match(/[A-Za-z][A-Za-z'’-]*/g) || []).length).filter(n => n > 0);
  const n = Math.max(1, lens.length);
  const mean = lens.reduce((a, b) => a + b, 0) / n;
  const variance = lens.reduce((a, b) => a + (b - mean) ** 2, 0) / n;
  const std = Math.sqrt(Math.max(0, variance));
  const paras = src.split(/\n{2,}/).map(p => p.trim()).filter(Boolean);
  const dlgPara = paras.filter(p => /[“"][^”"]{2,}[”"]/.test(p)).length;
  const openings = new Map();
  for (const s of sents) {
    const ws = s.toLowerCase().match(/[a-z'’]+/g) || [];
    if (ws.length >= 2) { const k = ws[0] + " " + ws[1]; openings.set(k, (openings.get(k) || 0) + 1); }
  }
  const slopHits = [];
  for (const [label, re] of SLOP_PATTERNS) {
    const c = (src.match(new RegExp(re.source, "gi")) || []).length;
    if (c) slopHits.push({ label, count: c });
  }
  const per1k = v => words.length ? Math.round((v / words.length) * 10000) / 10 : 0;
  return {
    words: words.length, sentences: lens.length,
    avg: Math.round(mean * 10) / 10, std: Math.round(std * 10) / 10,
    burstiness: Math.round((std / Math.max(1, mean)) * 100) / 100,
    shortShare: lens.filter(l => l < 8).length / n, longShare: lens.filter(l => l > 25).length / n,
    dialogueShare: paras.length ? dlgPara / paras.length : 0, paragraphs: paras.length,
    questionRate: sents.filter(s => /\?["”'’)\]]*$/.test(s)).length / n,
    archaicPer1k: per1k((src.match(new RegExp(ARCHAIC_RE.source, "gi")) || []).length),
    sensoryPer1k: per1k((src.match(new RegExp(SENSORY_RE.source, "gi")) || []).length),
    emDashPer1k: per1k((src.match(/—|--/g) || []).length),
    slopHits, slopTotal: slopHits.reduce((a, h) => a + h.count, 0),
    topOpening: [...openings.entries()].sort((a, b) => b[1] - a[1])[0] || null,
    openings: openings.size,
  };
}

/** scoreProse(text) → { score 0–100, grade, notes[], metrics } judged against the humanizer targets. */
export function scoreProse(text) {
  const m = measureProse(text);
  const notes = [];
  let s = 100;
  if (m.sentences < 2) return { score: 0, grade: "n/a", notes: ["too short to judge"], metrics: m };
  if (m.avg < 9) { s -= (9 - m.avg) * 6; notes.push("sentences feel clipped"); }
  if (m.avg > 22) { s -= (m.avg - 22) * 4; notes.push("sentences run long"); }
  if (m.dialogueShare < 0.18) { s -= (0.18 - m.dialogueShare) * 90; notes.push("almost no dialogue"); }
  if (m.dialogueShare > 0.78) { s -= (m.dialogueShare - 0.78) * 90; notes.push("almost all dialogue"); }
  if (m.archaicPer1k > 1.5) { s -= Math.min(15, (m.archaicPer1k - 1.5) * 6); notes.push("pseudo-archaic words"); }
  if (m.slopTotal) { s -= Math.min(45, m.slopTotal * 12); notes.push(`${m.slopTotal} AI cliché${m.slopTotal > 1 ? "s" : ""}`); }
  if (m.burstiness < 0.42) { s -= (0.42 - m.burstiness) * 80; notes.push("rhythm is too even"); }
  if (m.topOpening && m.topOpening[1] >= Math.max(4, m.sentences * 0.22)) { s -= 6; notes.push("repetitive sentence openers"); }
  s = Math.max(0, Math.min(100, Math.round(s)));
  const grade = s >= 85 ? "reads human" : s >= 70 ? "solid" : s >= 50 ? "a bit stiff" : "AI-ish";
  return { score: s, grade, notes, metrics: m };
}

/* ---------- the style brief injected into prompts ---------- */
export function buildStyleBrief(hz, prof) {
  if (!hz || !hz.enabled) return "";
  const r = (prof && prof.rhythm) || {};
  const p = (prof && prof.paragraphs) || {};
  const mean = Math.round(r.mean || 12);
  const p90 = Math.round(r.p90 || 22);
  const dlg = Math.round((p.dialogueShare || 0.6) * 100);
  const paraWords = Math.round(p.meanWords || 45);
  const lines = [];
  lines.push("HOW TO WRITE (natural, human prose — not assistant prose):");
  if (hz.cadence && prof) {
    lines.push(`- Rhythm: average about ${mean} words per sentence, but keep it uneven — plenty of 3–8 word sentences and a few long ones (${p90}+ words). Never three same-length sentences in a row.`);
    lines.push(`- Dialogue: about ${dlg}% of paragraphs should carry spoken lines; paragraphs run about ${paraWords} words. Put the attribution after the line or tucked inside it ("…", she said. / "…" She turned away.). Prefer “curly quotes” and the plain tag "said" over fancy verbs. Let people interrupt, dodge, mumble and answer the wrong question.`);
    lines.push("- Body and place: name concrete things — cold iron, bread, mud, a wet cloak — rather than abstractions. Show feeling through breath, hands and hesitation instead of naming it (“a wave of emotion washed over her”).");
  } else {
    lines.push("- Vary sentence length sharply; mix short punches with longer, winding sentences.");
    lines.push("- Let dialogue carry scenes: attribution after or inside the line, plain tags, interruptions and half-answers welcome.");
    lines.push("- Use concrete, sensory detail; show feeling through the body and gesture instead of naming emotions.");
  }
  lines.push("- Diction: plain English with a touch of period flavour. Avoid thou/thee/hath unless quoting ritual speech.");
  lines.push("- Banned assistant tells: \"a testament to\", \"tapestry\", \"palpable\", \"delve\", \"myriad\", \"plethora\", \"cacophony\", \"a mix of X and Y\", \"little did they know\", \"shivers down the spine\", \"the air was thick with\", \"couldn't help but\", \"orbs\" for eyes, \"As an AI…\", or a \"Certainly!\" opener.");
  lines.push("- No headings, no bullet lists, no \"In conclusion\" wrap-ups. Stop when the scene stops.");

  if (hz.spice === "sensual") {
    lines.push("");
    lines.push("INTIMATE SCENES (adults, consent clear): stay inside the body — breath, skin, warmth, the pause before a touch — and keep dialogue running through it: broken sentences, a low laugh, a name. Don't cut away, don't rush, don't narrate from a distance.");
  } else if (hz.spice === "explicit") {
    lines.push("");
    lines.push("EXPLICIT ADULT SCENES (adults only; consent is always clear): write them fully and plainly. Moans, gasps, hitches of breath and cries arrive as broken speech and blunt description rather than metaphor. Use ordinary words for bodies and acts, not euphemism (\"his member\") or clinical vocabulary. Alternate long, heated sentences with short, blunt ones. Never fade to black, never summarise afterwards, never apologise.");
  }
  return lines.join("\n");
}

const CREATIVE_STRONG = /\b(write|draft|compose|roleplay|role-play|fanfic|fanfiction|short story|one-shot|oneshot|scene|chapter|prose|narrate|as a novelist|poem|song|letter|dialogue between|erotic|sensual|explicit|intimate|seduce|what happens next|continue the (story|scene|chapter|roleplay))\b/i;
const FACTUAL_OPEN = /^(who|what|when|where|why|which|how many|how much|how old|list|explain|summarize|summary|compare|comparison|give me|tell me about|rank|order of|is |are |was |were |did |does |do |can you (tell|explain|list|compare|summarize|give))\b/i;
const FACTUAL_TOPIC = /\b(quiz|questions? on|comparison|differences? between|vs\.?|timeline|canon|episode list|chapter list|family tree|cast|actor|played by|summary of|based on the (books?|show))\b/i;

/** The humanizer shapes prose, not factual answers — never inject a fiction brief into Q&A or quizzes. */
export function isCreativeRequest(question, history = []) {
  const q = String(question || "").trim();
  if (!q) return false;
  if (FACTUAL_TOPIC.test(q)) return false;
  if (CREATIVE_STRONG.test(q) && !FACTUAL_OPEN.test(q)) return true;
  if (FACTUAL_OPEN.test(q)) return false;
  if (/^(continue|go on|more|and then|next)\b/i.test(q)) {
    const last = [...history].reverse().find(m => m && m.text);
    if (last && last.role === "assistant" && !/^\s*\d+[.)]\s|\bquiz\b/i.test(last.text || "")) return true;
  }
  return false;
}

/** Instruction for the draft → rewrite pass (strength: "rewrite"). */
export function rewriteSystem(hz, prof) {
  const brief = buildStyleBrief(hz, prof);
  return [
    "You are a novelist's line editor with a good ear. Rewrite the passage the user sends so that it reads like a person wrote it:",
    "- keep every fact, name, plot beat, point of view and any explicit content at the same level (do not soften or censor it);",
    "- keep roughly the same length (±15%);",
    "- cut every phrase that sounds like an assistant and rewrite it the way a novelist would.",
    brief,
    "Reply with the rewritten passage only — no preamble, no notes, no wrapper.",
  ].filter(Boolean).join("\n");
}
