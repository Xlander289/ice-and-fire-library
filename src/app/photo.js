/* photo.js — roleplay chat → one candid photograph.
 *
 * A JavaScript port of the reference pipeline (see tools/rp_image_turn.py):
 *   run_rp_image_turn(state, chat_history, config, window=4) -> (payload, next_state, image)
 * The text model reads the last few roleplay messages and answers with JSON
 *   { prompt, updated_outfit, updated_scene, shot_type, hands_state }
 * while the character's identity description is kept word-for-word, the outfit and
 * scene only change when the chat explicitly changes them, and the seed is derived
 * from the character id (so the same face comes back).
 */
import { cfg, slug } from "./core.js";
import { runAI, getConfig, getImageConfig, generateIllustration } from "./ai.js";
import { PHOTO_GUARD, getImagingConfig } from "./imaging.js";

/* ---------- constants (verbatim from the reference module) ---------- */
export const NEGATIVE_PROMPT = (
  "deformed, extra fingers, fused fingers, missing fingers, extra limbs, " +
  "warped face, asymmetrical eyes, cross-eyed, duplicate person, plastic skin, " +
  "airbrushed, beauty filter, 3d render, cgi, anime, illustration, painting, " +
  "glossy studio lighting, text, speech bubble, watermark, cropped head"
);

export const SYSTEM_PROMPT = `You convert AI roleplay chat messages into a single candid photograph prompt.
Rules:
1. Keep the supplied character identity description word-for-word. Do not alter age, face, hair, or permanent features.
2. Keep the supplied outfit unless the chat explicitly says it changed; if it changed, update "updated_outfit".
3. Keep the supplied scene unless the chat explicitly moves somewhere else; if it moved, update "updated_scene".
4. Pick ONE simple frozen moment from the latest message. Never combine two actions in one frame.
5. Keep hands simple and unambiguous (resting on a surface, holding one object, in pockets) or framed out at chest level.
6. For two-character moments, use an over-the-shoulder or single-subject POV angle so features do not bleed together.
7. Shoot as an unedited candid photo (eye-level 35mm or 50mm lens, f/2.0, natural ambient lighting, real skin pores, stray hairs, natural fabric folds, subtle film grain).
8. Output ONLY valid JSON with keys: "prompt", "updated_outfit", "updated_scene", "shot_type", "hands_state".`;

/* ---------- SHA-256 (synchronous, matches Python's hashlib.sha256) ---------- */
const K256 = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256Hex(str) {
  const bytes = new TextEncoder().encode(String(str));
  const len = bytes.length;
  const total = ((len + 9 + 63) >> 6) << 6;
  const buf = new Uint8Array(total);
  buf.set(bytes);
  buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  const bits = len * 8;
  dv.setUint32(total - 8, Math.floor(bits / 0x100000000));
  dv.setUint32(total - 4, bits >>> 0);
  const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15], y = w[i - 2];
      const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
      const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K256[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  let out = "";
  for (let i = 0; i < 8; i++) out += H[i].toString(16).padStart(8, "0");
  return out;
}

/* ---------- RoleplayState ---------- */
export class RoleplayState {
  constructor({ character_id, identity = "", outfit = "", scene = "", seed = null, name = "" } = {}) {
    this.character_id = String(character_id || "");
    this.identity = String(identity || "");
    this.outfit = String(outfit || "");
    this.scene = String(scene || "");
    this.seed = seed === null || seed === undefined || seed === "" ? null : Number(seed);
    this.name = String(name || this.character_id || "");
  }
  /** Seed derived from the character id (first 8 hex digits of its SHA-256), or the pinned seed. */
  resolvedSeed() {
    if (this.seed !== null && Number.isFinite(this.seed)) return this.seed;
    return parseInt(sha256Hex(this.character_id || this.name || "character").slice(0, 8), 16);
  }
  resolved_seed() { return this.resolvedSeed(); }
  clone(patch = {}) {
    return new RoleplayState({
      character_id: this.character_id, identity: this.identity, outfit: this.outfit,
      scene: this.scene, seed: this.seed, name: this.name, ...patch,
    });
  }
}

/* ---------- JSON from the text model ---------- */
export function parseRpJson(rawText) {
  let cleaned = String(rawText ?? "").trim();
  if (cleaned.startsWith("```")) cleaned = cleaned.split("\n").slice(1).join("\n").split("```")[0].trim();
  try { return JSON.parse(cleaned); } catch (e) { /* fall through to the object body */ }
  const a = cleaned.indexOf("{"), b = cleaned.lastIndexOf("}");
  if (a >= 0 && b > a) {
    const body = cleaned.slice(a, b + 1);
    try { return JSON.parse(body); } catch (e) { /* try once more without trailing commas */ }
    try { return JSON.parse(body.replace(/,\s*([}\]])/g, "$1")); } catch (e) { /* give up below */ }
  }
  throw new Error("The model didn't answer with JSON: " + cleaned.slice(0, 160));
}

/* ---------- the user message handed to the text model ---------- */
export function buildRpUserInput(state, chatHistory, window = 4) {
  const n = Math.max(1, Math.min(24, Math.floor(Number(window)) || 4));
  const recent = (chatHistory || []).slice(-n).map(m => `${m.role}: ${m.content}`).join("\n");
  return (
    `Identity: ${state.identity}\n` +
    `Outfit: ${state.outfit}\n` +
    `Scene: ${state.scene}\n` +
    `Recent messages:\n${recent}`
  );
}

/* ---------- default callables wired to the app's providers ---------- */
/**
 * llm_fn(system_prompt, user_prompt, model_name) -> raw JSON string.
 * Uses whichever text provider is configured in Settings → AI → Text assistant.
 */
export function makeLLM() {
  return async (systemPrompt, userPrompt) => {
    let out = "";
    const h = runAI({ question: userPrompt, history: [], systemPrompt, onChunk: t => { out += t; }, useContext: false });
    await h.done;
    return out;
  };
}

/** image_fn(payload, image_model_name) -> { url, prompt, seed } | { url: "", error }. */
export function makeImageFn() {
  return async (payload) => {
    try {
      const out = await generateIllustration(payload.prompt, {
        negativePrompt: PHOTO_GUARD,        // the photograph guard: superset of this module's NEGATIVE_PROMPT
        seed: payload.seed,
        style: "",              // the system prompt already asks for an unedited candid photo
        guidance: getImagingConfig().guidance,
      });
      return { url: out.url, prompt: out.prompt, seed: payload.seed };
    } catch (e) {
      return { url: "", error: (e && e.message) || String(e), prompt: payload.prompt, seed: payload.seed };
    }
  };
}

/** UserAIConfig equivalent: the text + image providers currently selected in Settings. */
export function makePhotoAIConfig(overrides = {}) {
  const t = getConfig(), img = getImageConfig();
  return {
    llm_model: t.provider === "builtin" ? "builtin-ai" : (t.model || ""),
    image_model: img.provider === "builtin" ? "builtin-ai" : img.provider === "off" ? "" : (img.model || ""),
    llm_fn: makeLLM(),
    image_fn: img.provider === "off" ? null : makeImageFn(),
    ...overrides,
  };
}

/* ---------- the turn ---------- */
/**
 * runRpImageTurn({ state, chatHistory, config, window, onStep }) -> { payload, state, image, raw }
 * Mirrors run_rp_image_turn(state, chat_history, config, window=4) -> (payload, next_state, image_result).
 */
export async function runRpImageTurn({ state, chatHistory = [], config, window, onStep = () => { } } = {}) {
  if (!state) throw new Error("No character state — fill in the character sheet first.");
  if (!config || typeof config.llm_fn !== "function") throw new Error("No text model configured.");
  const win = window === undefined || window === null ? getPhotoConfig().window : window;
  const userInput = buildRpUserInput(state, chatHistory, win);
  onStep("prompt");
  const raw = await config.llm_fn(SYSTEM_PROMPT, userInput, config.llm_model || "");
  const data = parseRpJson(raw);
  if (!data || typeof data !== "object") throw new Error("The model didn't answer with a JSON object.");
  if (!data.prompt || !String(data.prompt).trim()) throw new Error("The model's reply had no “prompt”.");

  const nextState = new RoleplayState({
    character_id: state.character_id,
    identity: state.identity,
    outfit: data.updated_outfit || state.outfit,
    scene: data.updated_scene || state.scene,
    seed: state.resolvedSeed(),
    name: state.name,
  });
  const payload = {
    model: config.image_model || "",
    prompt: String(data.prompt).trim(),
    negative_prompt: NEGATIVE_PROMPT,
    seed: nextState.seed,
    shot_type: String(data.shot_type || "").trim(),
    hands_state: String(data.hands_state || "").trim(),
  };
  let image = null;
  if (typeof config.image_fn === "function") {
    onStep("image");
    image = await config.image_fn(payload, config.image_model || "");
  }
  return { payload, state: nextState, image, raw };
}

/* ---------- settings + saved character sheets (this browser only) ---------- */
const CHARS_KEY = "ai.photo.chars";
const ACTIVE_KEY = "ai.photo.active";

export const getPhotoConfig = () => {
  const w = Math.floor(Number(cfg.get("ai.photo.window", 4)));
  return { window: Number.isFinite(w) ? Math.max(1, Math.min(12, w)) : 4 };
};
export const setPhotoConfig = (patch = {}) => {
  if ("window" in patch) {
    const w = Math.max(1, Math.min(12, Math.floor(Number(patch.window)) || 4));
    cfg.set("ai.photo.window", w === 4 ? undefined : w);
  }
};

/** All saved character sheets: { [character_id]: { character_id, name, identity, outfit, scene, seed } }. */
export function listPhotoChars() {
  let m;
  try { m = cfg.get(CHARS_KEY, null); } catch (e) { m = null; }
  return m && typeof m === "object" && !Array.isArray(m) ? m : {};
}
export function getPhotoChar(id) { return (listPhotoChars()[id]) || null; }

/** The id picked in the photo strip. "" means “a new, unsaved character”; undefined means nothing picked yet. */
export function activePhotoCharId() { return cfg.get(ACTIVE_KEY, ""); }

/** The character the camera button will shoot, as a RoleplayState — or null before one is made. */
export function activePhotoState() {
  const picked = activePhotoCharId();
  // nothing picked yet (first run): fall back to the first saved sheet; "" means a deliberate new sheet
  const id = picked === undefined || picked === null ? (Object.keys(listPhotoChars())[0] || "") : String(picked);
  const r = id ? getPhotoChar(id) : null;
  if (!r) return null;
  return new RoleplayState({ character_id: r.character_id || id, identity: r.identity || "", outfit: r.outfit || "", scene: r.scene || "", seed: r.seed, name: r.name || r.character_id || id });
}

/** Save (or update) a character sheet and make it the active one. */
export function savePhotoChar(state, name) {
  if (!state) return null;
  const id = state.character_id || slug(state.name || name || "");
  const chars = listPhotoChars();
  const prev = chars[id] || {};
  chars[id] = {
    character_id: id,
    name: name || state.name || prev.name || id,
    identity: state.identity || "",
    outfit: state.outfit || "",
    scene: state.scene || "",
    seed: state.seed === null || state.seed === undefined ? null : state.seed,
  };
  try { cfg.set(CHARS_KEY, chars); cfg.set(ACTIVE_KEY, id); } catch (e) { /* quota */ }
  return chars[id];
}
export function setActivePhotoChar(id) {
  cfg.set(ACTIVE_KEY, id && listPhotoChars()[id] ? id : "");   // "" = a new, unsaved character
}
export function deletePhotoChar(id) {
  const chars = listPhotoChars();
  if (!chars[id]) return;
  delete chars[id];
  if (Object.keys(chars).length) cfg.set(CHARS_KEY, chars); else cfg.set(CHARS_KEY, undefined);
  if (activePhotoCharId() === id) cfg.set(ACTIVE_KEY, Object.keys(chars)[0] || "");
}
