/* fanfic-tags.js — AO3-style tagging for an Ice & Fire site: everything here is ASOIAF / Game of Thrones.
   Modelled on Archive of Our Own (fetched 2026-12): a work carries
     · one or more FANDOMS  → two or more = a crossover (AO3 lists "Fandom A, Fandom B" and tags it Crossover)
     · a RATING             → Not rated / General / Teen and up / Mature / Explicit (Mature + Explicit = adult)
     · free-form TAGS       → the author types anything; suggestions are canon tags, never a closed list
   Pure data + helpers; no DOM, no storage. */

/* ---------- fandoms ---------- */
/** [canonical tag, short badge, display name] — AO3's own fandom names, shortened. */
export const FANDOMS = [
  ["a song of ice and fire", "ASOIAF", "A Song of Ice and Fire"],
  ["game of thrones (tv)", "GoT", "Game of Thrones (TV)"],
  ["house of the dragon (tv)", "HotD", "House of the Dragon (TV)"],
  ["tales of dunk and egg", "Dunk & Egg", "Tales of Dunk and Egg"],
  ["fire & blood", "Fire & Blood", "Fire & Blood"],
  ["the world of ice and fire", "World of Ice & Fire", "The World of Ice and Fire"],
];
const FANDOM_DISPLAY = new Map(FANDOMS.map(f => [f[0], f[2]]));
const FANDOM_SHORT = new Map(FANDOMS.map(f => [f[0], f[1]]));
const FANDOM_ALIASES = new Map([
  ["asoiaf", "a song of ice and fire"], ["a song of ice and fire - george r. r. martin", "a song of ice and fire"],
  ["a song of ice and fire & related fandoms", "a song of ice and fire"], ["song of ice and fire", "a song of ice and fire"],
  ["got", "game of thrones (tv)"], ["game of thrones", "game of thrones (tv)"], ["game of thrones tv", "game of thrones (tv)"],
  ["hotd", "house of the dragon (tv)"], ["house of the dragon", "house of the dragon (tv)"], ["house of the dragon tv", "house of the dragon (tv)"],
  ["dunk and egg", "tales of dunk and egg"], ["dunk & egg", "tales of dunk and egg"], ["tales of dunk & egg", "tales of dunk and egg"],
  ["a knight of the seven kingdoms", "tales of dunk and egg"], ["a knight of the seven kingdoms (tv)", "tales of dunk and egg"],
  ["fire and blood", "fire & blood"], ["fire & blood - george r. r. martin", "fire & blood"],
  ["world of ice and fire", "the world of ice and fire"], ["twoiaf", "the world of ice and fire"],
]);
const lower = s => String(s == null ? "" : s).toLowerCase().replace(/\s+/g, " ").replace(/[,\u0000-\u001f]+/g, " ").trim().slice(0, 40);

/** Canonical fandom tag for anything the author typed ("ASOIAF", "Game of Thrones", a custom fandom). */
export function fandomOf(raw) {
  const t = lower(raw);
  if (!t) return "";
  return FANDOM_ALIASES.get(t) || t;
}
/** Display name for a fandom tag: the canon spelling, or a tidied version of a custom one. */
export function fandomName(tag) {
  const t = fandomOf(tag);
  if (!t) return "";
  if (FANDOM_DISPLAY.has(t)) return FANDOM_DISPLAY.get(t);
  return t.replace(/(^|[\s\-/])([a-z])/g, (m, s, c) => s + c.toUpperCase())
    .replace(/\bTv\b/g, "TV").replace(/\bAu\b/g, "AU").replace(/\bPov\b/g, "POV").replace(/\bOc\b/g, "OC");
}
export const fandomShort = tag => FANDOM_SHORT.get(fandomOf(tag)) || fandomName(tag);
/** Derived tag for a fandom ("house of the dragon (tv)" → "hotd", custom → itself). */
export function fandomSlug(tag) {
  const t = fandomOf(tag);
  const short = { "a song of ice and fire": "asoiaf", "game of thrones (tv)": "got", "house of the dragon (tv)": "hotd", "tales of dunk and egg": "dunk and egg", "fire & blood": "fire and blood", "the world of ice and fire": "world of ice and fire" }[t];
  return short || t;
}
/** Normalises a string ("A, B") or an array into unique canonical fandom tags (max 6). */
export function fandomList(v) {
  const arr = Array.isArray(v) ? v : String(v == null ? "" : v).split(",");
  const out = [];
  for (const x of arr) { const t = fandomOf(x); if (t && !out.includes(t)) out.push(t); }
  return out.slice(0, 6);
}
export const isCrossover = fandoms => fandomList(fandoms).length > 1;
/** "ASOIAF × HotD" (short) or "A Song of Ice and Fire + House of the Dragon (TV)" (display) for cards and exports. */
export function fandomLine(v, short = true) {
  const f = fandomList(v);
  return f.map(t => (short ? fandomShort(t) : fandomName(t))).join(short ? " × " : " + ");
}

/* ---------- ratings ---------- */
export const RATINGS = [["", "Not rated"], ["general", "General"], ["teen", "Teen and up"], ["mature", "Mature"], ["explicit", "Explicit"]];
export const ratingLabel = v => (RATINGS.find(r => r[0] === v) || RATINGS[0])[1];
export const ratingShort = v => ({ general: "G", teen: "T", mature: "M", explicit: "E" }[v] || "NR");
export const isNsfwRating = v => v === "mature" || v === "explicit";
/** AO3-ish adult tags: any of these in the tag list makes the work adult even without an M/E rating. */
export const NSFW_WORDS = ["nsfw", "explicit", "explicit sexual content", "sexual content", "smut", "pwp", "eventual smut", "erotica", "lemon", "mature content", "sex", "sexual tension"];
export const NSFW_TAG = "nsfw";
export const CROSSOVER_TAG = "crossover";

/* ---------- adult-content detection (weighted, one source of truth for every surface) ---------- */
/* Word-boundary stems, tested against each free-form tag:
   EXPLICIT — adult content proper; MATURE — adult themes (violence, dark themes).
   A work's declared AO3 rating always counts; `adult: "yes"` forces adult, `adult: "no"` ignores
   tag words (a Mature/Explicit rating still counts — the rating is the author's own word). */
const TAG_EXPLICIT_RE = /(\b(nsfw|explicit\w*|smut\w*|pwp|erotic\w*|porn\w*|hentai|sexual content|sex scenes?|sex|adult content)\b|^18\+$)/i;
const TAG_MATURE_RE = /\b(mature\w*|gore\w*|graphic violence|graphic depictions of violence|explicit violence|torture|dub-?con|non-?con|dead dove|self[- ]harm|suicide)\b/i;
const tagListOf = it => (Array.isArray(it.tags) ? it.tags.map(t => lower(t)) : String(it.tags || "").split(",").map(lower));
const adultOverride = v => (v === "yes" || v === true) ? "yes" : (v === "no" || v === false) ? "no" : "";
const PROSE_EXPLICIT_RE = /\b(fuck(?:ed|ing|s)?|penis|cock|dick|pussy|vagina|vulva|clitoris|orgasm\w*|ejaculat\w*|erection|intercourse|foreplay|sodomy|had\s+sex|having\s+sex|sexual\s+(?:act|acts|intercourse|contact|position|positions|pleasure|release|relation|relations)|naked\s+(?:body|skin|flesh|breasts?)|bare\s+breasts?|breasts?\s+(?:pressed|squeezed|naked)|moaned\s+(?:in|with)\s+pleasure|thrust(?:ing|s)?\s+(?:into|inside|deep)|cum(?:ming)?|brothel|whore|slut|seduc(?:ed|ing|tion)|rape[d]?|molest(?:ed|ing)?)\b/gi;
const PROSE_MATURE_RE = /\b(tortur\w*|gore|dismember\w*|flay(?:ed|ing)?|mutilat\w*|severed\s+(?:head|limb|hand|head)|butcher(?:ed|ing)?|graphic\s+(?:violence|depictions?)|self[- ]harm|suicide)\b/gi;
const proseCache = new Map();
function scanProse(item) {
  const parts = [];
  if (typeof item.text === "string") parts.push(item.text);
  if (Array.isArray(item.chapters)) for (const c of item.chapters) if (c && typeof c === "object") parts.push(String(c.text || c.x || ""));
  const body = parts.join("\n");
  if (body.length < 120) return 0;
  const key = `${item.id || item.title || ""}:${body.length}`;
  if (proseCache.has(key)) return proseCache.get(key);
  const sample = body.slice(0, 600000);
  const eHits = (sample.match(PROSE_EXPLICIT_RE) || []).length;
  const mHits = (sample.match(PROSE_MATURE_RE) || []).length;
  const level = eHits >= 3 ? 2 : (eHits >= 1 && mHits >= 3) ? 2 : mHits >= 3 ? 1 : 0;
  if (proseCache.size > 300) proseCache.clear();
  proseCache.set(key, level);
  return level;
}
/** {level (0 clean, 1 mature, 2 explicit), nsfw, label, why ["rating"|"tag"|"author"], rating, override} for a story-like object. */
export function nsfwInfo(item) {
  const it = item || {};
  const rating = RATINGS.some(r => r[0] === it.rating) ? (it.rating || "") : "";
  const override = adultOverride(it.adult);
  const why = [];
  let level = 0;
  if (rating === "explicit") { level = 2; why.push("rating"); }
  else if (rating === "mature") { level = 1; why.push("rating"); }
  if (override !== "no") {
    let tagLevel = 0;
    for (const t of tagListOf(it)) {
      if (!t) continue;
      if (TAG_EXPLICIT_RE.test(t) || NSFW_WORDS.includes(t)) { tagLevel = 2; break; }
      if (TAG_MATURE_RE.test(t)) tagLevel = 1;
    }
    if (tagLevel) { if (tagLevel > level) level = tagLevel; if (!why.includes("tag")) why.push("tag"); }
  }
  if (override !== "no" && level < 2) {
    const prose = Number(it.nsfwProse) || scanProse(it);
    if (prose > level) { level = prose; why.push("text"); }
  }
  if (override === "yes" && level < 2) { level = 2; why.push("author"); }
  return { level, nsfw: level > 0, label: level === 2 ? "Explicit" : level === 1 ? "Mature" : "", why, rating, override };
}
export const nsfwLevel = item => nsfwInfo(item).level;

/* ---------- a story's tagging state ---------- */
/** {fandoms (display names), cross, rating, nsfw, level, label, why} from any story-like object. */
export function fanficMeta(item) {
  const it = item || {};
  const raw = Array.isArray(it.fandoms) && it.fandoms.length ? it.fandoms : (it.fandom || "");
  const fandoms = fandomList(raw);
  const rating = RATINGS.some(r => r[0] === it.rating) ? (it.rating || "") : "";
  const ni = nsfwInfo(it);
  return { fandoms: fandoms.map(fandomName), tags: fandoms, cross: fandoms.length > 1, rating, nsfw: ni.nsfw, level: ni.level, label: ni.label, why: ni.why };
}
/** Derived tags for a fanfiction: its fandoms, crossover, and the adult-content tags. */
export function fanficTagList(item) {
  const m = fanficMeta(item);
  const out = m.tags.map(fandomSlug);
  if (m.cross) out.push(CROSSOVER_TAG);
  if (m.nsfw) out.push(NSFW_TAG);
  if (m.level === 2) out.push("explicit");
  else if (m.level === 1) out.push("mature");
  return out;
}

/* ---------- presets (suggestions for the tag boxes — never a closed list) ---------- */
export const TAG_GROUPS = [
  { id: "fandoms", label: "Fandom", tags: FANDOMS.map(f => f[0]) },
  { id: "characters", label: "Character", tags: [
    "jon snow", "daenerys targaryen", "arya stark", "sansa stark", "bran stark", "robb stark", "rickon stark",
    "eddard stark", "catelyn stark", "lyanna stark", "rhaegar targaryen", "aerys ii targaryen", "viserys targaryen",
    "tyrion lannister", "jaime lannister", "cersei lannister", "tywin lannister", "joffrey baratheon",
    "brienne of tarth", "sandor clegane", "petyr baelish", "varys", "stannis baratheon", "melisandre",
    "davos seaworth", "shireen baratheon", "ygritte", "tormund giantsbane", "mance rayder", "margaery tyrell",
    "olenna tyrell", "loras tyrell", "renly baratheon", "robert baratheon", "oberyn martell", "ellaria sand",
    "theon greyjoy", "yara greyjoy", "balon greyjoy", "euron greyjoy", "samwell tarly", "gilly", "jorah mormont",
    "missandei", "grey worm", "khal drogo", "daario naharis", "bronn", "podrick payne", "shae", "gendry",
    "jaqen h'ghar", "syrio forel", "barristan selmy", "beric dondarrion", "thoros of myr",
    "rhaenyra targaryen", "daemon targaryen", "alicent hightower", "aemond targaryen", "aegon ii targaryen",
    "helaena targaryen", "rhaenys targaryen", "corlys velaryon", "cregan stark", "otto hightower",
    "criston cole", "jacaerys velaryon", "lucerys velaryon", "aegon i targaryen", "visenya targaryen",
    "aegon the conqueror", "dunk", "egg", "aemon targaryen", "brynden rivers",
  ] },
  { id: "relationships", label: "Relationship", tags: [
    "jon snow/daenerys targaryen", "jon snow/ygritte", "jon snow/sansa stark", "jon snow/satin flowers",
    "jon snow/tormund giantsbane", "robb stark/theon greyjoy", "jaime lannister/brienne of tarth",
    "sansa stark/sandor clegane", "sansa stark/margaery tyrell", "arya stark/gendry baratheon",
    "daenerys targaryen/jorah mormont", "daenerys targaryen/daario naharis", "cersei lannister/jaime lannister",
    "eddard stark/catelyn stark", "renly baratheon/loras tyrell", "stannis baratheon/davos seaworth",
    "oberyn martell/ellaria sand", "rhaenyra targaryen/daemon targaryen", "rhaenyra targaryen/harwin strong",
    "rhaenyra targaryen/alicent hightower", "alicent hightower/criston cole", "aemond targaryen/lucerys velaryon",
    "jon snow/val", "bran stark/jojen reed", "arya stark/jon snow",
  ] },
  { id: "tropes", label: "Trope", tags: [
    "canon divergence", "canon compliant", "fix-it", "alternate universe", "modern au", "coffee shop au",
    "high school au", "college au", "post-canon", "pre-canon", "time travel", "time loop", "reincarnation",
    "soulmates au", "enemies to lovers", "friends to lovers", "rivals to lovers", "slow burn", "mutual pining",
    "fake relationship", "arranged marriage", "marriage of convenience", "hurt/comfort", "angst", "fluff",
    "angst with a happy ending", "found family", "fluff and angst", "happy ending", "tragedy", "grief",
    "gore", "violence", "battle", "siege", "tourney", "court intrigue", "westerosi politics", "war of the five kings",
    "robert's rebellion", "dance of the dragons", "the long night", "aegon's conquest", "blackfyre rebellion",
    "warg jon snow", "warg arya stark", "dragonrider", "daemon au", "dragon dreams", "warging", "greenseer",
    "king in the north", "queen daenerys targaryen", "queen in the north", "hand of the king", "night's watch",
    "wildlings", "free folk", "first person pov", "third person pov", "multi pov", "pov tyrion lannister",
    "pov jon snow", "pov arya stark", "pov sansa stark", "pov daenerys targaryen", "pov rhaenyra targaryen",
    "protective jon snow", "bamf arya stark", "soft jon snow", "hurt jon snow", "hurt daenerys targaryen",
  ] },
  { id: "places", label: "Place", tags: [
    "winterfell", "the wall", "castle black", "beyond the wall", "the north", "king's landing", "dragonstone",
    "the red keep", "harrenhal", "the riverlands", "the reach", "highgarden", "dorne", "sunspear", "the iron islands",
    "the vale", "the eyrie", "storm's end", "casterly rock", "braavos", "pentos", "volantis", "meereen",
    "slaver's bay", "astapor", "yunkai", "qarth", "assyhai", "valyria", "oldtown", "the citadel", "the neck",
    "the dreadfort", "the twins", "house stark", "house targaryen", "house lannister", "house baratheon",
    "house tyrell", "house martell", "house greyjoy", "house arryn", "house tully", "house velaryon",
    "house hightower", "house bolton", "house frey", "house mormont", "house dayne", "house tarly",
  ] },
  { id: "warnings", label: "Warning", tags: [
    "no archive warnings apply", "creator chose not to use archive warnings", "graphic depictions of violence",
    "major character death", "character death", "canonical character death", "temporary character death",
  ] },
  { id: "nsfw", label: "Adult", tags: [
    "nsfw", "explicit sexual content", "sexual content", "smut", "eventual smut", "pwp", "sexual tension",
    "first time", "established relationship", "kink", "bdsm", "dominance", "dirty talk", "aftercare",
    "fade to black", "morning sex", "rough sex", "wall sex", "bed sharing", "make-out", "desire", "longing",
  ] },
];
/** Flat preset list with group labels, for suggestions. */
const PRESETS = [];
for (const g of TAG_GROUPS) for (const t of g.tags) if (!PRESETS.some(p => p.tag === t)) PRESETS.push({ tag: t, group: g.label });
export { PRESETS };

/** q → up to 8 presets ({tag, n: group}) — prefix matches first, then word/contains matches. */
export function suggestFanficTags(q) {
  const nq = lower(q).replace(/^#+/, "");
  if (!nq) return [];
  const al = FANDOM_ALIASES.get(nq);
  const tries = al && al !== nq ? [nq, al] : [nq];
  const starts = [], has = [];
  for (const p of PRESETS) {
    if (tries.some(t => p.tag.startsWith(t))) { if (starts.length < 8) starts.push(p); }
    else if (tries.some(t => p.tag.includes(t)) && has.length < 8) has.push(p);
  }
  return [...starts, ...has].slice(0, 8).map(p => ({ tag: p.tag, n: p.group }));
}
/** Every preset tag (for tests / random picks). */
export const allPresetTags = () => PRESETS.map(p => p.tag);
