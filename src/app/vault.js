/* vault.js — promoted from night/vault/index.js. one file that holds everything you made here, and can put it all back.
   The library keeps its state in two places: IndexedDB key-value store folders (stories, personal tags, accounts,
   read state) and the localStorage config blob (preferences, AI settings). A vault snapshot captures
   both, names each part, and carries a SHA-256 over the canonical body, so a backup restored months
   later either matches exactly or tells you it was tampered with / truncated.

   createVault({ kv, cfg, parts }) → { snapshot(), verify(snap), diff(a, b), restore(snap), prune(list) }
     kv     the root.kv object (all folders under kv.<name>)
     cfg    { all(), set(key, value) } — the app's config store (core.cfg)
     parts  { stories: "icefireBooks", tags: "icefireTags", accounts: "icefireAccounts", … }
   Pure helpers: canonical(obj), digest(obj) (SHA-256 hex), diffSnapshots(a, b), pruneSnapshots(list, keep) */

export function canonical(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v === undefined ? null : v);
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  return "{" + Object.keys(v).sort().map(k => JSON.stringify(k) + ":" + canonical(v[k])).join(",") + "}";
}
const enc = new TextEncoder();
export async function digest(v) {
  const data = enc.encode(typeof v === "string" ? v : canonical(v));
  if (globalThis.crypto && crypto.subtle && crypto.subtle.digest) {
    const buf = await crypto.subtle.digest("SHA-256", data);
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
  }
  /* fallback: 64-bit FNV pairs, only if Web Crypto is missing */
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (const b of data) { h1 = (h1 ^ b) * 0x01000193 >>> 0; h2 = (h2 + b) * 0x85ebca6b >>> 0; }
  return ("fnv" + h1.toString(16) + h2.toString(16)).padEnd(16, "0");
}

export async function readFolder(kv, name) {
  const out = {};
  try {
    const f = kv && kv[name];
    if (!f) return out;
    for (const k of await f.keys()) out[String(k)] = await f.get(k);
  } catch (e) { /* folder unavailable */ }
  return out;
}
export async function writeFolder(kv, name, data) {
  const f = kv && kv[name]; if (!f) return { written: 0, cleared: 0 };
  let cleared = 0, written = 0;
  for (const k of await f.keys()) { if (!(String(k) in (data || {}))) { await f.delete(String(k)); cleared++; } }
  for (const [k, v] of Object.entries(data || {})) { await f.set(k, v); written++; }
  return { written, cleared };
}

export const SECRET_KEY_RE = /(api[-_.]?key|secret|password|passwd|token|credential)/i;

export function createVault(opts = {}) {
  const kv = opts.kv, cfg = opts.cfg;
  const parts = opts.parts || { stories: "icefireBooks", tags: "icefireTags", accounts: "icefireAccounts" };
  const now = opts.now || (() => Date.now());
  const store = opts.store || null;          // optional kv folder "icefireVault" holding the snapshot list
  let lastRedacted = [];

  const api = {
    async snapshot(label = "") {
      const data = {};
      const counts = {};
      for (const [name, folder] of Object.entries(parts)) {
        const d = await readFolder(kv, folder);
        data[name] = d; counts[name] = Object.keys(d).length;
      }
      const settings = {};
      const redacted = [];
      try {
        const all = cfg && cfg.all ? cfg.all() : {};
        for (const k of Object.keys(all || {}).sort()) {
          if (all[k] === undefined || all[k] === null) continue;
          // a vault is meant to be shared or handed to a backup drive: never carry API keys or passwords
          if (!opts.includeSecrets && SECRET_KEY_RE.test(k)) { redacted.push(k); continue; }
          settings[k] = all[k];
        }
      } catch (e) { /* no config store */ }
      lastRedacted = redacted;
      data.settings = settings; counts.settings = Object.keys(settings).length;
      const body = { format: "icefire-vault/1", createdAt: now(), label: String(label || "").slice(0, 80), app: opts.app || "Ice & Fire Library", redacted, parts: data };
      const sha256 = await digest(body);
      const snap = { ...body, sha256 };
      if (store) { const list = await api.list(); list.push(snap); await api.saveList(list); }
      return snap;
    },
    async verify(snap) {
      if (!snap || typeof snap !== "object") return { ok: false, reason: "not-a-vault" };
      if (snap.format !== "icefire-vault/1") return { ok: false, reason: "unknown-format" };
      const { sha256, ...body } = snap;
      const want = await digest(body);
      if (want !== sha256) return { ok: false, reason: "hash-mismatch", want, got: sha256 };
      return { ok: true, parts: Object.keys(body.parts || {}), createdAt: body.createdAt };
    },
    diff(a, b) {
      const out = { parts: {}, total: 0 };
      const names = new Set([...Object.keys((a && a.parts) || {}), ...Object.keys((b && b.parts) || {})]);
      for (const name of names) {
        const pa = (a && a.parts && a.parts[name]) || {}, pb = (b && b.parts && b.parts[name]) || {};
        const added = [], removed = [], changed = [];
        for (const k of Object.keys(pb)) { if (!(k in pa)) added.push(k); else if (canonical(pa[k]) !== canonical(pb[k])) changed.push(k); }
        for (const k of Object.keys(pa)) if (!(k in pb)) removed.push(k);
        if (added.length || removed.length || changed.length) { out.parts[name] = { added, removed, changed }; out.total += added.length + removed.length + changed.length; }
      }
      return out;
    },
    async restore(snap) {
      const v = await api.verify(snap);
      if (!v.ok) return { ok: false, reason: v.reason };
      const res = {};
      for (const [name, folder] of Object.entries(parts)) {
        if (!snap.parts || !(name in snap.parts)) continue;
        res[name] = await writeFolder(kv, folder, snap.parts[name]);
      }
      if (snap.parts && snap.parts.settings && cfg && cfg.set) {
        const cur = cfg.all ? Object.keys(cfg.all() || {}) : [];
        // a restored vault never deletes a secret it deliberately left out (your API key survives a restore)
        for (const k of cur) if (!(k in snap.parts.settings) && (opts.includeSecrets || !SECRET_KEY_RE.test(k))) cfg.set(k, undefined);
        for (const [k, val] of Object.entries(snap.parts.settings)) cfg.set(k, val);
        res.settings = { written: Object.keys(snap.parts.settings).length };
      }
      return { ok: true, restored: res };
    },
    async list() {
      if (!store) return [];
      try { const v = await store.get("vault:list"); return Array.isArray(v) ? v : []; } catch (e) { return []; }
    },
    async saveList(list) { if (store) await store.set("vault:list", pruneSnapshots(list, opts.keep || 8)); },
    async auto(label = "auto") { return api.snapshot(label); },
  };
  return api;
}

/* keep the newest `keep` snapshots, drop the oldest (never touches manual labels) */
export function pruneSnapshots(list = [], keep = 8) {
  const sorted = list.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const manual = sorted.filter(s => s.label && !/^auto/.test(s.label));
  return sorted.filter((s, i) => i < keep || manual.includes(s));
}
export function vaultSummary(snap) {
  if (!snap || !snap.parts) return null;
  const parts = {};
  for (const [k, v] of Object.entries(snap.parts)) parts[k] = Object.keys(v || {}).length;
  return { label: snap.label || "", createdAt: snap.createdAt || 0, sha256: (snap.sha256 || "").slice(0, 12) + "…", parts, bytes: canonical(snap).length };
}
