/* platform.js — browser-native runtime for the standalone build.
   Replaces the hosted plugin globals with local equivalents:
   IndexedDB key-value storage, a configurable upload endpoint (with offline
   data-URL fallback), built-in/offline text & image providers, direct/proxied
   fetch, and a WebSocket RPC client for the shared server in server/.
   Configure endpoints via window.ICEFIRE_CONFIG before this script loads. */
(() => {
  "use strict";

  const DEFAULT_CONFIG = {
    serverUrl: "",       // ws(s)://host/rpc — defaults to same origin
    uploadUrl: "",       // POST endpoint — defaults to same origin /api/upload
    corsProxy: "",       // optional prefix for cross-origin superFetch
    textEndpoint: "",    // optional OpenAI-compatible /chat/completions
    imageEndpoint: "",   // optional OpenAI-compatible /images/generations
  };
  const config = () => Object.assign({}, DEFAULT_CONFIG, window.ICEFIRE_CONFIG || {});
  window.ICEFIRE_CONFIG = config();

  const td = new TextDecoder();
  const te = new TextEncoder();

  /* ---------- IndexedDB key-value folders ---------- */
  const stores = new Map();
  function store(name) {
    if (stores.has(name)) return stores.get(name);
    const dbName = `icefire-${name}-db`, storeName = `icefire-${name}-store`;
    const dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(dbName, 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(storeName)) req.result.createObjectStore(storeName); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const run = (mode, fn) => dbp.then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const os = tx.objectStore(storeName);
      let out;
      try { out = fn(os); } catch (e) { try { tx.abort(); } catch (_) {} reject(e); return; }
      tx.oncomplete = () => resolve(out && typeof out.result !== "undefined" ? out.result : out);
      tx.onerror = () => reject(tx.error || out && out.error);
      tx.onabort = () => reject(tx.error || new Error("Storage transaction aborted."));
    }));
    const api = {
      get: key => run("readonly", os => os.get(key)),
      has: key => run("readonly", os => os.get(key)).then(v => v !== undefined),
      getMany: keys => run("readonly", os => Promise.all(keys.map(k => new Promise((res, rej) => {
        const r = os.get(k); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
      })))),
      entries: () => dbp.then(db => new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, "readonly"), os = tx.objectStore(storeName);
        const rk = os.getAllKeys(), rv = os.getAll();
        let ks = [], vs = [];
        rk.onsuccess = () => { ks = rk.result; };
        rv.onsuccess = () => { vs = rv.result; };
        tx.oncomplete = () => resolve(ks.map((k, i) => [k, vs[i]]));
        tx.onerror = () => reject(tx.error);
      })),
      keys: () => run("readonly", os => os.getAllKeys()),
      values: () => run("readonly", os => os.getAll()),
      set: (key, value) => run("readwrite", os => os.put(value, key)),
      setMany: entries => run("readwrite", os => { for (const [k, v] of entries) os.put(v, k); }),
      update: (key, setter) => run("readwrite", os => new Promise((res, rej) => {
        const r = os.get(key);
        r.onsuccess = () => { try { os.put(setter(r.result), key); res(); } catch (e) { rej(e); } };
        r.onerror = () => rej(r.error);
      })),
      delete: key => run("readwrite", os => os.delete(key)),
      deleteMany: keys => run("readwrite", os => { for (const k of keys) os.delete(k); }),
      clear: () => run("readwrite", os => os.clear()),
    };
    stores.set(name, api);
    return api;
  }
  const kv = new Proxy({}, { get: (_, name) => store(String(name)) });

  /* ---------- uploads ---------- */
  function dataUrlToBlob(url) {
    const m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(String(url || ""));
    if (!m) return new Blob([String(url || "")], { type: "text/plain" });
    const bytes = m[2] ? Uint8Array.from(atob(m[3]), c => c.charCodeAt(0)) : te.encode(decodeURIComponent(m[3]));
    return new Blob([bytes], { type: m[1] || "application/octet-stream" });
  }
  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result));
      fr.onerror = () => reject(fr.error);
      fr.readAsDataURL(blob);
    });
  }
  async function uploadPlugin(input) {
    const blob = typeof input === "string" ? dataUrlToBlob(input) : input;
    const size = blob && blob.size || 0;
    const cfg = config();
    try {
      const url = cfg.uploadUrl || "/api/upload";
      const r = await fetch(url, { method: "POST", body: blob, headers: { "Content-Type": blob.type || "application/octet-stream" } });
      if (r.ok) {
        const j = await r.json();
        if (j && j.url) return { url: new URL(j.url, location.href).href, size, deletionUrl: j.deletionUrl || "" };
      }
    } catch (e) { /* offline fallback */ }
    return { url: await blobToDataUrl(blob), size, offline: true };
  }

  /* ---------- built-in text assistant (offline-first, optional endpoint) ---------- */
  let indexCache = null;
  async function loadIndex() {
    if (indexCache) return indexCache;
    try {
      const r = await fetch("src/index/search.json");
      if (r.ok) return (indexCache = await r.json());
    } catch (e) { /* no index */ }
    return (indexCache = {});
  }
  function localAnswer(instruction) {
    const q = String(instruction || "");
    const task = (q.match(/TASK:\s*(.+)$/i) || [, ""])[1].trim();
    const tail = task || q.slice(-600);
    const words = (tail.toLowerCase().match(/[a-z']{3,}/g) || []).filter(w => !/^(the|and|for|with|that|this|what|who|when|where|why|how|are|was|were|from|into|about|would|could|should|write|answer|latest|user|message|direct)$/.test(w));
    const idx = indexCache || {};
    const groups = [idx.characters || idx.chars || [], idx.houses || [], idx.places || []];
    const found = [];
    for (const g of groups) {
      if (!Array.isArray(g)) continue;
      for (const item of g) {
        const name = typeof item === "string" ? item : (item.name || item.title || "");
        if (!name) continue;
        const n = name.toLowerCase();
        if (words.some(w => n.includes(w) || w.includes(n))) found.push(item);
        if (found.length >= 5) break;
      }
      if (found.length >= 5) break;
    }
    if (found.length) {
      const lines = found.map(x => {
        const name = typeof x === "string" ? x : (x.name || x.title);
        const desc = typeof x === "string" ? "" : (x.desc || x.description || x.summary || "");
        return `**${name}**${desc ? " — " + String(desc).slice(0, 260) : ""}`;
      });
      return `From the local library index:\n\n${lines.join("\n\n")}\n\nThis is the offline built-in assistant. Configure an OpenAI-compatible endpoint in Settings → AI for full model answers.`;
    }
    return `I'm the offline built-in assistant. Your question is about “${tail.slice(0, 140).replace(/\s+/g, " ")}”.\n\nThe bundled library, reader, writing workspace, local voice, and shared Network all work without a model endpoint. To enable full generated answers and illustrations, set a text endpoint in Settings → AI or in config.js.`;
  }
  function generateText(opts) {
    const o = typeof opts === "string" ? { instruction: opts } : (opts || {});
    const cfg = config();
    const startWith = o.startWith || "";
    const stops = (o.stopSequences || []).filter(Boolean);
    const emit = o.onChunk || (() => {});
    let stopped = false;
    const p = (async () => {
      await loadIndex();
      let full = "";
      if (cfg.textEndpoint) {
        try {
          const r = await fetch(cfg.textEndpoint.replace(/\/+$/, "") + "/chat/completions", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ model: "builtin", messages: [{ role: "user", content: String(o.instruction || "") }], stream: true }),
          });
          if (!r.ok) throw new Error("Text endpoint returned HTTP " + r.status);
          const reader = r.body.getReader(), dec = new TextDecoder();
          let buf = "";
          while (!stopped) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += dec.decode(value, { stream: true });
            const lines = buf.split("\n"); buf = lines.pop() || "";
            for (const line of lines) {
              const l = line.trim();
              if (!l.startsWith("data:")) continue;
              const data = l.slice(5).trim();
              if (data === "[DONE]") break;
              try {
                const j = JSON.parse(data);
                const d = j.choices && j.choices[0] && (j.choices[0].delta || j.choices[0].message);
                const t = d && d.content || "";
                if (t) { full += t; emit({ textChunk: t }); }
              } catch (e) { /* partial */ }
            }
            if (stops.some(s => full.includes(s))) break;
          }
          if (reader.cancel) await reader.cancel().catch(() => {});
          return full;
        } catch (e) {
          full = `Couldn't reach the configured text endpoint (${e.message}). Using the offline built-in assistant instead.\n\n` + localAnswer(o.instruction);
        }
      } else {
        full = localAnswer(o.instruction);
      }
      const text = startWith + full;
      let cut = text.length;
      for (const s of stops) { const i = text.indexOf(s, startWith.length); if (i >= 0 && i < cut) cut = i; }
      const out = text.slice(0, cut);
      const step = 48;
      for (let i = startWith.length; i < out.length && !stopped; i += step) {
        emit({ textChunk: out.slice(i, i + step) });
        await new Promise(r => setTimeout(r, 12));
      }
      return out;
    })();
    p.stop = () => { stopped = true; };
    return p;
  }

  /* ---------- built-in image studio (offline procedural illustration) ---------- */
  function hashStr(s) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
    return h;
  }
  async function generateImage(req) {
    const o = typeof req === "string" ? { prompt: req } : (req || {});
    const cfg = config();
    const seed = Number.isFinite(Number(o.seed)) ? Number(o.seed) : (hashStr(String(o.prompt || "")) % 1000000);
    if (cfg.imageEndpoint) {
      try {
        const r = await fetch(cfg.imageEndpoint.replace(/\/+$/, "") + "/images/generations", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model: "builtin", prompt: String(o.prompt || ""), size: o.resolution || "512x768", n: 1 }),
        });
        if (r.ok) {
          const j = await r.json();
          const item = j && j.data && j.data[0];
          const url = item && (item.b64_json ? "data:image/png;base64," + item.b64_json : item.url);
          if (url) {
            const blob = url.startsWith("data:") ? dataUrlToBlob(url) : await fetch(url).then(x => x.blob());
            return { dataUrl: await blobToDataUrl(blob), inputs: { prompt: o.prompt, seed } };
          }
        }
      } catch (e) { /* offline fallback */ }
    }
    // Offline illustrated title card — deterministic, no network.
    const [w, h] = String(o.resolution || "512x768").split("x").map(Number);
    const W = w > 0 ? w : 512, H = h > 0 ? h : 768;
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = c.getContext("2d");
    const hue = seed % 360;
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, `hsl(${hue} 26% 9%)`);
    bg.addColorStop(0.55, `hsl(${(hue + 24) % 360} 22% 16%)`);
    bg.addColorStop(1, `hsl(${(hue + 42) % 360} 30% 7%)`);
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    // Soft candle glow
    const glow = g.createRadialGradient(W * 0.5, H * 0.38, 10, W * 0.5, H * 0.38, W * 0.8);
    glow.addColorStop(0, `hsla(${(hue + 35) % 360} 85% 70% / 0.28)`);
    glow.addColorStop(1, "transparent");
    g.fillStyle = glow; g.fillRect(0, 0, W, H);
    // Framed border
    g.strokeStyle = `hsla(${(hue + 35) % 360} 70% 72% / 0.55)`;
    g.lineWidth = 2; g.strokeRect(18, 18, W - 36, H - 36);
    g.lineWidth = 1; g.strokeRect(26, 26, W - 52, H - 52);
    // Sigil rings
    g.save(); g.translate(W / 2, H * 0.38);
    for (let r = 40; r <= 130; r += 30) {
      g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2);
      g.strokeStyle = `hsla(${(hue + 35) % 360} 70% 75% / ${0.42 - r / 500})`; g.stroke();
    }
    g.rotate((seed % 360) * Math.PI / 180);
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4, r = i % 2 ? 66 : 116;
      const x = Math.cos(a) * r, y = Math.sin(a) * r;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.closePath(); g.strokeStyle = `hsla(${(hue + 35) % 360} 80% 78% / 0.5)`; g.stroke();
    g.restore();
    // Caption from prompt
    const words = String(o.prompt || "A scene in Westeros").replace(/\s+/g, " ").trim().split(" ");
    let line = "", lines = [];
    for (const word of words) {
      if ((line + " " + word).trim().length > 34) { lines.push(line); line = word; } else line = (line + " " + word).trim();
      if (lines.length >= 3) break;
    }
    if (line && lines.length < 3) lines.push(line);
    g.textAlign = "center"; g.fillStyle = "rgba(246,238,220,0.92)";
    g.font = `600 ${Math.max(16, Math.round(W / 22))}px Georgia, serif`;
    lines.forEach((l, i) => g.fillText(l.slice(0, 40), W / 2, H * 0.68 + i * Math.round(W / 16)));
    g.font = `${Math.max(10, Math.round(W / 48))}px system-ui, sans-serif`;
    g.fillStyle = "rgba(246,238,220,0.55)";
    g.fillText(`Offline studio · seed ${seed}`, W / 2, H - 44);
    return { dataUrl: c.toDataURL("image/png"), inputs: { prompt: o.prompt, seed } };
  }

  /* ---------- CORS-aware fetch ---------- */
  async function superFetch(url, opts) {
    const cfg = config();
    const u = String(url || "");
    if (cfg.corsProxy && /^https?:\/\//i.test(u) && !u.startsWith(location.origin)) {
      return fetch(cfg.corsProxy + encodeURIComponent(u), opts);
    }
    return fetch(u, opts);
  }

  /* ---------- WebSocket RPC ---------- */
  function createServerSocket() {
    const cfg = config();
    const url = cfg.serverUrl || ((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/rpc");
    const listeners = new Map();
    const pending = new Map();
    let seq = 0, ws = null;
    const dispatch = (type, ev) => { for (const f of [...(listeners.get(type) || [])]) { try { f(ev); } catch (e) {} } };
    const sock = {
      readyState: 0,
      addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
      removeEventListener(type, fn) { const s = listeners.get(type); if (s) s.delete(fn); },
      dispatchEvent(ev) { dispatch(ev.type, ev); return true; },
      close(code, reason) { if (ws) ws.close(code, reason); },
      rpc: new Proxy({}, {
        get: (_, method) => data => new Promise((resolve, reject) => {
          const id = ++seq;
          pending.set(id, { resolve, reject });
          const send = () => {
            if (!ws || ws.readyState !== 1) { pending.delete(id); reject(new Error("Socket is not open.")); return; }
            try { ws.send(JSON.stringify({ id, method: String(method), data })); }
            catch (e) { pending.delete(id); reject(e); }
          };
          if (ws && ws.readyState === 1) send();
          else if (ws && ws.readyState === 0) {
            let done = false;
            const go = () => { if (done) return; done = true; clearTimeout(t); send(); };
            const t = setTimeout(go, 15000);
            ws.addEventListener("open", go, { once: true });
          }
          else reject(new Error("Socket is not connected."));
        }),
      }),
    };
    try { ws = new WebSocket(url); } catch (e) { setTimeout(() => dispatch("error", e), 0); return sock; }
    ws.addEventListener("open", () => { sock.readyState = 1; dispatch("open", { type: "open" }); });
    ws.addEventListener("message", ev => {
      let msg; try { msg = JSON.parse(ev.data); } catch (e) { return; }
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(String(msg.error)));
      else p.resolve(msg.result);
    });
    ws.addEventListener("close", ev => {
      sock.readyState = 3;
      for (const p of pending.values()) p.reject(new Error("Socket closed."));
      pending.clear();
      dispatch("close", { type: "close", code: ev.code || 1006, reason: ev.reason || "" });
    });
    ws.addEventListener("error", ev => dispatch("error", { type: "error", error: ev }));
    return sock;
  }

  window.root = { kv, uploadPlugin, generateText, generateImage, superFetch, createServerSocket };
  globalThis.root = window.root;
})();
