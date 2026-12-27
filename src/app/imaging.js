/* imaging.js — the photoreal image studio.
 *
 * Every prompt this app sends to an image model is finished here: a photographic "look"
 * (how a real camera would have taken it), an always-on anti-illustration guard in the
 * negative prompt, and — optionally — a shot list written by the configured text model
 * (one prompt per picture, so a batch gives real variations instead of four copies).
 * Photo mode (photo.js) uses the same guard and the "candid" look.
 */
import { cfg, clamp } from "./core.js";
import { runAI, getImageConfig, generateIllustration } from "./ai.js";

/* The guard is always sent as part of the negative prompt: this app shows live-action
 * Westeros, never drawings. It includes every word of the roleplay-photo negative list. */
export const PHOTO_GUARD = (
  "illustration, painting, drawing, sketch, cartoon, anime, comic, manga, 3d render, cgi, " +
  "blender, unreal engine, octane render, digital art, concept art, matte painting, " +
  "deformed, extra fingers, fused fingers, missing fingers, extra limbs, warped face, " +
  "asymmetrical eyes, cross-eyed, duplicate person, plastic skin, airbrushed, beauty filter, " +
  "waxy skin, doll-like, oversaturated, HDR, glossy studio lighting, text, speech bubble, " +
  "watermark, signature, logo, frame, border, cropped head, blurry, low detail"
);

/* ---------- looks: how the frame was taken ---------- */
export const LOOKS = {
  film: {
    label: "Film still", icon: "tv",
    hint: "35mm film, anamorphic, practical light.",
    suffix: "Cinematic film still from a live-action drama series, shot on 35mm film with an anamorphic lens, shallow depth of field, natural skin texture with visible pores, real fabric weave and stitching, practical torch and window light, muted earthy colour grade, fine film grain, unpolished",
  },
  candid: {
    label: "Candid photo", icon: "camera",
    hint: "Unedited 35mm snapshot, ambient light.",
    suffix: "Unedited candid photograph, eye-level 35mm lens at f/2.0, natural ambient lighting, real skin pores, stray hairs, natural fabric folds, subtle film grain",
  },
  documentary: {
    label: "Reportage", icon: "eye",
    hint: "Available light, unposed.",
    suffix: "Documentary reportage photograph, 35mm lens, available light, unposed subject caught mid-movement, slight motion blur in the background, natural colour, subtle grain",
  },
  portrait: {
    label: "Portrait", icon: "user",
    hint: "85mm head-and-shoulders, soft light.",
    suffix: "Close portrait photograph, 85mm lens at f/1.8, soft window light from one side, catchlights in the eyes, detailed skin texture, blurred natural background",
  },
  vista: {
    label: "Wide scene", icon: "globe",
    hint: "24mm establishing shot, deep focus.",
    suffix: "Wide establishing photograph, 24mm lens, deep focus, overcast daylight with atmospheric haze, weathered stone and timber, great sense of scale, fine natural detail",
  },
  firelight: {
    label: "Candle & hearth", icon: "flame",
    hint: "Fire and candlelight, deep blacks.",
    suffix: "Night interior photograph lit by hearth fire and candles, warm orange key light against cold blue shadows, 50mm lens at f/1.4, deep blacks, visible film grain",
  },
  winter: {
    label: "Snow & cold", icon: "wind",
    hint: "Overcast snow light, cold blue-grey.",
    suffix: "Photograph in flat overcast snow light, cold blue-grey palette, frost in the air, breath vapour, damp wool and fur, 50mm lens, natural muted colour",
  },
  dusk: {
    label: "Dusk / dawn", icon: "sun",
    hint: "Low golden light, long shadows.",
    suffix: "Photograph taken at last light, low golden rim light with long shadows, cool sky above, natural colour, 35mm lens, fine film grain",
  },
};
export const LOOK_IDS = Object.keys(LOOKS);
export const DEFAULT_LOOK = "film";

/* ---------- configuration (Settings → AI → Image generation) ---------- */
const LEGACY_STYLE = "painterly fantasy book illustration, dramatic lighting, rich detail";

export const getImagingConfig = () => {
  let extra = String(cfg.get("ai.image.style", "") || "").trim();
  if (extra === LEGACY_STYLE || /painterly fantasy book illustration/i.test(extra)) extra = "";   // the old painterly default
  return {
    look: LOOKS[cfg.get("ai.image.look", "")] ? cfg.get("ai.image.look", "") : "",   // "" = auto
    extra,
    enhance: cfg.get("ai.image.enhance", true) !== false,
    batch: clamp(Math.round(Number(cfg.get("ai.image.batch", 2)) || 2), 1, 4),
    guidance: clamp(Number(cfg.get("ai.image.guidance", 6)) || 6, 1, 30),
    negative: String(cfg.get("ai.image.negative", "") || "").trim(),
  };
};
export const setImagingConfig = (patch = {}) => {
  if ("look" in patch) cfg.set("ai.image.look", LOOKS[patch.look] ? patch.look : undefined);
  if ("extra" in patch) cfg.set("ai.image.style", String(patch.extra || "").trim() || undefined);
  if ("enhance" in patch) cfg.set("ai.image.enhance", patch.enhance === false ? false : undefined);
  if ("batch" in patch) { const b = clamp(Math.round(Number(patch.batch) || 2), 1, 4); cfg.set("ai.image.batch", b === 2 ? undefined : b); }
  if ("guidance" in patch) { const g = clamp(Number(patch.guidance) || 6, 1, 30); cfg.set("ai.image.guidance", g === 6 ? undefined : g); }
  if ("negative" in patch) cfg.set("ai.image.negative", String(patch.negative || "").trim() || undefined);
};

/** The look a mode gets: photo mode → candid, the studio → the chosen look (auto = film still). */
export function lookFor(mode = "studio") {
  const c = getImagingConfig();
  if (c.look) return { id: c.look, ...LOOKS[c.look] };
  const id = mode === "photo" ? "candid" : DEFAULT_LOOK;
  return { id, ...LOOKS[id] };
}

/* ---------- prompt + negative builders ---------- */
const tidy = s => String(s || "").replace(/\s+/g, " ").replace(/[.\s]+$/, "").trim();

/** The finished prompt: what is in the frame, then how the camera took it, then extra style words. */
export function buildShotPrompt(text, look, extra = "") {
  const parts = [tidy(text), tidy(look && look.suffix), tidy(extra)].filter(Boolean);
  return parts.map(p => (/[.!?]$/.test(p) ? p : p + ".")).join(" ");
}

/** The negative prompt: the photographic guard, the look's own avoid-list, the user's avoid-words. */
export function buildShotNegative(look, { extra = "", guard = PHOTO_GUARD } = {}) {
  return [guard, look && look.avoid ? tidy(look.avoid) : "", tidy(extra)].filter(Boolean).join(", ");
}

/* ---------- the director: the text model writes one prompt per picture ---------- */
export const DIRECTOR_PROMPT = `You are a director of photography writing prompts for a photorealistic image model.
Turn the user's idea into filmable moments that could have been photographed on a real set.
Rules:
1. Each prompt is ONE still photograph: who or what is in frame, their wardrobe and materials, the place, the time of day and the light source, and the mood. One to two plain sentences.
2. Keep the world of the idea — the books and show are live-action medieval fantasy: castles, wool, leather, mud, snow, torchlight. No modern objects unless the idea asks for them. Canon places look as they do in the saga: the Wall is a colossal barrier of pale blue ice in the frozen north (never the Great Wall of China); Winterfell is a grey granite castle with hot springs and godswood; King's Landing is a sprawling stone city of red roofs on a bay; Braavos is canals, weathered stone and slate roofs.
3. Do not mention cameras, lenses, f-stops, film stock, resolution or rendering quality — the app adds its own photographic finish.
4. Never use: illustration, painting, drawing, sketch, cartoon, anime, 3D render, CGI, concept art, digital art, artstation, octane, unreal engine, masterpiece, 8k, ultra detailed, hyperrealistic, trending, wallpaper.
5. No artist or photographer names, no bullet lists, no explanations, no quotation marks.
6. Every prompt must be clearly different from the others when more than one is requested (different moment, framing or light), while describing the same idea.
7. Output ONLY a valid JSON array of strings, one per prompt.`;

/** Parse the director's reply: a JSON array of prompt strings, or a best-effort list of lines. */
export function parsePromptList(raw) {
  let s = String(raw ?? "").trim();
  if (s.startsWith("```")) s = s.split("\n").slice(1).join("\n").split("```")[0].trim();
  const tryArr = txt => { try { const v = JSON.parse(txt); return Array.isArray(v) ? v : null; } catch (e) { return null; } };
  let arr = tryArr(s);
  if (!arr) {
    const a = s.indexOf("["), b = s.lastIndexOf("]");
    if (a >= 0 && b > a) arr = tryArr(s.slice(a, b + 1)) || tryArr(s.slice(a, b + 1).replace(/,\s*\]/g, "]"));
  }
  if (!arr) {
    const oa = s.indexOf("{"), ob = s.lastIndexOf("}");
    if (oa >= 0 && ob > oa) {
      try { const o = JSON.parse(s.slice(oa, ob + 1)); const v = o.prompts || o.shots || o.prompt; if (Array.isArray(v)) arr = v; else if (typeof v === "string") arr = [v]; } catch (e) { /* ignore */ }
    }
  }
  if (!arr) arr = s.split(/\n+/).map(l => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").replace(/^["'“]|["'”],?$/g, "").trim()).filter(l => l.length > 12 && !/^[\[{]/.test(l));
  const out = (arr || []).map(x => typeof x === "string" ? tidy(x) : "").filter(Boolean).map(x => x.replace(/^["'“]|["'”]$/g, "").trim());
  const seen = new Set();
  return out.filter(p => { const k = p.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
}

/**
 * Direct the prompt(s) with the configured text model.
 * Returns { prompts: [...], source: "ai" | "text" }. Always resolves — falls back to the user's words.
 */
export async function directPrompt({ text, count = 1, look, lookId = "", signal, onStage } = {}) {
  const idea = tidy(text);
  const n = clamp(Math.round(Number(count) || 1), 1, 4);
  if (!idea) return { prompts: [], source: "text" };
  const l = look || lookFor("studio");
  onStage && onStage("direct");
  try {
    let out = "";
    const h = runAI({
      question: `Idea: ${idea}\nLook: ${l.label} — ${tidy(l.suffix)}.\nWrite ${n} prompt${n === 1 ? "" : "s"}.`,
      history: [], systemPrompt: DIRECTOR_PROMPT, useContext: false, signal,
      onChunk: t => { out += t; },
    });
    await h.done;
    const list = parsePromptList(out);
    if (list.length) {
      while (list.length < n) list.push(list[list.length % list.length]);
      return { prompts: list.slice(0, n), source: "ai" };
    }
  } catch (e) {
    if (e && e.name === "AbortError") throw e;
  }
  return { prompts: Array.from({ length: n }, () => idea), source: "text" };
}

/* ---------- the batch: N pictures, N prompts, consecutive seeds ---------- */
/**
 * generateShots({ prompts, negative, count, seed, guidance, maxDim, onShot, concurrency })
 * → shots[] = [{ url, prompt, seed, error }]  (two requests in flight at a time)
 */
export async function generateShots({ prompts, negative, count, seed = null, guidance, maxDim = 880, onShot, concurrency = 2 } = {}) {
  const list = (prompts || []).filter(Boolean);
  const n = clamp(Math.round(Number(count) || list.length || 1), 1, 6);
  const c = getImagingConfig();
  const guide = guidance === undefined || guidance === null ? c.guidance : guidance;
  const baseSeed = seed === null || seed === undefined || seed === "" || !Number.isFinite(Number(seed)) ? null : Math.floor(Number(seed));
  const shots = new Array(n).fill(null);
  let next = 0;
  const worker = async () => {
    while (next < n) {
      const i = next++;
      const p = list.length ? list[i % list.length] : "";
      const s = baseSeed === null ? undefined : baseSeed + i;
      try {
        const out = await generateIllustration(p, { negativePrompt: negative, seed: s, style: "", guidance: guide, maxDim });
        shots[i] = { url: out.url, prompt: p, seed: out.seed === undefined ? (s === undefined ? null : s) : out.seed, error: null };
      } catch (e) {
        shots[i] = { url: "", prompt: p, seed: s === undefined ? null : s, error: (e && e.message) || String(e) };
      }
      try { onShot && onShot(i, shots[i]); } catch (e) { /* listener error */ }
    }
  };
  const workers = [];
  for (let w = 0; w < Math.max(1, Math.min(concurrency, n)); w++) workers.push(worker());
  await Promise.all(workers);
  return shots;
}

/** OpenAI-style endpoints don't take a negative prompt: this is the clause added when needed. */
export const imageProviderLabel = () => {
  const ic = getImageConfig();
  return ic.provider === "builtin" ? "the built-in image service" : ic.provider === "openai" ? (ic.baseUrl || "your image endpoint") : "no image service (image generation is off)";
};
