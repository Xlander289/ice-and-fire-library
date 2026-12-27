/* books-store.js — the reader's book library.
   1. Built-in books: Markdown chapters inside each volume folder (src/ASOIAF/Main_series/Vol_N_.../text/),
      indexed by src/books/index.json. Chapters are fetched lazily, one file at a time.
   2. Books the user imports (EPUB/TXT): stored only on this device via IndexedDB key-value store (IndexedDB). */
import { toast, jget } from "./core.js";
import { netBook, netChapterText, netBundleChapters, NET } from "./net.js";
import { getPinnedBundle, reportProgress } from "./cloud-vault.js";
import { nsfwInfo } from "./fanfic-tags.js";

const folder = () => root.kv.icefireBooks;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

let builtinP = null;
export async function builtinIndex() {
  if (!builtinP) builtinP = jget("src/books/index.json").then(j => j.books || []).catch(() => []);
  return builtinP;
}

let stamp = 0;           // bumps whenever the local library changes (the tag vocabulary keys on it)
export const booksStamp = () => stamp;

let localMetas = null;   // id -> meta (user imports)
const manifests = new Map();
let progP = null;        // id -> {lastChapter, lastPct, lastAt}
async function progressMap() {
  if (!progP) {
    progP = (async () => {
      const map = {};
      try { for (const k of await folder().keys()) if (k.startsWith("p:")) { const v = await folder().get(k); if (v) map[k.slice(2)] = v; } } catch (e) { /* storage unavailable */ }
      return map;
    })();
  }
  return progP;
}

export async function listBooks(force = false) {
  const built = await builtinIndex();
  if (!localMetas || force) {
    const metas = [];
    try {
      for (const k of await folder().keys()) if (k.startsWith("m:")) { const m = await folder().get(k); if (m) metas.push(m); }
    } catch (e) { console.warn("kv read failed", e); }
    localMetas = Object.fromEntries(metas.map(m => [m.id, m]));
  }
  const prog = await progressMap();
  const all = [
    ...built.map(b => ({ ...b, builtIn: true, words: b.words || Math.round((b.chars || 0) / 6) })),
    ...Object.values(localMetas),
  ].map(b => {
    const p = prog[b.id] || {};
    return { ...b, lastChapter: p.lastChapter || b.lastChapter || 0, lastPct: p.lastPct || 0, lastAt: p.lastAt || 0 };
  });
  return all.sort((a, b) => (b.lastAt - a.lastAt) || ((a.builtIn ? 0 : 1) - (b.builtIn ? 0 : 1)));
}

/** Fanfic fields that live on the stored record besides the chapter text (the writing workspace uses these). */
const STORY_KEYS = ["fandom", "fandoms", "rating", "adult", "status", "tags", "coverLocal", "bible", "outline", "cats", "goal", "snapshots", "wordsByDay", "lastChId", "postedAt"];

/** Returns {id, title, author, builtIn, folder, chapters:[{t, pov, file, x?}]} — chapter text is loaded on demand. */
export async function getBook(id) {
  if (manifests.has(id)) return manifests.get(id);
  // Library Network stories: "net.<id>" — metadata and chapter list come from the shared server,
  // chapter text loads chapter by chapter through loadChapter().
  if (typeof id === "string" && id.startsWith("net.")) {
    let j = null;
    try { j = await NET.bundle(id.slice(4)); } catch (e) { /* offline */ }
    const bk = await netBook(id.slice(4));
    bk.bundleMeta = (j && j.bundle) || null;
    bk.coverThumb = bk.bundleMeta && bk.bundleMeta.coverThumb || "";
    bk.coverThumbHash = bk.bundleMeta && bk.bundleMeta.coverThumbHash || "";
    bk.coverFull = bk.bundleMeta && bk.bundleMeta.coverFull || "";
    bk.coverFullHash = bk.bundleMeta && bk.bundleMeta.coverFullHash || "";
    bk.loaded = false;
    manifests.set(id, bk);
    return bk;
  }
  const built = (await builtinIndex()).find(b => b.id === id);
  let book = null;
  if (built) {
    const man = await jget(built.manifest);
    book = {
      id, builtIn: true, folder: built.folder, title: man.book || built.title, author: man.author || built.author,
      chapters: (man.chapters || []).map(c => ({ t: c.title, pov: c.pov || "", file: c.file, words: c.words || 0 })),
    };
  } else {
    const rec = await folder().get("b:" + id);
    if (rec) {
      const kind = rec.kind === "fanfic" ? "fanfic" : "upload";
      book = { id, builtIn: false, kind, title: rec.title, author: rec.author || "", summary: rec.summary || "", added: rec.added || 0, updated: rec.updated || 0, chapters: (rec.chapters || []).map(c => ({ ...c, t: c.t, x: c.x })) };
      if (kind === "fanfic") for (const k of STORY_KEYS) if (rec[k] !== undefined) book[k] = rec[k];
    }
  }
  if (!book) return null;
  book.loaded = book.chapters.every(c => typeof c.x === "string");
  manifests.set(id, book);
  return book;
}

/** Text of chapter i: "## Heading" lines are sub-headings, everything else is paragraphs separated by blank lines. */
export async function loadChapter(book, i) {
  const ch = book.chapters[i];
  if (!ch) return "";
  if (typeof ch.x === "string") return ch.x;
  if (book.kind === "net") {
    if (book.bundleMeta) {
      try {
        const pin = await getPinnedBundle("net." + book.netId);
        const chapters = await netBundleChapters(book.bundleMeta, { pinnedBytes: pin });
        if (chapters && typeof chapters[i] === "string") {
          ch.x = chapters[i].replace(/^#[^\n]*\n+/, "").trim();
          ch.words = (ch.x.match(/\S+/g) || []).length;
          return ch.x;
        }
      } catch (e) { /* fall back to chapter RPC */ }
    }
    const j = await netChapterText(ch.cid);
    ch.x = String(j.text || "").replace(/^#[^\n]*\n+/, "").trim();
    if (j.words) ch.words = j.words;
    return ch.x;
  }
  const r = await fetch("src/" + book.folder + "/" + ch.file);
  if (!r.ok) throw new Error("HTTP " + r.status + " — " + ch.file);
  const md = await r.text();
  ch.x = md.replace(/^#[^\n]*\n+/, "").trim();   // drop the "# Title" line, keep body
  return ch.x;
}

export async function loadAllChapters(book) {
  const todo = book.chapters.map((c, i) => (typeof c.x === "string" ? Promise.resolve() : loadChapter(book, i)));
  await Promise.all(todo);
  book.loaded = true;
}

export async function getMeta(id) { return (await listBooks()).find(b => b.id === id) || null; }

export async function saveBook(book) {
  const id = book.id || uid();
  // an existing book keeps its id and creation time (the fanfic editor saves over the same record)
  let added = Date.now();
  let prev = null;
  if (book.id) { try { prev = await folder().get("b:" + id); if (prev && prev.added) added = prev.added; } catch (e) { /* new record */ } }
  const kind = book.kind === "fanfic" ? "fanfic" : "upload";
  const rec = { id, title: book.title, author: book.author || "", summary: book.summary || "", kind, chapters: book.chapters, added, updated: Date.now() };
  if (kind === "fanfic") {
    for (const k of STORY_KEYS) {
      const v = book[k] !== undefined ? book[k] : (prev ? prev[k] : undefined);
      if (v !== undefined) rec[k] = v;      // keeps the whole workspace record: bible, outline, goal, snapshots…
    }
  }
  await folder().set("b:" + id, rec);
  const chars = rec.chapters.reduce((a, c) => a + (c.x || "").length, 0);
  const meta = {
    id, title: rec.title, author: rec.author, summary: rec.summary, kind, chapters: rec.chapters.length, added, updated: rec.updated,
    chars, words: chars ? Math.round(chars / 6) : 0, source: book.source || "",
  };
  if (kind === "fanfic") {
    Object.assign(meta, {
      status: rec.status || "draft", fandom: rec.fandom || "", fandoms: rec.fandoms || [], rating: rec.rating || "", adult: rec.adult || "", tags: rec.tags || [],
      coverLocal: rec.coverLocal || "", goalTotal: (rec.goal && rec.goal.total) || 0, goalDeadline: (rec.goal && rec.goal.deadline) || "",
      lastChId: rec.lastChId || "", postedAt: Number(rec.postedAt) || 0, chapterWords: rec.chapters.reduce((a, c) => a + ((String(c.x || "").match(/\S+/g) || []).length), 0),
      nsfwProse: nsfwInfo({ chapters: rec.chapters }).level,
    });
  }
  await folder().set("m:" + id, meta);
  if (localMetas) localMetas[id] = meta;
  stamp++;
  manifests.delete(id);          // next getBook() reads the fresh record (including the story workspace fields)
  return meta;
}

export async function saveProgress(id, chapter, pct) {
  const prog = await progressMap();
  const rec = { lastChapter: chapter, lastPct: pct, lastAt: Date.now() };
  prog[id] = rec;
  try { await folder().set("p:" + id, rec); } catch (e) { /* best effort */ }
  reportProgress(id, chapter, pct);
}

export async function deleteBook(id) {
  if ((await builtinIndex()).some(b => b.id === id)) { toast("This book ships with the library — it can't be deleted.", true); return; }
  try { await folder().delete("b:" + id); await folder().delete("m:" + id); } catch (e) { toast("Couldn't delete the book", true); return; }
  await folder().delete("p:" + id).catch(() => {});
  if (localMetas) delete localMetas[id];
  stamp++;
  manifests.delete(id);
}
export function storageAvailable() {
  try { return !!(root.kv && root.kv.icefireBooks); } catch (e) { return false; }
}
