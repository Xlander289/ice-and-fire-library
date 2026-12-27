/* views/reader.js — the reading studio (the immersive reader, #/read/<id>/<chapter>).
   The bookshelf that used to live here is now the Books page (views/library.js) and the section itself became
   Fanfictions (views/fanfics.js); this module is the reader the whole app opens — canon volumes, uploaded books
   and your own stories all read through it. Full-screen book with its own chrome (auto-hiding bars), Aa typography
   sheet (theme, typeface, size, spacing, margins, brightness, justify, indentation, drop cap), contents, in-book
   search with highlighted hits, highlights/notes/bookmarks, read-aloud with paragraph highlighting and speed
   control, progress scrubber, time-left estimates — plus the reading tools panel: X-Ray name cards, focus mode,
   auto-scroll, ambience, book tags, Markdown export and reading insights. */
import { esc, href, $, $$, cfg, toast, clamp, READER, debounce, bookData, slug } from "../core.js";
import { ICON, emptyBox, errorBox, openLayer } from "../ui.js";
import { getBook, loadChapter, loadAllChapters, saveProgress, storageAvailable } from "../books-store.js";
import { setExtraContext, getVoiceConfig } from "../ai.js";
import { speakText, stopSpeaking, onSpeechStatus, onSpeechProgress } from "../speech.js";
import { decorateWords, setActiveWord, undecorateWords } from "../speech-highlight.js";
import { sfx, getAudioConfig, setAudioConfig } from "../audio.js";
import { WPM, dayKey, readStats, saveStats, insightsHtml, bindInsights, exportMarkdown, downloadText, timeStr } from "../insights.js";
import { tagRow } from "../tags.js";
import { getRoster, scan } from "../entities.js";
import { mountPagedReader, anchorOfPage, blockOffsets } from "../paged.js";
import { openChapterComments } from "./network.js";
import { nsfwInfo, fandomLine } from "../fanfic-tags.js";
import { nsfwMode, nsfwReveal, nsfwRevealed, nsfwWhyText } from "../nsfw.js";
import { cloudImageUrl } from "../cloud.js";
import { isPinned } from "../cloud-vault.js";
import { parseMediaBlocks, stripMediaMarkdown, mediaFigure } from "../media.js";

const HL_COLORS = ["gold", "ice", "rose", "sage"];

/** Raw chapter blocks → ordered headings, prose paragraphs and media figures. */
function chapterPieces(raw) {
  const out = [];
  for (const b of raw) {
    if (b.startsWith("## ")) { out.push({ kind: "heading", text: b.slice(3) }); continue; }
    for (const p of parseMediaBlocks(b)) out.push(p.kind === "media" ? p : { kind: "p", text: p.text });
  }
  return out;
}

/* ---------- reader preferences (same keys as Settings → Preferences → Reading) ---------- */
const RP = {
  theme: () => { const t = cfg.get("reader.theme", "dark"); return ["dark", "light", "sepia", "night"].includes(t) ? t : "dark"; },
  width: () => { const w = cfg.get("reader.width", "medium"); return ["narrow", "medium", "wide"].includes(w) ? w : "medium"; },
  justify: () => !!cfg.get("reader.justify", false),
  indent: () => cfg.get("reader.indent", true) !== false,
  dropcap: () => cfg.get("reader.dropcap", true) !== false,
  bright: () => clamp(Number(cfg.get("reader.bright", 1)) || 1, 0.6, 1.2),
  color: () => { const c = cfg.get("reader.hlcolor", "gold"); return HL_COLORS.includes(c) ? c : "gold"; },
  xray: () => cfg.get("reader.xray", true) !== false,
  focus: () => !!cfg.get("reader.focus", false),
  autoSpeed: () => clamp(Number(cfg.get("reader.autospeed", 2)) || 2, 1, 3),
  paged: () => !!cfg.get("reader.paged", false),
};
const RT_THEMES = [["dark", "Dark"], ["light", "Light"], ["sepia", "Sepia"], ["night", "Night"]];
const RW = { narrow: "54ch", medium: "66ch", wide: "78ch" };
const AUTO_PX = { 1: 26, 2: 48, 3: 84 };          // auto-scroll speed in px/s

const wordsOfText = t => (String(t || "").trim().match(/\S+/g) || []).length;
const mins = w => Math.max(1, Math.round(w / WPM));

/* =====================================================================
   IMMERSIVE READER  (#/read/<id>/<chapter>)
   ===================================================================== */
export async function readerView(root, segs) {
  const id = segs[1];
  if (!storageAvailable()) { root.innerHTML = emptyBox("Local storage isn't available in this preview."); return; }
  root.innerHTML = `<p class="loading"><span class="spinner"></span>Opening…</p>`;
  let book;
  try { book = await getBook(id); } catch (e) { root.innerHTML = errorBox(e); return; }
  if (!book) { root.innerHTML = emptyBox("This book isn't in the library.", `<a class="btn ghost" href="${href("books")}">Open Books</a>`); return; }
  // reader open is one of the two times a full-resolution cover is fetched (the other is Download)
  if (book.kind === "net" && book.coverFull) cloudImageUrl("full", book.coverFull, book.coverFullHash, { pinned: isPinned("net." + book.netId) }).catch(() => {});
  /* adult fanfictions open behind a gate unless the reader chose Show (or opened this one already this session) */
  const adult = book.kind === "fanfic" && !book.builtIn ? nsfwInfo(book) : null;
  if (adult && adult.nsfw && nsfwMode() !== "show" && !nsfwRevealed(id)) {
    const nCh = (book.chapters || []).length;
    root.innerHTML = `<div class="rdr nsfwgate" id="rdrGate" data-rt="${RP.theme()}">
      <div class="ng-card" role="dialog" aria-modal="true" aria-label="Adult story">
        <span class="ng-ico">${ICON.flame}</span>
        <span class="ng-k">${esc(nsfwWhyText(adult))}</span>
        <h2>${esc(book.title)}</h2>
        <p class="ng-meta">${esc([book.author || "you", fandomLine(book.fandoms || book.fandom), `${nCh} chapter${nCh === 1 ? "" : "s"}`].filter(Boolean).join(" · "))}</p>
        <div class="ng-act">
          <button class="btn gold" type="button" id="ngGo">${ICON.eye} Read anyway</button>
          <a class="btn ghost" href="${href("fanfics")}">Back</a>
        </div>
      </div>
    </div>`;
    $("#ngGo", root).onclick = () => { nsfwReveal(id); readerView(root, segs); };
    return;
  }
  const chs = book.chapters || [];
  if (!chs.length) { root.innerHTML = emptyBox("This book has no chapters."); return; }

  const pos = cfg.get("reader.pos." + id, null);
  const explicitCh = segs[2] !== undefined;
  let idx = clamp(Number(explicitCh ? segs[2] : (pos ? pos.ch : 0)) || 0, 0, chs.length - 1);
  let startFrac = (pos && pos.ch === idx) ? clamp(Number(pos.frac) || 0, 0, 1) : 0;

  let frac = 0, blocks = [], textCache = {}, findQ = "";
  let marks = [], bms = [];
  let pt = "toc", editing = "", selInfo = null, tts = null, speakDec = null, token = 0, lastTop = 0;
  let xrayOn = RP.xray(), focusOn = RP.focus(), autoOn = false, autoSpeed = RP.autoSpeed(), autoRaf = 0, autoLast = 0;
  /* paged view (promoted from the night workshop): one page at a time, position kept as a character anchor */
  let pagedOn = RP.paged(), paged = null, pagedBlocks = [], pagedOffs = [], pagedTotal = 1;
  let pagedAnchor = 0, pagedFrac = null;
  let focusP = null, focusRaf = 0;
  let xReady = false, xRe = null, xNames = new Map(), xChars = new Map(), xHouses = new Map();
  let xEnt = null, xrText = "", xrRes = null, xrPara = [];
  let ttsRate = clamp(Number(getVoiceConfig().rate) || 1, 0.5, 2);
  let lastAbs = null, statsDirty = false;
  const stats = readStats();
  const saveStatsSoon = debounce(() => saveStats(stats), 1000);

  root.innerHTML = `<div class="rdr" id="rdr" data-rt="${RP.theme()}">
    <div class="rdr-topline"><i id="rdrLine"></i></div>
    <div class="rdr-dim" id="rdrDim"></div>
    <header class="rdr-top" id="rdrTop">
      <a class="ric" href="${book.kind === "net" ? href("network", book.netId) : href(book.builtIn ? "books" : (book.kind === "fanfic" ? "fanfics" : "books"))}" title="${book.kind === "net" ? "Network story" : (book.kind === "fanfic" && !book.builtIn ? "Fanfictions" : "Books")}" aria-label="${book.kind === "net" ? "Back to the Network story" : (book.kind === "fanfic" && !book.builtIn ? "Fanfictions" : "Books")}">${ICON.back}</a>
      <div class="rdr-tinfo"><b>${esc(book.title)}</b><span id="rdrSub"></span></div>
      <span class="grow"></span>
      <button class="ric" id="rdrTools" type="button" title="Reading tools" aria-label="Reading tools">${ICON.spark2}</button>
      <button class="ric" id="rdrFind" type="button" title="Search in book" aria-label="Search in book">${ICON.search}</button>
      <button class="ric" id="rdrNotes" type="button" title="Bookmarks &amp; notes" aria-label="Bookmarks and notes">${ICON.notes}</button>
      <button class="ric hide-sm" id="rdrBm" type="button" title="Bookmark this chapter" aria-label="Bookmark this chapter">${ICON.bookmark}</button>
      <button class="ric hide-sm" id="rdrListen" type="button" title="Read aloud" aria-label="Read aloud">${ICON.headphones}</button>
      <button class="ric hide-sm" id="rdrFull" type="button" title="Full screen" aria-label="Full screen">${ICON.expand}</button>
      <button class="ric" id="rdrPaged" type="button" title="Paged view" aria-label="Paged view" aria-pressed="false">${ICON.pages}</button>
      <button class="ric" id="rdrAa" type="button" title="Reading settings" aria-label="Reading settings">${ICON.type}</button>
    </header>
    <div class="rdr-scroll" id="rdrScroll"><article class="rdr-page" id="rdrPage"></article></div>
    <div class="rdr-paged" id="rdrPagedWrap" hidden></div>
    <footer class="rdr-bot" id="rdrBot">
      <button class="ric" id="rdrPrev" type="button" title="Previous chapter" aria-label="Previous chapter">${ICON.back}</button>
      <div class="rdr-prog">
        <input type="range" id="rdrRange" min="0" max="1000" step="1" value="0" aria-label="Book progress">
        <div class="rdr-plabel"><span id="rdrWhere"></span><span id="rdrLeft"></span></div>
      </div>
      <button class="ric flip" id="rdrNext" type="button" title="Next chapter" aria-label="Next chapter">${ICON.chevron}</button>
    </footer>
    <aside class="rdr-panel" id="rdrPanel" hidden>
      <div class="rdr-ptabs">
        <button type="button" data-pt="toc" class="on">Contents</button>
        <button type="button" data-pt="find">Search</button>
        <button type="button" data-pt="notes">Notes</button>
        <button type="button" data-pt="tools">Tools</button>
        <span class="grow"></span>
        <button class="ric" id="rdrPanelClose" type="button" aria-label="Close">${ICON.close}</button>
      </div>
      <div class="rdr-pbody" id="rdrPBody"></div>
    </aside>
    <div class="raa" id="rdrAaPanel" hidden></div>
    <div class="rdr-sel" id="rdrSel" hidden></div>
    <div class="rdr-xray" id="rdrXray" hidden></div>
    <div class="rdr-listen" id="rdrListenBar" hidden title="Reading aloud"><span class="spinner"></span><span class="rdr-listen-ic" aria-hidden="true">${ICON.headphones}</span><button class="rdr-lbtn" id="rdrListenRate" type="button" title="Reading speed" aria-label="Reading speed">${String(ttsRate).replace(/^0\./, ".")}×</button><button class="rdr-lbtn" id="rdrListenStop" type="button" title="Stop reading" aria-label="Stop reading aloud">${ICON.stop}</button></div>
  </div>`;

  const rdr = $("#rdr", root), page = $("#rdrPage", root), scroller = $("#rdrScroll", root), dim = $("#rdrDim", root);
  const panel = $("#rdrPanel", root), pbody = $("#rdrPBody", root), aaPanel = $("#rdrAaPanel", root), selEl = $("#rdrSel", root);
  const range = $("#rdrRange", root), line = $("#rdrLine", root), sub = $("#rdrSub", root);
  const where = $("#rdrWhere", root), leftEl = $("#rdrLeft", root), bmBtn = $("#rdrBm", root), listenBtn = $("#rdrListen", root);
  const lbar = $("#rdrListenBar", root), prevBtn = $("#rdrPrev", root), nextBtn = $("#rdrNext", root);

  /* ---------- annotations storage (kv) ---------- */
  // NB: `root` here is the view element — the generator's kv lives on window.root.
  const kf = () => window.root.kv.icefireMarks;
  async function readList(key) { try { const v = await kf().get(key); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
  async function writeList(key, list) { try { await kf().set(key, list); } catch (e) { /* storage unavailable */ } }

  /* ---------- typesetting ---------- */
  function applyAa() {
    rdr.dataset.rt = RP.theme();
    rdr.style.setProperty("--rfs", READER.fs() + "px");
    rdr.style.setProperty("--rlh", String(READER.lh()));
    rdr.style.setProperty("--rw", RW[RP.width()]);
    rdr.classList.toggle("justify", RP.justify());
    rdr.classList.toggle("indent", RP.indent());
    rdr.classList.toggle("sans", READER.font() === "sans");
    const b = RP.bright();
    dim.style.background = b < 1 ? "#000" : "#fff";
    dim.style.opacity = b < 1 ? String((1 - b) * 0.85) : String((b - 1) * 0.5);
    if (pagedOn && paged) { paged.configure({ font: READER.font(), size: READER.fs(), lineHeight: READER.lh() }); paged.fit(); }
  }
  const chapterWords = i => {
    const c = chs[i];
    if (c && c.words) return c.words;
    return textCache[i] !== undefined ? wordsOfText(stripMediaMarkdown(textCache[i])) : 0;
  };

  /* ---------- markup of a chapter ---------- */
  function escRanges(text, ranges) {
    let out = "", at = 0;
    for (const r of ranges.sort((a, b) => a.start - b.start)) {
      const s = Math.max(at, r.start), e = Math.min(text.length, r.end);
      if (e <= s) continue;
      out += esc(text.slice(at, s)) + `<mark class="${r.cls}"${r.attrs || ""}>${esc(text.slice(s, e))}</mark>`;
      at = e;
    }
    return out + esc(text.slice(at));
  }
  function findAll(text, q) {
    const out = [], ql = q.toLowerCase(), tl = text.toLowerCase();
    if (ql.length < 2) return out;
    let from = 0;
    while (out.length < 40) {
      const k = tl.indexOf(ql, from);
      if (k < 0) break;
      out.push({ start: k, end: k + q.length, cls: "rdr-find" });
      from = k + q.length;
      if (from >= tl.length) break;
    }
    return out;
  }
  function markRange(m, i, text) {
    if (i < m.sp || i > m.ep) return null;
    let start = i === m.sp ? m.so : 0, end = i === m.ep ? m.eo : text.length;
    const fixStart = () => { if (m.spQuote && text.slice(start, start + m.spQuote.length) !== m.spQuote) { const k = text.indexOf(m.spQuote); if (k < 0) return false; start = k; } return true; };
    const fixEnd = () => { if (m.epQuote && text.slice(Math.max(0, end - m.epQuote.length), end) !== m.epQuote) { const k = text.lastIndexOf(m.epQuote); if (k < 0) return false; end = k + m.epQuote.length; } return true; };
    if (!fixStart() || !fixEnd()) return null;
    if (end <= start) return null;
    return { start, end, cls: "rdr-hl c-" + (m.color || "gold"), attrs: ` data-mark="${esc(m.id)}"` };
  }
  /* ---------- X-Ray: names in the text link to the library ----------
     Characters come from the entity resolver (entities.js): every full name, epithet and nickname in the
     index, with shared first names ("Jon", "Brandon", "Walder") settled from the paragraph around them.
     Houses keep the plain name regex below; characters fall back to it only if the resolver can't load. */
  const XSTOP = new Set(["Will", "Stone", "Flowers", "Hill", "Rivers", "Waters", "Snow", "Sand", "Storm", "Grace", "Day", "Green", "Black", "Iron", "Bull", "Mercy", "Justice", "Temperance", "Pate", "Alyn", "Watt", "Pink"]);
  function addXName(name, key) {
    name = String(name || "").trim();
    if (name.length < 3 || XSTOP.has(name) || xNames.has(name)) return;
    xNames.set(name, key);
  }
  async function loadXray() {
    if (!book.builtIn || !book.folder) return;
    try { xEnt = await getRoster(); } catch (e) { xEnt = null; }
    try {
      const bd = await bookData(book.folder);
      for (const h of bd.houses) {
        const key = "h:" + (h.id != null ? h.id : h.name || "");
        if (!xHouses.has(key)) xHouses.set(key, h);
        addXName(h.name, key);
        // "House Stark of Winterfell" → also "House Stark of Winterfell" without the prefix and the family
        // name alone, so a bare "Stark" or "Lannister" in the prose opens the house card
        const bare = String(h.name || "").replace(/^House\s+/i, "").split(/\s+of\s+/i)[0].trim();
        if (bare && bare !== h.name) addXName(bare, key);
      }
      for (const c of bd.chars) {
        const key = "c:" + (c.id != null ? c.id : c.name || "");
        if (!xChars.has(key)) xChars.set(key, c);
        if (!xEnt) {                                        // no resolver → the old name-list fallback
          addXName(c.name, key);
          for (const a of c.aliases || []) addXName(a, key);
        }
      }
      if (!xEnt) for (const c of bd.chars) {               // "Catelyn Stark" → also match "Catelyn"
        const parts = String(c.name || "").trim().split(/\s+/);
        if (parts.length > 1 && parts[0].length >= 3) addXName(parts[0], "c:" + (c.id != null ? c.id : c.name || ""));
      }
      if (xNames.size) {
        const alts = [...xNames.keys()].sort((a, b) => b.length - a.length).map(n => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
        xRe = new RegExp("\\b(?:" + alts.join("|") + ")\\b", "g");
        xReady = true;
      }
    } catch (e) { xReady = false; }
  }
  /** Resolver hits for the chapter, bucketed per paragraph (offsets relative to each paragraph). */
  function xrayPrep(raw) {
    xrPara = [];
    if (!xrayOn) return;
    const blocks = chapterPieces(raw).filter(p => p.kind === "p").map(p => p.text);
    const joined = blocks.join("\n");
    if (!xEnt) return;
    if (joined !== xrText) { xrText = joined; try { xrRes = scan(xEnt, joined); } catch (e) { xrRes = null; } }
    if (!xrRes) return;
    const spans = [];
    let off = 0;
    for (const b of blocks) { spans.push([off, off + b.length]); off += b.length + 1; }
    const out = blocks.map(() => []);
    let pi = 0;
    for (const h of xrRes.hits) {
      while (pi < spans.length - 1 && h.start >= spans[pi][1] + 1) pi++;
      const sp = spans[pi];
      if (!sp || h.start < sp[0] || h.end > sp[1]) continue;
      if (out[pi].length >= 12) continue;
      const prev = out[pi][out[pi].length - 1];
      if (prev && h.start - sp[0] < prev.end) continue;
      out[pi].push({ start: h.start - sp[0], end: h.end - sp[0], id: h.id });
    }
    xrPara = out;
  }
  function xrayRanges(text, taken) {
    const out = [];
    if (!xrayOn || !xRe || !xReady) return out;
    xRe.lastIndex = 0;
    let m, n = 0;
    while ((m = xRe.exec(text)) && n < 14) {
      const s = m.index, e = s + m[0].length;
      if (taken.some(r => s < r.end && e > r.start) || out.some(r => s < r.end && e > r.start)) continue;
      const key = xNames.get(m[0]);
      if (!key) continue;
      out.push({ start: s, end: e, cls: "rdr-xr", attrs: ` data-xr="${esc(key)}"` });
      n++;
    }
    return out;
  }
  function hideXray() { const c = $("#rdrXray", root); if (c) c.hidden = true; }
  function showXray(key, cx, cy) {
    const card = $("#rdrXray", root);
    const isC = key.indexOf("c:") === 0;
    let ent = isC ? xChars.get(key) : xHouses.get(key);
    if (!ent && isC && xEnt) {                     // a character outside this volume's cast file
      const idx = xEnt.byId.get(Number(key.slice(2)));
      if (idx !== undefined) {
        const c = xEnt.chars[idx];
        ent = { id: c.i, name: c.n, aliases: c.aka, gender: c.g, culture: c.culture, titles: [], allegianceNames: c.houses };
      }
    }
    if (!card || !ent) return;
    let html = "", askQ = "", link = "";
    if (isC) {
      const name = ent.name || (ent.aliases || [])[0] || "Unknown";
      const aka = (ent.aliases || []).filter(a => a && a !== name).slice(0, 3).join(", ");
      const rows = [];
      if (ent.culture) rows.push(["Culture", esc(ent.culture)]);
      if (ent.born) rows.push(["Born", esc(ent.born)]);
      if (ent.died) rows.push(["Died", esc(ent.died)]);
      if ((ent.titles || []).length) rows.push(["Titles", esc(ent.titles.slice(0, 2).join(", "))]);
      if ((ent.allegianceNames || []).length) rows.push(["Allegiance", esc(ent.allegianceNames.slice(0, 2).join(", "))]);
      html = `<div class="xr-top"><span class="xr-k">Character</span><button class="ric" type="button" data-xrclose aria-label="Close">${ICON.close}</button></div>
        <b class="xr-name">${esc(name)}</b>${aka ? `<span class="xr-sub">Also known as ${esc(aka)}</span>` : ""}
        ${rows.length ? `<dl class="kv">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>` : ""}`;
      if (ent.id != null) link = href("characters", ent.id);
      askQ = `Tell me about ${name} in A Song of Ice and Fire: who they are, their house, their story arc and their fate.`;
    } else {
      const rows = [];
      if (ent.region && ent.region !== "None") rows.push(["Region", esc(String(ent.region).replace(/^The /, ""))]);
      if ((ent.seats || []).length) rows.push(["Seat", esc(ent.seats.slice(0, 2).join(", "))]);
      if (ent.coatOfArms) rows.push(["Arms", esc(ent.coatOfArms)]);
      if (ent.currentLord && ent.currentLord.name) rows.push(["Lord", esc(ent.currentLord.name)]);
      if (ent.founded) rows.push(["Founded", esc(ent.founded)]);
      html = `<div class="xr-top"><span class="xr-k">House</span><button class="ric" type="button" data-xrclose aria-label="Close">${ICON.close}</button></div>
        <b class="xr-name">${esc(ent.name)}</b>${ent.words ? `<span class="xr-quote">“${esc(ent.words)}”</span>` : ""}
        ${rows.length ? `<dl class="kv">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>` : ""}`;
      if (ent.id != null) link = href("houses", ent.id);
      askQ = `Tell me about ${ent.name}: its seat, words, history, notable members and role in the story.`;
    }
    html += `<div class="row tight xr-actions">${link ? `<a class="btn sm ghost" href="${link}">Open page</a>` : ""}<button class="btn sm ghost" type="button" data-xrask>${ICON.spark} Ask</button></div>`;
    card.innerHTML = html;
    card.hidden = false;
    const w = card.offsetWidth || 300, h = card.offsetHeight || 180;
    card.style.left = clamp(cx - w / 2, 8, Math.max(8, innerWidth - w - 8)) + "px";
    card.style.top = clamp(cy + 16 + h <= innerHeight - 8 ? cy + 16 : cy - h - 16, 8, Math.max(8, innerHeight - h - 8)) + "px";
    const cl = $("[data-xrclose]", card); if (cl) cl.onclick = hideXray;
    const ak = $("[data-xrask]", card);
    if (ak) ak.onclick = () => {
      try { setExtraContext(`${book.title} — ${chs[idx].t}`, stripMediaMarkdown(textCache[idx] || "")); } catch (e) { /* optional */ }
      hideXray();
      location.hash = href("ask") + "?q=" + encodeURIComponent(askQ);
    };
  }

  function paragraphHtml(text, i) {
    const ranges = [];
    for (const m of marks) {
      if (m.ch !== idx) continue;
      const r = markRange(m, i, text);
      if (r) ranges.push(r);
    }
    if (findQ) ranges.push(...findAll(text, findQ));
    const drop = i === 0 && RP.dropcap();
    // characters first (they own the longest matches), then houses from the plain name regex
    if (xrayOn) {
      for (const h of xrPara[i] || []) {
        if (h.start < 0 || h.end > text.length || h.end <= h.start) continue;
        if (drop && h.start === 0) continue;
        if (ranges.some(r => h.start < r.end && h.end > r.start)) continue;
        ranges.push({ start: h.start, end: h.end, cls: "rdr-xr", attrs: ` data-xr="c:${esc(h.id)}"` });
      }
    }
    if (xrayOn && xReady) {
      // never wrap the very first word of a drop-cap paragraph — ::first-letter stops working inside a mark
      const xr = xrayRanges(text, ranges);
      ranges.push(...(drop ? xr.filter(r => r.start > 0) : xr));
    }
    const dc = drop ? ' class="dropcap"' : "";
    return `<p data-p="${i}"${dc}>${escRanges(text, ranges)}</p>`;
  }
  function renderPage(raw) {
    const ch = chs[idx] || {};
    const w = chapterWords(idx);
    const meta = [ch.pov ? "POV " + ch.pov : "", w ? mins(w) + " min read" : ""].filter(Boolean).join(" · ");
    xrayPrep(raw);
    let pi = 0;
    const body = chapterPieces(raw).map(p => {
      if (p.kind === "heading") return `<h3>${esc(p.text)}</h3>`;
      if (p.kind === "media") return mediaFigure(p.url, { alt: p.alt, caption: p.caption });
      return paragraphHtml(p.text, pi++);
    }).join("");
    const next = chs[idx + 1];
    page.innerHTML = `<header class="rdr-chead">
        <div class="rdr-kicker">Chapter ${idx + 1}</div>
        <h1>${esc(ch.t || "")}</h1>
        <div class="rdr-meta">${esc(meta)}</div>
      </header>${body}
      <footer class="rdr-end">
        <div class="rdr-orn">✦</div>
        ${next ? `<a class="rdr-nextch" href="${href("read", id, idx + 1)}" data-next-ch="1"><small>Next</small><b>${esc(next.t || "Chapter " + (idx + 2))}</b></a>`
          : `<div class="rdr-fin"><small>The end</small><b>${esc(book.title)}</b></div>`}
        <div class="row tight rdr-endrow">
          <button class="btn sm ghost" type="button" id="rdrEndBm">${ICON.bookmark} Bookmark</button>
          <button class="btn sm ghost" type="button" id="rdrEndAsk">${ICON.spark} Ask about this chapter</button>
        </div>
      </footer>`;
    const nb = $("#rdrEndBm", page), na = $("#rdrEndAsk", page), nc = $("[data-next-ch]", page);
    if (nb) nb.onclick = toggleBookmark;
    if (na) na.onclick = askChapter;
    if (nc) nc.setAttribute("data-silent", "");   // the page-turn sound covers this navigation
    if (nc) nc.onclick = e => { e.preventDefault(); go(idx + 1); };
  }
  function askChapter() {
    setExtraContext(`${book.title} — ${chs[idx].t}`, stripMediaMarkdown(textCache[idx] || ""));
    location.hash = href("ask") + "?q=" + encodeURIComponent(`Discuss this chapter of ${book.title}: "${chs[idx].t}". Summarise what happens, its themes, and how it connects to the wider story.`);
  }

  /* ---------- chapter loading + progress ---------- */
  function currentFrac() {
    if (pagedOn && pagedFrac !== null) return clamp(pagedFrac, 0, 1);
    const max = scroller.scrollHeight - scroller.clientHeight;
    return max > 8 ? clamp(scroller.scrollTop / max, 0, 1) : 0;
  }
  function paintProgress() {
    frac = currentFrac();
    trackRead();
    const overall = clamp((idx + frac) / chs.length, 0, 1);
    range.value = String(Math.round(overall * 1000));
    line.style.width = (overall * 100).toFixed(2) + "%";
    sub.textContent = `Chapter ${idx + 1} of ${chs.length}`;
    where.textContent = chs[idx].t || "";
    const w = chapterWords(idx);
    let leftBook = w ? (1 - frac) * w / WPM : 0;
    for (let i = idx + 1; i < chs.length; i++) leftBook += chapterWords(i) / WPM;
    const bits = [];
    if (w) bits.push(timeStr((1 - frac) * w / WPM) + " left in chapter");
    bits.push(Math.round(overall * 100) + "%");
    leftEl.textContent = bits.join(" · ") + (leftBook ? " · " + timeStr(leftBook) + " left" : "");
    prevBtn.disabled = idx === 0;
    nextBtn.disabled = idx === chs.length - 1;
    try { range.style.setProperty("--p", (overall * 100).toFixed(1) + "%"); } catch (e) { /* noop */ }
  }
  function paintTop() {
    const bm = bms.some(b => b.ch === idx);
    bmBtn.innerHTML = bm ? ICON.bookmarkFill : ICON.bookmark;
    bmBtn.classList.toggle("on", bm);
    bmBtn.title = bm ? "Remove bookmark" : "Bookmark this chapter";
  }
  const saveProg = debounce(() => {
    const overall = clamp((idx + frac) / chs.length, 0, 1);
    saveProgress(id, idx, overall);
    cfg.set("reader.pos." + id, { ch: idx, frac: Math.round(frac * 1000) / 1000, at: Date.now() });
  }, 500);

  /* ---------- reading stats: words read + chapters finished ---------- */
  function wordsBeforeChapter(i) { let s = 0; for (let k = 0; k < i; k++) s += chapterWords(k); return s; }
  function trackRead() {
    const total = wordsBeforeChapter(idx) + frac * chapterWords(idx);
    if (lastAbs !== null && total > lastAbs && total - lastAbs < 1500) {
      stats.words = (stats.words || 0) + (total - lastAbs);
      statsDirty = true;
    }
    lastAbs = total;
    if (frac >= 0.95) {
      const key = id + ":" + idx;
      if (!stats.fin[key]) { stats.fin[key] = 1; statsDirty = true; }
    }
    if (statsDirty) { statsDirty = false; saveStatsSoon(); }
  }

  async function showChapter(i, opts = {}) {
    const my = ++token;
    idx = clamp(i, 0, chs.length - 1);
    stopSpeak(); hideSel(); hideAa(); hideXray();
    if (autoOn) setAuto(false);
    let text = textCache[idx];
    if (text === undefined) {
      page.innerHTML = `<p class="loading" style="min-height:46vh"><span class="spinner"></span></p>`;
      try { text = await loadChapter(book, idx); } catch (e) { if (my === token) page.innerHTML = errorBox(e); return; }
      if (my !== token) return;
      textCache[idx] = text;
    }
    if (my !== token) return;
    findQ = opts.find || "";
    const raw = String(text).split(/\n{2,}/).map(s => s.trim()).filter(Boolean);
    blocks = chapterPieces(raw).filter(p => p.kind === "p").map(p => p.text);
    renderPage(raw);
    lastAbs = null;
    const want = opts.frac !== undefined ? opts.frac : 0;
    if (pagedOn) {
      buildPagedBlocks();
      mountPaged(opts.find ? pagedAnchorForFind(opts.find) : Math.round(clamp(want, 0, 1) * pagedTotal));
    }
    requestAnimationFrame(() => {
      if (my !== token) return;
      const max = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
      scroller.scrollTop = opts.find ? 0 : want * max;
      if (opts.find) { const m = page.querySelector(".rdr-find"); if (m) m.scrollIntoView({ block: "center", behavior: "auto" }); }
      lastTop = scroller.scrollTop;
      paintProgress(); paintTop(); paintPanelIfOpen();
    });
    history.replaceState(null, "", href("read", id, idx));
    saveProgress(id, idx, clamp((idx + want) / chs.length, 0, 1));
    cfg.set("reader.pos." + id, { ch: idx, frac: Math.round(want * 1000) / 1000, at: Date.now() });
    paintTop();
    if (!panel.hidden) paintPanel();
  }
  function go(i) {
    i = clamp(i, 0, chs.length - 1);
    if (i === idx) { scroller.scrollTo({ top: 0 }); return; }
    try { sfx("page"); } catch (e) { /* sound is optional */ }
    showChapter(i, { frac: 0 });
  }

  /* ---------- paged view ---------- */
  function buildPagedBlocks() {
    const raw = String(textCache[idx] || "").split(/\n{2,}/).map(s => s.trim()).filter(Boolean);
    pagedBlocks = chapterPieces(raw).map(p => {
      if (p.kind === "heading") return { text: p.text, kind: "h2" };
      if (p.kind === "media") return { text: "[media] " + (p.alt || p.caption || ""), kind: "media", html: mediaFigure(p.url, { alt: p.alt, caption: p.caption }) };
      return { text: p.text, kind: "p" };
    });
    pagedOffs = blockOffsets(pagedBlocks);
    pagedTotal = pagedBlocks.reduce((n, b) => n + b.text.length, 0) || 1;
  }
  function pagedAnchorForFind(q) {
    const ql = String(q || "").toLowerCase();
    const i = pagedBlocks.findIndex(b => b.kind === "p" && b.text.toLowerCase().includes(ql));
    return i >= 0 ? pagedOffs[i] : 0;
  }
  function mountPaged(anchor) {
    const host = $("#rdrPagedWrap", root);
    if (!host) return;
    host.hidden = false;
    if (paged) { try { paged.destroy(); } catch (e) { /* noop */ } paged = null; }
    host.innerHTML = "";
    pagedAnchor = clamp(Number(anchor) || 0, 0, pagedTotal);
    pagedFrac = clamp(pagedAnchor / pagedTotal, 0, 1);
    paged = mountPagedReader(host, {
      blocks: pagedBlocks, title: chs[idx].t || ("Chapter " + (idx + 1)),
      font: READER.font(), size: READER.fs(), lineHeight: READER.lh(), gap: Math.max(8, Math.round(READER.fs() * 0.75)),
      startAnchor: pagedAnchor,
      onChange: pos => {
        if (!paged || !document.body.contains(host)) return;
        pagedAnchor = pos.anchor;
        pagedFrac = clamp(pagedAnchor / pagedTotal, 0, 1);
        paintProgress();
        saveProg();
      },
    });
    paged.fit();
    paged.open(pagedAnchor);
    try { paged.el.focus({ preventScroll: true }); } catch (e) { /* noop */ }
  }
  function destroyPaged() {
    if (paged) { try { paged.destroy(); } catch (e) { /* noop */ } paged = null; }
    const host = $("#rdrPagedWrap", root);
    if (host) { host.hidden = true; host.innerHTML = ""; }
  }
  function paintPagedBtn() {
    const b = $("#rdrPaged", root);
    if (!b) return;
    b.classList.toggle("on", pagedOn);
    b.setAttribute("aria-pressed", String(pagedOn));
    b.title = pagedOn ? "Scroll view" : "Paged view";
    b.setAttribute("aria-label", b.title);
  }
  function setPaged(on) {
    on = !!on;
    if (on === pagedOn) return;
    const f = pagedFrac === null ? currentFrac() : pagedFrac;
    pagedOn = on;
    cfg.set("reader.paged", pagedOn ? true : undefined);
    rdr.classList.toggle("paged", pagedOn);
    paintPagedBtn();
    if (pagedOn) {
      if (autoOn) setAuto(false);
      if (focusOn) { focusOn = false; cfg.set("reader.focus", undefined); applyFocus(); }
      hideSel(); hideXray(); hideAa();
      buildPagedBlocks();
      mountPaged(Math.round(clamp(f, 0, 1) * pagedTotal));
      frac = clamp(pagedFrac, 0, 1);
      paintProgress();
      paintTop();
      paintPanelIfOpen();
    } else {
      destroyPaged();
      pagedFrac = null;
      frac = clamp(f, 0, 1);
      requestAnimationFrame(() => {
        const max = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
        scroller.scrollTop = frac * max;
        paintProgress();
      });
      paintPanelIfOpen();
    }
  }

  /* ---------- chrome (auto-hiding bars) ---------- */
  function setChrome(show) { rdr.classList.toggle("chrome-off", !show); }

  /* ---------- focus mode: dim every paragraph except the one being read ---------- */
  function paintFocus() {
    focusRaf = 0;
    if (!focusOn) return;
    const box = scroller.getBoundingClientRect();
    const mid = box.top + box.height / 2;
    let best = null, bestD = 1e9;
    for (const p of page.querySelectorAll("p[data-p]")) {
      const r = p.getBoundingClientRect();
      if (r.bottom < box.top + 24 || r.top > box.bottom - 24) continue;
      const d = Math.abs((r.top + r.bottom) / 2 - mid);
      if (d < bestD) { bestD = d; best = p; }
    }
    if (best === focusP) return;
    if (focusP) focusP.classList.remove("fp");
    focusP = best;
    if (focusP) focusP.classList.add("fp");
  }
  const scheduleFocus = () => { if (focusOn && !focusRaf) focusRaf = requestAnimationFrame(paintFocus); };
  function applyFocus() {
    rdr.classList.toggle("focus-mode", focusOn);
    if (focusOn) scheduleFocus();
    else { if (focusP) focusP.classList.remove("fp"); focusP = null; }
  }

  /* ---------- auto-scroll ---------- */
  function autoStep(ts) {
    if (!autoOn) return;
    if (!autoLast) autoLast = ts;
    const dt = Math.min(90, ts - autoLast);
    autoLast = ts;
    const max = scroller.scrollHeight - scroller.clientHeight;
    if (max <= 2 || scroller.scrollTop >= max - 1.5) { setAuto(false); toast("End of chapter"); return; }
    scroller.scrollTop = Math.min(max, scroller.scrollTop + (AUTO_PX[autoSpeed] || 48) * dt / 1000);
    autoRaf = requestAnimationFrame(autoStep);
  }
  function setAuto(on) {
    autoOn = !!on;
    cancelAnimationFrame(autoRaf);
    autoRaf = 0; autoLast = 0;
    if (autoOn) {
      if (!panel.hidden) closePanel();
      hideAa(); hideXray(); hideSel();
      setChrome(false);
      autoRaf = requestAnimationFrame(autoStep);
    }
    const cb = $("#tlAuto", root); if (cb) cb.checked = autoOn;
  }
  const pauseAuto = () => { if (autoOn) setAuto(false); };

  /* ---------- Aa sheet ---------- */
  function paintAa() {
    aaPanel.innerHTML = `
      <div class="raa-row"><span>Theme</span><div class="raa-themes">${RT_THEMES.map(([k, l]) => `<button type="button" class="raa-theme" data-rt="${k}" aria-pressed="${RP.theme() === k}"><i class="sw sw-${k}"></i><span>${l}</span></button>`).join("")}</div></div>
      <div class="raa-row"><span>Typeface</span><div class="seg sm" id="aaFont">${[["serif", "Serif"], ["sans", "Sans"]].map(([k, l]) => `<button type="button" data-v="${k}" class="${READER.font() === k ? "on" : ""}">${l}</button>`).join("")}</div></div>
      <div class="raa-row"><span>Text size</span><div class="raa-step"><button type="button" class="btn sm ghost" id="aaMinus" aria-label="Smaller text">−</button><b id="aaFsVal">${READER.fs()}</b><button type="button" class="btn sm ghost" id="aaPlus" aria-label="Larger text">+</button></div></div>
      <div class="raa-row"><span>Spacing</span><div class="seg sm" id="aaLh">${[[1.5, "Tight"], [1.75, "Normal"], [2.05, "Airy"]].map(([v, l]) => `<button type="button" data-v="${v}" class="${Math.abs(READER.lh() - v) < 0.12 ? "on" : ""}">${l}</button>`).join("")}</div></div>
      <div class="raa-row"><span>Margins</span><div class="seg sm" id="aaWidth">${[["narrow", "Narrow"], ["medium", "Medium"], ["wide", "Wide"]].map(([k, l]) => `<button type="button" data-v="${k}" class="${RP.width() === k ? "on" : ""}">${l}</button>`).join("")}</div></div>
      <div class="raa-row"><span>Brightness</span><input type="range" id="aaBright" min="0.6" max="1.2" step="0.02" value="${RP.bright()}" aria-label="Brightness"></div>
      <div class="raa-checks">
        <label class="checkline"><input type="checkbox" id="aaJustify"${RP.justify() ? " checked" : ""}><span>Justify text</span></label>
        <label class="checkline"><input type="checkbox" id="aaIndent"${RP.indent() ? " checked" : ""}><span>Indent paragraphs</span></label>
        <label class="checkline"><input type="checkbox" id="aaDrop"${RP.dropcap() ? " checked" : ""}><span>Drop cap</span></label>
      </div>`;
    const rerender = () => { const top = scroller.scrollTop; const raw = String(textCache[idx] || "").split(/\n{2,}/).map(s => s.trim()).filter(Boolean); renderPage(raw); scroller.scrollTop = top; };
    const segBind = (sid, apply) => {
      const seg = $("#" + sid, aaPanel); if (!seg) return;
      $$("button", seg).forEach(b => b.onclick = () => {
        $$("button", seg).forEach(x => x.classList.toggle("on", x === b));
        apply(b.dataset.v); applyAa(); paintProgress();
      });
    };
    $$(".raa-theme", aaPanel).forEach(b => b.onclick = () => { cfg.set("reader.theme", b.dataset.rt); paintAa(); applyAa(); });
    segBind("aaFont", v => cfg.set("reader.font", v));
    segBind("aaLh", v => cfg.set("reader.lh", Number(v)));
    segBind("aaWidth", v => cfg.set("reader.width", v));
    $("#aaMinus", aaPanel).onclick = () => { cfg.set("reader.fs", clamp(READER.fs() - 1, 15, 30)); paintAa(); applyAa(); };
    $("#aaPlus", aaPanel).onclick = () => { cfg.set("reader.fs", clamp(READER.fs() + 1, 15, 30)); paintAa(); applyAa(); };
    $("#aaBright", aaPanel).oninput = e => { cfg.set("reader.bright", Number(e.target.value)); applyAa(); };
    $("#aaJustify", aaPanel).onchange = e => { cfg.set("reader.justify", e.target.checked); applyAa(); };
    $("#aaIndent", aaPanel).onchange = e => { cfg.set("reader.indent", e.target.checked); applyAa(); rerender(); };
    $("#aaDrop", aaPanel).onchange = e => { cfg.set("reader.dropcap", e.target.checked); rerender(); };
  }
  function showAa() { closePanel(); aaPanel.hidden = false; rdr.classList.add("aa-open"); paintAa(); }
  function hideAa() { aaPanel.hidden = true; rdr.classList.remove("aa-open"); }

  /* ---------- side panel: contents / search / notes ---------- */
  function openPanel(tab) {
    if (tab) pt = tab;
    hideAa();
    panel.hidden = false; rdr.classList.add("panel-open");
    $$(".rdr-ptabs button[data-pt]", panel).forEach(b => b.classList.toggle("on", b.dataset.pt === pt));
    paintPanel();
  }
  function closePanel() { panel.hidden = true; rdr.classList.remove("panel-open"); }
  function paintPanelIfOpen() { if (!panel.hidden) paintPanel(); }

  function tocHtml() {
    return `<div class="rdr-list">${chs.map((c, i) => `<button type="button" class="toc-item${i === idx ? " on" : ""}${i < idx ? " read" : ""}" data-ch="${i}">
        <span class="ti-n">${i + 1}</span><span class="ti-t">${esc(c.t || "")}</span>${c.words ? `<span class="ti-m">${mins(c.words)} min</span>` : ""}
      </button>`).join("")}</div>`;
  }
  function notesHtml() {
    const bmRows = bms.length
      ? bms.slice().sort((a, b) => a.ch - b.ch).map(b => `<div class="rdr-note">
          <button type="button" class="rn-go" data-ch="${b.ch}">${ICON.bookmark}<span>${esc(chs[b.ch] ? (chs[b.ch].t || "") : "Chapter " + (b.ch + 1))}</span></button>
          <button class="icobtn sm" type="button" data-bmdel="${b.ch}" title="Remove bookmark" aria-label="Remove bookmark">${ICON.trash}</button>
        </div>`).join("")
      : "";
    const qOf = m => { let q = String(m.quote || ""); q = q.replace(/^[“”"'\s]+|[“”"'\s]+$/g, ""); return q.length > 200 ? q.slice(0, 200) + "…" : q; };
    const hlRows = marks.length
      ? marks.slice().sort((a, b) => (a.ch - b.ch) || (a.sp - b.sp)).map(m => `<div class="rdr-note hl c-${m.color || "gold"}">
          <button type="button" class="rn-go" data-ch="${m.ch}" data-jump="${esc(m.id)}">
            <span class="rn-q">“${esc(qOf(m))}”</span>
            <span class="rn-c">${esc(chs[m.ch] ? (chs[m.ch].t || "") : "")}</span>
          </button>
          ${editing === m.id
            ? `<textarea id="rdrNoteText" rows="3" placeholder="Your note…">${esc(m.note || "")}</textarea>
               <div class="row tight rn-acts"><button class="icobtn sm" type="button" data-note-save="${esc(m.id)}" title="Save note" aria-label="Save note">${ICON.check}</button><button class="icobtn sm" type="button" data-note-cancel title="Cancel" aria-label="Cancel">${ICON.close}</button></div>`
            : `${m.note ? `<p class="rn-note">${esc(m.note)}</p>` : ""}
               <div class="row tight rn-acts"><button class="icobtn sm" type="button" data-note-edit="${esc(m.id)}" title="Add a note" aria-label="Add a note">${ICON.pencil}</button><button class="icobtn sm" type="button" data-card="${esc(m.id)}" title="Quote card" aria-label="Make a quote card">${ICON.quote}</button><button class="icobtn sm" type="button" data-hl-del="${esc(m.id)}" title="Remove highlight" aria-label="Remove highlight">${ICON.trash}</button></div>`}
        </div>`).join("")
      : `<p class="small">Select a passage to highlight it.</p>`;
    return `<div class="rdr-note-head"><b>Bookmarks</b><button class="icobtn sm" type="button" id="rdrBmAdd" title="Bookmark this chapter" aria-label="Bookmark this chapter">${ICON.bookmark}</button></div>${bmRows}
      <div class="rdr-note-head"><b>Highlights &amp; notes${marks.length ? " · " + marks.length : ""}</b>${(marks.length || bms.length) ? `<button class="icobtn sm" type="button" data-export title="Export bookmarks &amp; notes as Markdown" aria-label="Export bookmarks and notes as Markdown">${ICON.download}</button>` : ""}</div>${hlRows}`;
  }
  function exportNotes() {
    const ok = downloadText(slug(book.title || "book") + " — notes.md", exportMarkdown({ book, chs, marks, bms }));
    toast(ok ? "Notes exported" : "Couldn't export here.", !ok);
  }
  function findHtml() {
    return `<div class="rdr-findbar"><input type="search" id="rdrFindQ" placeholder="Search this book…" value="${esc(findQ)}" aria-label="Search this book"><button class="btn sm gold" type="button" id="rdrFindGo">Search</button></div><div id="rdrFindRes" class="rdr-res"></div>`;
  }
  function toolsHtml() {
    const au = getAudioConfig();
    const amb = au.ambOn ? au.amb : "none";
    const ambOpts = [["none", "Off", "volumeOff"], ["wind", "Wind", "wind"], ["fire", "Fire", "flame"], ["rain", "Rain", "cloudRain"]];
    return `<div class="rdr-tools">
      ${xReady || xEnt ? `<label class="rdr-sw"><span class="rdr-sw-i">${ICON.users}</span><b>X-Ray names</b><span class="tgl"><input type="checkbox" id="tlXray"${xrayOn ? " checked" : ""}><i></i></span></label>` : ""}
      <label class="rdr-sw"><span class="rdr-sw-i">${ICON.pages}</span><b>Paged view</b><span class="tgl"><input type="checkbox" id="tlPaged"${pagedOn ? " checked" : ""}><i></i></span></label>
      <label class="rdr-sw"><span class="rdr-sw-i">${ICON.eye}</span><b>Focus mode</b><span class="tgl"><input type="checkbox" id="tlFocus"${focusOn ? " checked" : ""}><i></i></span></label>
      <label class="rdr-sw"><span class="rdr-sw-i">${ICON.play}</span><b>Auto-scroll</b><span class="tgl"><input type="checkbox" id="tlAuto"${autoOn ? " checked" : ""}><i></i></span></label>
      ${book.kind === "net" ? `<div class="rdr-trow rdr-cmrow"><span>Chapter</span><button class="btn sm ghost" type="button" id="tlCmts">${ICON.message} Comments</button></div>` : ""}
      <div class="rdr-trow"><span>Speed</span><div class="seg sm" id="tlSpeed" role="group" aria-label="Auto-scroll speed">${[[1, "Slow"], [2, "Steady"], [3, "Fast"]].map(([v, l]) => `<button type="button" data-v="${v}" class="${autoSpeed === v ? "on" : ""}">${l}</button>`).join("")}</div></div>
      <div class="rdr-trow"><span>Ambience</span><div class="seg sm iconseg" id="tlAmb" role="group" aria-label="Ambient sound">${ambOpts.map(([k, l, ic]) => `<button type="button" data-v="${k}" title="${l === "Off" ? "Ambience off" : l}" aria-label="${l === "Off" ? "Ambience off" : l}" aria-pressed="${amb === k}" class="${amb === k ? "on" : ""}">${ICON[ic]}</button>`).join("")}</div></div>
      <div class="rdr-trow"><span>Book tags</span><div class="chips rdr-tagchips" id="tlTags"></div></div>
      <details class="acc rdr-ins"><summary><span>Reading insights</span></summary><div class="accbody rdr-insbody" id="tlIns"></div></details>
    </div>`;
  }
  function bindTools() {
    const xb = $("#tlXray", pbody);
    if (xb) xb.onchange = e => { xrayOn = !!e.target.checked; cfg.set("reader.xray", xrayOn ? undefined : false); hideXray(); rerenderKeepScroll(); };
    const pb = $("#tlPaged", pbody);
    if (pb) pb.onchange = e => { setPaged(!!e.target.checked); };
    const fb = $("#tlFocus", pbody);
    if (fb) fb.onchange = e => {
      if (pagedOn) { e.target.checked = false; toast("Focus mode works in scroll view."); return; }
      focusOn = !!e.target.checked; cfg.set("reader.focus", focusOn ? true : undefined); applyFocus();
    };
    const ab = $("#tlAuto", pbody);
    if (ab) ab.onchange = e => {
      if (e.target.checked && pagedOn) { e.target.checked = false; toast("Auto-scroll works in scroll view."); return; }
      if (e.target.checked) { setAuto(true); } else setAuto(false);
    };
    const cb = $("#tlCmts", pbody);
    if (cb) cb.onclick = () => { const ch = book.chapters[idx]; if (ch && ch.cid) openChapterComments(ch.cid, "Chapter " + (idx + 1) + " · " + (ch.t || book.title)); };
    $$("#tlSpeed button", pbody).forEach(b => b.onclick = () => {
      autoSpeed = Number(b.dataset.v) || 2;
      cfg.set("reader.autospeed", autoSpeed === 2 ? undefined : autoSpeed);
      $$("#tlSpeed button", pbody).forEach(x => x.classList.toggle("on", x === b));
    });
    $$("#tlAmb button", pbody).forEach(b => b.onclick = () => {
      const v = b.dataset.v;
      $$("#tlAmb button", pbody).forEach(x => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", String(x === b)); });
      try { setAudioConfig(v === "none" ? { ambOn: false, amb: "none" } : { ambOn: true, amb: v }); } catch (e) { toast("Sound is unavailable here.", true); }
    });
    const tgr = $("#tlTags", pbody);
    if (tgr) tagRow(tgr, "ebook", { id, builtIn: book.builtIn, title: book.title }, { derived: false });
    const ins = $("#tlIns", pbody);
    if (ins) { ins.innerHTML = insightsHtml(readStats()); bindInsights(ins); }
  }
  function paintPanel() {
    pbody.innerHTML = pt === "toc" ? tocHtml() : pt === "find" ? findHtml() : pt === "tools" ? toolsHtml() : notesHtml();
    if (pt === "toc") {
      $$("[data-ch]", pbody).forEach(b => b.onclick = () => { go(Number(b.dataset.ch)); if (innerWidth < 760) closePanel(); });
      const on = $(".toc-item.on", pbody); if (on) on.scrollIntoView({ block: "center" });
    } else if (pt === "find") {
      const q = $("#rdrFindQ", pbody), gob = $("#rdrFindGo", pbody);
      gob.onclick = () => searchBook(q.value);
      q.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); searchBook(q.value); } });
      if (q.value.trim()) searchBook(q.value); else setTimeout(() => q.focus(), 30);
    } else if (pt === "tools") {
      bindTools();
    } else {
      $$(".rn-go[data-ch]", pbody).forEach(b => b.onclick = () => {
        go(Number(b.dataset.ch));
        if (b.dataset.jump) setTimeout(() => scrollToMark(b.dataset.jump), 320);
      });
      $$("[data-bmdel]", pbody).forEach(b => b.onclick = () => { bms = bms.filter(x => x.ch !== Number(b.dataset.bmdel)); writeList("b:" + id, bms); paintTop(); paintPanel(); });
      $$("[data-hl-del]", pbody).forEach(b => b.onclick = () => { marks = marks.filter(m => m.id !== b.dataset.hlDel); writeList("m:" + id, marks); rerenderKeepScroll(); paintPanel(); });
      $$("[data-card]", pbody).forEach(b => b.onclick = () => {
        const m = marks.find(x => x.id === b.dataset.card);
        if (m) makeQuoteCard(m).catch(() => toast("Couldn't draw the card.", true));
      });
      const ex = $("[data-export]", pbody); if (ex) ex.onclick = exportNotes;
      $$("[data-note-edit]", pbody).forEach(b => b.onclick = () => { editing = b.dataset.noteEdit; paintPanel(); const t = $("#rdrNoteText", pbody); if (t) t.focus(); });
      $$("[data-note-cancel]", pbody).forEach(b => b.onclick = () => { editing = ""; paintPanel(); });
      $$("[data-note-save]", pbody).forEach(b => b.onclick = () => {
        const m = marks.find(x => x.id === b.dataset.noteSave); const t = $("#rdrNoteText", pbody);
        if (m) { m.note = t ? t.value.trim() : ""; writeList("m:" + id, marks); }
        editing = ""; paintPanel();
      });
      const add = $("#rdrBmAdd", pbody); if (add) add.onclick = toggleBookmark;
    }
  }
  function rerenderKeepScroll() {
    const top = scroller.scrollTop;
    const raw = String(textCache[idx] || "").split(/\n{2,}/).map(s => s.trim()).filter(Boolean);
    renderPage(raw);
    scroller.scrollTop = top;
  }
  function scrollToMark(mid) {
    const el = page.querySelector(`[data-mark="${(window.CSS && CSS.escape) ? CSS.escape(mid) : mid}"]`);
    if (el) el.scrollIntoView({ block: "center", behavior: "auto" });
  }
  async function searchBook(q) {
    q = String(q || "").trim();
    findQ = q;
    const resEl = $("#rdrFindRes", pbody);
    if (!resEl) return;
    if (q.length < 2) { resEl.innerHTML = `<p class="small">Type at least two letters.</p>`; return; }
    resEl.innerHTML = `<p class="small"><span class="spinner" style="display:inline-block;vertical-align:middle;margin-right:8px"></span>Searching ${chs.length} chapters…</p>`;
    try { if (!book.loaded) await loadAllChapters(book); }
    catch (e) { resEl.innerHTML = `<p class="small">Couldn't load every chapter.</p>`; return; }
    for (let i = 0; i < chs.length; i++) textCache[i] = chs[i].x;
    const ql = q.toLowerCase();
    let out = "", total = 0;
    for (let i = 0; i < chs.length && total < 80; i++) {
      const text = String(chs[i].x || ""), tl = text.toLowerCase();
      let from = 0, n = 0, snips = [];
      while (n < 3 && total < 80) {
        const k = tl.indexOf(ql, from);
        if (k < 0) break;
        const pre = text.slice(Math.max(0, k - 48), k).replace(/\s+/g, " ");
        const hit = text.slice(k, k + q.length);
        const post = text.slice(k + q.length, k + q.length + 58).replace(/\s+/g, " ");
        snips.push(`…${esc(pre)}<b>${esc(hit)}</b>${esc(post)}…`);
        from = k + q.length; n++; total++;
      }
      if (snips.length) out += `<div class="rdr-hit"><div class="rdr-hit-t">${i + 1}. ${esc(chs[i].t || "")}</div>${snips.map(s => `<button type="button" class="rdr-hit-s" data-find-ch="${i}">${s}</button>`).join("")}</div>`;
    }
    resEl.innerHTML = out ? `<p class="small" style="margin:0 0 8px">${total}${total >= 80 ? "+" : ""} match${total === 1 ? "" : "es"}</p>${out}` : `<p class="small">No matches in this book.</p>`;
    $$("[data-find-ch]", resEl).forEach(b => b.onclick = () => {
      const ch = Number(b.dataset.findCh);
      showChapter(ch, { find: q });
      if (innerWidth < 760) closePanel();
    });
  }

  /* ---------- bookmarks ---------- */
  function toggleBookmark() {
    const k = bms.findIndex(b => b.ch === idx);
    if (k >= 0) { bms.splice(k, 1); toast("Bookmark removed"); }
    else { bms.push({ ch: idx, at: Date.now() }); toast("Bookmarked chapter " + (idx + 1)); }
    writeList("b:" + id, bms);
    paintTop();
    if (!panel.hidden && pt === "notes") paintPanel();
  }

  /* ---------- selection menu: highlight / note / copy / ask ---------- */
  selEl.innerHTML = HL_COLORS.map(c => `<button type="button" class="selc c-${c}" data-hl="${c}" title="Highlight" aria-label="Highlight in ${c}"></button>`).join("")
    + `<span class="selsep"></span>
       <button type="button" class="selb" data-sel="note" title="Add a note" aria-label="Add a note">${ICON.pencil}</button>
       <button type="button" class="selb" data-sel="copy" title="Copy" aria-label="Copy">${ICON.copy}</button>
       <button type="button" class="selb" data-sel="ask" title="Ask the assistant" aria-label="Ask the assistant">${ICON.spark}</button>`;
  function hideSel() { selEl.hidden = true; selInfo = null; }
  function offsetIn(el, node, off) {
    try { const r = document.createRange(); r.selectNodeContents(el); r.setEnd(node, off); return r.toString().length; } catch (e) { return 0; }
  }
  function onSelection() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) { hideSel(); return; }
    const r = sel.getRangeAt(0);
    const pOf = n => {
      if (!n) return null;
      const el = n.nodeType === 1 ? n : n.parentElement;
      return el && el.closest ? el.closest("p[data-p]") : null;
    };
    const spEl = pOf(r.startContainer), epEl = pOf(r.endContainer);
    if (!spEl || !epEl || !page.contains(spEl) || !page.contains(epEl)) { hideSel(); return; }
    let quote = "";
    try { quote = r.toString().replace(/\s+/g, " ").trim(); } catch (e) { quote = ""; }
    if (quote.length < 2) { hideSel(); return; }
    selInfo = { sp: Number(spEl.dataset.p), so: offsetIn(spEl, r.startContainer, r.startOffset), ep: Number(epEl.dataset.p), eo: offsetIn(epEl, r.endContainer, r.endOffset), quote };
    if (selInfo.sp === selInfo.ep && selInfo.eo <= selInfo.so) { hideSel(); return; }
    const rect = r.getBoundingClientRect();
    selEl.hidden = false;
    const w = selEl.offsetWidth || 260, h = selEl.offsetHeight || 44;
    selEl.style.left = clamp(rect.left + rect.width / 2 - w / 2, 8, Math.max(8, innerWidth - w - 8)) + "px";
    selEl.style.top = clamp(rect.top - h - 12 >= 8 ? rect.top - h - 12 : rect.bottom + 12, 8, Math.max(8, innerHeight - h - 8)) + "px";
  }
  async function addMark(color, withNote) {
    const s = selInfo; if (!s) return;
    const spText = blocks[s.sp] || "", epText = blocks[s.ep] || "";
    const m = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      ch: idx, sp: s.sp, so: s.so, ep: s.ep, eo: s.eo, quote: s.quote, color,
      spQuote: spText.slice(s.so, s.so + 80),
      epQuote: epText.slice(Math.max(0, s.eo - 80), s.eo),
      note: "", at: Date.now(),
    };
    marks.push(m);
    await writeList("m:" + id, marks);
    cfg.set("reader.hlcolor", color);
    try { window.getSelection().removeAllRanges(); } catch (e) { /* noop */ }
    hideSel();
    rerenderKeepScroll();
    if (withNote) { editing = m.id; openPanel("notes"); const t = $("#rdrNoteText", pbody); if (t) t.focus(); }
    else { toast("Highlighted"); if (!panel.hidden && pt === "notes") paintPanel(); }
  }
  selEl.addEventListener("mousedown", e => e.preventDefault());
  selEl.addEventListener("click", async e => {
    const b = e.target.closest("button"); if (!b || !selInfo) return;
    const s = selInfo;
    if (b.dataset.hl) return addMark(b.dataset.hl, false);
    if (b.dataset.sel === "note") return addMark(RP.color(), true);
    if (b.dataset.sel === "copy") {
      try { await navigator.clipboard.writeText(s.quote); toast("Copied"); }
      catch (err) { toast("Couldn't copy — the clipboard is blocked.", true); }
      try { window.getSelection().removeAllRanges(); } catch (err) { /* noop */ }
      hideSel(); return;
    }
    if (b.dataset.sel === "ask") {
      try { setExtraContext(`${book.title} — ${chs[idx].t}`, textCache[idx] || ""); } catch (err) { /* optional */ }
      hideSel();
      location.hash = href("ask") + "?q=" + encodeURIComponent(`In ${book.title}, chapter “${chs[idx].t}”, explain this passage: “${s.quote.slice(0, 400)}”`);
    }
  });

  /* ---------- read aloud ---------- */
  /* ---------- quote card: render a highlight as a shareable PNG ---------- */
  const CARD_THEMES = {
    dark: { a: "#1b150d", b: "#0b0906", fg: "#efe6d2", mut: "#b9ab8d" },
    light: { a: "#fffdf8", b: "#f1e7d2", fg: "#241f16", mut: "#6d6350" },
    sepia: { a: "#f5ead0", b: "#e5d4b2", fg: "#372a17", mut: "#6f5c3c" },
    night: { a: "#101010", b: "#050505", fg: "#d9d4ca", mut: "#9b978e" },
  };
  /* the card wears the reader's live accent and paper (which follow the 10 theme × accent appearances) —
     resolve the CSS variables through a throw-away element so canvas gets a real colour, not color-mix() */
  function cardColors(rt) {
    const host = document.querySelector(".rdr") || document.documentElement;
    const probe = document.createElement("i");
    probe.style.cssText = "position:absolute;left:-9999px;top:0;visibility:hidden;pointer-events:none";
    host.appendChild(probe);
    const read = (expr, fallback) => {
      probe.style.color = expr;
      const c = getComputedStyle(probe).color;
      return c && c !== "rgba(0, 0, 0, 0)" ? c : fallback;
    };
    const accent = read("var(--racc, #e0b354)", "rgb(224, 179, 84)");
    const def = CARD_THEMES[rt] || CARD_THEMES.dark;
    const th = (rt === "dark" || rt === "light") ? {
      a: read(`var(--rpanel, ${def.a})`, def.a),
      b: read(`var(--rbg, ${def.b})`, def.b),
      fg: read(`var(--rfg, ${def.fg})`, def.fg),
      mut: read(`var(--rmut, ${def.mut})`, def.mut),
    } : def;
    probe.remove();
    const rgb = (accent.match(/\d+(\.\d+)?/g) || []).slice(0, 3).map(Number);
    return { accent, rgb: rgb.length === 3 ? rgb : [224, 179, 84], ...th };
  }
  function wrapLines(g, text, maxW) {
    const words = text.split(/\s+/), lines = [];
    let cur = "";
    for (const w of words) {
      const t = cur ? cur + " " + w : w;
      if (cur && g.measureText(t).width > maxW) { lines.push(cur); cur = w; } else cur = t;
    }
    if (cur) lines.push(cur);
    return lines;
  }
  async function makeQuoteCard(m) {
    if (!m) return;
    const th = cardColors(RP.theme());
    const ca = th;
    const W = 1080, H = 1350;
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const g = cv.getContext("2d");
    if (!g) throw new Error("no canvas");
    const grad = g.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, th.a); grad.addColorStop(1, th.b);
    g.fillStyle = grad; g.fillRect(0, 0, W, H);
    if (RP.theme() === "dark" || RP.theme() === "night") {
      const rg = g.createRadialGradient(W / 2, H * 0.34, 30, W / 2, H * 0.34, 760);
      rg.addColorStop(0, `rgba(${ca.rgb[0]},${ca.rgb[1]},${ca.rgb[2]},.11)`); rg.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = rg; g.fillRect(0, 0, W, H);
    }
    g.strokeStyle = ca.accent; g.globalAlpha = .42; g.lineWidth = 3; g.strokeRect(46, 46, W - 92, H - 92); g.globalAlpha = 1;
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillStyle = ca.accent; g.font = "600 22px ui-sans-serif, system-ui, sans-serif";
    try { g.letterSpacing = "6px"; } catch (e) { /* older canvas */ }
    g.fillText("ICE & FIRE LIBRARY", W / 2, 128);
    try { g.letterSpacing = "0px"; } catch (e) { /* older canvas */ }
    g.fillStyle = ca.accent; g.font = "700 120px Georgia, 'Times New Roman', serif";
    g.fillText("“", W / 2, 256);
    let txt = String(m.quote || "").replace(/\s+/g, " ").trim();
    if (txt.length > 450) txt = txt.slice(0, 448).trimEnd() + "…";
    const maxW = W - 240, FONT = "italic $px Georgia, 'Times New Roman', serif";
    let size = 60, lines = [];
    for (; size >= 30; size -= 2) {
      g.font = FONT.replace("$", size);
      lines = wrapLines(g, txt, maxW);
      if (lines.length * size * 1.42 <= 690) break;
    }
    g.fillStyle = th.fg;
    const lh = size * 1.42, y0 = 628 - ((lines.length - 1) * lh) / 2;
    lines.forEach((l, i) => g.fillText(l, W / 2, y0 + i * lh));
    g.fillStyle = ca.accent; g.font = "400 30px Georgia, serif"; g.fillText("✦", W / 2, 1042);
    g.strokeStyle = ca.accent; g.globalAlpha = .5; g.lineWidth = 2;
    g.beginPath(); g.moveTo(W / 2 - 70, 1084); g.lineTo(W / 2 + 70, 1084); g.stroke(); g.globalAlpha = 1;
    const title = String(book.title || "");
    let tSize = 44;
    g.font = `600 ${tSize}px Georgia, 'Times New Roman', serif`;
    while (g.measureText(title).width > W - 220 && tSize > 24) { tSize -= 2; g.font = `600 ${tSize}px Georgia, 'Times New Roman', serif`; }
    g.fillStyle = th.fg; g.fillText(title, W / 2, 1150);
    const chTitle = chs[m.ch] ? String(chs[m.ch].t || "") : "";
    let cap = [`Chapter ${(Number(m.ch) || 0) + 1}`, chTitle, book.author || ""].filter(Boolean).join(" · ");
    g.font = "400 24px ui-sans-serif, system-ui, sans-serif";
    while (g.measureText(cap).width > W - 200 && cap.length > 16) cap = cap.slice(0, Math.max(14, cap.length - 6)).trimEnd() + "…";
    g.fillStyle = th.mut; g.fillText(cap, W / 2, 1212);
    const url = cv.toDataURL("image/png");
    const name = `${slug(book.title || "book")}-${slug(chTitle || "chapter-" + ((Number(m.ch) || 0) + 1))}.png`;
    openLayer(`<div class="modal qcard" role="dialog" aria-modal="true" aria-label="Quote card">
      <div class="qcard-img"><img src="${url}" alt="Quote card"></div>
      <div class="row" style="margin-top:14px;justify-content:flex-end"><button class="btn ghost" type="button" data-x>Close</button><button class="btn gold" type="button" data-dl>${ICON.download} Download PNG</button></div>
    </div>`, {
      onMount(layer, close) {
        layer.querySelector("[data-x]").onclick = close;
        layer.querySelector("[data-dl]").onclick = () => {
          try {
            const a = document.createElement("a"); a.href = url; a.download = name;
            document.body.appendChild(a); a.click(); a.remove();
            toast("Card saved");
          } catch (e) { toast("Couldn't save the card.", true); }
        };
      },
    });
  }

  function buildChunks() {
    const out = [];
    let wordBase = 0;
    for (let i = 0; i < blocks.length; i++) {
      const t = blocks[i].trim();
      if (t.length <= 420) { out.push({ p: i, text: t, w0: wordBase }); wordBase += wordsOfText(t); continue; }
      const sents = t.match(/[^.!?…]+[.!?…]+["”']?|\S[^.!?…]*$/g) || [t];
      let buf = "";
      for (const s of sents) {
        if (buf && (buf + s).length > 380) { const str = buf.trim(); out.push({ p: i, text: str, w0: wordBase }); wordBase += wordsOfText(str); buf = ""; }
        buf += s;
      }
      if (buf.trim()) { const str = buf.trim(); out.push({ p: i, text: str, w0: wordBase }); wordBase += wordsOfText(str); }
    }
    return out;
  }
  function markSpeaking(p, w0 = 0) {
    page.querySelectorAll("p.speaking").forEach(e => e.classList.remove("speaking"));
    if (speakDec) { undecorateWords(speakDec); speakDec = null; }
    if (p === null || p === undefined) return;
    const el = page.querySelector(`p[data-p="${p}"]`);
    if (el) { el.classList.add("speaking"); speakDec = decorateWords(el, w0); }
  }
  function stopSpeak() {
    if (tts) { tts.stopped = true; tts = null; }
    stopSpeaking();
    listenBtn.classList.remove("on");
    listenBtn.title = "Read aloud";
    rdr.classList.remove("listening");
    lbar.classList.remove("loading");
    lbar.hidden = true;
    markSpeaking(null);
  }
  function toggleListen() {
    if (tts) { stopSpeak(); return; }
    const chunks = buildChunks();
    if (!chunks.length) return;
    tts = { i: 0, stopped: false, rate: ttsRate, gen: 0, next: null };
    listenBtn.classList.add("on");
    listenBtn.title = "Stop reading aloud";
    rdr.classList.add("listening");
    lbar.hidden = false;
    const next = () => {
      if (!tts || tts.stopped) return;
      const c = chunks[tts.i];
      if (!c) { stopSpeak(); toast("End of chapter"); return; }
      const gen = tts.gen;
      markSpeaking(c.p, c.w0);
      const el = page.querySelector(`p[data-p="${c.p}"]`);
      if (el) { const r = el.getBoundingClientRect(); if (r.bottom < 80 || r.top > innerHeight - 120) el.scrollIntoView({ block: "center", behavior: "smooth" }); }
      speakText(c.text, () => { if (tts && !tts.stopped && tts.gen === gen) { tts.i++; next(); } }, { rate: tts.rate });
    };
    tts.next = next;
    next();
  }
  const RATES = [0.8, 1, 1.25, 1.5, 1.75, 2];
  function paintRateBtn() {
    const b = $("#rdrListenRate", root);
    if (b) b.textContent = (Math.round(ttsRate * 100) / 100 + "").replace(/^0\./, ".") + "×";
  }
  function cycleRate() {
    const i = RATES.findIndex(r => Math.abs(r - ttsRate) < 0.02);
    ttsRate = RATES[(i + 1) % RATES.length];
    paintRateBtn();
    if (tts && !tts.stopped) {
      tts.rate = ttsRate;
      tts.gen++;
      stopSpeaking();
      if (tts && !tts.stopped && tts.next) tts.next();
    }
  }
  const offSpeech = onSpeechStatus(s => {
    if (lbar && !lbar.hidden) lbar.classList.toggle("loading", s.status === "loading");
  });
  const offProgress = onSpeechProgress(p => {
    if (!speakDec) return;
    setActiveWord(speakDec, p ? p.wordIndex : null);
    const sp = p && speakDec.byWord.get(p.wordIndex)?.[0];
    if (sp) {
      const r = sp.getBoundingClientRect();
      if (r.bottom < 80 || r.top > innerHeight - 120) sp.scrollIntoView({ block: "center", behavior: "auto" });
    }
  });

  /* ---------- wiring ---------- */
  $("#rdrTools", root).onclick = () => { if (!panel.hidden && pt === "tools") closePanel(); else openPanel("tools"); };
  $("#rdrFind", root).onclick = () => openPanel("find");
  $("#rdrNotes", root).onclick = () => openPanel("notes");
  $("#rdrPanelClose", root).onclick = closePanel;
  $$(".rdr-ptabs button[data-pt]", panel).forEach(b => b.onclick = () => { pt = b.dataset.pt; openPanel(pt); });
  $("#rdrAa", root).onclick = () => { if (aaPanel.hidden) showAa(); else hideAa(); };
  bmBtn.onclick = toggleBookmark;
  listenBtn.onclick = toggleListen;
  $("#rdrListenStop", root).onclick = stopSpeak;
  $("#rdrListenRate", root).onclick = cycleRate;
  $("#rdrFull", root).onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
      else throw new Error("unsupported");
    } catch (e) { toast("Full screen isn't available here.", true); }
  };
  $("#rdrPaged", root).onclick = () => setPaged(!pagedOn);
  $("#rdrPagedWrap", root).addEventListener("click", e => { if (e.target.closest("button")) return; setChrome(rdr.classList.contains("chrome-off")); });
  const onRdrResize = debounce(() => { if (pagedOn && paged) paged.fit(); }, 160);
  window.addEventListener("resize", onRdrResize);
  document.addEventListener("fullscreenchange", () => {
    const b = $("#rdrFull", root); if (!b) return;
    b.innerHTML = document.fullscreenElement ? ICON.shrink : ICON.expand;
    b.title = document.fullscreenElement ? "Exit full screen" : "Full screen";
  });
  prevBtn.onclick = () => go(idx - 1);
  nextBtn.onclick = () => go(idx + 1);
  prevBtn.setAttribute("data-silent", ""); nextBtn.setAttribute("data-silent", "");   // go() plays the page turn
  range.addEventListener("input", () => {
    const overall = Number(range.value) / 1000;
    const pos = overall * chs.length;
    const i = clamp(Math.floor(pos), 0, chs.length - 1);
    const f = clamp(pos - i, 0, 1);
    where.textContent = (chs[i].t || "") + (i === idx ? "" : " · " + Math.round(f * 100) + "%");
  });
  range.addEventListener("change", () => {
    const overall = Number(range.value) / 1000;
    const pos = overall * chs.length;
    const i = clamp(Math.floor(pos), 0, chs.length - 1);
    const f = clamp(pos - i, 0, 1);
    showChapter(i, { frac: f });
  });

  scroller.addEventListener("scroll", () => {
    const t = scroller.scrollTop;
    if (Math.abs(t - lastTop) > 36) { setChrome(t < lastTop || t < 40); lastTop = t; }
    if (!selEl.hidden) hideSel();
    paintProgress();
    saveProg();
    scheduleFocus();
  }, { passive: true });
  scroller.addEventListener("wheel", pauseAuto, { passive: true });
  scroller.addEventListener("touchstart", pauseAuto, { passive: true });
  scroller.addEventListener("click", e => {
    const sel = window.getSelection();
    let picked = "";
    try { picked = sel && sel.rangeCount && !sel.isCollapsed ? sel.getRangeAt(0).toString().trim() : ""; } catch (err) { picked = ""; }
    if (picked) return;
    if (e.target.closest("button, a, input, textarea, label")) return;
    const xr = e.target.closest("[data-xr]");
    if (xr) { showXray(xr.dataset.xr, e.clientX, e.clientY); return; }
    const mk = e.target.closest("[data-mark]");
    if (mk) { editing = ""; openPanel("notes"); scrollToMark(mk.dataset.mark); return; }
    hideXray();
    setChrome(rdr.classList.contains("chrome-off"));
  });
  page.addEventListener("mouseup", () => setTimeout(onSelection, 0));
  page.addEventListener("touchend", () => setTimeout(onSelection, 220));
  page.addEventListener("keyup", () => setTimeout(onSelection, 0));

  function onKey(e) {
    if (!document.body.contains(rdr)) return;
    const tgt = e.target instanceof Element ? e.target : null;
    if (document.querySelector("#layers > *") || document.querySelector(".tagpop")) return;   // a sheet, the palette or the tag editor owns the keys
    if (e.key === "Escape") {
      if (!aaPanel.hidden) return hideAa();
      if (!$("#rdrXray", root).hidden) return hideXray();
      if (!panel.hidden) return closePanel();
      if (!selEl.hidden) return hideSel();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (tgt && (/input|textarea|select/i.test(tgt.tagName) || tgt.isContentEditable)) return;
    // a focused button or link keeps its own Space / Enter / Home / End
    const onControl = tgt && tgt.closest && tgt.closest("button,a[href],summary,[role='button']");
    if (pagedOn && paged) {
      if (tgt && paged.el && paged.el.contains(tgt)) return;          // the paged reader turns its own pages while it has focus
      if (onControl && (e.key === " " || e.key === "Enter")) return;
      if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); paged.prev(); return; }
      if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") { e.preventDefault(); paged.next(); return; }
      if (e.key === "Home") { e.preventDefault(); paged.open(0); return; }
      if (e.key === "End") { e.preventDefault(); const pgs = paged.pages(); paged.open(anchorOfPage(pgs, pagedOffs, Math.max(0, pgs.length - 1))); return; }
      if (e.key === "f" || e.key === "F") { toast("Focus mode works in scroll view."); return; }
      return;
    }
    if (e.key === "f" || e.key === "F") { focusOn = !focusOn; cfg.set("reader.focus", focusOn ? true : undefined); applyFocus(); toast(focusOn ? "Focus mode on" : "Focus mode off"); return; }
    if (onControl && (e.key === " " || e.key === "Enter" || e.key === "Home" || e.key === "End")) return;
    if (e.key === "ArrowLeft") go(idx - 1);
    else if (e.key === "ArrowRight") go(idx + 1);
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = Math.round(scroller.clientHeight * 0.12);
      const smooth = document.documentElement.dataset.motion === "reduce" ? "auto" : "smooth";
      scroller.scrollBy({ top: e.key === "ArrowDown" ? step : -step, behavior: smooth });
    }
    else if (e.key === " " || e.key === "PageDown") { e.preventDefault(); scroller.scrollBy({ top: scroller.clientHeight * 0.92, behavior: "auto" }); }
    else if (e.key === "PageUp") { e.preventDefault(); scroller.scrollBy({ top: -scroller.clientHeight * 0.92, behavior: "auto" }); }
    else if (e.key === "Home") { e.preventDefault(); scroller.scrollTo({ top: 0, behavior: "auto" }); }
    else if (e.key === "End") { e.preventDefault(); scroller.scrollTo({ top: scroller.scrollHeight, behavior: "auto" }); }
  }
  document.addEventListener("keydown", onKey);

  /* ---------- reading time stats ---------- */
  const tick = () => {
    if (document.visibilityState !== "visible" || !document.body.contains(rdr)) return;
    stats.ms = (stats.ms || 0) + 15000;
    const k = dayKey();
    stats.byDay[k] = (stats.byDay[k] || 0) + 15000;
    if (!stats.days.includes(k)) { stats.days.push(k); stats.days = stats.days.slice(-400); }
    const keys = Object.keys(stats.byDay);
    if (keys.length > 420) { keys.sort(); for (const old of keys.slice(0, keys.length - 420)) delete stats.byDay[old]; }
    stats.last = Date.now();
    saveStats(stats);
  };
  const statsTimer = setInterval(tick, 15000);

  /* ---------- boot ---------- */
  [marks, bms] = await Promise.all([readList("m:" + id), readList("b:" + id)]);
  applyAa();
  rdr.classList.toggle("paged", pagedOn);
  paintPagedBtn();
  applyFocus();
  await loadXray();
  await showChapter(idx, { frac: startFrac });

  // the ambience buttons follow changes made elsewhere (Settings sheet, palette)
  const onAudio = () => {
    const c = getAudioConfig(), on = c.ambOn ? c.amb : "none";
    $$("#tlAmb button", pbody).forEach(x => { x.classList.toggle("on", x.dataset.v === on); x.setAttribute("aria-pressed", String(x.dataset.v === on)); });
  };
  window.addEventListener("audiochange", onAudio);
  const obs = new MutationObserver(() => {
    if (!document.body.contains(rdr)) {
      clearInterval(statsTimer);
      cancelAnimationFrame(autoRaf);
      cancelAnimationFrame(focusRaf);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onRdrResize);
      destroyPaged();
      window.removeEventListener("audiochange", onAudio);
      offSpeech();
      offProgress();
      stopSpeak();
      saveProg();
      saveStats(stats);
      try { if (document.fullscreenElement) document.exitFullscreen(); } catch (e) { /* noop */ }
      obs.disconnect();
    }
  });
  obs.observe(document.body, { childList: true, subtree: true });
}
