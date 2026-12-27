/* prosody.js — punctuation-aware, character-consistent performance parsing for TTS.
 * Keeps every punctuation mark and applies it to pauses, pace, pitch and loudness;
 * separates dialogue, thoughts and narration; locks every named character to one
 * gender-matched voice across dialogue, thoughts and later replies. Pure logic,
 * no audio and no network except the local character-gender index. */
import { cfg, jget } from "./core.js";

export const VOICE_GENDER = { fable: "m", puck: "m", heart: "f", isabella: "f" };
export const DEFAULT_CHAR_VOICE = { m: "puck", f: "heart" };

// [speed, pitchRatio, gain, pauseAfter] — matches paradee-drama.js moods
export const MOODS = {
  neutral: [1, 1, 1, 0.22],
  narrator: [0.96, 0.99, 0.94, 0.28],
  whisper: [0.88, 1.02, 0.52, 0.4],
  soft: [0.92, 1.01, 0.72, 0.38],
  breathy: [0.9, 1.04, 0.68, 0.32],
  husky: [0.94, 0.97, 0.85, 0.3],
  shout: [1.1, 1.07, 1.38, 0.22],
  angry: [1.08, 0.95, 1.22, 0.18],
  sad: [0.84, 0.96, 0.7, 0.55],
  scared: [1.15, 1.09, 0.82, 0.14],
  happy: [1.06, 1.05, 1.05, 0.22],
  calm: [0.93, 0.99, 0.88, 0.42],
  tired: [0.8, 0.94, 0.72, 0.55],
  thought: [0.91, 0.99, 0.62, 0.48],
  curious: [0.96, 1.08, 1.02, 0.36],
  urgent: [1.12, 1.04, 1.05, 0.12],
  moan: [0.86, 1.06, 0.78, 0.18],
  whimper: [0.88, 1.1, 0.7, 0.22],
  pleasure: [0.89, 1.05, 0.82, 0.2],
  pain: [1.05, 1.08, 0.95, 0.15],
  dominant: [0.96, 0.94, 1.1, 0.25],
  gasp: [1.18, 1.12, 0.9, 0.1],
};

const VERBS = [
  [/whisper|murmur|breathed|hissed|softly/i, "whisper"],
  [/shout|yell|roar|bellow|scream|shriek|cry out/i, "shout"],
  [/snap|growl|snarl|spat|snapped/i, "angry"],
  [/sob|wept|mourn|cried softly/i, "sad"],
  [/stammer|stutter|trembl|panic/i, "scared"],
  [/laugh|grin|chuckl|beam|cheer/i, "happy"],
  [/sigh|mutter|yawn/i, "tired"],
  [/said (?:softly|gently|quietly)/i, "calm"],
  [/moan(?:ed|ing)?|groan(?:ed|ing)?/i, "moan"],
  [/whimper(?:ed|ing)?/i, "whimper"],
  [/gasp(?:ed|ing)?|pant(?:ed|ing)?/i, "gasp"],
  [/breathless(?:ly)?|breathy/i, "breathy"],
  [/husky|throaty/i, "husky"],
  [/command(?:ed|ing)?|order(?:ed)?/i, "dominant"],
  [/urgent|desperate|begged|pleaded/i, "urgent"],
  [/pleasure|ecstatic/i, "pleasure"],
  [/pain(?:ed)?|winced/i, "pain"],
];
const THOUGHT_VERBS = /\b(thought|wondered|mused|reflected|realized|realised|remembered|imagined|murmured to (?:him|her)self|said to (?:him|her)self|to (?:him|her)self|in (?:his|her|their) (?:mind|head|thoughts)|inner voice)\b/i;
const SPEECH_VERBS = "said|asked|whispered|whisper|murmured|muttered|replied|answered|shouted|shout|yelled|cried|snapped|growled|sobbed|stammered|screamed|moaned|groaned|whimpered|gasped|breathed|laughed|called|demanded|commanded|pleaded|begged|hissed|roared|bellowed|added|continued|offered|told|mused|wondered|thought";
const STOP_NAMES = new Set(("the a an and but for of to in on at by with from his her their my your our its he she they it this that these those one all some any no not yes then than when where who what why how was were is are had has have did do does could would should will can may might must house lord lady king queen prince princess ser sir maester septon septa khal khaleesi father mother brother sister uncle aunt son daughter wife husband man men woman women boy girl child children people someone nobody sir").split(" "));

let genderMapP = null;
export const loadGenderMap = () => (genderMapP ||= jget("src/index/voice-genders.json").catch(() => ({})));

const persisted = () => {
  const v = cfg.get("ai.voice.chars", []);
  return Array.isArray(v) ? v.filter(x => Array.isArray(x) && typeof x[0] === "string") : [];
};
export const getCharacterVoices = () => persisted().map(([name, gender, voice]) => ({ name, gender, voice }));
export const setCharacterVoice = (name, gender, voice) => {
  const key = normName(name);
  if (!key) return null;
  const g = gender === "f" ? "f" : "m";
  const v = voice && VOICE_GENDER[voice] === g ? voice : DEFAULT_CHAR_VOICE[g];
  const list = persisted().filter(x => x[0] !== key);
  list.push([key, g, v]);
  cfg.set("ai.voice.chars", list.slice(-200));
  return { name: key, gender: g, voice: v };
};
export const forgetCharacterVoices = () => cfg.set("ai.voice.chars", undefined);

function normName(s) {
  return String(s || "").toLowerCase().replace(/^(?:ser|sir|lord|lady|king|queen|prince|princess|maester|miss|mr|mrs|the)\s+/i, "").replace(/\s+/g, " ").replace(/[^a-z'’.-]/g, "").trim();
}
function titleGender(s) {
  if (/\b(queen|lady|princess|duchess|countess|miss|mrs|mistress|maid|septa|khaleesi|wife|mother|sister|daughter|aunt)\b/i.test(s)) return "f";
  if (/\b(king|lord|prince|duke|count|ser|sir|mr|master|maester|septon|khal|father|brother|son|uncle|husband)\b/i.test(s)) return "m";
  return null;
}

class Registry {
  constructor(rows, genderMap) {
    this.byName = new Map(rows.map(([n, g, v]) => [n, { gender: g, voice: VOICE_GENDER[v] === g ? v : DEFAULT_CHAR_VOICE[g] }]));
    this.genders = genderMap || {};
    this.lastByGender = { m: "", f: "" };
    for (const [n, rec] of this.byName) if (!this.lastByGender[rec.gender]) this.lastByGender[rec.gender] = n;
    this.lastSpeaker = "";
  }
  exact(key) {
    if (!key) return null;
    if (this.byName.has(key)) return { name: key, ...this.byName.get(key) };
    const g = this.genders[key];
    if (g === "m" || g === "f") return { name: key, gender: g, voice: DEFAULT_CHAR_VOICE[g] };
    return null;
  }
  resolve(raw, hintGender) {
    const key = normName(raw);
    let hit = this.exact(key);
    if (!hit && key) {
      // "Jon" → registered "jon snow" (only when unambiguous)
      const first = key.split(" ")[0];
      if (first.length >= 3 && first === key) {
        const matches = [...this.byName.entries()].filter(([n]) => n.startsWith(first + " "));
        if (matches.length === 1) hit = { name: matches[0][0], ...matches[0][1] };
      }
    }
    if (!hit && key) {
      const first = key.split(" ")[0];
      if (first.length >= 3 && !STOP_NAMES.has(first)) hit = this.exact(first);
    }
    let gender = hit ? hit.gender : (hintGender || titleGender(raw) || null);
    if (!gender && this.lastSpeaker) gender = this.byName.get(this.lastSpeaker)?.gender || null;
    const voice = hit ? hit.voice : DEFAULT_CHAR_VOICE[gender === "f" ? "f" : "m"];
    const name = hit ? hit.name : key;
    if (name && gender) {
      if (!this.byName.has(name)) {
        this.byName.set(name, { gender, voice });
        const rows = persisted().filter(x => x[0] !== name);
        rows.push([name, gender, voice]);
        cfg.set("ai.voice.chars", rows.slice(-200));
      }
      this.lastByGender[gender] = name;
      this.lastSpeaker = name;
    }
    return { name, gender: gender === "f" ? "f" : "m", voice };
  }
  pronoun(which) {
    const g = (which === "f" || which === "she" || which === "her") ? "f" : (which === "m" || which === "he" || which === "him") ? "m" : null;
    if (!g) return null;
    const name = this.lastByGender[g];
    if (name && this.byName.has(name)) return { name, ...this.byName.get(name) };
    return { name: "", gender: g, voice: DEFAULT_CHAR_VOICE[g] };
  }
}

/* ---------- markdown → visible text + per-character emphasis flags ---------- */
const BOLD = 1, ITALIC = 2, CODE = 4, HEADING = 8;

function inlineVisible(line) {
  let out = "", flags = [];
  const push = (s, f) => { out += s; for (let i = 0; i < s.length; i++) flags.push(f); };
  for (let i = 0; i < line.length;) {
    const c = line[i];
    if (c === "\\" && i + 1 < line.length) { push(line[i + 1], 0); i += 2; continue; }
    if (c === "`") {
      const e = line.indexOf("`", i + 1);
      if (e > i + 1) { push(line.slice(i + 1, e), CODE); i = e + 1; continue; }
    }
    if (line.startsWith("**", i) || line.startsWith("__", i)) {
      const tok = line.startsWith("**", i) ? "**" : "__";
      const e = line.indexOf(tok, i + 2);
      if (e > i + 2) { push(line.slice(i + 2, e), BOLD); i = e + 2; continue; }
    }
    if (c === "*" || c === "_") {
      const e = line.indexOf(c, i + 1);
      if (e > i + 1 && !/\s/.test(line[i + 1])) { push(line.slice(i + 1, e), ITALIC); i = e + 1; continue; }
    }
    if (c === "[") {
      const cl = line.indexOf("]", i + 1);
      if (cl > i + 1 && line[cl + 1] === "(") {
        const ce = line.indexOf(")", cl + 2);
        if (ce > cl + 2) { push(line.slice(i + 1, cl), 0); i = ce + 1; continue; }
      }
    }
    push(c, 0); i++;
  }
  return { text: out, flags };
}

function visibleLines(src) {
  const raw = String(src == null ? "" : src).replace(/\r\n?/g, "\n").split("\n");
  const lines = [], flags = [];
  let text = "", fence = false;
  for (const l of raw) {
    if (/^\s*```/.test(l)) { fence = !fence; lines.push({ start: text.length, end: text.length, text: "" }); text += "\n"; flags.push(0); continue; }
    if (fence) {
      const v = inlineVisible(l);
      lines.push({ start: text.length, end: text.length + v.text.length, text: v.text });
      text += v.text + "\n"; flags.push(...v.flags, 0);
      continue;
    }
    let body = l, head = false;
    let m;
    if ((m = body.match(/^(#{1,4})\s+(.*)$/))) { body = m[2]; head = true; }
    else if ((m = body.match(/^>\s?(.*)$/))) body = m[1];
    else if ((m = body.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/))) body = m[1];
    const v = inlineVisible(body);
    if (head) for (let i = 0; i < v.flags.length; i++) v.flags[i] |= HEADING;
    lines.push({ start: text.length, end: text.length + v.text.length, text: v.text });
    text += v.text + "\n"; flags.push(...v.flags, 0);
  }
  return { text, flags, lines };
}

function firstWordEndingAfter(words, pos) {
  let lo = 0, hi = words.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (words[mid].end <= pos) lo = mid + 1; else hi = mid;
  }
  return lo;
}
function firstWordStartingAfter(words, pos) {
  let lo = 0, hi = words.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (words[mid].start <= pos) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/* ---------- quote ranges ---------- */
function quoteSpans(text) {
  const out = [];
  let dOpen = -1, sOpen = -1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "“" || c === "”") {
      if (c === "”") { if (dOpen >= 0) { out.push([dOpen, i]); dOpen = -1; } }
      else if (dOpen < 0) dOpen = i;
      else { out.push([dOpen, i]); dOpen = -1; }
    } else if (c === "'" || c === "‘" || c === "’") {
      const prev = i > 0 ? text[i - 1] : " ";
      const next = i + 1 < text.length ? text[i + 1] : " ";
      const boundary = /[\s([{—–-]/.test(prev);
      if (sOpen < 0) {
        // opening single quote: word boundary before, letter after, not a contraction or 'tis
        if ((c === "'" || c === "‘") && boundary && /[A-Za-z“"‘]/.test(next) && !/^tis\b|^twas\b/i.test(text.slice(i + 1, i + 5))) sOpen = i;
      } else {
        const closing = c === "’" || (c === "'" && !/[A-Za-z]/.test(next));
        if (closing) { out.push([sOpen, i]); sOpen = -1; }
      }
    }
  }
  if (dOpen >= 0) out.push([dOpen, text.length - 1]);
  if (sOpen >= 0) out.push([sOpen, text.length - 1]);
  return out.filter(([a, b]) => b - a > 1 && /[A-Za-z0-9]/.test(text.slice(a, b + 1)));
}

function attribution(text, open, close, reg) {
  const afterRaw = text.slice(close + 1, close + 90);
  const after = afterRaw.split(/[.!?…]\s|["“”‘’]/)[0];
  const beforeRaw = text.slice(Math.max(0, open - 80), open);
  const before = beforeRaw.split(/(?:[.!?…]\s|["“”‘’])/).pop() || "";
  const vb = `(?:${SPEECH_VERBS})`;
  const nameRe = new RegExp(`\\b([A-Z][A-Za-z'’.-]*(?:\\s+[A-Z][A-Za-z'’.-]*){0,2})(?:\\s+[A-Za-z]+)?\\s+${vb}\\b`);
  const revRe = new RegExp(`\\b${vb}\\s+([A-Z][A-Za-z'’.-]*(?:\\s+[A-Z][A-Za-z'’.-]*){0,2})\\b`);
  const proRe = new RegExp(`\\b(he|she|they)\\s+${vb}\\b|\\b${vb}\\s+(he|she|they)\\b`, "i");
  const near = after.slice(0, 70) + " " + before.slice(-70);
  let speaker = null, mood = "neutral", thought = false;
  const mName = after.match(nameRe) || after.match(revRe) || before.match(revRe) || before.match(nameRe);
  const mPro = after.match(proRe) || before.match(proRe);
  if (mName && !STOP_NAMES.has(mName[1].split(" ")[0])) speaker = reg.resolve(mName[1]);
  if (!speaker && mPro) speaker = reg.pronoun((mPro[1] || mPro[2] || "").toLowerCase());
  if (!speaker) speaker = reg.lastSpeaker ? reg.exact(reg.lastSpeaker) : null;
  const mV = after.match(new RegExp(`\\b(${SPEECH_VERBS})\\b`, "i")) || before.match(new RegExp(`\\b(${SPEECH_VERBS})\\b`, "i"));
  const verb = mV ? mV[1] : "";
  if (THOUGHT_VERBS.test(near)) thought = true;
  else if (verb) {
    const found = VERBS.find(([re]) => re.test(verb));
    if (found) mood = found[1];
  }
  if (/!\s*["”’']?\s*$/.test(text.slice(open, close + 1))) mood = mood === "neutral" ? "shout" : mood;
  else if (/(\.\.\.|…)\s*["”’']?\s*$/.test(text.slice(open, close + 1))) mood = mood === "neutral" ? "soft" : mood;
  return { speaker, mood, thought };
}

function moodFromVerbs(near, fallback = "neutral") {
  const found = VERBS.find(([re]) => re.test(near));
  return found ? found[1] : fallback;
}

/* ---------- main parser ---------- */
export function parseProsodySync(src, opts = {}) {
  const { text, flags, lines } = visibleLines(src);
  const words = [];
  const wre = /\S+/g;
  let m, li = 0;
  while ((m = wre.exec(text))) {
    while (li < lines.length - 1 && m.index >= lines[li].end) li++;
    let f = 0;
    for (let k = m.index; k < wre.lastIndex; k++) f |= flags[k] || 0;
    const letters = m[0].replace(/[^A-Za-zÀ-ÖØ-öø-ÿ]/g, "");
    const w = {
      text: m[0], start: m.index, end: wre.lastIndex, line: li, index: words.length,
      bold: !!(f & BOLD), italic: !!(f & ITALIC), code: !!(f & CODE), heading: !!(f & HEADING),
      caps: letters.length >= 2 && letters === letters.toUpperCase(),
    };
    words.push(w);
    if (!lines[li].w0 && lines[li].w0 !== 0) lines[li].w0 = w.index;
    lines[li].w1 = w.index + 1;
  }
  for (const L of lines) { if (L.w0 === undefined) { L.w0 = words.length; L.w1 = words.length; } }

  const reg = new Registry(persisted(), opts.genderMap || {});
  const narratorVoice = VOICE_GENDER[opts.voice] ? opts.voice : "fable";
  const narratorGender = VOICE_GENDER[narratorVoice] || "m";
  const ranges = [];   // [w0, w1, meta]

  // 1. italic / underscore spans (thoughts when italic or near a thought cue)
  for (let i = 0; i < words.length;) {
    if (!words[i].italic) { i++; continue; }
    let j = i;
    while (j < words.length && words[j].italic) j++;
      const near = text.slice(Math.max(0, words[i].start - 60), Math.min(text.length, words[j - 1].end + 60));
      const wrapped = /[_*]/.test(text[words[i].start - 1] || "") && /[_*]/.test(text[words[j - 1].end] || "");
      if (wrapped || THOUGHT_VERBS.test(near) || j - i >= 2) {
        const L = lines[words[i].line];
        const cue = (L ? L.text : "") + " " + text.slice(Math.max(0, (L ? L.start : words[i].start) - 40), L ? L.start : words[i].start);
        const hint = /\b(she|her|hers)\b/i.test(cue) ? "f" : /\b(he|his|him)\b/i.test(cue) ? "m" : null;
        let sp = hint ? reg.pronoun(hint) : null;
        if (!sp && reg.lastSpeaker) sp = reg.exact(reg.lastSpeaker);
        if (!sp) sp = { name: "", gender: narratorGender, voice: narratorVoice };
      ranges.push({ w0: i, w1: j, kind: "thought", speaker: sp.name, gender: sp.gender, voice: sp.voice, mood: "thought", priority: 2 });
    }
    i = j;
  }

  // 2. quoted spans (dialogue or spoken thoughts)
  for (const [a, b] of quoteSpans(text)) {
    const w0 = firstWordEndingAfter(words, a);
    const w1 = firstWordStartingAfter(words, b);
    if (w0 < 0 || w1 <= w0) continue;
    const att = attribution(text, a, b, reg);
    const sp = att.speaker || { name: "", gender: narratorGender, voice: narratorVoice };
    ranges.push({
      w0, w1, kind: att.thought ? "thought" : "dialogue",
      speaker: sp.name, gender: sp.gender, voice: sp.voice,
      mood: att.thought ? "thought" : att.mood, priority: 3,
    });
  }

  // 3. explicit speaker tags: "JON (angry): ..." or "MAYA: ..."
  for (const L of lines) {
    const tm = L.text.match(/^\s*([A-Z][A-Za-z .'-]{0,28})(?:\s*\(([a-z]+)\))?\s*:\s*(.+)$/);
    if (!tm) continue;
    const w0 = words.findIndex(w => w.start >= L.start && w.end <= L.end);
    if (w0 < 0) continue;
    const sp = reg.resolve(tm[1]);
    const firstWord = words[w0];
    const colon = L.text.indexOf(":");
    const after = text.slice(L.start + colon + 1, L.end);
    let a0 = firstWordEndingAfter(words, L.start + colon + 1);
    if (a0 < w0) a0 = w0;
    const w1 = words.findLastIndex(w => w.end <= L.end) + 1;
    if (w1 <= a0) continue;
    ranges.push({ w0: firstWord.index, w1: a0, kind: "tag", speaker: sp.name, gender: sp.gender, voice: sp.voice, mood: "neutral", priority: 4 });
    ranges.push({ w0: a0, w1, kind: "dialogue", speaker: sp.name, gender: sp.gender, voice: sp.voice, mood: MOODS[tm[2]] ? tm[2] : "neutral", priority: 4 });
    void after;
  }

  ranges.sort((a, b) => (a.w0 - b.w0) || (b.priority - a.priority));
  const claimed = [];
  for (const r of ranges) {
    if (claimed.some(c => r.w0 < c.w1 && r.w1 > c.w0)) continue;
    claimed.push(r);
  }
  claimed.sort((a, b) => a.w0 - b.w0);

  // 4. fill narration gaps
  const all = [];
  let at = 0;
  for (const r of claimed) {
    if (r.w0 > at) all.push({ w0: at, w1: r.w0, kind: "narration", speaker: "", gender: narratorGender, voice: narratorVoice, mood: "narrator", priority: 1 });
    all.push(r);
    at = Math.max(at, r.w1);
  }
  if (at < words.length) all.push({ w0: at, w1: words.length, kind: "narration", speaker: "", gender: narratorGender, voice: narratorVoice, mood: "narrator", priority: 1 });

  // 5. split into speech units at strong punctuation / line / voice / mood changes
  const segments = [];
  const emFlags = w => (w.bold ? 1 : 0) | (w.italic ? 2 : 0) | (w.caps ? 4 : 0);
  const pushSeg = (a, b, r) => {
    if (b < a) return;
    const segText = text.slice(words[a].start, words[b].end).trim();
    if (segText && /[A-Za-z0-9]/.test(segText)) segments.push(makeSegment(segText, words.slice(a, b + 1), r, text));
  };
  for (const r of all) {
    let start = r.w0;
    for (let i = r.w0; i < r.w1; i++) {
      const w = words[i];
      const next = words[i + 1];
      const tail = w.text.replace(/["“”'’)\]]+$/, "");
      const strong = /([,.!?…;]|(?:\.{2,})|[-—–]+)\s*["”’']?$/.test(tail) || /(\.\.\.|…|[-—–]{2,})$/.test(w.text);
      if (i > start && emFlags(w) !== emFlags(words[i - 1])) { pushSeg(start, i - 1, r); start = i; }
      if (strong || !next || next.line !== w.line || (next && emFlags(next) !== emFlags(w))) {
        pushSeg(start, i, r);
        start = i + 1;
      }
    }
    if (start < r.w1) pushSeg(start, r.w1 - 1, r);
  }
  return { text, words, lines, segments };
}

function makeSegment(segText, segWords, r, fullText) {
  const base = MOODS[r.mood] || MOODS.neutral;
  let [speed, pitch, gain, pause] = base;
  let mood = r.mood;
  const tail = segText.trim().replace(/["“”'’)\]]+$/, "");
  const ellipsis = /(?:\.\.\.|…)\s*$/.test(tail);
  const bang = /!\s*$/.test(tail);
  const quest = /\?\s*$/.test(tail);
  const comma = /,\s*$/.test(tail);
  const semi = /;\s*$/.test(tail);
  const colon = /:\s*$/.test(tail);
  const dash = /(?:[-—–]|--)\s*$/.test(tail);
  let pauseOverride = null;

  if (ellipsis) { pauseOverride = 0.62; speed *= 0.86; gain *= 0.86; if (mood === "neutral" || mood === "narrator") mood = "soft"; }
  else if (bang) { pauseOverride = 0.28; speed *= 1.09; pitch *= 1.06; gain *= 1.26; if (mood === "neutral" || mood === "narrator") mood = "shout"; }
  else if (quest) { pauseOverride = 0.38; pitch *= 1.09; speed *= 0.97; if (mood === "neutral" || mood === "narrator") mood = "curious"; }
  else if (semi) { pauseOverride = 0.28; speed *= 0.95; }
  else if (dash) { pauseOverride = 0.22; speed *= 1.04; }
  else if (colon) { pauseOverride = 0.18; }
  else if (comma) { pauseOverride = 0.16; speed *= 0.98; }
  else if (/[.!?]\s*$/.test(tail)) { pauseOverride = 0.34; }

  // internal cadence: commas and dashes inside the utterance
  const commas = (segText.match(/,/g) || []).length;
  const dashes = (segText.match(/[-—–]/g) || []).length;
  speed *= 1 - Math.min(0.05, Math.max(0, commas - 1) * 0.015);
  if (pauseOverride !== null) pauseOverride += Math.min(0.1, dashes * 0.04);

  // formatting: bold, italic, ALL CAPS
  if (segWords.some(w => w.bold)) { gain *= 1.24; pitch *= 1.03; speed *= 0.96; }
  if (segWords.some(w => w.italic) && r.kind !== "thought") { gain *= 0.84; speed *= 0.94; }
  if (segWords.some(w => w.caps)) { gain *= 1.32; pitch *= 1.05; speed *= 1.06; }
  if (segWords.some(w => w.heading)) { gain *= 1.08; pitch *= 1.02; speed *= 0.96; }

  return {
    text: segText,
    kind: r.kind, speaker: r.speaker, gender: r.gender, voice: r.voice, mood,
    w0: segWords[0].index, w1: segWords[segWords.length - 1].index + 1,
    line: segWords[0].line,
    speed: Math.max(0.6, Math.min(1.5, speed)),
    pitch: Math.max(0.85, Math.min(1.25, pitch)),
    gain: Math.max(0.35, Math.min(1.6, gain)),
    pauseAfter: pauseOverride !== null ? pauseOverride : Math.max(0.08, pause),
    features: { ellipsis, bang, quest, comma, semi, colon, dash, bold: segWords.some(w => w.bold), italic: segWords.some(w => w.italic), caps: segWords.some(w => w.caps), commas },
  };
}

export async function parseProsody(src, opts = {}) {
  return parseProsodySync(src, { ...opts, genderMap: opts.genderMap || await loadGenderMap() });
}
