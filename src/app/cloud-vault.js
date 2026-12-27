/* cloud-vault.js — per-user vault synced to username + local account passHash, with an offline outbox.
   The server only sees a salted hash of the vault key; no plaintext password leaves this browser. */
import { account, onAccount, USERNAME_RE } from "./account.js";
import { netRpc, netState, onNetChange } from "./net.js";
import { sha256Hex, cachePut, cacheGet, LIMITS } from "./cloud.js";

const folder = () => root.kv.icefireVault;
const subs = new Set();
let S = null;
let flushing = false;
let retryTimer = 0;

export const onVaultChange = fn => { subs.add(fn); return () => subs.delete(fn); };
function emit() { for (const f of [...subs]) { try { f(); } catch (e) { /* noop */ } } }
export const isOffline = () => (typeof navigator !== "undefined" && navigator.onLine === false) || netState().status !== "open";
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

async function saveState() {
  if (!S) return;
  const snap = { rev: S.rev, items: S.items.slice(), outbox: S.outbox.slice(), pending: S.pending, pins: { ...S.pins } };
  try { await folder().set("u:" + S.userId, snap); } catch (e) { /* ignore */ }
}
export function vaultInfo() {
  const outbox = S ? S.outbox : [], pending = S && S.pending ? S.pending.ops : [];
  return S ? {
    signedIn: true, userId: S.userId, rev: S.rev, items: S.items, outbox: outbox.length,
    pendingRefs: [...new Set(outbox.concat(pending).map(o => o && o.ref).filter(Boolean))],
    pins: S.pins, offline: isOffline(),
  } : { signedIn: false, userId: "", rev: 0, items: [], outbox: 0, pendingRefs: [], pins: {}, offline: isOffline() };
}
export function vaultItem(ref) { return S ? (S.items.find(x => x.ref === ref) || null) : null; }
export function isPinned(ref) { return !!(S && S.pins && S.pins[ref]); }

/** Load the isolated vault for the signed-in username. */
export async function initCloudVault() {
  const a = account();
  if (!a || !a.username || !a.passHash || !USERNAME_RE.test(a.username)) { S = null; emit(); return null; }
  const userId = (await sha256Hex("if:u2:" + a.username.toLowerCase())).slice(0, 16);
  const vaultKey = await sha256Hex("ifvault:" + a.username.toLowerCase() + ":" + a.passHash);
  if (S && S.userId === userId && S.vaultKey === vaultKey) return S;
  let rec = null;
  try { rec = await folder().get("u:" + userId); } catch (e) { /* no storage */ }
  S = {
    userId, vaultKey, rev: (rec && rec.rev) || 0,
    items: (rec && Array.isArray(rec.items)) ? rec.items : [],
    outbox: (rec && Array.isArray(rec.outbox)) ? rec.outbox : [],
    pending: (rec && rec.pending) || null,
    pins: (rec && rec.pins) || {},
  };
  emit();
  scheduleFlush(300);
  return S;
}

function queue(op) {
  if (!S) return;
  if (S.pending) S.pending.ops.push(op);
  else S.outbox.push(op);
  saveState(); emit();
  scheduleFlush(120);
}
function scheduleFlush(ms = 1200) {
  if (!S || !S.outbox.length && !S.pending) return;
  clearTimeout(retryTimer);
  retryTimer = setTimeout(() => { flushOutbox(); }, ms);
}
/** Send the current batch with a stable opId; identical retries are deduped server-side. */
export async function flushOutbox() {
  if (!S || flushing || isOffline()) return false;
  if (!S.pending && S.outbox.length) S.pending = { id: uuid(), ops: S.outbox.splice(0, 20) };
  if (!S.pending) return true;
  flushing = true;
  try {
    const j = await netRpc("vaultSync", { userId: S.userId, vaultKey: S.vaultKey, opId: S.pending.id, ops: S.pending.ops });
    const sent = S.pending.ops;
    S.pending = null;
    S.rev = j.rev;
    if (j.vault && Array.isArray(j.vault.items)) {
      const localPin = S.pins;
      const merged = j.vault.items.map(it => ({ ...it, pinned: !!(localPin[it.ref] || it.pinned) }));
      const seen = new Set(merged.map(x => x.ref));
      for (const op of sent) if (op && op.t === "save" && op.item && op.item.ref && !seen.has(op.item.ref)) {
        merged.push({ ...op.item, pinned: !!(localPin[op.item.ref] || op.item.pinned) });
        seen.add(op.item.ref);
      }
      S.items = merged;
    }
    await saveState(); emit();
    if (S.outbox.length) scheduleFlush(200);
    return true;
  } catch (e) {
    if (S && !S.outbox.length && S.pending) S.outbox = S.pending.ops.concat(S.outbox);
    if (S) { S.pending = null; await saveState(); }
    scheduleFlush(5000);
    return false;
  } finally { flushing = false; }
}

export async function saveToLibrary(item) {
  if (!S) return false;
  const ref = String(item && item.ref || "");
  if (!ref) return false;
  const clean = {
    ref, kind: item.kind || "net", title: String(item.title || "").slice(0, 90),
    author: String(item.author || "").slice(0, 40), genre: String(item.genre || "").slice(0, 40),
    coverThumb: String(item.coverThumb || ""), coverThumbHash: String(item.coverThumbHash || ""),
    coverFull: String(item.coverFull || ""), coverFullHash: String(item.coverFullHash || ""),
    bundleUrl: String(item.bundleUrl || ""), bundleHash: String(item.bundleHash || ""),
    chapters: Number(item.chapters) || 0, pinned: !!isPinned(ref),
    progress: item.progress || { ch: 0, pct: 0, at: 0 }, updated: Date.now(),
  };
  const at = S.items.findIndex(x => x.ref === ref);
  if (at >= 0) S.items[at] = { ...S.items[at], ...clean }; else S.items.push(clean);
  queue({ t: "save", ref, item: clean });
  return true;
}
export async function removeSaved(ref) {
  if (!S) return;
  S.items = S.items.filter(x => x.ref !== ref);
  delete S.pins[ref];
  await folder().delete("pin:" + S.userId + ":" + ref + ":bundle").catch(() => {});
  await folder().delete("pin:" + S.userId + ":" + ref + ":full").catch(() => {});
  queue({ t: "del", ref: String(ref) });
}
export async function reportProgress(ref, ch, pct) {
  if (!S) return;
  const it = S.items.find(x => x.ref === ref);
  if (!it) return;
  const last = it.progress || {};
  if (Math.abs((Number(pct) || 0) - (Number(last.pct) || 0)) < 4 && Date.now() - (last.at || 0) < 30000) return;
  it.progress = { ch: Number(ch) || 0, pct: Math.min(100, Math.max(0, Number(pct) || 0)), at: Date.now() };
  queue({ t: "prog", ref: String(ref), ch: it.progress.ch, pct: it.progress.pct });
}

/** Pin full compressed bundle + full-resolution cover into persistent local storage for offline reading. */
export async function downloadForOffline(item, { bundleBytes, bundleEnc, bundleHash, fullBlob, coverThumbBlob } = {}) {
  if (!S) return false;
  const ref = String(item.ref || "");
  let bytes = bundleBytes;
  if (!bytes && item.bundleUrl && !isOffline()) {
    const r = await fetch(item.bundleUrl, { mode: "cors" });
    if (r.ok) bytes = new Uint8Array(await r.arrayBuffer());
  }
  if (bytes) {
    if (item.bundleHash) {
      const h = await sha256Hex(bytes);
      if (h !== item.bundleHash) throw new Error("Bundle content hash mismatch — not pinning.");
    }
    await folder().set("pin:" + S.userId + ":" + ref + ":bundle", { bytes: bytes.buffer || bytes, enc: bundleEnc || "gzip", hash: item.bundleHash || "" });
  }
  let full = fullBlob;
  if (!full && item.coverFull && !isOffline()) {
    const r = await fetch(item.coverFull, { mode: "cors" });
    if (r.ok) full = await r.blob();
  }
  if (full) await folder().set("pin:" + S.userId + ":" + ref + ":full", { buf: await full.arrayBuffer(), type: full.type || "image/webp" });
  if (coverThumbBlob && item.coverThumb) await cachePut("thumb", item.coverThumb, item.coverThumbHash, coverThumbBlob);
  S.pins[ref] = { at: Date.now(), hasBundle: !!bytes, hasFull: !!full };
  const it = S.items.find(x => x.ref === ref);
  if (it) it.pinned = true;
  queue({ t: "pin", ref, on: true });
  return true;
}
export async function unpin(ref) {
  if (!S) return;
  delete S.pins[ref];
  await folder().delete("pin:" + S.userId + ":" + ref + ":bundle").catch(() => {});
  await folder().delete("pin:" + S.userId + ":" + ref + ":full").catch(() => {});
  const it = S.items.find(x => x.ref === ref);
  if (it) it.pinned = false;
  queue({ t: "pin", ref: String(ref), on: false });
}
export async function getPinnedBundle(ref) {
  if (!S) return null;
  return folder().get("pin:" + S.userId + ":" + ref + ":bundle").catch(() => null);
}
export async function getPinnedFull(ref) {
  if (!S) return null;
  const r = await folder().get("pin:" + S.userId + ":" + ref + ":full").catch(() => null);
  return r ? new Blob([r.buf], { type: r.type || "image/webp" }) : null;
}
export async function clearVaultDownloads() {
  if (!S) return;
  const keys = (await folder().keys().catch(() => []));
  for (const k of keys) if (k.startsWith("pin:" + S.userId + ":")) await folder().delete(k).catch(() => {});
  S.pins = {};
  for (const it of S.items) if (it.pinned) { it.pinned = false; queue({ t: "pin", ref: it.ref, on: false }); }
  emit();
}

/** Saved books + fanfics for this user; offline view shows only the vault library with badges. */
export function vaultLibrary({ offlineOnly = false } = {}) {
  if (!S) return [];
  const off = offlineOnly || isOffline();
  return S.items.map(it => ({
    ...it, downloaded: !!S.pins[it.ref], offlineReady: !!S.pins[it.ref] && !!S.pins[it.ref].hasBundle,
  })).filter(it => !off || it.downloaded);
}

let booted = false;
export function initVaultListeners() {
  if (booted) return;
  booted = true;
  onAccount(() => { initCloudVault(); });
  onNetChange(st => { if (st.status === "open" && S) scheduleFlush(200); else if (S && st.status !== "open") emit(); });
  addEventListener("online", () => { emit(); scheduleFlush(200); });
  addEventListener("offline", () => { emit(); });
  setInterval(() => { if (S && S.outbox.length) flushOutbox(); }, 20000);
}
