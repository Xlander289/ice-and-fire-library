// paradee-drama.js — upgraded audio-drama layer for paradee13.js
// Drop-in upgrade over Claude's paradee-studio.js
// Focus: real human dialogue, thoughts, emotions + erotic/porn-fic scenes
// (moans, screams, sexy female voices, breath, wet sounds, intensity)

// Markup (same style as studio + extensions):
//   MAYA (breathy): line
//   "Fuck..." she moaned.                 prose + verb mood guess
//   _private thought_                     thought + soft echo
//   *thunder*  or  [sfx: footsteps]
//   [amb: rain]  [amb: none]
//   [pause: 1.2]
//   [moan] [gasp] [scream] [breath] [whimper] [sigh] [wet] [slap]
//   [intensity: 0.8]                      0..1 arousal/intensity scale
//   [char: maya voice=heart pitch=1.08 bias=breathy]

const SR = 24000;

export const VOICES = {
  heart: "f", isabella: "f",
  puck: "m", fable: "m",
  alpha: "f", omega: "m",
  siwis: "f", alex: "m"
};

// [speed, pitchRatio, gain, pauseAfter]
export const MOODS = {
  neutral:   [1.00, 1.00, 1.00, 0.28],
  whisper:   [0.88, 1.02, 0.52, 0.40],
  soft:      [0.92, 1.01, 0.72, 0.38],
  breathy:   [0.90, 1.04, 0.68, 0.32],
  husky:     [0.94, 0.97, 0.85, 0.30],
  shout:     [1.10, 1.07, 1.38, 0.22],
  angry:     [1.08, 0.95, 1.22, 0.18],
  sad:       [0.84, 0.96, 0.70, 0.55],
  scared:    [1.15, 1.09, 0.82, 0.14],
  happy:     [1.06, 1.05, 1.05, 0.22],
  calm:      [0.93, 0.99, 0.88, 0.42],
  tired:     [0.80, 0.94, 0.72, 0.55],
  thought:   [0.91, 0.99, 0.62, 0.48],
  // erotic / intimate
  moan:      [0.86, 1.06, 0.78, 0.18],
  whimper:   [0.88, 1.10, 0.70, 0.22],
  pleasure:  [0.89, 1.05, 0.82, 0.20],
  pain:      [1.05, 1.08, 0.95, 0.15],
  dominant:  [0.96, 0.94, 1.10, 0.25],
  urgent:    [1.12, 1.04, 1.05, 0.12],
  gasp:      [1.18, 1.12, 0.90, 0.10],
  softmoan:  [0.85, 1.08, 0.65, 0.25],
};

const VERBS = [
  [/whisper|murmur|breathed|hissed|softly/i, "whisper"],
  [/shout|yell|roar|bellow/i, "shout"],
  [/scream|shriek|cry out/i, "shout"],
  [/snap|growl|snarl|spat|snapped/i, "angry"],
  [/sob|wept|mourn|cried softly/i, "sad"],
  [/stammer|stutter|trembl|panic/i, "scared"],
  [/laugh|grin|chuckl|beam|cheer/i, "happy"],
  [/sigh|mutter|yawn/i, "tired"],
  [/said (softly|gently|quietly)/i, "calm"],
  [/moan(?:ed|ing)?|groan(?:ed|ing)?/i, "moan"],
  [/whimper(?:ed|ing)?/i, "whimper"],
  [/gasp(?:ed|ing)?|pant(?:ed|ing)?/i, "gasp"],
  [/breathless(?:ly)?|breathy/i, "breathy"],
  [/husky|throaty/i, "husky"],
  [/command(?:ed|ing)?|order(?:ed)?|growled/i, "dominant"],
  [/urgent|desperate|begged|pleaded/i, "urgent"],
  [/pleasure|ecstatic|orgasm/i, "pleasure"],
  [/pain(?:ed)?|hurt|winced/i, "pain"],
];

const moodFrom = (s, fallback = "neutral") =>
  (VERBS.find(([re]) => re.test(s)) || [, fallback])[1];

// ---------- procedural audio helpers ----------
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
const buf = (sec) => new Float32Array(Math.round(sec * SR));

function filter(x, type, f, q = 1) {
  const w = 2 * Math.PI * f / SR, al = Math.sin(w) / (2 * q), c = Math.cos(w), a0 = 1 + al;
  const [b0, b1, b2] = type === "lp" ? [(1 - c) / 2, 1 - c, (1 - c) / 2]
    : type === "hp" ? [(1 + c) / 2, -1 - c, (1 + c) / 2]
    : [al, 0, -al]; // bp
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = (b0 * x[i] + b1 * x1 + b2 * x2 + 2 * c * y1 - (1 - al) * y2) / a0;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}

const noise = (sec, env) => buf(sec).map((_, i) => rnd() * env(i / SR));
function tone(sec, freq, env, harm = [1]) {
  let ph = 0;
  return buf(sec).map((_, i) => {
    const t = i / SR;
    ph += 2 * Math.PI * freq(t) / SR;
    return harm.reduce((s, a, k) => s + a * Math.sin(ph * (k + 1)), 0) * env(t);
  });
}
const decay = (k) => (t) => Math.min(1, t * 400) * Math.exp(-t * k);
const swell = (d) => (t) => Math.min(1, t * 8) * Math.max(0, 1 - t / d);
function mix(dst, src, at = 0, gain = 1) {
  const end = Math.min(src.length, dst.length - at);
  for (let i = 0; i < end; i++) dst[at + i] += src[i] * gain;
}
function level(x, peak = 0.7) {
  let m = 0;
  for (const v of x) m = Math.max(m, Math.abs(v));
  if (m < 1e-6) return x;
  const g = peak / m;
  return x.map(v => v * g);
}
function seq(total, parts) {
  const o = buf(total);
  for (const [t, a, g = 1] of parts) mix(o, a, Math.round(t * SR), g);
  return o;
}

// ---------- SFX library ----------
const SFX = {
  thunder: () => filter(noise(2.2, decay(1.4)), "lp", 180),
  footsteps: () => seq(1.6, [0, 0.35, 0.7, 1.05].map(t => [t, filter(noise(0.12, decay(18)), "bp", 220, 1.5), 0.7])),
  knock: () => seq(0.6, [[0, tone(0.08, () => 180, decay(40)), 1], [0.12, tone(0.07, () => 160, decay(45)), 0.8]]),
  creak: () => filter(tone(1.1, t => 90 + 60 * Math.sin(t * 5), swell(1.1), [1, 0.8, 0.6]), "bp", 900, 3),
  splash: () => filter(noise(0.7, decay(4)), "bp", 700, 1.2),
  explosion: () => filter(noise(1.4, decay(2.2)), "lp", 300),
  clang: () => tone(1.2, () => 620, decay(4), [1, 0, 0.6, 0, 0.2]),
  bell: () => tone(2.5, () => 440, decay(1.6), [1, 0.6, 0, 0.4]),
  buzz: () => tone(1.6, t => 140 + 6 * Math.sin(t * 40), swell(1.6), [1, 0.7, 0.5]),
  heartbeat: () => seq(2, [0, 0.25, 1, 1.25].map((t, i) => [t, filter(noise(0.08, decay(30)), "lp", 80), i % 2 ? 0.65 : 1])),
  whoosh: () => filter(noise(0.8, swell(0.8)), "bp", 800, 1),
  sigh: () => filter(noise(1.1, swell(1.1)), "bp", 900, 0.9),
  gasp: () => filter(noise(0.32, t => Math.min(1, t * 5) * (t < 0.28 ? 1 : 0)), "bp", 1900, 1.1),
  dog: () => { const b = tone(0.18, t => 520 - 1400 * t, swell(0.18), [1, 0.8, 0.5]); return seq(0.8, [[0, b, 1], [0.35, b, 0.85]]); },
  wolf: () => tone(2.6, t => 300 + 260 * Math.sin(Math.PI * Math.min(1, t / 2.6)), swell(2.6), [1, 0.3]),
  cat: () => tone(0.9, t => 480 + 320 * Math.sin(Math.PI * t / 0.9), swell(0.9), [1, 0.6, 0.3]),
  owl: () => { const h = tone(0.45, () => 340, swell(0.45), [1, 0.15]); return seq(1.4, [[0, h, 1], [0.65, h, 0.75]]); },
  bird: () => seq(1.2, [0, 0.18, 0.36, 0.75].map(t => [t, tone(0.12, u => 2800 + 900 * u, swell(0.12)), 1])),
  // intimate / body
  slap: () => filter(noise(0.09, decay(55)), "bp", 1400, 2),
  wet: () => filter(noise(0.35, t => Math.sin(t * 40) * decay(8)(t)), "bp", 1100, 1.4),
  fabric: () => filter(noise(0.5, swell(0.5)), "bp", 1600, 1.2),
  bed: () => filter(noise(0.7, decay(3)), "lp", 250),
  breath: () => filter(noise(0.55, swell(0.55)), "bp", 700, 0.8),
  moan: () => {
    // synthetic moan shape (rising then falling)
    return level(filter(tone(0.85, t => 280 + 90 * Math.sin(t * 3.2) + 40 * t, t => Math.min(1, t * 6) * Math.exp(-t * 1.6), [1, 0.4, 0.15]), "bp", 900, 1.5), 0.55);
  },
  softmoan: () => level(filter(tone(0.7, t => 320 + 60 * Math.sin(t * 4), t => Math.min(1, t * 5) * Math.exp(-t * 2.1), [1, 0.35]), "bp", 1100, 1.3), 0.42),
  whimper: () => level(filter(tone(0.45, t => 380 + 120 * Math.sin(t * 8), swell(0.45), [1, 0.5]), "bp", 1300, 1.4), 0.48),
  scream: () => level(filter(tone(1.1, t => 620 + 180 * Math.sin(t * 6) + 90 * t, t => Math.min(1, t * 4) * Math.exp(-t * 1.1), [1, 0.5, 0.25]), "bp", 1600, 1.2), 0.7),
};

const ALIAS = {
  bark: "dog", barks: "dog", howl: "wolf", howls: "wolf", meow: "cat", hoot: "owl",
  chirp: "bird", chirps: "bird", cracked: "crack", cracks: "crack", stomped: "footsteps",
  stomps: "footsteps", footstep: "footsteps", knocks: "knock", knocked: "knock",
  buzzing: "buzz", clink: "clang", boom: "explosion", creaked: "creak", creaks: "creak",
  splashed: "splash", thundered: "thunder", sighs: "sigh", gasps: "gasp", swoosh: "whoosh",
  slapped: "slap", slaps: "slap", moans: "moan", moaned: "moan", whimpered: "whimper",
  screamed: "scream", breaths: "breath", breathing: "breath"
};

const sfxName = (s) => {
  s = String(s).toLowerCase().replace(/[!.\s]+$/g, "").trim();
  return SFX[s] ? s : ALIAS[s] || Object.keys(SFX).find(k => new RegExp("\\b" + k).test(s)) || null;
};

const BEDS = {
  rain: (s) => filter(noise(s, () => 1), "hp", 1200),
  wind: (s) => filter(noise(s, t => 0.55 + 0.45 * Math.sin(t * 0.9) * Math.sin(t * 0.37)), "bp", 420, 1.4),
  fire: (s) => {
    const o = filter(noise(s, () => 0.5), "lp", 300);
    for (let i = 0; i < o.length; i++) if (rnd() > 0.997) o[i] += rnd() * 0.6;
    return o;
  },
  night: (s) => tone(s, () => 4300, t => (t % 0.9 < 0.35 && Math.sin(t * 190) > 0 ? 0.4 : 0)),
  forest: (s) => {
    const o = level(BEDS.wind(s), 0.45);
    for (let t = 1; t < s - 2; t += 3.8) mix(o, SFX.bird(), Math.round(t * SR), 0.22);
    return o;
  },
  bedroom: (s) => filter(noise(s, t => 0.15 + 0.08 * Math.sin(t * 0.4)), "lp", 180),
  none: () => buf(0.01),
};

// ---------- voice effects ----------
function resample(x, r) {
  if (Math.abs(r - 1) < 0.001) return x;
  const y = new Float32Array(Math.floor(x.length / r));
  for (let i = 0; i < y.length; i++) {
    const p = i * r, j = p | 0;
    y[i] = x[j] + ((x[j + 1] || 0) - x[j]) * (p - j);
  }
  return y;
}

function whisperize(x) {
  const n = noise(x.length / SR, () => 1);
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const env = Math.abs(x[i]);
    y[i] = x[i] * 0.35 + n[i] * env * 0.55;
  }
  return filter(y, "hp", 900);
}

function breathyize(x, amount = 0.35) {
  const n = noise(x.length / SR, () => 1);
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const env = Math.min(1, Math.abs(x[i]) * 3);
    y[i] = x[i] * (1 - amount * 0.4) + n[i] * env * amount;
  }
  return filter(y, "bp", 1400, 0.9);
}

function echo(x, decayAmt = 0.55, delayMs = 90) {
  const d = Math.round(delayMs * SR / 1000);
  const y = new Float32Array(x.length + d);
  y.set(x);
  for (let i = 0; i < x.length; i++) y[i + d] += x[i] * decayAmt;
  return y;
}

function softHigh(x) {
  // gentle high-shelf cut for more intimate female timbre
  return filter(x, "lp", 5200, 0.7);
}

// ---------- character registry ----------
const chars = Object.create(null);
export function registerChar(name, opts = {}) {
  const id = String(name).toLowerCase().trim();
  chars[id] = {
    voice: opts.voice || (opts.gender === "m" ? "puck" : "heart"),
    pitch: opts.pitch || 1,
    bias: opts.bias || "neutral",
    gender: opts.gender || (VOICES[opts.voice] === "m" ? "m" : "f"),
  };
  return chars[id];
}

function role(who) {
  const id = String(who || "narrator").toLowerCase().trim();
  if (chars[id]) return chars[id];
  // defaults
  if (id === "narrator" || id === "narration") {
    return { voice: "fable", pitch: 0.98, bias: "calm", gender: "m" };
  }
  // crude gender guess from common names / pronouns
  const femaleHint = /she|her|maya|lena|aria|sara|anna|emma|lily|rose|ivy|nina|kira|sasha|elena|isabella|heart/i.test(id);
  return {
    voice: femaleHint ? "heart" : "puck",
    pitch: femaleHint ? 1.06 : 0.97,
    bias: "neutral",
    gender: femaleHint ? "f" : "m",
  };
}

// ---------- script parsing (stronger on erotic prose) ----------
export function parseScript(script) {
  const out = [];
  let last = null;
  let intensity = 0.45;

  const narr = (text) => {
    const t = text.trim();
    if (t && /\w/.test(t)) out.push({ type: "say", who: "narrator", mood: "neutral", text: t, intensity });
  };

  const lines = String(script).split(/\n+/).map(l => l.trim()).filter(Boolean);

  for (const line of lines) {
    // full-line directives first
    let m;
    if ((m = line.match(/^\[\s*intensity\s*:\s*([\d.]+)\s*\]$/i))) {
      intensity = Math.max(0, Math.min(1, parseFloat(m[1]) || 0.45));
      out.push({ type: "intensity", value: intensity });
      continue;
    }
    if ((m = line.match(/^\[\s*char\s*:\s*([^\]]+)\]$/i))) {
      const parts = m[1].trim().split(/\s+/);
      const name = parts.shift();
      const opts = {};
      for (const p of parts) {
        const [k, v] = p.split("=");
        if (k && v) opts[k] = isNaN(+v) ? v : +v;
      }
      registerChar(name, opts);
      continue;
    }

    // tokenise brackets, *sfx*, _thoughts_
    const tokens = line.split(/(\[[^\]]*\]|\*[^*]+\*|_[^_]+_)/).filter(t => t && t.trim());

    for (const tok of tokens) {
      if ((m = tok.match(/^\[\s*(amb|sfx|pause)\s*:\s*([^\]]+)\]$/i))) {
        out.push({ type: m[1].toLowerCase(), value: m[2].trim().toLowerCase() });
        continue;
      }
      if ((m = tok.match(/^\[\s*(moan|gasp|scream|breath|whimper|sigh|wet|slap|softmoan)\s*\]$/i))) {
        out.push({ type: "sfx", value: m[1].toLowerCase() });
        continue;
      }
      if ((m = tok.match(/^\*(.+)\*$/))) {
        const n = sfxName(m[1]);
        if (n) out.push({ type: "sfx", value: n });
        else narr(m[1]);
        continue;
      }
      if ((m = tok.match(/^_(.+)_$/))) {
        out.push({ type: "say", who: last || "narrator", mood: "thought", text: m[1], intensity });
        continue;
      }
      // explicit speaker
      if ((m = tok.match(/^\s*([A-Z][A-Za-z .'-]{0,24})(?:\s*\((\w+)\))?\s*:\s*(.+)$/))) {
        last = m[1].trim().toLowerCase();
        const mood = (m[2] || "neutral").toLowerCase();
        out.push({ type: "say", who: last, mood, text: m[3].trim(), intensity });
        continue;
      }

      // prose dialogue + action
      const cleaned = tok.replace(/[“”]/g, '"');
      const parts = cleaned.split('"');
      parts.forEach((p, i) => {
        if (i % 2 === 0) {
          // narration / action
          if (!p.trim()) return;
          // auto-detect pure vocal events inside narration
          const vocalRe = /\b(moan(?:ed|ing|s)?|gasp(?:ed|ing|s)?|whimper(?:ed|ing|s)?|scream(?:ed|ing|s)?|sigh(?:ed|s)?|pant(?:ed|ing)?)\b/gi;
          let lastIdx = 0;
          let vm;
          while ((vm = vocalRe.exec(p))) {
            const before = p.slice(lastIdx, vm.index).trim();
            if (before) narr(before);
            const v = vm[1].toLowerCase().replace(/(ed|ing|s)$/, "");
            const mapped = sfxName(v) || (v.startsWith("moan") ? "moan" : v.startsWith("gasp") ? "gasp" : v.startsWith("whimper") ? "whimper" : v.startsWith("scream") ? "scream" : "sigh");
            out.push({ type: "sfx", value: mapped });
            lastIdx = vocalRe.lastIndex;
          }
          const rest = p.slice(lastIdx).trim();
          if (rest) narr(rest);
          return;
        }

        // quoted speech
        const tag = (parts[i + 1] || "").split(/[.!?]/)[0];
        const before = parts[i - 1] || "";
        const near = tag + " | " + before.split(/[.!?]/).pop();
        const nameMatch = near.match(/\b([A-Z][a-z]+)\s+(?:\w+ly\s+)?(?:said|asked|whisper(?:ed)?|shout(?:ed)?|yell(?:ed)?|repli(?:ed)?|mutter(?:ed)?|sigh(?:ed)?|laugh(?:ed)?|snap(?:ped)?|growl(?:ed)?|sobb(?:ed)?|stammer(?:ed)?|scream(?:ed)?|moan(?:ed)?|groan(?:ed)?|whimper(?:ed)?|breath(?:ed)?|pant(?:ed)?)/)
          || near.match(/(?:said|asked|whispered|shouted|yelled|replied|muttered|snapped|cried|moaned|gasped|whimpered)\s+([A-Z][a-z]+)/);
        const pro = near.match(/\b(he|she)\b/i);
        let who = nameMatch && !/^(He|She|They|The)$/.test(nameMatch[1])
          ? nameMatch[1].toLowerCase()
          : pro ? pro[1].toLowerCase() : last || "speaker";
        last = who;

        let mood = "neutral";
        if (/!\s*$/.test(p)) mood = "shout";
        else if (/(\.\.\.|…)/.test(p)) mood = "soft";
        mood = moodFrom(tag + " " + near, mood);

        // intensity boost on strong erotic language
        let localInt = intensity;
        if (/\b(fuck|cock|cunt|cum|orgasm|deeper|harder|please|god|yes+)\b/i.test(p)) {
          localInt = Math.min(1, intensity + 0.25);
        }

        out.push({ type: "say", who, mood, text: p.trim(), intensity: localInt });
      });
    }
  }
  return out;
}

// ---------- main render ----------
export async function renderDrama(tts, script, opts = {}) {
  const {
    onProgress = null,
    autoSfx = true,
    ambience = 0.22,
    sounds = {},          // optional real recordings: { moan: Float32Array, ... }
    defaultIntensity = 0.45,
  } = opts;

  const events = typeof script === "string" ? parseScript(script) : script;
  let at = 0;
  const clips = [];       // [startSample, audio, gain]
  const beds = [];        // [startSample, name]
  let intensity = defaultIntensity;

  const put = (audio, gain = 1, maxLen = null) => {
    const a = maxLen ? audio.subarray(0, maxLen) : audio;
    clips.push([at, a, gain]);
    at += a.length;
  };

  const effect = (name) => {
    if (sounds[name]) return sounds[name];
    const fn = SFX[name];
    return fn ? fn() : null;
  };

  for (let k = 0; k < events.length; k++) {
    const ev = events[k];

    if (ev.type === "intensity") {
      intensity = ev.value;
      continue;
    }
    if (ev.type === "pause") {
      at += Math.round((parseFloat(ev.value) || 0.5) * SR);
      continue;
    }
    if (ev.type === "amb") {
      beds.push([at, ev.value]);
      continue;
    }
    if (ev.type === "sfx") {
      const a = effect(sfxName(ev.value) || ev.value);
      if (a) {
        // intensity scales intimate SFX a bit
        const g = /moan|whimper|gasp|scream|wet|breath|slap/.test(ev.value) ? 0.55 + intensity * 0.35 : 0.75;
        put(a, g, Math.min(a.length, SR * 2.2));
      }
      continue;
    }

    // speech
    const r = role(ev.who);
    const baseMood = MOODS[ev.mood] || MOODS[r.bias] || MOODS.neutral;
    let [speed, pitch, gain, pause] = baseMood;

    // intensity modulation
    const inten = ev.intensity != null ? ev.intensity : intensity;
    if (inten > 0.55) {
      speed *= 1 + (inten - 0.55) * 0.18;
      pitch *= 1 + (inten - 0.55) * 0.06;
      gain *= 1 + (inten - 0.55) * 0.15;
      pause *= 1 - (inten - 0.55) * 0.35;
    } else if (inten < 0.35) {
      speed *= 0.94;
      pause *= 1.15;
    }

    const ratio = r.pitch * pitch;
    let { audio } = await tts.sayRaw(ev.text, {
      voice: r.voice,
      speed: Math.max(0.55, Math.min(1.45, speed / ratio)),
    });
    audio = resample(audio, ratio);

    // post FX by mood + gender
    if (ev.mood === "whisper") audio = whisperize(audio);
    if (ev.mood === "breathy" || ev.mood === "softmoan" || (r.gender === "f" && inten > 0.5)) {
      audio = breathyize(audio, r.gender === "f" ? 0.38 : 0.22);
    }
    if (r.gender === "f" && (ev.mood === "moan" || ev.mood === "pleasure" || ev.mood === "whimper")) {
      audio = softHigh(audio);
    }
    if (ev.mood === "shout" || ev.mood === "scream") {
      audio = level(audio.map(v => Math.tanh(v * 2.1)), 0.68);
    }
    if (ev.mood === "thought") {
      audio = echo(audio, 0.55, 110);
      audio = level(audio, 0.55);
    } else {
      audio = level(audio, 0.62);
    }

    // auto SFX from narrator text
    if (autoSfx && ev.who === "narrator") {
      for (const m of ev.text.matchAll(/\b(crack(?:ed|s)?|stomp(?:ed|s)?|knock(?:ed|s)?|creak(?:ed|s)?|splash(?:ed)?|thunder(?:ed)?|howl(?:s|ed)?|bark(?:s|ed)?|buzzing|boom|slap(?:ped)?|moan(?:ed)?|gasp(?:ed)?)\b/gi)) {
        const n = sfxName(m[1].replace(/ed$/, "")) || sfxName(m[1]);
        const a = n && effect(n);
        if (a) clips.push([at + Math.round(audio.length * m.index / Math.max(1, ev.text.length)), a, 0.32]);
      }
    }

    put(audio, gain * 0.92);
    at += Math.round(Math.max(0.08, pause) * SR);

    // micro breath after intense female lines
    if (r.gender === "f" && inten > 0.6 && (ev.mood === "moan" || ev.mood === "pleasure" || ev.mood === "gasp")) {
      const br = effect("breath");
      if (br) {
        put(br, 0.28, Math.round(0.28 * SR));
        at += Math.round(0.12 * SR);
      }
    }

    if (onProgress) onProgress((k + 1) / events.length);
  }

  // assemble
  const total = Math.max(at, ...clips.map(([s, a]) => s + a.length), SR);
  const out = new Float32Array(total);
  clips.forEach(([s, a, g]) => mix(out, a, s, g));

  beds.forEach(([start, name], i) => {
    if (!BEDS[name] && !sounds[name]) return;
    const len = (beds[i + 1] ? beds[i + 1][0] : total) - start;
    if (len <= 0) return;
    let bed;
    if (sounds[name]) {
      bed = new Float32Array(len);
      for (let p = 0; p < len; p += sounds[name].length) mix(bed, sounds[name], p);
    } else {
      bed = BEDS[name](len / SR);
    }
    bed = level(bed, ambience);
    const fade = Math.min(SR, len >> 1);
    for (let j = 0; j < fade; j++) {
      bed[j] *= j / fade;
      bed[len - 1 - j] *= j / fade;
    }
    mix(out, bed, start);
  });

  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  if (peak > 0.97) {
    const g = 0.97 / peak;
    for (let i = 0; i < out.length; i++) out[i] *= g;
  }

  return { audio: out, sampleRate: SR, events };
}

// convenience: render + return MP3 if the tts instance supports it
export async function renderDramaMp3(tts, script, opts = {}) {
  const { audio, sampleRate, events } = await renderDrama(tts, script, opts);
  if (tts.say && tts._mp3pool) {
    // internal path if available
  }
  // fallback: user can encode externally; we still return raw for now
  return { audio, sampleRate, events };
}

// quick helper for single character lines
export function line(who, text, mood = "neutral") {
  return `${who.toUpperCase()} (${mood}): ${text}`;
}
