/* audio.js — the library's soundtrack: music, ambience loops and interface sounds.
   Every file ships with the generator under src/audio/ and is played locally with HTMLAudioElement,
   so nothing is streamed and the sounds keep working offline once the page has loaded.

   Channels: music (one looping track that runs until its own button is pressed — it is kept alive,
   resumes where it left off, and restarts if anything pauses it), ambience (wind / hearth / rain loop),
   effects (pooled one-shots, toggled by the speaker button, which clicks back when switched on) and a
   temporary preview channel used by the settings sheet (it ducks the music and the ambience). */

import { cfg, clamp } from "./core.js";

/* ---------- catalogue ---------- */
export const MUSIC = [
  { id: "main-theme", title: "Game of Thrones — Main Theme", sub: "Main theme · 1:39", src: "src/audio/music/game-of-thrones-main-theme.mp3" },
  { id: "iron-throne", title: "The Iron Throne", sub: "Strings & choir · 1:56", src: "src/audio/music/the-iron-throne.mp3" },
  { id: "north", title: "The North Remembers", sub: "Harp & strings · 1:20", src: "src/audio/music/the-north-remembers.mp3" },
  { id: "fire-blood", title: "Fire and Blood", sub: "Drums & brass · 1:50", src: "src/audio/music/fire-and-blood.mp3" },
  { id: "crossroads", title: "At the Crossroads Inn", sub: "Lute & fiddle · 1:15", src: "src/audio/music/crossroads-inn.mp3" },
];
export const AMBIENCE = [
  { id: "none", label: "None", icon: "", src: "" },
  { id: "wind", label: "Wind", icon: "wind", src: "src/audio/sfx/wind.mp3" },
  { id: "fire", label: "Hearth", icon: "flame", src: "src/audio/sfx/fire.mp3" },
  { id: "rain", label: "Rain", icon: "cloudRain", src: "src/audio/sfx/rain.mp3" },
];
export const SFX_LIBRARY = {
  click: { label: "Click", src: "src/audio/sfx/click.mp3" },
  toggle: { label: "Toggle", src: "src/audio/sfx/toggle.mp3" },
  open: { label: "Panel open", src: "src/audio/sfx/open.mp3" },
  close: { label: "Panel close", src: "src/audio/sfx/close.mp3" },
  page: { label: "Page turn", src: "src/audio/sfx/page.mp3" },
  sword: { label: "Sword", src: "src/audio/sfx/sword.mp3" },
  horn: { label: "War horn", src: "src/audio/sfx/horn.mp3" },
  bell: { label: "Bell", src: "src/audio/sfx/bell.mp3" },
  dragon: { label: "Dragon", src: "src/audio/sfx/dragon.mp3" },
  howl: { label: "Direwolf", src: "src/audio/sfx/howl.mp3" },
};
export const SFX_KEYS = Object.keys(SFX_LIBRARY);
const trackTitle = id => { const m = MUSIC.find(x => x.id === id); return m ? m.title : ""; };

/* ---------- settings (localStorage, via core's cfg) ---------- */
export const AUDIO_KEYS = [
  "audio.music.on", "audio.music.track", "audio.music.vol",
  "audio.amb.on", "audio.amb.track", "audio.amb.vol",
  "audio.sfx.on", "audio.sfx.vol",
];
const DEF = { musicOn: true, track: "main-theme", musicVol: 0.5, ambOn: false, amb: "none", ambVol: 0.4, sfxOn: true, sfxVol: 0.55 };

export function getAudioConfig() {
  const track = cfg.get("audio.music.track", DEF.track);
  const amb = cfg.get("audio.amb.track", DEF.amb);
  const vol = (k, d) => clamp(Number(cfg.get(k, d)) || 0, 0, 1);
  return {
    musicOn: cfg.get("audio.music.on", DEF.musicOn) !== false,
    track: MUSIC.some(m => m.id === track) ? track : DEF.track,
    musicVol: vol("audio.music.vol", DEF.musicVol),
    ambOn: cfg.get("audio.amb.on", DEF.ambOn) === true,
    amb: AMBIENCE.some(a => a.id === amb) ? amb : DEF.amb,
    ambVol: vol("audio.amb.vol", DEF.ambVol),
    sfxOn: cfg.get("audio.sfx.on", DEF.sfxOn) !== false,
    sfxVol: vol("audio.sfx.vol", DEF.sfxVol),
  };
}
const CFG_KEY = {
  musicOn: "audio.music.on", track: "audio.music.track", musicVol: "audio.music.vol",
  ambOn: "audio.amb.on", amb: "audio.amb.track", ambVol: "audio.amb.vol",
  sfxOn: "audio.sfx.on", sfxVol: "audio.sfx.vol",
};
export function setAudioConfig(patch) {
  for (const k of Object.keys(patch || {})) {
    if (!(k in CFG_KEY)) continue;
    let v = patch[k];
    if (k === "musicVol" || k === "ambVol" || k === "sfxVol") v = clamp(Math.round((Number(v) || 0) * 100) / 100, 0, 1);
    if (k === "musicOn" || k === "ambOn" || k === "sfxOn") v = !!v;
    if (v === DEF[k]) cfg.set(CFG_KEY[k], undefined); else cfg.set(CFG_KEY[k], v);
  }
  applyAudio();
  emit();
}
const emit = () => { try { window.dispatchEvent(new CustomEvent("audiochange")); } catch (e) { /* noop */ } };

/* ---------- playback engine ---------- */
let unlocked = false;
let lastError = null;
const music = { el: null, id: null };        // main music channel (kept between pauses)
const amb = { el: null, id: null };          // ambience channel
const aud = { el: null, id: null };          // one-track preview from the settings sheet
const sfxPools = new Map();                  // name -> { els: [Audio], i }
const timers = new WeakMap();                // element -> fade interval

const makeAudio = (src, loop) => {
  const a = new Audio();
  a.preload = "auto";
  a.loop = !!loop;
  a.src = src;
  a.volume = 0;
  try { a.addEventListener("error", () => { const code = a.error && a.error.code; if (code) lastError = { src, code }; }); } catch (e) { /* noop */ }
  // a looping track must never fall silent at its end: restart it if a browser drops the loop
  if (loop) { try { a.addEventListener("ended", () => { try { a.currentTime = 0; } catch (e) { /* noop */ } safePlay(a); }); } catch (e) { /* noop */ } }
  return a;
};
function fadeTo(a, target, ms, done) {
  if (!a) return;
  const prev = timers.get(a);
  if (prev) { clearInterval(prev); timers.delete(a); }
  target = clamp(target, 0, 1);
  const from = a.volume;
  if (!(ms > 0) || Math.abs(target - from) < 0.004) {
    try { a.volume = target; } catch (e) { /* noop */ }
    if (done) done();
    return;
  }
  const t0 = performance.now();
  const id = setInterval(() => {
    const k = Math.min(1, (performance.now() - t0) / ms);
    try { a.volume = clamp(from + (target - from) * k, 0, 1); } catch (e) { clearInterval(id); timers.delete(a); return; }
    if (k >= 1) { clearInterval(id); timers.delete(a); if (done) done(); }
  }, 40);
  timers.set(a, id);
}
/* play() can still be refused (autoplay policy, iOS low-power mode): report it, stay locked so the
   next gesture retries, and never let a rejected promise surface as an unhandled error */
const safePlay = (a) => {
  try {
    const p = a.play();
    if (p && p.catch) p.catch(err => {
      const n = err && err.name;
      if (n === "NotAllowedError" || n === "SecurityError") { unlocked = false; lastError = { src: a.src, blocked: true }; }
      else if (n !== "AbortError") lastError = { src: a.src, msg: String((err && err.message) || n || err) };
    });
  } catch (e) { lastError = { src: a.src, msg: String((e && e.message) || e) }; }
};
const release = (a, ms) => fadeTo(a, 0, ms, () => { try { a.pause(); a.removeAttribute("src"); a.load(); } catch (e) { /* noop */ } });

/* main music: one element per track, paused (not destroyed) when switched off so it resumes in place */
function syncMusic(c) {
  if (music.el && music.id !== c.track) { release(music.el, 420); music.el = null; music.id = null; }
  const want = unlocked && c.musicOn && !aud.id;      // the music button is the only thing that switches the music off
  if (!want) {
    if (music.el) {
      const a = music.el;
      fadeTo(a, 0, 360, () => { if (music.el === a) { try { a.pause(); } catch (e) { /* noop */ } } });
    }
    return;
  }
  if (!music.el) {
    const entry = MUSIC.find(m => m.id === c.track) || MUSIC[0];
    music.id = entry.id;
    music.el = makeAudio(entry.src, true);
  }
  safePlay(music.el);
  fadeTo(music.el, c.musicVol, 800);
}
function syncAmbience(c) {
  if (amb.el && amb.id !== c.amb) { release(amb.el, 480); amb.el = null; amb.id = null; }
  const want = unlocked && c.ambOn && c.amb !== "none" && !aud.id;
  if (!want) {
    if (amb.el) {
      const a = amb.el;
      fadeTo(a, 0, 400, () => { if (amb.el === a) { try { a.pause(); } catch (e) { /* noop */ } } });
    }
    return;
  }
  if (!amb.el) {
    const entry = AMBIENCE.find(x => x.id === c.amb);
    if (!entry || !entry.src) return;
    amb.id = entry.id;
    amb.el = makeAudio(entry.src, true);
  }
  safePlay(amb.el);
  fadeTo(amb.el, c.ambVol, 900);
}

/* bring the engine in line with the saved settings (and with the current preview state) */
export function applyAudio() {
  const c = getAudioConfig();
  if (aud.el) fadeTo(aud.el, Math.max(0.04, c.musicVol), 260);
  syncMusic(c);
  syncAmbience(c);
}

/* ---------- sound effects ---------- */
export function sfx(name) {
  if (!unlocked) return;
  const c = getAudioConfig();
  if (!c.sfxOn) return;
  const entry = SFX_LIBRARY[name];
  if (!entry) return;
  let pool = sfxPools.get(name);
  if (!pool) {
    pool = { els: [makeAudio(entry.src, false), makeAudio(entry.src, false), makeAudio(entry.src, false)], i: 0 };
    sfxPools.set(name, pool);
  }
  const a = pool.els[pool.i++ % pool.els.length];
  try { a.currentTime = 0; } catch (e) { /* not loaded yet */ }
  const soft = name === "click" || name === "toggle";
  try { a.volume = clamp(c.sfxVol * (soft ? 0.7 : 1), 0, 1); } catch (e) { /* noop */ }
  safePlay(a);
  try { window.dispatchEvent(new CustomEvent("sfxplay", { detail: { name } })); } catch (e) { /* noop */ }
}

/* ---------- controls ---------- */
export function unlockAudio() {
  if (unlocked) return;
  unlocked = true;
  lastError = null;
  applyAudio();
  emit();
}
export function isUnlocked() { return unlocked; }
/* a track counts as playing as soon as it is running (the fade-in ramp does not count against it) */
export function isPlaying() { return !!(music.el && !music.el.paused && !music.el.ended); }
export function getAudioError() { return lastError; }
/* what the top bar shows: which track is selected, and whether it is actually sounding */
export function nowPlaying() {
  const c = getAudioConfig();
  return { id: c.track, title: trackTitle(c.track), playing: isPlaying(), auditioning: aud.id, musicOn: c.musicOn, unlocked };
}
export function toggleMusic() {
  const c = getAudioConfig();
  const on = !c.musicOn;
  if (!unlocked) unlocked = true;                       // a click is a gesture, so this may start playback
  setAudioConfig({ musicOn: on });
  return on;
}
/* speaker button: interface sounds on/off — turns back on with an audible click so the choice is obvious */
export function toggleSfx(force) {
  const c = getAudioConfig();
  const on = force === undefined ? !c.sfxOn : !!force;
  if (!unlocked) { unlocked = true; lastError = null; }
  setAudioConfig({ sfxOn: on });
  if (on) sfx("toggle");
  return on;
}

/* settings-sheet preview: ducks the music and the ambience, respects the master mute and the volume slider */
export const isAuditioning = (id) => aud.id === id;
function dropAudition(ms) {
  const a = aud.el;
  aud.el = null; aud.id = null;
  if (!a) return;
  fadeTo(a, 0, ms, () => { if (aud.el !== a) { try { a.pause(); a.removeAttribute("src"); a.load(); } catch (e) { /* noop */ } } });
}
export function stopAudition(silent) {
  if (!aud.el && !aud.id) { if (!silent) emit(); return; }
  dropAudition(silent ? 80 : 240);
  if (!silent) { applyAudio(); emit(); }
}
export function audition(id) {
  if (aud.id === id) { stopAudition(); return false; }   // clicking the same preview again stops it
  const entry = MUSIC.find(m => m.id === id);
  if (!entry) return false;
  if (!unlocked) { unlocked = true; lastError = null; }
  dropAudition(160);
  const c = getAudioConfig();
  const a = makeAudio(entry.src, true);
  aud.el = a; aud.id = id;
  syncMusic(c); syncAmbience(c);                         // fade the other channels down
  safePlay(a);
  fadeTo(a, Math.max(0.04, c.musicVol), 500);
  emit();
  return true;
}

/* ---------- wiring ---------- */
let wired = false;
export function initAudio() {
  if (wired) return;
  wired = true;
  // browsers only allow sound after a gesture: the first pointer or key press unlocks the engine
  const gesture = () => { if (!unlocked) unlockAudio(); };
  ["pointerdown", "keydown", "touchstart"].forEach(ev => document.addEventListener(ev, gesture, { capture: true, passive: true }));
  // interface clicks and toggles (elements can opt out with data-silent / data-nosfx)
  document.addEventListener("click", e => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t || t.closest("[data-nosfx]")) return;
    if (t.matches("input[type=checkbox]")) { sfx("toggle"); return; }
    if (t.closest(".tgl, .checkline")) return;   // the label forwards the click to its checkbox
    const btn = t.closest("button, a[href], summary, [role=tab]");
    if (btn && !btn.disabled && btn.getAttribute("aria-disabled") !== "true" && !btn.hasAttribute("data-silent")) sfx("click");
  }, true);
  // panels, modals and the palette: whoosh in, softer whoosh out
  const layers = document.getElementById("layers");
  if (layers) {
    new MutationObserver(muts => {
      for (const m of muts) {
        if (m.addedNodes && m.addedNodes.length) sfx("open");
        if (m.removedNodes && m.removedNodes.length) sfx("close");
        if (m.addedNodes.length || m.removedNodes.length) break;
      }
    }).observe(layers, { childList: true });
  }
  // keep the engine in sync with settings edits and backup restores (setAudioConfig already applies)
  cfg.onChange(k => { if (k === "*" || String(k).startsWith("audio.")) applyAudio(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && unlocked) applyAudio(); });
  // the music loops until its own button is pressed: if anything pauses or stops it, bring it back
  setInterval(() => {
    if (!unlocked) return;
    const c = getAudioConfig();
    if (!c.musicOn || aud.id) return;
    const el = music.el;
    if (!el) { applyAudio(); return; }
    if (el.ended) { try { el.currentTime = 0; } catch (e) { /* noop */ } safePlay(el); return; }
    if (el.paused) { safePlay(el); fadeTo(el, c.musicVol, 400); }
  }, 1500);
  applyAudio();
}
