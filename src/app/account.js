/* account.js — a local-only account: profile, avatar/banner and a salted password hash.
   Everything is stored in this browser (IndexedDB via IndexedDB key-value store). Nothing is ever uploaded. */
import { cfg } from "./core.js";

const KEY = "profile";
const listeners = new Set();
let current = null;      // the stored profile record (even when signed out)
let signedIn = false;

export const USERNAME_RE = /^[a-z0-9_]{3,20}$/;

export const onAccount = fn => { listeners.add(fn); return () => listeners.delete(fn); };
function emit() { listeners.forEach(fn => { try { fn(); } catch (e) { /* noop */ } }); }

const folder = () => root.kv.icefireAccount;

/* ---------- hashing ---------- */
function hex(buf) { return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join(""); }
function randHex(n = 16) { const a = new Uint8Array(n); crypto.getRandomValues(a); return hex(a.buffer); }
async function derive(pass, salt) {
  const enc = new TextEncoder();
  try {
    const key = await crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: enc.encode(salt), iterations: 150000, hash: "SHA-256" }, key, 256);
    return hex(bits);
  } catch (e) {
    // Fallback for contexts without SubtleCrypto (e.g. an insecure preview frame): still salted & iterated.
    let h = 2166136261 >>> 0;
    const s = salt + ":" + pass;
    for (let r = 0; r < 5000; r++) for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i) + r; h = Math.imul(h, 16777619) >>> 0; }
    return "fnv:" + h.toString(16);
  }
}

/* ---------- state ---------- */
export async function initAccount() {
  try {
    const p = await folder().get(KEY);
    current = p || null;
    signedIn = !!p && cfg.get("account.session", null) === p.username;
  } catch (e) { current = null; signedIn = false; }
  emit();
  return signedIn ? current : null;
}
export const account = () => (signedIn ? current : null);
export const isSignedIn = () => signedIn && !!current;
export const savedProfile = () => current;
export const savedProfileExists = () => !!current;

/* ---------- auth ---------- */
export async function signUp({ username, password, displayName } = {}) {
  username = String(username || "").trim().toLowerCase();
  if (!USERNAME_RE.test(username)) throw new Error("Username must be 3–20 characters: lowercase letters, numbers or underscores.");
  if (!password || String(password).length < 6) throw new Error("Password must be at least 6 characters.");
  if (current && current.username === username) throw new Error("That username is already registered in this browser — sign in instead.");
  const salt = randHex(12);
  const profile = {
    username,
    displayName: String(displayName || "").trim().slice(0, 40) || username,
    bio: "", avatar: "", banner: "",
    passHash: await derive(password, salt), salt,
    createdAt: Date.now(),
  };
  await folder().set(KEY, profile);
  current = profile; signedIn = true;
  cfg.set("account.session", username);
  emit();
  return profile;
}

export async function signIn({ username, password } = {}) {
  username = String(username || "").trim().toLowerCase();
  if (!current) throw new Error("No account is saved in this browser yet — create one first.");
  if (current.username !== username) throw new Error("That username doesn't match the account saved in this browser.");
  const hash = await derive(password || "", current.salt || "");
  if (hash !== current.passHash) throw new Error("Wrong password.");
  try { const fresh = await folder().get(KEY); if (fresh) current = fresh; } catch (e) { /* keep */ }
  signedIn = true;
  cfg.set("account.session", username);
  emit();
  return current;
}

export function signOut() {
  signedIn = false;
  cfg.set("account.session", undefined);
  emit();
}

/* ---------- profile ---------- */
export async function updateProfile(patch = {}) {
  if (!signedIn || !current) throw new Error("Not signed in.");
  const next = { ...current, ...patch, username: current.username, passHash: current.passHash, salt: current.salt };
  next.displayName = String(next.displayName || "").trim().slice(0, 40) || next.username;
  next.bio = String(next.bio || "").slice(0, 280);
  await folder().set(KEY, next);
  current = next;
  emit();
  return next;
}

export async function deleteAccount() {
  try { await folder().delete(KEY); } catch (e) { /* already gone */ }
  signedIn = false; current = null;
  cfg.set("account.session", undefined);
  cfg.set("ai.chat", undefined);
  emit();
}

/* ---------- backup ---------- */
export function exportBackup() {
  return {
    kind: "icefire-backup", version: 1, exportedAt: new Date().toISOString(),
    settings: cfg.all(),
    account: current ? { ...current } : null,
  };
}

export async function importBackup(data) {
  if (!data || data.kind !== "icefire-backup") throw new Error("That file isn't an Ice & Fire Library backup.");
  if (data.settings && typeof data.settings === "object") cfg.replace(data.settings);
  if (data.account && data.account.username) {
    const p = {
      username: String(data.account.username).toLowerCase(),
      displayName: String(data.account.displayName || data.account.username).slice(0, 40),
      bio: String(data.account.bio || "").slice(0, 280),
      avatar: typeof data.account.avatar === "string" ? data.account.avatar : "",
      banner: typeof data.account.banner === "string" ? data.account.banner : "",
      passHash: String(data.account.passHash || ""), salt: String(data.account.salt || ""),
      createdAt: Number(data.account.createdAt) || Date.now(),
    };
    await folder().set(KEY, p);
    current = p;
    signedIn = true;
    cfg.set("account.session", p.username);
  }
  emit();
}
