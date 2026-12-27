/* fic-import.js — the "Post a fanfic" intake: ZIP, PDF, DOCX, HTML, EPUB, MD, TXT, or a Built-in
   generator URL, turned into one markdown story text (chapters as `# Title` headings) plus metadata.
   Everything is auto-arranged (natural file order inside an archive), auto-segregated (one heading per
   chapter) and auto-generated (title / pen name / fandoms guessed from the document). The URL path is the
   "online" mode: the page is fetched through the super-fetch proxy and converted the same way.
   No dependencies: ZIP/DOCX/EPUB reuse epub.js's zip reader, PDF streams inflate with DecompressionStream. */
import { blocksOf, readZipDirectory, zipRead, parseEpub } from "./epub.js";
import { splitFanficText, countWords } from "./writer.js";
import { fandomList } from "./fanfic-tags.js";
import { saveMediaFile, mediaToken } from "./media.js";

const td = new TextDecoder("utf-8");
const clean = s => String(s || "").replace(/\s+/g, " ").trim();
const stripExt = n => String(n || "").split(/[\\/]/).pop().replace(/\.[^.]+$/, "");
const prettyName = n => stripExt(n).replace(/[_\-]+/g, " ").replace(/\s+/g, " ").trim();
const cmpNat = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
const textToMd = t => String(t || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
const blocksToMd = blocks => blocks.map(b => (b.m ? b.m : b.h ? "# " + clean(b.h) : String(b.p || "").trim())).filter(Boolean).join("\n\n");
const chaptersToMd = chapters => (chapters || []).map((c, i) => `# ${clean(c.t) || "Chapter " + (i + 1)}\n\n${String(c.x || "").trim()}`).join("\n\n\n");

/* ---------- the guesswork: title / pen name / fandoms ---------- */
const FANDOM_HINTS = [
  ["a song of ice and fire", /\b(?:a song of ice and fire|asoiaf)\b/i],
  ["game of thrones (tv)", /\bgame of thrones\b/i],
  ["game of thrones (tv)", /\b(?:GoT|GOT)\b/],                             // "got" is an ordinary word — only the acronym counts
  ["house of the dragon (tv)", /\b(?:house of the dragon|hotd)\b/i],
  ["tales of dunk and egg", /\b(?:tales of dunk (?:and|&) egg|dunk (?:and|&) egg|a knight of the seven kingdoms)\b/i],
  ["fire & blood", /\b(?:fire (?:&|and) blood)\b/i],
  ["the world of ice and fire", /\b(?:the world of ice and fire|twoiaf)\b/i],
];
/* enough canon proper nouns and the story is almost certainly set in Westeros (never counts weather words) */
const CANON_HINTS = [
  "jon snow", "daenerys", "arya", "sansa", "tyrion", "jaime", "cersei", "stannis", "joffrey", "brienne", "theon",
  "rhaenyra", "alicent", "viserys", "aegon", "rhaenys", "corlys", "drogon", "khal drogo", "melisandre", "davos",
  "winterfell", "king's landing", "kings landing", "night's watch", "nights watch", "iron throne", "seven kingdoms",
  "westeros", "essos", "valyria", "valyrian", "direwolf", "white walker", "dothraki", "braavos", "lannister",
  "targaryen", "baratheon", "greyjoy", "tyrell", "arryn", "tully", "bolton", "clegane", "manderly", "dragonstone",
  "harrenhal", "oldtown", "meereen", "pentos", "volantis", "casterly rock", "highgarden", "wildlings",
  "red keep", "faceless men", "many-faced god", "drowned god", "lord of light", "azhor ahai", "dance of the dragons",
];
const CANON_RE = new RegExp("\\b(?:" + CANON_HINTS.map(h => h.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+")).join("|") + ")\\b", "gi");
const CANON_CASED = /\bThe\s+Wall\b/g;      // capitalised only — an ordinary “the wall” in prose is not Westeros
export function detectFandoms(text) {
  const s = String(text || "").slice(0, 400000);
  const hits = FANDOM_HINTS.filter(([, re]) => re.test(s)).map(([canon]) => canon);
  if (hits.length) return fandomList(hits);
  const names = new Set((s.match(CANON_RE) || []).map(x => x.toLowerCase().replace(/\s+/g, " ")));
  for (const m of s.match(CANON_CASED) || []) names.add(m.toLowerCase().replace(/\s+/g, " "));
  return names.size >= 3 ? fandomList(["a song of ice and fire"]) : [];
}
function titleFromName(name) {
  return prettyName(name)
    .replace(/\s*\((?:final|draft|copy|v?\d+|1)\)\s*$/i, "")
    .replace(/\s*\b(?:final|draft|fanfic|fic|story)\b\s*$/i, "")
    .replace(/\s+/g, " ").trim();
}

/* ---------- shared ending: any text → the finished document ---------- */
function finish(text, { title = "", author = "", name = "", source = "txt" } = {}) {
  const md = textToMd(text);
  if (md.replace(/[#*\s_–—\-]/g, "").length < 20) throw new Error("There's no readable story text in that file.");
  const sp = splitFanficText(md);
  const chapters = (sp.chapters || []).filter(c => c.x && c.x.trim());
  if (!chapters.length) throw new Error("There's no readable story text in that file.");
  return {
    text: md,
    chapters: chapters.length,
    words: chapters.reduce((n, c) => n + countWords(c.x), 0),
    title: clean(title) || sp.title || titleFromName(name),
    author: clean(author) || sp.author || "",
    fandoms: detectFandoms(md),
    source,
  };
}

/* ---------- HTML ---------- */
const CHROME_SEL = "script,style,noscript,svg,nav,header,footer,aside,form,button,select,input,textarea,iframe,template,link,meta,canvas,video,audio";
const CHROME_WORDS = /^(?:create|log ?in|sign ?up|sign ?in|explore|home|about|privacy|terms|contact|community|generators?|search|menu|share|next|previous|close|open|edit|copy|download|upload|subscribe|newsletter|follow(?: us)?|cookies?|accept(?: all)?|all rights reserved|advertisement)$/i;
async function htmlToDoc(html, resolveSrc = null, base = "") {
  const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
  const rs = resolveSrc && base ? (src, el) => resolveSrc(src, el, base) : resolveSrc;
  const pick = sel => { const el = doc.querySelector(sel); return el ? clean(el.getAttribute("content") || el.textContent || "") : ""; };
  const title = pick("title") || clean((doc.querySelector("h1") || {}).textContent || "");
  const author = clean((doc.querySelector('meta[name="author"], meta[property="article:author"]') || {}).content || "");
  doc.querySelectorAll(CHROME_SEL).forEach(el => el.remove());
  doc.querySelectorAll("[class],[id]").forEach(el => {
    const key = (el.getAttribute("class") || "") + " " + (el.getAttribute("id") || "");
    if (/(^|[\s_-])(nav|navbar|menu|sidebar|footer|header|banner|advert|ads?|adsense|comments?|disqus|cookie|share|social|toolbar|breadcrumbs?|pagination|related)([\s_-]|$)/i.test(key)) el.remove();
  });
  let blocks = [];
  const main = doc.querySelector("#output, #content, main, article, .output, .entry, .entry-content, .post, #main");
  if (main) blocks = await blocksOf(main.outerHTML, rs);
  if (blocksToMd(blocks).replace(/\s/g, "").length < 200) blocks = await blocksOf((doc.body || doc.documentElement).outerHTML, rs);
  // a scrape picks up the site's own buttons and labels too — drop the obvious ones
  blocks = blocks.filter(b => {
    const t = b.p ? b.p : b.h;
    if (b.h) return clean(t).length > 2;
    if (CHROME_WORDS.test(clean(t))) return false;
    return true;
  });
  return { blocks, title, author };
}

/* ---------- DOCX ---------- */
async function parseDocx(buf, name) {
  const dir = readZipDirectory(buf);
  const body = dir.get("word/document.xml");
  if (!body) throw new Error("That DOCX has no document body.");
  const xml = td.decode(await zipRead(buf, body));
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  let title = "", author = "";
  const coreEntry = dir.get("docProps/core.xml");
  if (coreEntry) {
    const core = new DOMParser().parseFromString(td.decode(await zipRead(buf, coreEntry)), "application/xml");
    const pick = re => { for (const el of core.getElementsByTagName("*")) if (re.test(el.tagName)) return clean(el.textContent); return ""; };
    title = pick(/(?:^|:)title$/i); author = pick(/(?:^|:)creator$/i);
  }
  const out = [];
  for (const p of doc.getElementsByTagName("w:p")) {
    const stEl = p.getElementsByTagName("w:pStyle")[0];
    const style = stEl ? (stEl.getAttribute("w:val") || stEl.getAttribute("val") || "") : "";
    let txt = "";
    for (const node of p.getElementsByTagName("*")) {
      const tag = node.tagName.toLowerCase();
      if (tag === "w:t" || tag === "t") txt += node.textContent;
      else if (tag === "w:tab" || tag === "tab") txt += " ";
      else if (tag === "w:br" || tag === "br" || tag === "w:cr" || tag === "cr") txt += "\n";
    }
    const t = txt.replace(/[ \t]+/g, " ").trim();
    if (!t) continue;
    const isHead = /^(?:heading\s*[1-6]|title|subtitle|header|berschrift\s*\d)$/i.test(style);
    out.push(isHead ? "# " + t.replace(/\s+/g, " ") : t);
  }
  if (!out.length) throw new Error("That DOCX is empty.");
  return { md: out.join("\n\n"), title, author };
}

/* ---------- PDF ---------- */
const latin1 = bytes => {
  let s = "";
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + CH, bytes.length)));
  return s;
};
async function inflate(bytes, fmt) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(fmt));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
function decodePdfBytes(str) {
  if (str.charCodeAt(0) === 0xfe && str.charCodeAt(1) === 0xff) {
    let out = "";
    for (let i = 2; i + 1 < str.length; i += 2) out += String.fromCharCode((str.charCodeAt(i) << 8) | str.charCodeAt(i + 1));
    return out;
  }
  return str;
}
function pdfString(src, start) {
  let i = start + 1, depth = 1, out = "";
  while (i < src.length && depth > 0) {
    const c = src[i];
    if (c === "\\") {
      const n = src[i + 1];
      if (n === "n" || n === "r") { out += "\n"; i += 2; }
      else if (n === "t") { out += " "; i += 2; }
      else if (n === "b" || n === "f") { i += 2; }
      else if (n === "(" || n === ")" || n === "\\") { out += n; i += 2; }
      else if (n === "\n" || n === "\r") { i += 2; }
      else if (/[0-7]/.test(n || "")) {
        let oct = n, k = i + 2;
        while (oct.length < 3 && /[0-7]/.test(src[k])) { oct += src[k]; k++; }
        out += String.fromCharCode(parseInt(oct, 8) || 32); i = k;
      } else { out += n || ""; i += 2; }
      continue;
    }
    if (c === "(") { depth++; out += c; i++; continue; }
    if (c === ")") { depth--; if (depth > 0) out += c; i++; continue; }
    out += c; i++;
  }
  return { text: decodePdfBytes(out), next: i };
}
function hexPdfString(h) {
  const hex = h.replace(/[^0-9a-f]/gi, "");
  let out = "";
  for (let i = 0; i + 1 < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
  return decodePdfBytes(out);
}
/* walks a content stream: collects shown strings, turns text-positioning operators into line breaks */
function pdfStreamLines(src) {
  const lines = [];
  let line = "";
  const flush = () => { const t = clean(line); if (t) lines.push(t); line = ""; };
  let operands = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === "%") { while (i < n && src[i] !== "\n" && src[i] !== "\r") i++; continue; }
    if (c === "(") { const r = pdfString(src, i); operands.push({ s: r.text }); i = r.next; continue; }
    if (c === "[" || c === "]") { i++; continue; }
    if (c === "<") {
      if (src[i + 1] === "<") { operands = []; i += 2; continue; }
      const end = src.indexOf(">", i);
      if (end < 0) break;
      operands.push({ s: hexPdfString(src.slice(i + 1, end)) }); i = end + 1; continue;
    }
    if (c === ">" && src[i + 1] === ">") { operands = []; i += 2; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9+\-.]/.test(c)) {
      let j = i;
      while (j < n && /[0-9+\-.]/.test(src[j])) j++;
      const num = Number(src.slice(i, j));
      operands.push({ n: Number.isFinite(num) ? num : 0 });
      i = j; continue;
    }
    if (/[A-Za-z*'"]/.test(c)) {
      let j = i;
      while (j < n && /[A-Za-z0-9*'"]/.test(src[j])) j++;
      const op = src.slice(i, j); i = j;
      if (op === "Tj" || op === "TJ" || op === "'" || op === "\"") {
        if (op === "'" || op === "\"") flush();
        for (const o of operands) {
          if (o.s != null) line += o.s;
          else if (o.n != null && o.n < -180) line += " ";        // a big negative kern in TJ is a word gap
        }
        operands = [];
        continue;
      }
      if (op === "T*" || op === "Td" || op === "TD") {
        const ty = op === "T*" ? -1 : (operands.length ? (operands[operands.length - 1].n || 0) : 0);
        operands = [];
        if (op === "T*" || Math.abs(ty) > 6) flush(); else line += " ";
        continue;
      }
      if (op === "ET") { flush(); lines.push(""); operands = []; continue; }
      if (op === "BT") { operands = []; continue; }
      if (!/^(?:Tf|Tc|Tw|Tz|TL|Ts|Tr)$/.test(op)) operands = [];
      continue;
    }
    i++;
  }
  flush();
  return lines;
}
async function pdfTextOf(buf, name) {
  const raw = latin1(buf);
  const streams = [];
  const re = /stream\r?\n/g;
  let m;
  while ((m = re.exec(raw))) {
    const start = m.index + m[0].length;
    const end = raw.indexOf("endstream", start);
    if (end < 0) break;
    re.lastIndex = end + 1;
    let body = buf.subarray(start, end);
    while (body.length && (body[body.length - 1] === 10 || body[body.length - 1] === 13)) body = body.subarray(0, body.length - 1);
    const dictAt = raw.lastIndexOf("<<", m.index);
    const dict = dictAt >= 0 ? raw.slice(dictAt, m.index) : "";
    if (/\/Subtype\s*\/Image|\/Type\s*\/(?:XRef|Metadata|ObjStm)/.test(dict)) continue;
    let data = null;
    if (/\/FlateDecode/.test(dict)) {
      try { data = await inflate(body, "deflate"); } catch (e) {
        try { data = await inflate(body, "deflate-raw"); } catch (e2) { data = null; }
      }
    } else if (/\/Filter/.test(dict)) data = null;                 // image codecs / exotic filters
    else data = body;
    if (!data || !data.length) continue;
    const txt = latin1(data);
    if (/\bBT\b/.test(txt) && /(?:Tj|TJ)\b/.test(txt)) streams.push(txt);
  }
  const parts = [];
  for (const s of streams) {
    const lines = pdfStreamLines(s);
    const text = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
    if (text.replace(/\s/g, "").length > 20) parts.push(text);
  }
  const text = parts.join("\n\n");
  const visible = text.replace(/\s/g, "");
  if (visible.length < 40) throw new Error("Couldn't find readable text in that PDF — it may be scanned images.");
  const readable = (visible.match(/[A-Za-z0-9,.;:!?'"()\-]/g) || []).length / visible.length;
  if (readable < 0.55) throw new Error("That PDF's text uses an embedded font encoding this reader can't decode. Post a DOCX / EPUB / HTML version, or paste the text.");
  return text;
}

const CHAPTER_LINE = /^(?:chapter|ch\.?|chap\.?|part)\s+(?:[0-9]{1,3}|[ivxlcdm]{1,7})\b/i;
const NAMED_LINE = /^(?:prologue|epilogue|interlude|afterword|appendix)\b/i;
/* the first line already reads as a chapter title → make it a markdown heading (uniform with the rest) */
function promoteFirstHeading(text) {
  const lines = String(text || "").split("\n");
  const idx = lines.findIndex(l => l.trim());
  if (idx < 0) return text;
  const first = lines[idx].trim();
  if (/^#{1,4}\s+\S/.test(first)) return text;
  if (!CHAPTER_LINE.test(first) && !NAMED_LINE.test(first)) return text;
  const copy = lines.slice();
  copy[idx] = "# " + first;
  return copy.join("\n");
}
/* one file of a chapter-per-file archive → markdown whose first line is a `# heading` */
function normaliseChapterFile(it) {
  const promoted = promoteFirstHeading(it.text);
  if (promoted !== it.text) return promoted;
  const first = (it.text.split("\n").find(l => l.trim()) || "").trim();
  if (/^#{1,4}\s+\S/.test(first)) return it.text;
  if (CHAPTER_LINE.test(first) || NAMED_LINE.test(first)) return promoted;
  return `# ${prettyName(it.name)}\n\n${it.text}`;
}

/* ---------- ZIP ---------- */
async function parseZip(buf, name, depth = 0) {
  const dir = readZipDirectory(buf);
  const names = [...dir.keys()].filter(n => !n.endsWith("/") && !/(^|\/)(?:__MACOSX|\.DS_Store|Thumbs\.db)/i.test(n));
  const find = re => names.slice().sort(cmpNat).find(n => re.test(n));
  const read = n => zipRead(buf, dir.get(n));
  const epubN = find(/\.epub$/i);
  if (epubN) { const ep = await parseEpub(await read(epubN), epubN); return { md: chaptersToMd(ep.chapters), title: ep.title, author: ep.author }; }
  const docxN = find(/\.docx$/i);
  if (docxN) return await parseDocx(await read(docxN), docxN);
  const pdfN = find(/\.pdf$/i);
  if (pdfN) return { md: await pdfTextOf(await read(pdfN), pdfN), title: "", author: "" };
  if (depth < 2) {
    const zipN = find(/\.zip$/i);
    if (zipN) return await parseZip(await read(zipN), zipN, depth + 1);
  }
  const textNames = names.filter(n => /\.(?:txt|text|md|markdown|html?|xhtml)$/i.test(n)).sort(cmpNat);
  const items = [];
  const mediaCache = new Map();
  let mediaCount = 0;
  const resolveSrc = async (src, el, fileDir) => {
    const raw = decodeURIComponent(String(src || "").split("#")[0].trim());
    if (/^[a-z]+:\/\//i.test(raw) || /^data:/i.test(raw)) return raw;
    const parts = ((fileDir || "") + raw).split("/");
    const stack = [];
    for (const p of parts) { if (p === "..") stack.pop(); else if (p !== "." && p !== "") stack.push(p); }
    const path = stack.join("/");
    if (mediaCache.has(path)) return mediaCache.get(path);
    const entry = dir.get(path);
    if (!entry || mediaCount >= 60) return "";
    const type = (/\.gif$/i.test(path) ? "image/gif" : /\.png$/i.test(path) ? "image/png" : /\.webp$/i.test(path) ? "image/webp" : /\.jpe?g$/i.test(path) ? "image/jpeg" : "");
    if (!type) return "";
    mediaCount++;
    try {
      const rec = await saveMediaFile(new Blob([await read(path)], { type }), { maxDim: 1200 });
      const tok = mediaToken(rec);
      mediaCache.set(path, tok);
      return tok;
    } catch (e) { return ""; }
  };
  for (const n of textNames) {
    let raw = "";
    try { raw = td.decode(await read(n)); } catch (e) { continue; }
    const fd = n.includes("/") ? n.slice(0, n.lastIndexOf("/") + 1) : "";
    raw = /\.(?:html?|xhtml)$/i.test(n) ? blocksToMd((await htmlToDoc(raw, resolveSrc, fd)).blocks) : textToMd(raw);
    if (raw.replace(/\s/g, "").length < 40) continue;
    items.push({ name: n, text: raw });
  }
  if (!items.length) throw new Error("Nothing readable inside that ZIP — it holds no EPUB, DOCX, PDF, HTML, MD or TXT.");
  if (items.length === 1) return { md: normaliseChapterFile(items[0]), title: "" };
  const md = items.map(normaliseChapterFile).join("\n\n\n");
  return { md, title: "" };
}

/* ---------- Web page URL ---------- */
export function normalizeUrl(raw) {
  let s = String(raw || "").trim();
  if (!s) throw new Error("Paste a story URL first.");
  if (!/^https?:\/\//i.test(s)) {
    if (!/^[\w-]+\.[\w.-]+(?:\/|$)/.test(s)) throw new Error("That doesn't look like a URL.");
    s = "https://" + s;
  }
  return s;
}
export async function extractUrl(rawUrl) {
  const url = normalizeUrl(rawUrl);
  let u;
  try { u = new URL(url); } catch (e) { throw new Error("That doesn't look like a URL."); }
  const sf = (typeof window !== "undefined" && window.root && window.root.superFetch) || null;
  let res;
  try { res = await (sf || fetch.bind(globalThis))(url); }
  catch (e) { throw new Error("Couldn't fetch that page" + (e && e.message ? " (" + e.message + ")" : "") + "."); }
  if (!res || !res.ok) throw new Error(`That page answered ${res ? res.status : "nothing"}.`);
  const ct = (res.headers && res.headers.get && res.headers.get("content-type") || "").toLowerCase();
  const body = await res.text();
  const host = u.hostname + (u.pathname && u.pathname !== "/" ? u.pathname : "");
  const doc = /html/.test(ct) || /<(?:html|body|div|p|h[1-6])[\s>]/i.test(body.slice(0, 3000))
    ? await htmlToDoc(body, src => (/^https?:\/\//i.test(src) ? src : new URL(src, u).href))
    : { blocks: [{ p: textToMd(body) }], title: "", author: "" };
  return finish(blocksToMd(doc.blocks), { title: doc.title, author: doc.author, name: host, source: "url" });
}

/* ---------- entry: any uploaded file ---------- */
const isPK = b => b.length > 3 && b[0] === 0x50 && b[1] === 0x4b;
const isPdf = b => b.length > 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;
export const IMPORT_ACCEPT = ".zip,.pdf,.docx,.epub,.html,.htm,.md,.markdown,.txt,application/pdf,application/zip,application/epub+zip,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/html,text/markdown,text/plain";

export async function extractFile(file) {
  const name = (file && file.name) || "story";
  const ext = (name.match(/\.([a-z0-9]+)$/i) || [, ""])[1].toLowerCase();
  const buf = new Uint8Array(await file.arrayBuffer());
  if (isPdf(buf) || ext === "pdf") return finish(await pdfTextOf(buf, name), { name, source: "pdf" });
  if (isPK(buf)) {
    const dir = readZipDirectory(buf);
    if (dir.has("META-INF/container.xml") || ext === "epub") {
      const ep = await parseEpub(buf, name);
      return finish(chaptersToMd(ep.chapters), { title: ep.title, author: ep.author, name, source: "epub" });
    }
    if (dir.has("word/document.xml") || ext === "docx") {
      const d = await parseDocx(buf, name);
      return finish(d.md, { title: d.title, author: d.author, name, source: "docx" });
    }
    const z = await parseZip(buf, name);
    return finish(z.md, { title: z.title, author: z.author, name, source: "zip" });
  }
  const raw = td.decode(buf);
  const looksHtml = /^(?:html?|xhtml|xml)$/.test(ext) || /<(?:html|body|div|p|h[1-6]|br)\b/i.test(raw.slice(0, 4000));
  if (looksHtml) {
    const d = await htmlToDoc(raw);
    return finish(blocksToMd(d.blocks), { title: d.title, author: d.author, name, source: "html" });
  }
  return finish(promoteFirstHeading(raw), { name, source: ext || "txt" });
}
