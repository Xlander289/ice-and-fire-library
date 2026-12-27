/* speech.js — Paradee 1.3 local neural TTS (with prosody + drama layer) and browser-speech fallback.
 * The neural engine is lazy: the ~24 MB vendored bundle is only fetched on the first
 * read-aloud, served from src/tts/ by this generator. No text or audio is sent anywhere.
 * Punctuation, markdown emphasis, thoughts, dialogue and character genders all shape
 * the performance; playback emits word/line timing so the UI can highlight as it reads. */
import { cfg, toast, clamp } from "./core.js";
import { parseProsody, getCharacterVoices } from "./prosody.js";

export const SPEECH_ENGINES = {
  paradee: "Paradee (local neural)",
  browser: "Browser voices",
};
export const PARADEE_VOICES = [
  { id: "fable", label: "Fable", meta: "UK · male · narrator" },
  { id: "puck", label: "Puck", meta: "US · male · conversational" },
  { id: "heart", label: "Heart", meta: "US · female · expressive" },
  { id: "isabella", label: "Isabella", meta: "UK · female · measured" },
];

export const getVoiceConfig = () => ({
  engine: cfg.get("ai.voice.engine", "paradee") === "browser" ? "browser" : "paradee",
  voice: PARADEE_VOICES.some(v => v.id === cfg.get("ai.voice.paradeeVoice", "fable")) ? cfg.get("ai.voice.paradeeVoice", "fable") : "fable",
  drama: cfg.get("ai.voice.drama", false) === true,
  read: cfg.get("ai.voice.read", false) === true,
  name: cfg.get("ai.voice.name", ""),
  rate: clamp(Number(cfg.get("ai.voice.rate", 1)) || 1, 0.5, 2),
  pitch: clamp(Number(cfg.get("ai.voice.pitch", 1)) || 1, 0, 2),
});
export const setVoiceConfig = (patch = {}) => {
  for (const [k, v] of Object.entries(patch)) cfg.set("ai.voice." + k, v);
};
export const ttsAvailable = () => true;
export const listVoices = () => { try { return speechSynthesis.getVoices() || []; } catch (e) { return []; } };

let tts = null, ttsPromise = null, audioEl = null, audioUrl = null, keepAlive = 0, rafId = 0;
let token = 0, status = "idle", loadingPct = 0, error = "", onEndCb = null, timeline = [], sampleRate = 24000;
const subs = new Set(), progSubs = new Set();

function notify() { subs.forEach(fn => { try { fn(getSpeechStatus()); } catch (e) { /* noop */ } }); }
export const getSpeechStatus = () => ({ status, progress: loadingPct, error });
export const onSpeechStatus = fn => { subs.add(fn); return () => subs.delete(fn); };
let wordProgress = null;
export const getSpeechProgress = () => wordProgress;
export const onSpeechProgress = fn => { progSubs.add(fn); return () => progSubs.delete(fn); };
let lastProgress = null;
function emitProgress(p) {
  if (lastProgress && p && lastProgress.wordIndex === p.wordIndex && lastProgress.lineIndex === p.lineIndex) return;
  lastProgress = p;
  wordProgress = p;
  progSubs.forEach(fn => { try { fn(p); } catch (e) { /* noop */ } });
}
export const speechReady = () => !!tts;
export const lastSpeechPlan = () => planNow;
let planNow = null;

function setStatus(s, p = 0) { status = s; loadingPct = p; notify(); }
function setError(msg) { error = msg; notify(); }

async function loadEngine() {
  if (tts) return tts;
  if (!ttsPromise) {
    ttsPromise = import("../tts/paradee13.js")
      .then(m => m.createParadee({
        bundleUrl: new URL("src/tts/paradee13.bin", location.href).href,
        urls: {
          ort: new URL("src/tts/ort.wasm.min.mjs", location.href).href,
          kokoro: new URL("src/tts/kokoro.bundle.js", location.href).href,
          lame: new URL("src/tts/lame.min.js", location.href).href,
        },
        maxWorkers: 1, mp3Workers: 1,
        onProgress: d => { if (d.phase === "bundle" && status === "loading") setStatus("loading", Math.round((d.progress || 0) * 100)); },
      }))
      .then(inst => { tts = inst; setStatus("idle"); return inst; })
      .catch(e => { ttsPromise = null; throw e; });
  }
  return ttsPromise;
}

export function stopSpeaking() {
  token++;
  if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
  if (audioEl) { try { audioEl.pause(); audioEl.onended = null; audioEl.src = ""; } catch (e) { /* noop */ } audioEl = null; }
  if (audioUrl) { try { URL.revokeObjectURL(audioUrl); } catch (e) { /* noop */ } audioUrl = null; }
  if (keepAlive) { clearInterval(keepAlive); keepAlive = 0; }
  try { speechSynthesis.cancel(); } catch (e) { /* noop */ }
  onEndCb = null;
  timeline = [];
  error = "";
  emitProgress(null);
  setStatus("idle");
}

const DRAMA_RE = /\b[A-Z]{2,}\s*\([^)]+\):|\[\s*(?:amb|sfx|pause|intensity|moan|gasp|breath|whimper|sigh|wet|slap|softmoan)\b|^\s*\*[^*]+\*\s*$/m;

/* ---------- audio FX (compact versions of paradee-drama.js helpers) ---------- */
const SR = 24000;
function resample(x, r) {
  if (Math.abs(r - 1) < 0.001) return x;
  const y = new Float32Array(Math.floor(x.length / r));
  for (let i = 0; i < y.length; i++) {
    const p = i * r, j = p | 0;
    y[i] = x[j] + ((x[j + 1] || 0) - x[j]) * (p - j);
  }
  return y;
}
function bpNoise(len, freq) {
  const y = new Float32Array(len);
  const w = 2 * Math.PI * freq / SR, al = Math.sin(w) / 2, c = Math.cos(w), a0 = 1 + al;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < len; i++) {
    const v = (al * (Math.random() * 2 - 1) + (-2 * c) * y1 + (1 - al) * y2) / a0;
    x2 = x1; x1 = 0; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}
function whisperize(x) {
  const n = bpNoise(x.length, 1400), y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) y[i] = x[i] * 0.4 + n[i] * Math.abs(x[i]) * 0.65;
  return y;
}
function breathyize(x, amount = 0.28) {
  const n = bpNoise(x.length, 1400), y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) y[i] = x[i] * (1 - amount * 0.35) + n[i] * Math.min(1, Math.abs(x[i]) * 3) * amount;
  return y;
}
function echo(x, decayAmt = 0.4, delayMs = 105) {
  const d = Math.round(delayMs * SR / 1000), y = new Float32Array(x.length + d);
  y.set(x);
  for (let i = 0; i < x.length; i++) y[i + d] += x[i] * decayAmt;
  return y;
}
function level(x, peak = 0.55) {
  let m = 0;
  for (const v of x) m = Math.max(m, Math.abs(v));
  if (m < 1e-6) return x;
  const g = peak / m;
  for (let i = 0; i < x.length; i++) x[i] *= g;
  return x;
}
function applySegmentFx(pcm, seg) {
  pcm = resample(pcm, seg.pitch);
  level(pcm, 0.55);
  if (seg.mood === "whisper") pcm = whisperize(pcm);
  else if (seg.mood === "breathy" || seg.mood === "softmoan") pcm = breathyize(pcm, 0.3);
  if (seg.mood === "thought") { pcm = breathyize(pcm, 0.22); pcm = echo(pcm, 0.4, 105); }
  if (seg.mood === "shout" || seg.mood === "scream") for (let i = 0; i < pcm.length; i++) pcm[i] = Math.tanh(pcm[i] * 2.0);
  const g = seg.gain;
  for (let i = 0; i < pcm.length; i++) pcm[i] = Math.tanh(pcm[i] * g * 1.15) / Math.tanh(1.15);
  return pcm;
}

function timelineForParts(parts, parsed) {
  const tl = [];
  for (const { pcm, at, seg } of parts) {
    const ws = parsed.words.slice(seg.w0, seg.w1);
    if (!ws.length || !pcm.length) continue;
    const from = ws[0].start, to = ws[ws.length - 1].end;
    const span = Math.max(1, to - from);
    let cum = 0;
    for (const w of ws) {
      tl.push({ sample: at + Math.round(cum / span * pcm.length), wordIndex: w.index, lineIndex: w.line });
      cum += w.text.length + 1;
    }
  }
  tl.sort((a, b) => a.sample - b.sample);
  return tl;
}
function approxTimeline(parsed, totalSamples) {
  const tl = [], ws = parsed.words;
  if (!ws.length || !totalSamples) return tl;
  let cum = 0;
  const span = Math.max(1, ws[ws.length - 1].end - ws[0].start);
  for (const w of ws) {
    tl.push({ sample: Math.round(cum / span * totalSamples), wordIndex: w.index, lineIndex: w.line });
    cum += w.text.length + 1;
  }
  return tl;
}
function activeEntry(tl, sample) {
  let lo = 0, hi = tl.length, ans = -1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (tl[mid].sample <= sample) { ans = mid; lo = mid + 1; } else hi = mid;
  }
  return ans >= 0 ? tl[ans] : null;
}
function startProgressLoop(myToken, getSample) {
  const tick = () => {
    if (token !== myToken) return;
    const s = getSample();
    if (s !== null && s !== undefined) {
      const e = activeEntry(timeline, s);
      emitProgress(e ? { wordIndex: e.wordIndex, lineIndex: e.lineIndex } : null);
    }
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);
}

/* ---------- browser speech fallback (still punctuation- and character-aware) ---------- */
function browserVoiceFor(gender, conf) {
  const vs = listVoices(), en = vs.filter(v => /^en/i.test(v.lang || ""));
  const pool = en.length ? en : vs;
  if (pool.length && conf.name) { const exact = pool.find(v => v.name === conf.name); if (exact) return exact; }
  const fem = /samantha|victoria|karen|moira|tessa|fiona|zira|female|aria|jenny|susan|linda|google us english|serena|anastasia|female/i;
  const pick = pool.find(v => gender === "f" ? fem.test(v.name) : !fem.test(v.name));
  return pick || null;
}
function speakBrowserPlan(parsed, conf, finish, myToken) {
  if (typeof speechSynthesis === "undefined" || typeof SpeechSynthesisUtterance === "undefined") {
    toast("Speech isn't available in this browser.", true);
    finish(); return false;
  }
  setStatus("speaking");
  if (keepAlive) clearInterval(keepAlive);
  keepAlive = setInterval(() => { try { speechSynthesis.resume(); } catch (e) { /* noop */ } }, 5000);
  let i = 0;
  const step = () => {
    if (token !== myToken) return;
    const seg = parsed.segments[i++];
    if (!seg) { finish(); return; }
    const u = new SpeechSynthesisUtterance(seg.text.slice(0, 5000));
    const v = browserVoiceFor(seg.gender, conf);
    if (v) { u.voice = v; u.lang = v.lang; }
    u.rate = clamp(conf.rate * seg.speed, 0.5, 2);
    u.pitch = clamp(conf.pitch * seg.pitch, 0, 2);
    u.volume = clamp(seg.gain * 0.9, 0.2, 1);
    const baseChar = parsed.words[seg.w0]?.start || 0;
    u.onstart = () => { if (token === myToken) emitProgress({ wordIndex: seg.w0, lineIndex: seg.line }); };
    u.onboundary = ev => {
      if (token !== myToken) return;
      const pos = baseChar + (ev.charIndex || 0);
      let k = seg.w0;
      while (k < seg.w1 - 1 && parsed.words[k].end < pos) k++;
      emitProgress({ wordIndex: k, lineIndex: parsed.words[k].line });
    };
    u.onend = () => { if (token === myToken) step(); };
    u.onerror = () => { if (token === myToken) step(); };
    try { speechSynthesis.speak(u); } catch (e) { finish(); }
  };
  step();
  return true;
}

/**
 * Speak text using the configured engine. Returns true synchronously when playback
 * has started (or is loading); calls onEnd when playback finishes, errors or is replaced.
 */
export function speakText(text, onEnd, opts = {}) {
  stopSpeaking();
  const myToken = token;
  const conf = { ...getVoiceConfig(), ...opts };
  let finished = false;
  const finish = () => {
    if (finished || token !== myToken) return;
    finished = true;
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    if (keepAlive) { clearInterval(keepAlive); keepAlive = 0; }
    const cb = onEndCb; onEndCb = null;
    if (audioUrl) { try { URL.revokeObjectURL(audioUrl); } catch (e) { /* noop */ } audioUrl = null; }
    audioEl = null;
    emitProgress(null);
    setStatus("idle");
    cb && cb();
  };
  onEndCb = onEnd || null;
  error = "";
  const raw = String(text || "");
  if (!raw.trim()) { finish(); return false; }

  (async () => {
    const parsed = await parseProsody(raw, { voice: conf.voice });
    if (token !== myToken) return;
    planNow = parsed;
    if (!parsed.words.length) { finish(); return false; }
    if (conf.engine === "browser") return speakBrowserPlan(parsed, conf, finish, myToken);
    const speed = clamp(Number(conf.rate) || 1, 0.5, 2);

    setStatus("loading", 0);
    try {
      const engine = await loadEngine();
      if (token !== myToken) return;
      let blob;
      if (conf.drama && DRAMA_RE.test(raw)) {
        const [{ renderDrama, registerChar }, pd] = await Promise.all([
          import("../tts/paradee-drama.js"), import("../tts/paradee13.js"),
        ]);
        for (const c of getCharacterVoices()) registerChar(c.name, { gender: c.gender, voice: c.voice });
        const { audio, sampleRate: sr } = await renderDrama(engine, raw, { autoSfx: true, ambience: 0.16 });
        if (token !== myToken) return;
        sampleRate = sr || SR;
        timeline = approxTimeline(parsed, audio.length);
        blob = pd.floatToWavBlob(audio, sampleRate);
      } else {
        const parts = [];
        let at = 0;
        const { floatToWavBlob } = await import("../tts/paradee13.js");
        for (const seg of parsed.segments) {
          if (token !== myToken) return;
          const r = await engine.sayRaw(seg.text, { voice: seg.voice, speed: clamp(speed * seg.speed / seg.pitch, 0.6, 1.5) });
          let pcm = applySegmentFx(r.audio, seg);
          if (seg.pauseAfter > 0) {
            const silence = new Float32Array(Math.round(seg.pauseAfter * SR));
            const joined = new Float32Array(pcm.length + silence.length);
            joined.set(pcm);
            pcm = joined;
          }
          parts.push({ pcm, at, seg });
          at += pcm.length;
        }
        if (token !== myToken) return;
        sampleRate = SR;
        const out = new Float32Array(Math.max(at, 1));
        for (const p of parts) out.set(p.pcm, p.at);
        timeline = timelineForParts(parts, parsed);
        blob = floatToWavBlob(out, sampleRate);
      }
      if (token !== myToken) return;
      audioUrl = URL.createObjectURL(blob);
      audioEl = new Audio(audioUrl);
      audioEl.onended = finish;
      audioEl.onerror = () => { toast("Couldn't play the voice audio.", true); finish(); };
      setStatus("speaking");
      try { await audioEl.play(); }
      catch (e) {
        if (e && e.name === "NotAllowedError") {
          setError("Voice ready — press play again to start.");
          finish();
          return;
        }
        throw e;
      }
      startProgressLoop(myToken, () => audioEl ? audioEl.currentTime * sampleRate : null);
    } catch (e) {
      if (token !== myToken) return;
      console.warn("Paradee voice unavailable, falling back to browser speech:", e);
      speakBrowserPlan(parsed, conf, finish, myToken);
    }
  })();
  return true;
}
