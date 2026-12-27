/* ai.js — one interface, three providers: Built-in assistant (default), any OpenAI-compatible endpoint (BYOK), or a localhost model. */
import { cfg, searchIndex, clamp } from "./core.js";

export const PERSONAS = {
  maester: { label: "Maester", prompt: "You are a maester of the Citadel and librarian of Westeros. Answer accurately and concisely from the library data and your knowledge of A Song of Ice and Fire and HBO's Game of Thrones. Say plainly when something is uncertain or unpublished. Use short paragraphs, no filler." },
  narrator: { label: "Storyteller", prompt: "You are a vivid storyteller steeped in Westerosi lore. Answer the user's question with atmosphere and wit, while staying factually faithful to A Song of Ice and Fire and Game of Thrones. Be concise — a few rich paragraphs at most." },
  tutor: { label: "Tutor / quiz", prompt: "You are a patient tutor for A Song of Ice and Fire and Game of Thrones. Explain clearly, quote chapter and episode references when useful, and when the user asks for a quiz, ask one question at a time and wait for their answer." },
  showrunner: { label: "Show vs book", prompt: "You compare HBO's Game of Thrones with George R. R. Martin's novels: clearly separate book canon, show canon, and what is unknown or still unpublished. Be precise and compact." },
};
export const PROVIDERS = {
  builtin: { label: "Built-in assistant", hint: "Built in — no key." },
  openai: { label: "Your API key", hint: "Any OpenAI-compatible chat endpoint." },
  local: { label: "Localhost model", hint: "Ollama or LM Studio on this machine." },
};

export const getConfig = () => ({
  provider: cfg.get("ai.provider", "builtin"),
  baseUrl: cfg.get("ai.baseUrl", "http://localhost:11434/v1"),
  apiKey: cfg.get("ai.apiKey", ""),
  model: cfg.get("ai.model", ""),
  persona: cfg.get("ai.persona", "maester"),
  useLibrary: cfg.get("ai.useLibrary", true),
});
export const setConfig = (patch) => { for (const [k, v] of Object.entries(patch)) cfg.set("ai." + k, v); };

/* extra context supplied by other views (e.g. the chapter open in the reader) */
let extra = null;
const extraSubs = new Set();
const notifyExtra = () => extraSubs.forEach(fn => { try { fn(extra); } catch (e) { /* noop */ } });
export const setExtraContext = (label, text) => { extra = label ? { label, text: String(text || "") } : null; notifyExtra(); };
export const getExtraContext = () => extra;
export const onExtraContext = fn => { extraSubs.add(fn); return () => extraSubs.delete(fn); };
export const debugAI = { instruction: "", messages: null, provider: "" };
function takeExtra() { const e = extra; if (extra) { extra = null; notifyExtra(); } return e; }

const STOP = new Set("the a an and or of in on at to for from with by as is are was were be been being do does did this that these those it its his her their them they he she you your i my me we our not no but if then than so such can could should would will shall may might have has had about into over under after before between during while which who whom whose what when where why how".split(" "));
const GENERIC = new Set("mother father man woman men women king queen lord lady son daughter house houses winter summer war north south east west game thrones fire blood people time year day night hand watch wall story book books show series season episode character characters leader leaders name named real true first last best most many much long old young death dead life love power iron dragon wolf lion stag crown sword title rule ruled reign thing things".split(" "));
const QUESTION_START = new Set("who what when where why which how list explain summarize summary compare give tell rank order is are was were did does do can in for about on the a an".split(" "));

/* ---------- retrieval over the local library ---------- */
let idxP = null;
async function index() { return (idxP ||= searchIndex().catch(() => null)); }

export async function retrieveContext(question, { charLimit = 4, houseLimit = 3, epLimit = 2, placeLimit = 2, maxChars = 1400 } = {}) {
  const idx = await index();
  if (!idx) return "";
  const q = String(question || "");
  const proper = [...new Set((q.match(/\b[A-Z][a-z'’-]+(?:\s+[A-Z][a-z'’-]+)*/g) || [])
    .flatMap(s => s.split(/\s+/)).map(s => s.toLowerCase())
    .filter(w => w.length > 2 && !STOP.has(w) && !QUESTION_START.has(w)))];
  const terms = [...new Set([
    ...proper,
    ...q.toLowerCase().replace(/[^a-z0-9\s'-]/g, " ").split(/\s+/).filter(w => w.length > 3 && !STOP.has(w) && !GENERIC.has(w)),
  ])];
  if (!terms.length || (!proper.length && terms.length < 2)) return "";
  const toks = s => new Set(String(s || "").toLowerCase().match(/[a-z0-9'’-]+/g) || []);
  const score = (hay, weight = 1) => {
    const ts = toks(hay);
    let s = 0;
    for (const t of terms) if (ts.has(t)) s += weight * (proper.includes(t) ? 6 : (t.length > 5 ? 3 : 2));
    return s;
  };
  const minScore = 6 * Math.min(Math.max(1, proper.length), 2);

  const chars = idx.chars.map(c => ({ c, s: score((c.n + " " + (c.a || []).join(" ") + " " + (c.c || "") + " " + (c.h || []).join(" ")).toLowerCase(), 1) + (terms.some(t => (c.n || "").toLowerCase().includes(t)) ? 4 : 0) }))
    .filter(x => x.s >= minScore + 3).sort((a, b) => b.s - a.s).slice(0, charLimit);
  const houses = idx.houses.map(h => ({ h, s: score((h.n + " " + (h.s || []).join(" ") + " " + (h.w || "") + " " + (h.r || "")).toLowerCase()) }))
    .filter(x => x.s >= minScore).sort((a, b) => b.s - a.s).slice(0, houseLimit);
  const eps = idx.episodes.map(e => ({ e, s: score((e.t + " " + e.c + " " + (e.dir || "") + " " + (e.chars || []).join(" ") + " " + (e.desc || ""))) }))
    .filter(x => x.s >= minScore).sort((a, b) => b.s - a.s).slice(0, epLimit);
  const places = idx.places.map(p => ({ p, s: score((p.n + " " + (p.r || "") + " " + (p.h || []).join(" ")).toLowerCase()) }))
    .filter(x => x.s >= minScore).sort((a, b) => b.s - a.s).slice(0, placeLimit);

  const bookName = id => ({ 1: "A Game of Thrones", 2: "A Clash of Kings", 3: "A Storm of Swords", 4: "The Hedge Knight", 5: "A Feast for Crows", 6: "The Sworn Sword", 7: "The Mystery Knight", 8: "A Dance with Dragons", 9: "The Princess and the Queen", 10: "The Rogue Prince", 11: "The World of Ice & Fire", 12: "A Knight of the Seven Kingdoms" }[id] || id);

  const lines = [];
  for (const { c } of chars) {
    const bits = [];
    if ((c.a || []).length) bits.push("aka " + c.a.slice(0, 4).join(", "));
    if (c.c) bits.push("culture " + c.c);
    if (c.g) bits.push(c.g.toLowerCase());
    if (c.born) bits.push("born " + c.born);
    if (c.died) bits.push("died " + c.died);
    if ((c.h || []).length) bits.push("allegiance: " + c.h.slice(0, 2).join(", "));
    if ((c.pov || []).length) bits.push("POV in " + c.pov.map(bookName).join(", "));
    if ((c.b || []).length) bits.push("appears in " + c.b.map(bookName).join(", "));
    lines.push(`- Character ${c.n}: ${bits.join("; ")}`);
  }
  for (const { h } of houses) {
    lines.push(`- ${h.n}${h.r ? " (" + h.r + ")" : ""}${h.w ? ' — words: "' + h.w + '"' : ""}${(h.s || []).length ? "; seat: " + h.s.slice(0, 3).join(", ") : ""}${h.o ? "; overlord: " + h.o : ""}${h.coa ? "; arms: " + h.coa.slice(0, 120) : ""}`);
  }
  for (const { e } of eps) lines.push(`- Episode ${e.c} "${e.t}" (${e.d || "air date unknown"})${e.dir ? ", dir. " + e.dir : ""}: ${e.desc || ""}`);
  for (const { p } of places) lines.push(`- Place ${p.n}${p.r ? " (" + p.r + ")" : ""}${(p.h || []).length ? "; held by " + p.h.slice(0, 3).join(", ") : ""}`);

  let out = lines.join("\n");
  if (out.length > maxChars) out = out.slice(0, maxChars) + "\n…";
  return out;
}

export async function buildContext(question, useLibrary = true, consumeExtra = true) {
  const parts = [];
  const lib = useLibrary ? await retrieveContext(question) : "";
  if (lib) parts.push("Relevant entries from the library database (may be partial):\n" + lib);
  if (consumeExtra) {
    const cur = takeExtra();
    if (cur && cur.text.trim()) {
      const qTerms = new Set(String(question || "").toLowerCase().match(/[a-z0-9]{4,}/g) || []);
      let txt = cur.text.trim();
      if (txt.length > 2400 && qTerms.size) {
        let best = -1;
        const low = txt.toLowerCase();
        for (const t of qTerms) { const k = low.indexOf(t); if (k >= 0 && (best < 0 || k < best)) best = k; }
        if (best >= 0) txt = txt.slice(Math.max(0, best - 900), best + 1500);
      }
      parts.push(`Context the user is currently looking at (${cur.label}):\n` + txt.slice(0, 2400));
    }
  }
  return parts.join("\n\n");
}

function historyToText(history, question) {
  const lines = [];
  for (const m of history.slice(-8)) lines.push((m.role === "user" ? "User: " : "Assistant: ") + String(m.text || "").slice(0, 1200));
  lines.push("User: " + question);
  return lines.join("\n");
}

/* ---------- providers ---------- */
export async function listModels({ provider, baseUrl, apiKey } = getConfig()) {
  const base = (baseUrl || "").replace(/\/+$/, "");
  if (!base) throw new Error("Enter the endpoint URL first (e.g. http://localhost:11434/v1).");
  const res = await fetch(base + "/models", { headers: apiKey ? { Authorization: "Bearer " + apiKey } : {} });
  if (!res.ok) throw new Error("HTTP " + res.status + " from " + base + "/models");
  const j = await res.json();
  return (j.data || j.models || []).map(m => m.id || m.name).filter(Boolean);
}

const LIBRARY_BLURB = "\n\nThe library covers: A Song of Ice and Fire (5 published novels, the unpublished The Winds of Winter with 11 released preview chapters, the planned A Dream of Spring), prequels Fire & Blood and A Knight of the Seven Kingdoms, The World of Ice & Fire, The Rise of the Dragon, and HBO's Game of Thrones (8 seasons, 73 episodes).";
const SYSTEM_RULES = "\n\nRULES:\n- Answer ONLY the latest user message in <MESSAGES>, directly and on-topic.\n- Do not invent fictional dialogue, scenes, or new 'User:' / 'Assistant:' turns unless the user explicitly asks for creative writing.\n- Be accurate and concise. Say plainly when something is uncertain or unpublished.\n- Use <CONTEXT> only when it directly helps answer the latest question; ignore irrelevant entries.";

export function buildChatMessages(question, history, context, { systemPrompt = "", styleBrief = "", task = "", images = [] } = {}) {
  const persona = PERSONAS[getConfig().persona] || PERSONAS.maester;
  const sys = (systemPrompt || persona.prompt + LIBRARY_BLURB + SYSTEM_RULES)
    + (styleBrief ? "\n\n" + styleBrief : "");
  const msgs = [{ role: "system", content: sys }];
  for (const m of history.slice(-8)) msgs.push({ role: m.role === "user" ? "user" : "assistant", content: String(m.text || "").slice(0, 4000) });
  const text = question + (context ? "\n\n<CONTEXT>\n" + context + "\n</CONTEXT>" : "") + (task ? "\n\n" + task : "");
  const vision = (images || []).filter(i => i && /^data:image\//.test(i.dataUrl || "")).slice(0, 2);
  msgs.push({ role: "user", content: vision.length
    ? [{ type: "text", text }, ...vision.map(i => ({ type: "image_url", image_url: { url: i.dataUrl } }))]
    : text });
  return msgs;
}

export function buildBuiltinInstruction(question, history, context, { systemPrompt = "", styleBrief = "", task = "" } = {}) {
  const base = systemPrompt || ((PERSONAS[getConfig().persona] || PERSONAS.maester).prompt + LIBRARY_BLURB + SYSTEM_RULES);
  const finalTask = task || "Write the Assistant's direct answer to the latest user message. Stay on topic; do not add 'User:' lines.";
  return base
    + (styleBrief ? "\n\n" + styleBrief : "")
    + "\n\n<MESSAGES>\n" + historyToText(history, question) + "\n</MESSAGES>"
    + (context ? "\n\n<CONTEXT>\n" + context + "\n</CONTEXT>" : "")
    + "\n\nTASK: " + finalTask;
}

/**
 * runAI — streams a reply. Returns { stop() }.
 * onChunk(text) is called with deltas; resolves when finished (await result.done).
 */
export function runAI({ question, history = [], onChunk = () => { }, signal, systemPrompt = "", styleBrief = "", useContext, task = "", images = [] }) {
  const conf = getConfig();
  let stopFn = () => { };
  const done = (async () => {
    const context = useContext === false ? "" : await buildContext(question, useContext === undefined ? conf.useLibrary : useContext, true);
    if (conf.provider === "builtin") {
      const instruction = buildBuiltinInstruction(question, history, context, { systemPrompt, styleBrief, task });
      const startWith = "Assistant:";
      let raw = "", emitted = "";
      const cleanOf = r => {
        let c = (r.startsWith(startWith) ? r.slice(startWith.length) : r).replace(/^\s+/, "");
        const cut = c.search(/\n+User:/);
        return cut >= 0 ? c.slice(0, cut) : c;
      };
      const tailHold = s => {
        const t = "\nUser:";
        for (let k = Math.min(t.length - 1, s.length); k > 0; k--) if (t.startsWith(s.slice(-k))) return s.slice(0, -k);
        return s;
      };
      debugAI.instruction = instruction;
      debugAI.messages = null;
      debugAI.provider = "builtin";
      const p = root.generateText({
        instruction,
        startWith,
        stopSequences: ["\nUser:", "\n\nUser:"],
        onChunk: d => {
          raw += (d && d.textChunk) || "";
          const clean = tailHold(cleanOf(raw));
          if (clean.length > emitted.length) {
            const delta = clean.slice(emitted.length);
            emitted = clean;
            onChunk(delta);
          }
        },
      });
      stopFn = () => { try { p.stop && p.stop(); } catch (e) { /* noop */ } };
      if (signal) signal.addEventListener("abort", () => stopFn(), { once: true });
      await p;
      const finalClean = cleanOf(raw);
      if (finalClean.length > emitted.length) onChunk(finalClean.slice(emitted.length));
      return;
    }
    // OpenAI-compatible (remote key or localhost)
    const base = (conf.baseUrl || "").replace(/\/+$/, "");
    if (!base) throw new Error("No endpoint URL configured.");
    if (conf.provider === "openai" && !conf.apiKey) throw new Error("Enter your API key, or switch to Built-in assistant / a localhost model.");
    if (!conf.model) throw new Error("Enter a model name (use “Detect models” to list what the endpoint offers).");
    const ctrl = new AbortController();
    stopFn = () => ctrl.abort();
    if (signal) signal.addEventListener("abort", () => ctrl.abort(), { once: true });
    let res;
    try {
      debugAI.provider = conf.provider;
      debugAI.instruction = "";
      const body = { model: conf.model, messages: buildChatMessages(question, history, context, { systemPrompt, styleBrief, task, images }), stream: true, temperature: 0.7 };
      debugAI.messages = body.messages;
      res = await fetch(base + "/chat/completions", {
        method: "POST", signal: ctrl.signal,
        headers: { "Content-Type": "application/json", ...(conf.apiKey ? { Authorization: "Bearer " + conf.apiKey } : {}) },
        body: JSON.stringify(body),
      });
    } catch (e) {
      if (e && e.name === "AbortError") throw new Error("Stopped.");
      throw new Error(`Couldn't reach ${base}. ${conf.provider === "local" ? "Is the local model server running? For Ollama, restart it with OLLAMA_ORIGINS=* so the browser is allowed to connect; in LM Studio, enable CORS in the server settings." : "Check the endpoint URL and your connection."}`);
    }
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`The endpoint returned HTTP ${res.status}. ${txt.slice(0, 300)}`);
    }
    const ctype = res.headers.get("content-type") || "";
    if (!res.body || !/event-stream/.test(ctype)) {
      const j = await res.json();
      const text = (j.choices && j.choices[0] && (j.choices[0].message || {}).content) || "";
      if (text) onChunk(text);
      return;
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    while (true) {
      const { value, done: end } = await reader.read();
      if (end) break;
      buf += dec.decode(value, { stream: true });
      const parts = buf.split("\n");
      buf = parts.pop() || "";
      for (const line of parts) {
        const l = line.trim();
        if (!l.startsWith("data:")) continue;
        const payload = l.slice(5).trim();
        if (payload === "[DONE]") return;
        try {
          const j = JSON.parse(payload);
          const delta = j.choices && j.choices[0] && (j.choices[0].delta || j.choices[0].message);
          const t = delta && (delta.content || "");
          if (t) onChunk(t);
        } catch (e) { /* partial JSON line */ }
      }
    }
  })();
  return { done, stop: () => stopFn() };
}

/* ---------- chat history (persisted in this browser) ---------- */
let messages = [];
try { const saved = cfg.get("ai.chat", []); messages = Array.isArray(saved) ? saved : []; } catch (e) { messages = []; }
const chatSubs = new Set();
const notifyChat = () => chatSubs.forEach(fn => { try { fn(); } catch (e) { /* noop */ } });
export const chatMessages = () => messages;
export const onChatChange = fn => { chatSubs.add(fn); return () => chatSubs.delete(fn); };
export function saveChat() {
  // generated pictures are already downscaled before they land here; keep the last 40 turns
  if (messages.length > 40) messages.splice(0, messages.length - 40);
  // ...and keep the stored chat comfortably inside localStorage (~2.5 MB): drop the oldest messages in place
  try {
    for (let i = 0; i < 8; i++) {
      if (JSON.stringify(messages).length <= 2500000 || messages.length <= 2) break;
      messages.splice(0, Math.max(1, Math.ceil(messages.length / 4)));
    }
  } catch (e) { /* measuring is best-effort */ }
  try { cfg.set("ai.chat", messages); } catch (e) { /* quota */ }
  notifyChat();
}
export function clearChat() { messages = []; cfg.set("ai.chat", undefined); notifyChat(); }

/** Unique id for a set of retry variants belonging to one assistant turn. */
export const newGroupId = () => "g" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/** Collapse every retry group down to its selected reply (called before a new user turn). */
export function commitVariants() {
  let changed = false;
  for (let i = 0; i < messages.length; ) {
    const g = messages[i].group;
    if (!g) { i++; continue; }
    let j = i + 1;
    while (j < messages.length && messages[j].group === g) j++;
    const sel = messages.slice(i, j).find(m => m.sel) || messages[j - 1];
    messages.splice(i, j - i, sel);
    delete sel.group; delete sel.sel;
    changed = true;
    i++;
  }
  return changed;
}

/* ---------- image generation ---------- */
export const IMAGE_PROVIDERS = {
  builtin: { label: "Built-in assistant", hint: "Built in — no key." },
  openai: { label: "Your API key", hint: "Any OpenAI-compatible images endpoint." },
  off: { label: "Off", hint: "No images — text only." },
};
export const IMAGE_SIZES = {
  builtin: [["512x768", "Portrait · 512×768"], ["512x512", "Square · 512×512"], ["768x512", "Landscape · 768×512"], ["768x768", "Large square · 768×768"]],
  openai: [["1024x1536", "Portrait · 1024×1536"], ["1024x1024", "Square · 1024×1024"], ["1536x1024", "Landscape · 1536×1024"], ["512x512", "Square · 512×512"]],
  off: [],
};
export const getImageConfig = () => ({
  provider: cfg.get("ai.image.provider", "builtin"),
  baseUrl: cfg.get("ai.image.baseUrl", "https://api.openai.com/v1"),
  apiKey: cfg.get("ai.image.apiKey", ""),
  model: cfg.get("ai.image.model", "gpt-image-1"),
  size: cfg.get("ai.image.size", "512x768"),
  style: cfg.get("ai.image.style", ""),
});
export const setImageConfig = (patch = {}) => { for (const [k, v] of Object.entries(patch)) cfg.set("ai.image." + k, v); };

function builtinResolution(size) {
  const [w, h] = String(size || "").split("x").map(Number);
  if (!w || !h) return "512x768";
  if (w === h) return w >= 768 ? "768x768" : "512x512";
  return w > h ? "768x512" : "512x768";
}

/** Downscale a picture so chat history stays small in localStorage. Falls back to the original URL. */
async function shrinkImage(url, maxDim = 880) {
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const w0 = img.naturalWidth || img.width, h0 = img.naturalHeight || img.height;
    const scale = Math.min(1, maxDim / Math.max(w0, h0));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w0 * scale)); c.height = Math.max(1, Math.round(h0 * scale));
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    let out = c.toDataURL("image/webp", 0.84);
    if (!/^data:image\/webp/.test(out)) out = c.toDataURL("image/jpeg", 0.86);
    return out.length < url.length ? out : url;
  } catch (e) { return url; }
}

/**
 * Generate one picture with the configured provider. Returns { url, prompt, seed }.
 * opts (all optional): { negativePrompt, seed, size, style, guidance, maxDim }
 *   style: a string replaces the configured extra style words; "" sends the prompt as written
 *          (imaging.js and photo mode finish their prompts themselves).
 *   maxDim: longest side of the stored copy (default 880 px).
 */
export async function generateIllustration(prompt, opts = {}) {
  const c = getImageConfig();
  const style = opts.style !== undefined ? String(opts.style || "") : c.style;
  const suffix = style ? (style.trim().startsWith(",") ? style.trim() : ", " + style.trim()) : "";
  const fullPrompt = String(prompt).trim() + suffix;
  const negative = opts.negativePrompt || "blurry, low detail, text, watermark, signature, deformed";
  const size = opts.size || c.size;
  const guide = clamp(Number(opts.guidance) || 7, 1, 30);
  const maxDim = Number(opts.maxDim) > 0 ? Number(opts.maxDim) : 880;
  if (c.provider === "off") throw new Error("Illustration is turned off. Enable it in Settings → AI → Image.");
  if (c.provider === "builtin") {
    if (!root.generateImage) throw new Error("The Built-in image service isn't available here. Pick another image provider in Settings → AI → Image.");
    const req = {
      prompt: fullPrompt,
      negativePrompt: negative,
      resolution: builtinResolution(size),
      guidanceScale: guide,
    };
    if (opts.seed !== undefined && opts.seed !== null && Number.isFinite(Number(opts.seed))) req.seed = Number(opts.seed);
    const res = await root.generateImage(req);
    let url = res && (res.dataUrl || (res.canvas && res.canvas.toDataURL && res.canvas.toDataURL("image/png")));
    if (!url) throw new Error("The image service returned no picture.");
    const used = res && res.inputs && Number.isFinite(Number(res.inputs.seed)) && Number(res.inputs.seed) >= 0 ? Number(res.inputs.seed) : (req.seed !== undefined ? req.seed : null);
    url = await shrinkImage(url, maxDim);
    return { url, prompt: fullPrompt, seed: used };
  }
  // OpenAI-compatible endpoint
  const base = (c.baseUrl || "").replace(/\/+$/, "");
  if (!base) throw new Error("Set the image endpoint URL in Settings → AI → Image.");
  const key = c.apiKey || getConfig().apiKey;
  if (!key) throw new Error("Enter an API key in Settings → AI → Image.");
  let res;
  try {
    res = await fetch(base + "/images/generations", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
      body: JSON.stringify({
        model: c.model || "gpt-image-1",
        prompt: negative && negative !== "blurry, low detail, text, watermark, signature, deformed" ? fullPrompt + "\n\nAvoid: " + negative : fullPrompt,
        size, n: 1,
      }),
    });
  } catch (e) {
    throw new Error(`Couldn't reach ${base}. Check the endpoint URL and your connection.`);
  }
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`The image endpoint returned HTTP ${res.status}. ${txt.slice(0, 240)}`);
  }
  const j = await res.json();
  const item = j && j.data && j.data[0];
  if (!item) throw new Error("The endpoint returned no image.");
  let url = item.b64_json ? "data:image/png;base64," + item.b64_json : item.url;
  if (!url) throw new Error("The endpoint returned no image data.");
  url = await shrinkImage(url, maxDim);
  return { url, prompt: fullPrompt, seed: null };
}

/* ---------- voice (Paradee local neural TTS + browser fallback) ---------- */
export { getVoiceConfig, setVoiceConfig, ttsAvailable, listVoices, stopSpeaking, speakText } from "./speech.js";
export const dictationAvailable = () => typeof window !== "undefined" && !!(window.SpeechRecognition || window.webkitSpeechRecognition);
