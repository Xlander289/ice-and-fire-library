// ===========================================================================
// paradee13.js — portable Paradee v1.3 text-to-speech for any web app/game.
//
// Eight expressive voices in four languages, ONE 8.5 MB int8 ONNX file,
// ~60x realtime on a single CPU thread: no WebGPU, no 325 MB download, no
// server. The whole runtime ships in ONE ~20 MB binary, downloaded ONCE and
// shared by every worker from memory. Non-English voices (Hindi/French/
// Spanish) pull a ~2 MB phonemizer lazily on first use — English-only apps
// never download it.
//
// QUICKSTART:
//   import { createParadee } from "https://<uploaded-url>/paradee13.js";
//   const tts = await createParadee();                 // downloads bundle once
//   const mp3 = await tts.say("Hello, world!");       // Blob(audio/mp3)
//   new Audio(URL.createObjectURL(mp3)).play();
//
// VOICES (pick by id, short name, display name, or index 0-7):
//   heart (F, US English) | isabella (F, UK English) | puck (M, US English) | fable (M, UK English) |
//   alpha (F, Hindi) | omega (M, Hindi) | siwis (F, French) | alex (M, Spanish)
//   const tts = await createParadee({ voice: "isabella" });
//   tts.setVoice("siwis");
//   const mp3fr = await tts.say("Bonjour le monde !", { voice: "siwis" });
//   const mp3hi = await tts.say("नमस्ते!", { voice: "alpha" });
//
// LONG TEXT (audiobooks, any length — handled automatically):
//   const mp3 = await tts.say(chapterText, {
//     onChunk: (mp3Blob, index, total) => queueForPlayback(mp3Blob),
//   });
//   // => one combined MP3 Blob (chunk MP3s concatenated losslessly, no re-encode).
//
// RAW ACCESS:
//   const { audio, sampleRate } = await tts.sayRaw("Hello"); // Float32Array @24kHz
//   const wav = await tts.sayWav("Hello");                   // Blob(audio/wav)
//
// RULES THE LIB LIVES BY:
// - At most half of navigator.hardwareConcurrency background threads, ever.
//   Default: TTS workers = min(8, floor(cores/2) − mp3workers); encoders = 1
//   (2 on 8+ core machines). A 4-core phone runs 1 TTS + 1 MP3 worker.
// - Workers make ZERO runtime fetches: model + ORT runtime + tokenizer all
//   arrive as memory-served blob URLs from the single bundle download.
// - NO @huggingface/transformers import: the vocab is 115 plain phoneme
//   symbols, so the lib ships an exact-equivalent 10-line tokenizer (verified
//   token-for-token against PreTrainedTokenizer on 15 adversarial cases).
// - Pinned dependencies (no floating versions):
//     ORT  : https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort.wasm.min.mjs
//            (wasm-only entry — NOT the default all-backend bundle, which
//            force-loads a 22 MB side module per worker)
//     G2P  : https://esm.sh/kokoro-js@1.2.1?target=es2022 (+ its deps)
//     MP3  : https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js
// - Eight voices, one file (voice selected per inference by an int64 input).
//   Unlimited, fully local synthesis — your text never leaves the device.
//
// BUNDLE: paradee13-rt.bundle equivalent, built by
// tools/build-paradee13-bundle.js. Layout: magic[8]="P11BNDL1" |
// u32LE headerLen | headerJSON | payloads (ort-mjs, ort-wasm, model-int8,
// tokenizer). The eSpeak NG phonemizer for hi/fr/es ships as two SEPARATE
// files (js + data) so English-only sessions skip them entirely.
// ===========================================================================

export const PARADEE13_VERSION = "1.3";
export const PARADEE13_SAMPLE_RATE = 24000;

// The eight voices. `id` is the stable handle (used in say()/setVoice and as
// the worker routing key); `short` is the Kokoro voice name; `index` is the
// model's int64 voice input.
export const PARADEE13_VOICES = [
  { id: "paradee13_af_heart",    short: "af_heart",    name: "Heart",    lang: "en-us", langLabel: "US",      gender: "Female", index: 0, kokoro: "af_heart",    british: false },
  { id: "paradee13_bf_isabella", short: "bf_isabella", name: "Isabella", lang: "en-gb", langLabel: "UK",      gender: "Female", index: 1, kokoro: "bf_isabella", british: true },
  { id: "paradee13_am_puck",     short: "am_puck",     name: "Puck",     lang: "en-us", langLabel: "US",      gender: "Male",   index: 2, kokoro: "am_puck",     british: false },
  { id: "paradee13_bm_fable",    short: "bm_fable",    name: "Fable",    lang: "en-gb", langLabel: "UK",      gender: "Male",   index: 3, kokoro: "bm_fable",    british: true },
  { id: "paradee13_hf_alpha",    short: "hf_alpha",    name: "Alpha",    lang: "hi",    langLabel: "Hindi",   gender: "Female", index: 4, kokoro: "hf_alpha",    british: false },
  { id: "paradee13_hm_omega",    short: "hm_omega",    name: "Omega",    lang: "hi",    langLabel: "Hindi",   gender: "Male",   index: 5, kokoro: "hm_omega",    british: false },
  { id: "paradee13_ff_siwis",    short: "ff_siwis",    name: "Siwis",    lang: "fr",    langLabel: "French",  gender: "Female", index: 6, kokoro: "ff_siwis",    british: false },
  { id: "paradee13_em_alex",     short: "em_alex",     name: "Alex",     lang: "es",    langLabel: "Spanish", gender: "Male",   index: 7, kokoro: "em_alex",     british: false },
];
export const PARADEE13_DEFAULT_VOICE = "paradee13_af_heart";

// Short Kokoro voice name -> model voice index (the English path arrives
// carrying the kokoro name; the worker resolves the index from it).
const KOKORO_INDEX = Object.fromEntries(PARADEE13_VOICES.map((v) => [v.kokoro, v.index]));

// Resolve anything a caller might pass (full id, short name, display name,
// numeric index) to a voice entry. Unknown -> default Heart (never throws,
// so a typo degrades to speech instead of silence).
export function resolveVoice(v) {
  if (typeof v === "number" && Number.isInteger(v)) {
    return PARADEE13_VOICES[v] || PARADEE13_VOICES[0];
  }
  if (typeof v === "string") {
    const s = v.trim().toLowerCase();
    return PARADEE13_VOICES.find((e) =>
      e.id.toLowerCase() === s || e.short === s || e.name.toLowerCase() === s
    ) || PARADEE13_VOICES[0];
  }
  return PARADEE13_VOICES[0];
}

// Fully local runtime URLs (vendored in src/tts/ — no third-party host at runtime).
const LOCAL_URL = p => new URL(p, location.href).href;
export const PARADEE13_URLS = {
  ort: LOCAL_URL("src/tts/ort.wasm.min.mjs"),
  kokoro: LOCAL_URL("src/tts/kokoro.bundle.js"),
  lame: LOCAL_URL("src/tts/lame.min.js"),
  bundle: LOCAL_URL("src/tts/paradee13.bin"),
  espeakJs: "",
  espeakData: "",
};

// Serve the self-contained local runtime scripts as memory blob URLs to workers.
async function localScriptBlob(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error("paradee13: local runtime fetch failed: " + url);
  return URL.createObjectURL(new Blob([await res.text()], { type: "text/javascript" }));
}

// Lowercased tokens (runs of dots collapsed) that end in a period but do NOT
// end a sentence. Kept deliberately broad: a missed abbreviation only costs us
// a slightly longer chunk, whereas a false positive produces a weird split.
const ABBREVIATIONS = new Set([
  // titles / people
  "mr", "mrs", "ms", "mx", "dr", "prof", "sr", "jr", "st", "mt", "ft", "hon",
  "rev", "fr", "gen", "col", "capt", "cmdr", "lt", "sgt", "maj", "adm", "gov",
  "sen", "rep", "pres", "supt", "det", "insp", "messrs", "mme", "mlle",
  // latin / reference
  "etc", "vs", "viz", "al", "ca", "cf", "ed", "eds", "trans", "ibid", "op", "cit",
  "eg", "ie", "nb", "ps", "pp", "vol", "vols", "no", "nos", "fig", "figs", "p", "ch", "chs",
  "sec", "secs", "art", "arts", "pt", "pts", "ref", "refs", "para", "paras", "ex", "exs",
  // business / place
  "inc", "ltd", "co", "corp", "dept", "univ", "ave", "blvd", "rd", "st", "sq", "apt",
  "ste", "bldg", "hwy", "rte", "is", "isla", "dist", "mfg", "bros", "assn", "est",
  // measures / misc
  "min", "max", "approx", "avg", "doz", "hr", "hrs", "sec", "yr", "yrs", "wk", "mo",
  "wt", "oz", "lb", "lbs", "gal", "qt", "pt", "fl", "dept",
  // months / days
  "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec",
  "mon", "tue", "tues", "wed", "thu", "thur", "thurs", "fri", "sat", "sun",
  // degrees / academic
  "ph.d", "m.d", "b.a", "m.a", "b.s", "m.s", "b.sc", "m.sc", "d.d.s", "d.v.m", "r.n", "j.d", "esq",
]);

const CLOSER_RE = /["'’)\]}]/;
// chars that may appear inside a "token" when scanning backwards from a dot
const TOKEN_CHAR_RE = /[A-Za-z0-9.'’]/;

// Scan backwards from the dot at `i` and return the "word-ish" token ending
// there, INCLUDING the dot, e.g. "Mr.", "U.S.", "Ph.D.", "example.com".
function tokenEndingAt(str, i) {
  let j = i;
  while (j >= 0 && TOKEN_CHAR_RE.test(str[j])) j--;
  // A leading quote is not part of the token: `'Mr.` -> `Mr.`
  return str.slice(j + 1, i + 1).replace(/^['’]+/, "");
}

function nextMeaningful(str, i) {
  let j = i + 1;
  while (j < str.length && /\s/.test(str[j])) j++;
  if (j >= str.length) return "";
  let c = str[j];
  if (CLOSER_RE.test(c)) {
    j++;
    while (j < str.length && /\s/.test(str[j])) j++;
    c = j < str.length ? str[j] : "";
  }
  return c;
}

// Dotted acronym / initialism: "U.S.", "K.I.S.S.", "e.g.", "Ph.D."
const ACRONYM_RE = /^(?:[A-Za-z]{1,3}\.){2,}$/;
// Known abbreviations ("Mr.", "etc.", "Dr.", ...), lowercased, runs collapsed.
function isKnownAbbrev(tok) {
  const key = tok.toLowerCase().replace(/\.{2,}/g, ".");
  return ABBREVIATIONS.has(key) || ABBREVIATIONS.has(key.replace(/\.$/, ""));
}

// Whether the "." at index i terminates a sentence (as opposed to ending an
// abbreviation, acronym, initial, decimal, domain, etc).
function isSentenceEndDot(str, i) {
  if (str[i] !== ".") return false;
  // Only the final dot of a run ("...") is ever a boundary.
  if (str[i + 1] === ".") return false;
  const prev = str[i - 1];
  const next = str[i + 1];
  // decimals / version numbers / ranges: digit . digit
  if (prev && next && /[0-9]/.test(prev) && /[0-9]/.test(next)) return false;
  // A period immediately followed by mid-sentence punctuation is never terminal
  // (e.g. an initial before a comma: "set off from B., intending...").
  if (next === "," || next === ";" || next === ":") return false;

  const token = tokenEndingAt(str, i);
  const nm = nextMeaningful(str, i);

  // acronyms & dotted initialisms: "U.S.", "K.I.S.S.", "e.g.", "a.k.a.", "Ph.D."
  if (ACRONYM_RE.test(token)) return false;

  // known abbreviations ("Mr.", "etc.", "Dr.", ...)
  if (isKnownAbbrev(token)) return false;

  // emails are never sentences ("user@host.org"); a domain is only non-terminal
  // when the sentence clearly continues (lowercase next word) — otherwise
  // "…at example.com. Then we left." should still break.
  if (token.includes("@")) return false;
  if (/^[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)+$/i.test(token.replace(/\.$/, "")) && !/[A-Z]/.test(nm)) return false;

  // initials: "J. Smith", "R. R. Tolkien" (but not "I." / "A." which are words)
  if (/^[A-Z]\.$/.test(token) && /[A-Z]/.test(nm) && token[0] !== "I" && token[0] !== "A") return false;

  // A period followed by a lowercase letter is almost never a sentence end
  // (typos, abbreviations we don't know, "in the U.S. army", etc).
  if (nm && /[a-z]/.test(nm)) return false;

  return true;
}

// Whether the character just before `idx` is a sentence-ending piece of
// punctuation. Used for newline splits and closing quotes.
function isSentenceEndPrev(str, idx) {
  let j = idx - 1;
  while (j >= 0 && CLOSER_RE.test(str[j])) j--;
  if (j < 0) return false;
  const c = str[j];
  if (c === "!" || c === "?") return true;
  if (c === ".") return isSentenceEndDot(str, j);
  return false;
}

// Deliberately loose: would splitting at the space `spaceIdx` land right after a
// token that looks like an abbreviation/acronym/initial ("Mr.", "U.S.", "J.")?
// We use this only to *bias* whitespace-fallback splits away from odd points.
function isAwkwardSpaceBreak(str, spaceIdx) {
  const tok = tokenEndingAt(str, spaceIdx - 1);
  if (!tok) return false;
  if (ACRONYM_RE.test(tok)) return true;
  if (isKnownAbbrev(tok)) return true;
  if (/^[A-Z]\.$/.test(tok)) return true;
  return false;
}

export function splitTextIntoChunks(text, maxSize = 300) {
  text = text.replaceAll("*", ""); // kokoro "speaks out" the asterisks so we remove them
  text = text.replace(/\r\n|\r/g, "\n");
  text = text.replace(/[“”]/g, '"');
  text = text.replace(/[‘’]/g, "'");

  let chunks = [];
  let start = 0;

  let lastDelimiter = -1;     // sentence enders
  let lastSubDelimiter = -1;  // comma/colon/semicolon
  let lastSpace = -1;         // word boundary

  // True means: the *next* non-empty chunk begins a new paragraph
  let nextIsStartOfParagraph = false;

  const pushChunk = (end) => {
    const trimmed = text.slice(start, end).trim();
    if (trimmed) {
      chunks.push({ isStartOfParagraph: nextIsStartOfParagraph, text: trimmed });
      nextIsStartOfParagraph = false;
    }
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    // --- 1) Detect paragraph break: "\n" + optional spaces/tabs + "\n"
    if (ch === "\n") {
      let j = i + 1;
      while (j < text.length && (text[j] === " " || text[j] === "\t")) j++;

      // If we find another newline after only whitespace => blank line => paragraph break
      if (j < text.length && text[j] === "\n") {
        pushChunk(i);

        let k = i;
        while (k < text.length) {
          if (text[k] !== "\n") break;
          k++;
          while (k < text.length && (text[k] === " " || text[k] === "\t")) k++;
          if (k < text.length && text[k] === "\n") continue;
          break;
        }

        start = k;
        i = k - 1; // continue scanning from the next real character

        lastDelimiter = lastSubDelimiter = lastSpace = -1;
        nextIsStartOfParagraph = true;
        continue;
      }

      // Single newline: treat as a split point only if it follows sentence-end punctuation
      if (isSentenceEndPrev(text, i)) {
        lastDelimiter = i; // split *before* the newline
      }
    }

    // --- 2) Track potential split points
    if (ch === "." ) {
      if (isSentenceEndDot(text, i)) lastDelimiter = i + 1;
    } else if (ch === "!" || ch === "?") {
      lastDelimiter = i + 1; // include punctuation
    } else if (ch === '"') {
      if (isSentenceEndPrev(text, i)) lastDelimiter = i + 1;
    } else if (ch === ",") {
      // don't split inside grouped numbers ("1,000")
      const p = text[i - 1], n = text[i + 1];
      if (!(p && n && /[0-9]/.test(p) && /[0-9]/.test(n))) lastSubDelimiter = i + 1;
    } else if (ch === ";" || ch === ":") {
      lastSubDelimiter = i + 1; // include punctuation
    } else if (ch === " ") {
      // Bias whitespace-fallback splits away from odd points: if this space
      // directly follows an abbreviation/acronym/initial ("Mr. | Darcy",
      // "U.S. | Army"), fall back to an earlier, more natural space.
      let sp = i;
      let guard = 0;
      while (sp > start && isAwkwardSpaceBreak(text, sp) && guard++ < 40) {
        let k = sp - 1;
        while (k > start && !/\s/.test(text[k])) k--;
        if (k <= start) break;
        sp = k;
      }
      lastSpace = sp + 1;
    }

    // --- 3) Size-based split
    if (i - start >= maxSize) {
      let end =
        (lastDelimiter > start && lastDelimiter) ||
        (lastSubDelimiter > start && lastSubDelimiter) ||
        (lastSpace > start && lastSpace) ||
        0;

      if (!end) {
        // No break point at all (e.g. a giant URL/hash). Reach forward to the
        // next whitespace so we don't slice a word in half.
        let k = i;
        while (k < text.length && k - i < 60 && !/\s/.test(text[k])) k++;
        end = Math.min(text.length, k);
        if (end <= start) end = i; // ultra-long single word: force split
      }

      pushChunk(end);

      start = end;
      i = end - 1; // reprocess from new start next loop
      lastDelimiter = lastSubDelimiter = lastSpace = -1;
    }
  }

  // Remainder
  pushChunk(text.length);

  chunks = chunks.filter(c => c.text.replace(/[-#]+/g, "").trim()); // remove chunks that are just e.g. "---" or "###"
  for (let chunk of chunks) {
    chunk.text = chunk.text.replace(/^#+/, "").trim(); // remove hashes before markdown headers
  }

  return chunks;
}
// --- sentence chunker (same abbreviation-aware splitter the Audionook app uses) ---

// --- toMisaki ---------------------------------------------------------------
// kokoro-js phonemizes with eSpeak NG, but Paradee only ever saw phonemes from
// misaki (Kokoro's own G2P) in training. The two spell the same sounds
// differently ("aɪ" vs "I", "oʊ" vs "O", length marks, flaps), and fed raw
// eSpeak phonemes Paradee mumbles (Whisper word error rate 31% vs 3%). This is
// misaki's own eSpeak-to-misaki table (misaki/espeak.py, EspeakFallback,
// American English), adapted to eSpeak output that has no tie marks between the
// two halves of a diphthong.
//
// Vendored from https://github.com/sahilmahendrakar/paradee/blob/main/web/misaki.js
// (Apache-2.0, same as Kokoro). Embedded into the TTS worker by source, so it
// must stay dependency-free and self-contained.
//
// `british` selects misaki's lang 'b' table (the bf_/bm_ voices): eSpeak's "eə"
// is misaki's ɛː, "əʊ" is Q, and British vowels keep their length marks.
export function toMisaki(ps, british = false) {
  const E2M = [
    ["ʔˌn̩", "ʔn"], ["ʔn̩", "ʔn"],
    ["aɪ", "I"], ["aʊ", "W"],
    ["dʒ", "ʤ"],
    ["eɪ", "A"], ["e", "A"],
    ["tʃ", "ʧ"],
    ["ɔɪ", "Y"],
    ["ʲo", "jo"], ["ʲə", "jə"], ["ʲ", ""],
    ["ɚ", "əɹ"],
    ["r", "ɹ"],
    ["x", "k"], ["ç", "k"],
    ["ɬ", "l"],
    ["̃", ""],
  ];
  // British (bf_/bm_ voices): eSpeak's "eə" is misaki's ɛː and has to go before
  // the e -> A rule below. Here British vowels keep their length marks.
  if (british) ps = ps.split("eə").join("ɛː");
  for (const [a, b] of E2M) ps = ps.split(a).join(b);
  ps = ps.replace(/(\S)̩/gu, "ᵊ$1").replace(/̩/g, "");
  // misaki writes a syllabic l at the end of a word as ᵊl (naval -> nˈAvᵊl).
  // eSpeak marks it with a tie that kokoro-js drops, so key on word-final əl.
  ps = ps.replace(/əl(?=[\s;:,.!?—…"“”()]|$)/gu, "ᵊl");
  // misaki's table maps ɐ to ə, but misaki's own lexicon keeps ɐ for the article "a"
  // (and in British, for "an" too)
  ps = british ? ps.replace(/ɐ(?!n?(?:[\s;:,.!?—…"“”()]|$))/gu, "ə")
    : ps.replace(/ɐ(?![\s;:,.!?—…"“”()]|$)/gu, "ə");
  if (british) {
    ps = ps.split("iə").join("ɪə").split("əʊ").join("Q");
    ps = ps.replace(/(^|\s)ðɪ(?=\s|$)/gu, "$1ði");   // "the" before a vowel
  } else {
    ps = ps.split("oʊ").join("O")
      .split("ɜːɹ").join("ɜɹ").split("ɜː").join("ɜɹ")
      .split("ɪə").join("iə")
      .split("ː").join("");
  }
  ps = ps.split("o").join("ɔ");
  return ps.split("ɾ").join("T").split("ʔ").join("t");
}

// --- misaki EspeakG2P renames (non-English voices: Hindi, French, Spanish) ----
// Paradee v1.3 was trained on phonemes from misaki's EspeakG2P: raw eSpeak NG
// output with a few diphthong spellings renamed (misaki/espeak.py,
// version != '2.0' branch — ties and hyphens deleted). Embedded into the TTS
// worker by source, so it must stay dependency-free and self-contained. The
// «»/() pre/post-processing lives in the caller (it needs the original text),
// matching EspeakG2P.__call__.
export function espeakG2P(phonemes) {
  const E2M = [
    ["a^ɪ", "I"], ["a^ʊ", "W"],
    ["d^z", "ʣ"], ["d^ʒ", "ʤ"],
    ["e^ɪ", "A"],
    ["o^ʊ", "O"], ["ə^ʊ", "Q"],
    ["s^s", "S"],
    ["t^s", "ʦ"], ["t^ʃ", "ʧ"],
    ["ɔ^ɪ", "Y"],
  ];
  let ps = phonemes;
  for (const [a, b] of E2M) ps = ps.split(a).join(b);
  // Delete any remaining tie characters and hyphens (misaki isn't sure what
  // the hyphens mean either).
  return ps.replace(/\^/g, "").replace(/-/g, "");
}

// --- minimal tokenizer (exact equivalent of the bundled tokenizer.json) ------
// The model's vocabulary is 115 plain phoneme/punctuation symbols with no
// merges, so the whole HF `tokenizers` pipeline collapses to: strip every
// character the normalizer rejects, map the rest through the vocab (unknown
// -> 0), wrap in $...$ (id 0), truncate to 512. Verified token-for-token
// against PreTrainedTokenizer on adversarial inputs (ties, syllabics,
// British spellings, emoji/CJK stripping, «» handling, >512 truncation).
// This is what lets the lib skip the @huggingface/transformers import
// entirely — one fewer multi-MB module parsed per worker.
export function makeMiniTokenizer(tokenizerJson) {
  const vocab = tokenizerJson.model.vocab;
  const strip = new RegExp(tokenizerJson.normalizer.pattern.Regex, "gu");
  return function tokenize(text) {
    const clean = String(text).replace(strip, "");
    if ([...clean].length > 510) throw new RangeError("paradee13: chunk too long");
    const ids = [0];
    for (const ch of clean) {
      if (ids.length >= 512) break;
      ids.push(vocab[ch] ?? 0);
    }
    if (ids.length < 512) ids.push(0);
    return { data: BigInt64Array.from(ids, (n) => BigInt(n)), dims: [1, ids.length] };
  };
}

// --- eSpeak NG helpers (non-English voices: hi/fr/es) ------------------------
// The phonemizer package only ships English voices, so Hindi/French/Spanish
// phonemize through a trimmed eSpeak NG Emscripten build (dictionaries
// en,hi,fr,es,de,la — ~2 MB). Ported from the Audionook app's engine worker.
// Embedded into the TTS worker by source, so everything here must stay
// dependency-free and self-contained.
export function makeEspeakChunk(m, worker, voice) {
  const dec = new TextDecoder();
  const MODIFIERS = new Set(["ː", "ˑ", "̪", "̃", "ʲ", "ʰ", "ʷ", "̩", "̯"]);
  function cstr(ptr) { const h = m.HEAPU8; let e = ptr; while (h[e]) e++; return dec.decode(h.subarray(ptr, e)); }
  return function chunk(text, removeFlags) {
    worker.set_voice(voice);
    const p = worker.text_to_phonemes(text, 1);
    let line = cstr(m.getPointer(p)).replace(/ \| /g, " ");
    line = line.trim().replace(/\n/g, " ").replace(/  /g, " ").replace(/_+/g, "_").replace(/_ /g, " ");
    if (removeFlags) line = line.replace(/\([a-z-]+,\)/g, "");
    const words = [];
    for (let word of line.split(" ")) {
      word = word.trim();
      if (!word) continue;
      words.push(word.split("_").map(ph => {
        const cs = [...ph];
        let out = "";
        for (let i = 0; i < cs.length; i++) {
          out += cs[i];
          const nx = cs[i + 1];
          if (nx !== undefined && cs[i] !== "ˈ" && cs[i] !== "ˌ" && nx !== "ˈ" && nx !== "ˌ" && !MODIFIERS.has(nx)) out += "^";
        }
        return out;
      }).join(""));
    }
    return words.join(" ");
  };
}

export const ESPEAK_MARKS = ';:,.!?¡¿—…"«»“”(){}[]';
export const espeakEsc = s => s.replace(/[-\\/^$*+?.()|[\]{}]/g, "\\$&");
export const ESPEAK_MARKS_RE = new RegExp("(\\s*[" + espeakEsc(ESPEAK_MARKS) + "]+\\s*)+", "g");

export function espeakPhonemizeLine(text, chunk, removeFlags) {
  const matches = [...text.matchAll(ESPEAK_MARKS_RE)];
  if (!matches.length) return chunk(text, removeFlags);
  if (matches.length === 1 && matches[0][0] === text) return text;
  const marks = matches.map(mt => mt[0]);
  const parts = [];
  let line = text;
  for (const mk of marks) { const k = line.indexOf(mk); parts.push(line.slice(0, k)); line = line.slice(k + mk.length); }
  parts.push(line);
  let out = "";
  parts.forEach((part, i) => { if (part.trim()) out += chunk(part, removeFlags); if (i < marks.length) out += marks[i]; });
  return out;
}

// --- background-thread budget ------------------------------------------------
// HARD RULE: background workers never exceed half of
// navigator.hardwareConcurrency. A 4-core phone gets 1 TTS + 1 MP3 worker; a
// 64-core desktop gets 8 TTS + 2 MP3 (capped — host pages need their cores).
export function cpuBudget(cores) {
  return Math.max(1, Math.floor((cores || 4) / 2));
}

export function defaultMp3Workers(cores) {
  return cpuBudget(cores) <= 2 ? 1 : 2;
}

export function defaultWorkerCount(cores, mp3Workers) {
  const mp3 = mp3Workers == null ? defaultMp3Workers(cores) : mp3Workers;
  return Math.max(1, Math.min(8, cpuBudget(cores) - mp3));
}

// --- single-file bundle loader ------------------------------------------------
// Layout: magic[8]="P11BNDL1" | u32LE headerLen | headerJSON | payloads.
// Returns memory-served blob URLs + the parsed tokenizer. The eSpeak files
// are NOT in the bundle (separate lazy downloads — see ensureEspeakBlobs).
const _BUNDLE_MAGIC = "P11BNDL1";

export async function loadBundle(bundleUrl, onProgress) {
  try { onProgress && onProgress({ phase: "bundle", progress: 0 }); } catch (e) {}
  const res = await fetch(bundleUrl);
  if (!res.ok) throw new Error("paradee13: bundle fetch failed: HTTP " + res.status);
  const buf = await res.arrayBuffer();
  const u8 = new Uint8Array(buf);
  if (new TextDecoder().decode(u8.slice(0, 8)) !== _BUNDLE_MAGIC) {
    throw new Error("paradee13: not a paradee13 bundle (bad magic)");
  }
  const headerLen = new DataView(buf).getUint32(8, true);
  const header = JSON.parse(new TextDecoder().decode(u8.slice(12, 12 + headerLen)));
  const section = (name) => {
    const f = (header.files || []).find((x) => x.name === name);
    if (!f) throw new Error("paradee13: bundle missing section " + name);
    return u8.slice(f.offset, f.offset + f.length);
  };
  const ortMjs = section("ort-mjs");
  const probe = new TextDecoder().decode(ortMjs); // 21 KB — decode it all
  if (probe.indexOf("ort-wasm-simd-threaded.wasm") < 0 || probe.indexOf("jsep") >= 0) {
    throw new Error("paradee13: bundle ort glue failed sanity check");
  }
  try { onProgress && onProgress({ phase: "bundle", progress: 1 }); } catch (e) {}
  return {
    header,
    bytes: buf.byteLength,
    ortMjsUrl: URL.createObjectURL(new Blob([ortMjs], { type: "text/javascript" })),
    ortWasmUrl: URL.createObjectURL(new Blob([section("ort-wasm")], { type: "application/wasm" })),
    modelUrl: URL.createObjectURL(new Blob([section("model-int8")], { type: "application/octet-stream" })),
    tokenizerJson: JSON.parse(new TextDecoder().decode(section("tokenizer"))),
  };
}

// --- TTS worker ---------------------------------------------------------------
// Module worker, built from this source string. Imports are pinned absolute
// URLs (no bundler needed); the heavy bytes (ORT wasm, model, tokenizer)
// arrive via init params as blob URLs / objects, so the worker's only network
// traffic is the two properly-cacheable JS imports (no transformers — the
// lib tokenizes with makeMiniTokenizer above).
//
// Voice routing: every process message carries a voice id. English voices go
// through kokoro-js G2P under their Kokoro name (with the per-voice British
// flag); Hindi/French/Spanish bypass kokoro-js via the eSpeak path, exactly
// the front end the model was trained on.
function workerSource(urls) {
  return (
    "import { KokoroTTS } from '" + urls.kokoro + "';\n" +
    "import * as ort from '" + urls.ort + "';\n" +
    "const VOICE_TABLE = " + JSON.stringify(Object.fromEntries(PARADEE13_VOICES.map((v) => [v.id, v]))) + ";\n" +
    "const KOKORO_INDEX = " + JSON.stringify(KOKORO_INDEX) + ";\n" +
    "const toMisaki = (" + toMisaki.toString() + ");\n" +
    "const espeakG2P = (" + espeakG2P.toString() + ");\n" +
    "const makeMiniTokenizer = (" + makeMiniTokenizer.toString() + ");\n" +
    "const makeEspeakChunk = (" + makeEspeakChunk.toString() + ");\n" +
    "const ESPEAK_MARKS = " + JSON.stringify(ESPEAK_MARKS) + ";\n" +
    "const espeakEsc = (" + espeakEsc.toString() + ");\n" +
    "const ESPEAK_MARKS_RE = new RegExp(\"(\\\\s*[\" + espeakEsc(ESPEAK_MARKS) + \"]+\\\\s*)+\", \"g\");\n" +
    "const espeakPhonemizeLine = (" + espeakPhonemizeLine.toString() + ");\n" +
    "let _tts = null;\n" +
    "let _session = null;\n" +
    "let _tok = null;\n" +
    "let _british = false;\n" +
    "let _speed = 1;\n" +
    "let _espeakJsUrl = null, _espeakDataUrl = null, _espeak = null;\n" +
    "async function ensureEspeak() {\n" +
    "  if (_espeak) return _espeak;\n" +
    "  if (!_espeakJsUrl || !_espeakDataUrl) throw new Error('paradee13: espeak urls missing');\n" +
    "  const { default: Module } = await import(_espeakJsUrl);\n" +
    "  const data = new Uint8Array(await (await fetch(_espeakDataUrl)).arrayBuffer());\n" +
    "  const m = await Module({ getPreloadedPackage: () => data.buffer });\n" +
    "  _espeak = { m, worker: new m.eSpeakNGWorker() };\n" +
    "  return _espeak;\n" +
    "}\n" +
    "async function initTTS(p) {\n" +
    "  try {\n" +
    "    if (p.ortMjsUrl || p.ortWasmUrl) {\n" +
    "      const wp = {};\n" +
    "      if (p.ortMjsUrl) wp.mjs = p.ortMjsUrl;\n" +
    "      if (p.ortWasmUrl) wp.wasm = p.ortWasmUrl;\n" +
    "      ort.env.wasm.wasmPaths = wp;\n" +
    "    }\n" +
    "  } catch (e) {}\n" +
    "  try { ort.env.wasm.numThreads = 1; } catch (e) {}\n" +
    "  _tok = makeMiniTokenizer(p.tokenizerJson);\n" +
    "  const t = new KokoroTTS(null, function (phonemes) { return { input_ids: _tok(toMisaki(phonemes, _british)) }; });\n" +
    "  let session = null, lastErr = null;\n" +
    "  const INT8 = [p.modelUrl, p.fallbackInt8];\n" +
    "  for (const url of INT8) {\n" +
    "    if (!url) continue;\n" +
    "    try { session = await ort.InferenceSession.create(url, { executionProviders: ['wasm'] }); break; }\n" +
    "    catch (e) { lastErr = e; }\n" +
    "  }\n" +
    "  if (!session) throw lastErr || new Error('paradee13: model load failed');\n" +
    "  t.generate_from_ids = async function (ids, opts) {\n" +
    "    opts = opts || {};\n" +
    "    let idx = 0;\n" +
    "    if (typeof opts.voiceIndex === 'number') idx = opts.voiceIndex;\n" +
    "    else if (typeof opts.voice === 'string' && KOKORO_INDEX[opts.voice] != null) idx = KOKORO_INDEX[opts.voice];\n" +
    "    const out = await session.run({\n" +
    "      input_ids: new ort.Tensor('int64', ids.data, ids.dims),\n" +
    "      speed: new ort.Tensor('float32', new Float32Array([opts.speed || _speed]), [1]),\n" +
    "      voice: new ort.Tensor('int64', new BigInt64Array([BigInt(idx)]), [1]),\n" +
    "    });\n" +
    "    const wv = out.waveform || out[Object.keys(out)[0]];\n" +
    "    return { audio: wv.data, sampling_rate: 24000 };\n" +
    "  };\n" +
    "  _tts = t;\n" +
    "  _session = session;\n" +
    "  postMessage({ type: 'ready' });\n" +
    "}\n" +
    "async function synth(text, meta) {\n" +
    "  try {\n" +
    "    if (meta.lang === 'en-us' || meta.lang === 'en-gb') { _british = !!meta.british; return (await _tts.generate(text, { voice: meta.kokoro, speed: _speed })).audio; }\n" +
    "    const eq = await ensureEspeak();\n" +
    "    const chunk = makeEspeakChunk(eq.m, eq.worker, meta.lang);\n" +
    "    const t = String(text).replace(/«|»/g, '\"').replace(/\\(/g, '«').replace(/\\)/g, '»');\n" +
    "    const ps = espeakG2P(espeakPhonemizeLine(t, chunk, true).trim()).replace(/«/g, '(').replace(/»/g, ')');\n" +
    "    return (await _tts.generate_from_ids(_tok(ps), { voiceIndex: meta.index, speed: _speed })).audio;\n" +
    "  } catch (e) {\n" +
    "    if (e.name !== 'RangeError' || text.length < 2) throw e;\n" +
    "    let cut = text.lastIndexOf(' ', text.length >> 1); if (cut < 1) cut = text.length >> 1;\n" +
    "    const a = await synth(text.slice(0, cut), meta), b = await synth(text.slice(cut).trim(), meta);\n" +
    "    const o = new Float32Array(a.length + b.length); o.set(a); o.set(b, a.length); return o;\n" +
    "  }\n" +
    "}\n" +
    "self.onmessage = async function (e) {\n" +
    "  const d = e.data || {};\n" +
    "  if (d.type === 'init') {\n" +
    "    try { await initTTS(d.params); }\n" +
    "    catch (err) { postMessage({ type: 'error', index: -1, error: String((err && err.message) || err) }); }\n" +
    "    return;\n" +
    "  }\n" +
    "  if (d.type === 'process') {\n" +
    "    try {\n" +
    "      if (d.espeakJsUrl) _espeakJsUrl = d.espeakJsUrl;\n" +
    "      if (d.espeakDataUrl) _espeakDataUrl = d.espeakDataUrl;\n" +
    "      const meta = VOICE_TABLE[d.voiceId] || VOICE_TABLE['" + PARADEE13_DEFAULT_VOICE + "'];\n" +
    "      _speed = d.speed || 1;\n" +
    "      let out = await synth(d.text, meta);\n" +
    "      if (d.paragraphPause && d.isStartOfParagraph) {\n" +
    "        const n = Math.round(24000 * (0.1 + 0.2 * Math.min(1, d.text.length / 150)));\n" +
    "        const withPause = new Float32Array(n + out.length);\n" +
    "        withPause.set(out, n);\n" +
    "        out = withPause;\n" +
    "      }\n" +
    "      postMessage({ type: 'chunk', index: d.index, audio: out, sampleRate: 24000 }, [out.buffer]);\n" +
    "    } catch (err) {\n" +
    "      postMessage({ type: 'error', index: d.index, error: String((err && err.message) || err) });\n" +
    "    }\n" +
    "  }\n" +
    "};\n"
  );
}

// --- WAV + MP3 ----------------------------------------------------------------
export function floatToWavBlob(audio, sampleRate) {
  const n = audio.length;
  const buf = new ArrayBuffer(44 + n * 2);
  const dv = new DataView(buf);
  const wstr = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  wstr(0, "RIFF");
  dv.setUint32(4, 36 + n * 2, true);
  wstr(8, "WAVE");
  wstr(12, "fmt ");
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, sampleRate, true);
  dv.setUint32(28, sampleRate * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  wstr(36, "data");
  dv.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const s = Math.max(-1, Math.min(1, audio[i]));
    dv.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buf], { type: "audio/wav" });
}

// One classic worker for MP3 (lamejs is UMD — importScripts only, which
// module workers lack). Encodes Float32 directly: no WAV round-trip.
function mp3WorkerSource(lameUrl) {
  return (
    "importScripts('" + lameUrl + "');\n" +
    "self.onmessage = function (e) {\n" +
    "  const d = e.data || {};\n" +
    "  try {\n" +
    "    const enc = new lamejs.Mp3Encoder(1, d.sampleRate, 128);\n" +
    "    const pcm = new Int16Array(d.pcm);\n" +
    "    const out = [];\n" +
    "    const BLOCK = 1152;\n" +
    "    for (let i = 0; i < pcm.length; i += BLOCK) {\n" +
    "      const part = enc.encodeBuffer(pcm.subarray(i, i + BLOCK));\n" +
    "      if (part.length) out.push(part);\n" +
    "    }\n" +
    "    const end = enc.flush();\n" +
    "    if (end.length) out.push(end);\n" +
    "    postMessage({ id: d.id, ok: true, parts: out }, out.map((x) => x.buffer));\n" +
    "  } catch (err) {\n" +
    "    postMessage({ id: d.id, ok: false, error: String((err && err.message) || err) });\n" +
    "  }\n" +
    "};\n"
  );
}

// Tiny per-instance MP3 pool (1 encoder on small devices, 2 on 8+ cores —
// TTS workers finish chunks concurrently, and one encoder would serialize
// them all). Jobs queue behind the pool; each encode is one Blob, encoded
// exactly once (the combined MP3 is a lossless frame-concat of the chunk
// MP3s, never a re-encode).
function createMp3Pool(lameUrl, size) {
  const src = mp3WorkerSource(lameUrl);
  const workerUrl = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
  const workers = [];
  for (let i = 0; i < Math.max(1, size); i++) {
    const worker = new Worker(workerUrl);
    const w = { worker, busy: false, current: null };
    worker.onmessage = (e) => {
      const d = (e && e.data) || {};
      const job = w.current;
      w.current = null;
      w.busy = false;
      if (job && d.id === job.id) {
        if (d.ok) job.resolve(new Blob(d.parts, { type: "audio/mp3" }));
        else job.reject(new Error("paradee13: mp3 encode failed: " + d.error));
      }
      pump();
    };
    worker.onerror = (e) => {
      const job = w.current;
      w.current = null;
      w.busy = false;
      if (job) job.reject(new Error("paradee13: mp3 worker error"));
      pump();
    };
    workers.push(w);
  }
  URL.revokeObjectURL(workerUrl);
  const queue = [];
  let nextId = 1;
  function pump() {
    while (queue.length) {
      const w = workers.find((x) => !x.busy);
      if (!w) return;
      const job = queue.shift();
      if (job.signal && job.signal.aborted) { job.reject(new DOMException("aborted", "AbortError")); continue; }
      w.busy = true;
      w.current = job;
      w.worker.postMessage({ id: job.id, pcm: job.pcm.buffer, sampleRate: job.sampleRate }, [job.pcm.buffer]);
    }
  }
  function close() {
    for (const w of workers) { try { w.worker.terminate(); } catch (e) {} }
    workers.length = 0;
    queue.length = 0;
  }
  return {
    get size() { return workers.length; },
    encode(floatAudio, sampleRate, signal) {
      const int16 = new Int16Array(floatAudio.length);
      for (let i = 0; i < floatAudio.length; i++) {
        const s = Math.max(-1, Math.min(1, floatAudio[i]));
        int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
      return new Promise((resolve, reject) => {
        queue.push({ id: nextId++, pcm: int16, sampleRate, signal: signal || null, resolve, reject });
        pump();
      });
    },
    close,
  };
}

// --- pool + public API ----------------------------------------------------------
export async function createParadee(opts) {
  opts = opts || {};
  const urls = Object.assign({}, PARADEE13_URLS, opts.urls || {});
  const ownBlobs = [];
  for (const k of ["ort", "kokoro", "lame"]) {
    if (urls[k] && urls[k].startsWith(location.origin + "/src/tts/")) {
      const b = await localScriptBlob(urls[k]);
      urls[k] = b;
      ownBlobs.push(b);
    }
  }
  const bundleUrl = opts.bundleUrl || urls.bundle;
  if (!bundleUrl || bundleUrl.indexOf("PLACEHOLDER") >= 0) {
    throw new Error("paradee13: no bundle URL — pass { bundleUrl }");
  }
  const espeakJsUrl = opts.espeakJsUrl || urls.espeakJs;
  const espeakDataUrl = opts.espeakDataUrl || urls.espeakData;
  const defaultVoice = resolveVoice(opts.voice || PARADEE13_DEFAULT_VOICE);
  const cores = (typeof navigator !== "undefined" && navigator.hardwareConcurrency) || 4;
  const mp3Count = Math.max(1, opts.mp3Workers == null ? defaultMp3Workers(cores)
    : Math.min(4, Math.floor(opts.mp3Workers)));
  const maxWorkers = Math.max(1, opts.maxWorkers === "auto" || opts.maxWorkers == null
    ? defaultWorkerCount(cores, mp3Count)
    : Math.min(16, Math.floor(opts.maxWorkers)));
  const onProgress = opts.onProgress || null;
  const prog = (phase, progress) => { try { onProgress && onProgress({ phase, progress }); } catch (e) {} };

  // 1) Bundle: one download, sliced into blob URLs for every worker.
  const bundle = await loadBundle(bundleUrl, (u) => prog("bundle", u.progress));

  // 2) Pre-warm the workers' two static JS imports on this thread, so the
  // pool burst resolves from HTTP cache instead of downloading 2x per worker.
  // (No transformers: the lib tokenizes with makeMiniTokenizer.)
  prog("js", 0);
  await Promise.all([urls.ort, urls.kokoro].map((u) =>
    import(/* @vite-ignore */ u).catch((e) => console.warn("paradee13: js pre-warm failed (workers fetch directly):", e))
  ));
  prog("js", 1);

  // eSpeak blobs for the non-English voices (hi/fr/es). Single-flighted and
  // lazy: minted on the first non-English chunk, so English-only sessions
  // never download the ~2 MB. Same memory-served pattern as the ORT runtime.
  let espeakBlobs = null;
  function ensureEspeakBlobs() {
    if (!espeakBlobs) {
      espeakBlobs = (async () => {
        if (!espeakJsUrl || !espeakDataUrl || espeakJsUrl.indexOf("PLACEHOLDER") >= 0) {
          throw new Error("paradee13: no eSpeak URLs — pass { espeakJsUrl, espeakDataUrl } for Hindi/French/Spanish voices");
        }
        prog("espeak", 0);
        const [js, data] = await Promise.all([
          (await fetch(espeakJsUrl)).arrayBuffer(),
          (await fetch(espeakDataUrl)).arrayBuffer(),
        ]);
        const rec = {
          jsUrl: URL.createObjectURL(new Blob([js], { type: "text/javascript" })),
          dataUrl: URL.createObjectURL(new Blob([data], { type: "application/octet-stream" })),
        };
        prog("espeak", 1);
        return rec;
      })();
    }
    return espeakBlobs;
  }
  const needsEspeak = (voiceId) => {
    const v = resolveVoice(voiceId);
    return v.lang !== "en-us" && v.lang !== "en-gb";
  };

  // 3) TTS workers.
  const src = workerSource(urls);
  const workerUrl = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
  const workers = [];
  const params = {
    engine: "paradee13",
    modelUrl: bundle.modelUrl,
    fallbackInt8: (opts.fallbackModelUrl || null),
    tokenizerJson: bundle.tokenizerJson,
    ortMjsUrl: bundle.ortMjsUrl,
    ortWasmUrl: bundle.ortWasmUrl,
  };
  prog("workers", 0);
  const spawn = (i) => new Promise((resolve, reject) => {
    const worker = new Worker(workerUrl, { type: "module" });
    const w = { worker, busy: false, ready: false, dead: false, current: null };
    workers.push(w);
    const to = setTimeout(() => reject(new Error("paradee13: worker " + i + " init timeout")), 180000);
    worker.onmessage = (e) => {
      const d = e.data || {};
      if (!w.ready) {
        if (d.type === "ready") {
          clearTimeout(to);
          w.ready = true;
          w.busy = false;
          worker.onmessage = (ev) => onWorkerMessage(w, ev);
          resolve(w);
        } else if (d.type === "error") {
          clearTimeout(to);
          w.dead = true;
          reject(new Error("paradee13: worker init failed: " + d.error));
        }
        return;
      }
      onWorkerMessage(w, e);
    };
    worker.onerror = (e) => {
      w.dead = true;
      if (!w.ready) { clearTimeout(to); reject(new Error("paradee13: worker error: " + ((e && e.message) || e))); }
      else if (w.current) { w.current.reject(new Error("paradee13: worker error")); w.current = null; w.busy = false; pump(); }
    };
    worker.postMessage({ type: "init", params });
  });
  try {
    await Promise.all(Array.from({ length: maxWorkers }, (_, i) => {
      prog("workers", i / maxWorkers);
      return spawn(i);
    }));
  } catch (err) {
    workers.forEach((w) => w.worker.terminate());
    throw err;
  }
  URL.revokeObjectURL(workerUrl);
  prog("workers", 1);

  // 4) Dispatch queue (per-instance — separate createParadee() calls never
  // share state, unlike the v1.1 lib's module-global encoder).
  const mp3pool = createMp3Pool(urls.lame, mp3Count);
  const pending = [];
  function onWorkerMessage(w, e) {
    const job = w.current;
    const d = (e && e.data) || {};
    w.current = null;
    w.busy = false;
    if (!job) { pump(); return; }
    if (d.type === "chunk") job.resolve({ audio: new Float32Array(d.audio), sampleRate: d.sampleRate || PARADEE13_SAMPLE_RATE });
    else job.reject(new Error("paradee13: synthesis failed: " + (d.error || "unknown")));
    pump();
  }
  function pump() {
    while (pending.length) {
      const w = workers.find((x) => x.ready && !x.busy && !x.dead);
      if (!w) return;
      const job = pending.shift();
      if (job.signal && job.signal.aborted) { job.reject(new DOMException("aborted", "AbortError")); continue; }
      w.busy = true;
      w.current = job;
      const msg = {
        type: "process",
        index: job.index,
        text: job.text,
        voiceId: job.voiceId,
        isStartOfParagraph: !!job.isStartOfParagraph,
        paragraphPause: true,
        speed: job.speed,
      };
      if (job.espeak) { msg.espeakJsUrl = job.espeak.jsUrl; msg.espeakDataUrl = job.espeak.dataUrl; }
      w.worker.postMessage(msg);
    }
  }
  function enqueue(textData, voiceId, signal, index, espeak, speed) {
    return new Promise((resolve, reject) => {
      pending.push({ text: textData.text, isStartOfParagraph: textData.isStartOfParagraph, voiceId, signal: signal || null, index: index || 0, espeak: espeak || null, speed: speed || 1, resolve, reject });
      pump();
    });
  }

  // Shared chunk runner: synthesizes every chunk across the pool (at most one
  // in-flight job per worker), calling onDone(index, {audio, sampleRate}) in
  // *completion* order as each chunk finishes. Chunks are the model's hard
  // limit made explicit: the text side has 512 positions, so anything longer
  // MUST be split (the tokenizer silently truncates past 512). Result order
  // is restored by the caller via the index.
  async function runChunked(chunks, voiceId, signal, espeak, onDone, speed) {
    let next = 0;
    const runOne = async () => {
      while (next < chunks.length) {
        if (signal && signal.aborted) throw new DOMException("aborted", "AbortError");
        const i = next++;
        const r = await enqueue(chunks[i], voiceId, signal, i, espeak, speed);
        if (onDone) await onDone(i, r);
      }
    };
    const runners = Array.from({ length: Math.min(workers.length, chunks.length) }, runOne);
    await Promise.all(runners);
  }
  function concatAudio(parts) {
    let total = 0;
    for (const p of parts) total += p.length;
    const out = new Float32Array(total);
    let off = 0;
    for (const p of parts) { out.set(p, off); off += p.length; }
    return out;
  }
  // 0.25 s of silence, for empty input (the model has nothing to say, but
  // callers still get a playable blob instead of an error).
  async function silenceMp3(signal) {
    const n = Math.round(PARADEE13_SAMPLE_RATE * 0.25);
    return mp3pool.encode(new Float32Array(n), PARADEE13_SAMPLE_RATE, signal);
  }

  let currentVoice = defaultVoice;
  const api = {
    workers: workers.length,
    mp3Workers: mp3pool.size,
    bundleBytes: bundle.bytes,
    sampleRate: PARADEE13_SAMPLE_RATE,
    version: PARADEE13_VERSION,
    voices: PARADEE13_VOICES,
    // Voice handling: say(text, { voice }) overrides per call; setVoice()
    // changes the default. Anything unrecognized falls back to Heart.
    getVoice() { return currentVoice; },
    setVoice(v) { currentVoice = resolveVoice(v); return currentVoice; },
    // Single utterance -> raw Float32Array @24kHz. Any length: long text is
    // sentence-chunked across the pool and concatenated in chunk order.
    async sayRaw(text, opt) {
      const o = opt || {};
      const voice = resolveVoice(o.voice || currentVoice);
      const chunks = splitTextIntoChunks(String(text == null ? "" : text));
      if (!chunks.length) return { audio: new Float32Array(0), sampleRate: PARADEE13_SAMPLE_RATE };
      const espeak = needsEspeak(voice.id) ? await ensureEspeakBlobs() : null;
      if (chunks.length <= 1) {
        return enqueue(chunks[0], voice.id, o.signal, 0, espeak, o.speed);
      }
      const parts = new Array(chunks.length);
      await runChunked(chunks, voice.id, o.signal, espeak, async (i, r) => { parts[i] = r.audio; }, o.speed);
      return { audio: concatAudio(parts), sampleRate: PARADEE13_SAMPLE_RATE };
    },
    // Single utterance -> WAV Blob. Any length (built on sayRaw).
    async sayWav(text, opt) {
      const o = opt || {};
      if (!String(text == null ? "" : text).trim()) return floatToWavBlob(new Float32Array(0), PARADEE13_SAMPLE_RATE);
      const r = await api.sayRaw(String(text), o);
      return floatToWavBlob(r.audio, r.sampleRate);
    },
    // Text -> one combined MP3 Blob (CBR 128k mono). Any length: short text
    // takes the single-inference fast path; long text is chunked across the
    // pool and concatenated in order. Every chunk is encoded exactly once:
    // without onChunk the raw audio is concatenated and encoded once; with
    // onChunk each chunk MP3 doubles as the callback payload AND as a frame
    // of the combined blob (lossless concat, no re-encode). Pass onChunk to
    // stream per-chunk MP3s as they finish (completion order):
    // onChunk(mp3, i, total).
    async say(text, opt) {
      const o = opt || {};
      const str = String(text == null ? "" : text);
      if (!str.trim()) {
        const mp3 = await silenceMp3(o.signal);
        try { if (o.onChunk) await o.onChunk(mp3, 0, 1); } catch (e) {}
        return mp3;
      }
      const voice = resolveVoice(o.voice || currentVoice);
      const chunks = splitTextIntoChunks(str);
      if (!chunks.length) {
        const mp3 = await silenceMp3(o.signal);
        try { if (o.onChunk) await o.onChunk(mp3, 0, 1); } catch (e) {}
        return mp3;
      }
      const espeak = needsEspeak(voice.id) ? await ensureEspeakBlobs() : null;
      if (chunks.length <= 1) {
        const r = await enqueue(chunks[0], voice.id, o.signal, 0, espeak, o.speed);
        const mp3 = await mp3pool.encode(r.audio, r.sampleRate, o.signal);
        try { if (o.onChunk) await o.onChunk(mp3, 0, 1); } catch (e) {}
        return mp3;
      }
      if (o.onChunk) {
        const blobs = new Array(chunks.length);
        let due = 0, chain = Promise.resolve();
        await runChunked(chunks, voice.id, o.signal, espeak, async (i, r) => {
          const mp3 = await mp3pool.encode(r.audio, r.sampleRate, o.signal);
          blobs[i] = mp3;
          while (blobs[due]) {
            const k = due++;
            chain = chain.then(() => o.onChunk(blobs[k], k, chunks.length)).catch(() => {});
          }
        }, o.speed);
        await chain;
        return new Blob(blobs, { type: "audio/mp3" });
      }
      const parts = new Array(chunks.length);
      await runChunked(chunks, voice.id, o.signal, espeak, async (i, r) => { parts[i] = r.audio; }, o.speed);
      return mp3pool.encode(concatAudio(parts), PARADEE13_SAMPLE_RATE, o.signal);
    },
    close() {
      for (const w of workers) { try { w.worker.terminate(); } catch (e) {} if (w.current) w.current.reject(new DOMException("closed", "AbortError")); }
      pending.splice(0).forEach((j) => j.reject(new DOMException("closed", "AbortError")));
      workers.length = 0;
      try { mp3pool.close(); } catch (e) {}
      try { URL.revokeObjectURL(bundle.ortMjsUrl); } catch (e) {}
      try { URL.revokeObjectURL(bundle.ortWasmUrl); } catch (e) {}
      try { URL.revokeObjectURL(bundle.modelUrl); } catch (e) {}
      ownBlobs.forEach(b => { try { URL.revokeObjectURL(b); } catch (e) {} });
      if (espeakBlobs) {
        espeakBlobs.then((b) => {
          try { URL.revokeObjectURL(b.jsUrl); } catch (e) {}
          try { URL.revokeObjectURL(b.dataUrl); } catch (e) {}
        }).catch(() => {});
        espeakBlobs = null;
      }
    },
  };
  return api;
}
