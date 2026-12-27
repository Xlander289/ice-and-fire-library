/* views/library.js — Home, Books (the library — the reader system lives here), Book detail.
   Books: every volume of the canon plus the copies stored on this device (uploaded EPUB/TXT and written
   fanfictions), with the reading hero, stats, insights, progress bars, import and the tag filter. A volume or a
   copy whose text is available (ships with the library → `read` on the volume; or sits in this browser) gets the
   automated "Available" tag, a green glow and a Read / Continue button straight into the reader. */
import { esc, href, lib, bookData, jget, $, $$, num, toast, cfg } from "../core.js";
import { ICON, pageHead, emptyBox, coverHtml, chip, chunkList, avatarHtml, openLayer, confirmDialog } from "../ui.js";
import { listBooks, saveBook, deleteBook, storageAvailable } from "../books-store.js";
import { buildFilterBar, tagsOf, matchItem, tagRow, openTagEditor, loadUserTags, userTags, vocabulary } from "../tags.js";
import { parseBookFile } from "../epub.js";
import { houseArt, artImg } from "../art.js";
import { insightsHtml, bindInsights, statsLine, timeStr, WPM } from "../insights.js";
import { mountReviews } from "../reviews.js";
import { ratingBadge, crossoverBadge } from "../fanfic-ui.js";
import { fanficMeta, fandomSlug, fandomShort } from "../fanfic-tags.js";
import { nsfwMode, setNsfwMode, nsfwSplit, nsfwNotice } from "../nsfw.js";

const sum = (a, f) => a.reduce((s, x) => s + (Number(f(x)) || 0), 0);
const acc = (inner, title, extra = "", open = false) =>
  `<details class="acc" ${open ? "open" : ""}><summary><span>${title}</span>${extra}</summary><div class="accbody">${inner}</div></details>`;

/* ---------- Home ---------- */
export async function homeView(root) {
  const L = await lib();
  const ms = L.asoiaf.mainSeries, pre = L.asoiaf.prequels, comp = L.asoiaf.companions;
  const chapters = sum(ms, b => b.chapters);
  const episodes = sum(L.gameOfThrones.seasons, s => s.episodes);
  const previews = (ms.find(b => b.previewChapters) || {}).previewChapters || 0;
  let imported = [];
  try { imported = await listBooks(); } catch (e) { /* storage unavailable */ }
  const cont = imported.find(b => b.lastAt) || imported.find(b => b.builtIn);

  root.innerHTML = `
  <section class="hero">
    <h1>The <span>Ice &amp; Fire</span> Library</h1>
    <p>A Song of Ice and Fire and HBO's Game of Thrones, in one place.</p>
    <div class="stats">
      <a class="stat" href="${href("books")}"><b data-count="${ms.length + pre.length + comp.length}">${ms.length + pre.length + comp.length}</b><span>books</span></a>
      <a class="stat" href="${href("books")}"><b data-count="${chapters + previews}">${num(chapters + previews)}</b><span>chapters${previews ? " + previews" : ""}</span></a>
      <a class="stat" href="${href("tv")}"><b data-count="${episodes}">${num(episodes)}</b><span>episodes</span></a>
      <a class="stat" href="${href("characters")}"><b data-count="2,100+">2,100+</b><span>characters</span></a>
      <a class="stat" href="${href("houses")}"><b data-count="444">444</b><span>houses</span></a>
      <a class="stat" href="${href("places")}"><b data-count="227">227</b><span>places</span></a>
    </div>
  </section>

  ${cont ? `<details class="acc pageacc" id="homeKeep" open><summary><span>Keep reading</span></summary><div class="accbody"><div class="list">
      <a class="listrow" href="${href("read", cont.id, cont.lastChapter || 0)}">
        <span class="main"><span class="t">${esc(cont.title)}</span>
        <span class="s">${esc(cont.author || "")}${cont.lastAt ? " · chapter " + ((cont.lastChapter || 0) + 1) + " of " + cont.chapters : " · " + cont.chapters + " chapters"}</span></span>
        <span class="side">${ICON.chevron}</span>
      </a>
    </div></div></details>` : ""}

  <details class="acc pageacc" id="homeBrowse" open><summary><span>Browse</span></summary><div class="accbody"><div class="tiles">
    <a class="tile" href="${href("books")}">${ICON.book}<span>Books</span></a>
    <a class="tile" href="${href("tv")}">${ICON.tv}<span>Seasons</span></a>
    <a class="tile" href="${href("characters")}">${ICON.users}<span>Characters</span></a>
    <a class="tile" href="${href("houses")}">${ICON.shield}<span>Houses</span></a>
    <a class="tile" href="${href("places")}">${ICON.pin}<span>Places</span></a>
    <a class="tile" href="${href("fanfics")}">${ICON.quill}<span>Fanfictions</span></a>
    <a class="tile" href="${href("network")}">${ICON.globe}<span>Network</span></a>
    <a class="tile" href="${href("ask")}">${ICON.spark}<span>Assistant</span></a>
  </div></div></details>
  <div id="homeTagsWrap"></div>`;

  // browse-by-tag: the fandoms in use, then the book / reading / show facets — not whichever character-house
  // names happen to have the biggest raw counts (those live in the tag browser's Characters group)
  loadUserTags().then(() => vocabulary("all")).then(v => {
    const wrap = $("#homeTagsWrap", root);
    if (!wrap || !v.length) return;
    const byTag = new Map(v.map(x => [x.tag, x]));
    const picks = [], seen = new Set();
    const add = (tag, label, cls, kind) => {
      const x = byTag.get(tag);
      if (!x || seen.has(tag) || picks.length >= 16) return;
      const n = kind ? (x.kinds[kind] || 0) : x.n;   // count the items of the group the chip stands for
      if (!n) return;
      seen.add(tag); picks.push({ tag, n, label: label || "#" + tag, cls: cls || "" });
    };
    const fmap = new Map();
    for (const b of imported) {
      if (b.kind !== "fanfic") continue;
      for (const name of fanficMeta(b).fandoms) {
        const slug = fandomSlug(name);
        if (slug && !fmap.has(slug)) fmap.set(slug, fandomShort(name));
      }
    }
    for (const [slug, label] of fmap) add(slug, label, "fandom", "fanfic");
    const nBook = x => (x.kinds.book || 0) + (x.kinds.ebook || 0);
    v.filter(x => nBook(x)).sort((a, b) => nBook(b) - nBook(a)).slice(0, 8)
      .forEach(x => add(x.tag, null, "", x.kinds.book ? "book" : "ebook"));
    for (const [t, k] of [["pov", "character"], ["season 1", "episode"], ["finale", "episode"], ["premiere", "episode"]]) add(t, null, "", k);
    wrap.innerHTML = `<details class="acc" style="margin-top:26px"><summary><span class="acci">${ICON.hash}</span><span>Browse by tag</span><span class="count">${num(v.length)} tags</span></summary>
      <div class="accbody"><div class="chips tagstrip">${picks.map((x, i) => `<a class="tgchip${x.cls ? " " + x.cls : ""}" href="${href("tags", x.tag)}" data-tag="${esc(x.tag)}" style="--i:${Math.min(i, 16)}">${esc(x.label)}<b>${num(x.n)}</b></a>`).join("")}
      <a class="tgchip more" href="${href("tags")}">${ICON.hash}<span>All tags</span></a></div></div></details>`;
  }).catch(() => { /* tags are optional */ });
}

/* ---------- Books: the library (canon volumes + local copies) ---------- */
const AVAIL = `<span class="badge avail">${ICON.check}Available</span>`;

function canonCard(v, label, shelf) {
  const copy = v.read ? shelf.get(v.read) : null;
  const pct = Math.round(((copy && copy.lastPct) || 0) * 100);
  const started = !!(copy && copy.lastAt);
  const badges = v.read
    ? `${AVAIL}<span class="badge">${v.readChapters || v.chapters} ch.</span>`
    : (v.status ? `<span class="badge gold">${esc(v.status)}</span>` : `<span class="badge">${v.chapters} ch.</span> <span class="badge">${v.characters} characters</span>`);
  const act = v.read
    ? `<a class="btn sm ${started ? "" : "gold"}" href="${href("read", v.read, (copy && copy.lastChapter) || 0)}">${ICON.reader}${started ? "Continue" : "Read"}</a>${started ? `<span class="grow"></span><span class="bc-pct">${pct}%</span>` : ""}`
    : `<span class="bc-note">No readable text in the library yet</span>`;
  return `<div class="card bcard${v.read ? " avail" : ""}">
    <a class="bc-main" href="${href("books", v.folder)}">${coverHtml(v, label)}
      <div class="body"><h3>${esc(label)}</h3><div class="row tight">${badges}</div>${v.released ? `<span class="small">${esc(String(v.released).slice(0, 10))}</span>` : ""}</div>
    </a>
    ${started ? `<div class="bcbar" title="${pct}% read"><i style="width:${pct}%"></i></div>` : ""}
    <div class="bc-act">${act}</div>
  </div>`;
}

function localCard(b, x = {}) {
  const pct = Math.round((b.lastPct || 0) * 100);
  const fan = b.kind === "fanfic";
  const to = href("read", b.id, b.lastChapter || 0);
  const mine = userTags("ebook:" + b.id);
  return `<div class="card bcard${fan ? " story" : " avail"}">
    <a class="bc-main" href="${to}">${coverHtml(b, b.title)}
      <div class="body"><h3>${esc(b.title)}</h3>
        <div class="row tight">${fan ? `${ratingBadge(b)}${crossoverBadge(b)}<span class="badge gold">fanfic</span>` : AVAIL}<span class="badge">${b.chapters} ch.</span></div>
        <span class="small">${esc(b.author || (fan ? "your story" : "imported"))}</span>
        ${mine.length ? `<div class="shtags">${mine.slice(0, 4).map(t => `<span class="shtag">#${esc(t)}</span>`).join("")}</div>` : ""}
      </div>
    </a>
    ${pct ? `<div class="bcbar" title="${pct}% read"><i style="width:${pct}%"></i></div>` : ""}
    <div class="bc-act">
      <a class="btn sm gold" href="${to}">${ICON.reader}${b.lastAt ? "Continue" : "Read"}</a><span class="grow"></span>
      ${fan ? `<a class="icobtn sm" href="${href("fanfics", b.id)}" title="Open in the writing workspace" aria-label="Open ${esc(b.title)} in the writing workspace">${ICON.pencil}</a>` : ""}
      <button class="icobtn sm" type="button" data-tags="${esc(b.id)}" title="Edit tags" aria-label="Edit tags for ${esc(b.title)}">${ICON.tag}</button>
      <button class="icobtn sm" type="button" data-del="${esc(b.id)}" title="Delete book" aria-label="Delete ${esc(b.title)}">${ICON.trash}</button>
    </div>
  </div>`;
}

export async function booksView(root) {
  const L = await lib();
  await loadUserTags();
  const canStore = storageAvailable();
  let shelf = [];
  const loadShelf = async () => { try { shelf = await listBooks(true); } catch (e) { shelf = []; } };
  await loadShelf();

  root.innerHTML = pageHead("Books", "",
    `<button class="btn sm ghost icononly" id="insBtn" type="button" title="Reading insights" aria-label="Reading insights">${ICON.insights}</button>`
    + (canStore ? `<button class="btn sm ghost icononly" id="impBtn" type="button" title="Import a book" aria-label="Import a book">${ICON.upload}</button>` : ""))
    + `<div id="libHero"></div>
    <p class="small shelfstats" id="libStats"></p>
    <div id="bookFilterBar"></div>
    <div id="bookGroups"></div>`
    + (canStore ? `<details class="shelfimp" id="shelfImp"><summary>Import EPUB or TXT</summary>
      <div class="dropzone slim" id="drop">
        <p class="small" style="margin:0 0 10px">Drop an EPUB or TXT here, or choose one.</p>
        <button class="btn sm ghost" type="button" id="pickBtn">${ICON.upload} Choose file</button>
        <p class="small" id="importMsg" style="margin:10px 0 0"></p>
      </div></details>
      <input type="file" id="fileInput" accept=".epub,.txt,application/epub+zip,text/plain" multiple hidden>` : "");

  /* reading insights — part of the reader system, now on the Books page */
  $("#insBtn", root).onclick = () => openLayer(`<div class="modal ins-modal" role="dialog" aria-modal="true" aria-label="Reading insights">
      <div class="ins-head"><h3>Reading insights</h3><button class="icobtn" type="button" data-x aria-label="Close">${ICON.close}</button></div>
      <div class="ins-body" id="insBody">${insightsHtml()}</div>
    </div>`, {
    onMount(layer, close) {
      layer.querySelector("[data-x]").onclick = close;
      bindInsights(layer.querySelector("#insBody"));
    },
  });

  /* import EPUB / TXT (stored in this browser, tagged Available like every other local copy) */
  if (canStore) {
    const fileInput = $("#fileInput", root), msg = $("#importMsg", root);
    const importFiles = async files => {
      if (!files.length) return;
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        msg.textContent = `Reading ${f.name} (${i + 1}/${files.length})…`;
        try {
          if (f.size > 40 * 1024 * 1024) throw new Error("File is larger than 40 MB — split it or use a smaller edition.");
          const parsed = await parseBookFile(f);
          const meta = await saveBook(parsed);
          toast(`Imported “${meta.title}” (${meta.chapters} chapters)`);
        } catch (e) { toast(`Couldn't import ${f.name}: ${e.message || e}`, true); msg.textContent = `Failed: ${f.name} — ${e.message || e}`; }
      }
      msg.textContent = "";
      fileInput.value = "";
      await loadShelf();
      draw();
    };
    $("#impBtn", root).onclick = () => { const d = $("#shelfImp", root); d.open = true; fileInput.click(); };
    $("#pickBtn", root).onclick = () => fileInput.click();
    fileInput.onchange = () => importFiles([...fileInput.files]);
    const drop = $("#drop", root);
    ["dragenter", "dragover"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add("over"); }));
    ["dragleave", "drop"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove("over"); }));
    drop.addEventListener("drop", e => importFiles([...e.dataTransfer.files]));
  }

  const bar = await buildFilterBar($("#bookFilterBar", root), {
    placeholder: "Filter books — #tag or a word…", scope: ["book", "fanfic", "ebook"],
    onChange: () => draw(),
  });

  function leftStr(b) {
    const total = b.words || (b.chars ? b.chars / 6 : 0);
    if (!total) return "";
    const left = total * (1 - (b.lastPct || 0));
    return left > 0 ? timeStr(left / WPM) + " left" : "Finished";
  }
  function chapterLine(b) {
    const pct = Math.round((b.lastPct || 0) * 100);
    if (!b.lastAt) return [b.chapters + " chapters", b.words ? "about " + timeStr((b.words || 0) / WPM) : ""].filter(Boolean).join(" · ");
    return [`Chapter ${Math.min(b.chapters, (b.lastChapter || 0) + 1)} of ${b.chapters}`, pct + "%", leftStr(b)].filter(Boolean).join(" · ");
  }
  function heroHtml(all, keep) {
    let b = keep ? all.filter(x => x.lastAt > 0 && !(x.kind === "fanfic" && nsfwMode() === "hide" && fanficMeta(x).nsfw)).sort((x, y) => y.lastAt - x.lastAt)[0] : null;
    let kicker = "Continue reading", cta = "Resume";
    if (!b) {
      const first = (L.asoiaf.mainSeries || []).find(v => v.read);
      if (!first) return "";
      const c = all.find(x => x.id === first.read) || {};
      b = { id: first.read, title: c.title || first.title, author: c.author || "George R. R. Martin", coverLocal: first.coverLocal, chapters: c.chapters || first.readChapters || first.chapters || 0, words: c.words || first.readWords || 0, lastChapter: 0, lastPct: 0, lastAt: 0 };
      kicker = "Start reading"; cta = "Read";
    }
    const to = href("read", b.id, b.lastChapter || 0);
    const pct = Math.round((b.lastPct || 0) * 100);
    return `<section class="shhero">
      <a class="shhero-cover" href="${to}" aria-label="${esc(b.title)}">${coverHtml(b, b.title)}</a>
      <div class="shhero-body">
        <div class="shkicker">${kicker}</div>
        <h2>${esc(b.title)}</h2>
        <div class="shauthor">${esc(b.author || "")}</div>
        <div class="shbar big"><i style="width:${pct}%"></i></div>
        <div class="shhero-meta">${esc(chapterLine(b))}</div>
        <a class="btn gold" href="${to}">${ICON.reader} ${cta}</a>
      </div>
    </section>`;
  }

  function draw() {
    const st = bar.state();
    const active = st.tags.length + st.texts.length > 0;
    const smap = new Map(shelf.map(b => [b.id, b]));
    const groups = [
      ["Main series", L.asoiaf.mainSeries, b => (b.volume ? "Vol " + b.volume + " — " : "") + b.title],
      ["Prequels", L.asoiaf.prequels, b => b.title],
      ["Companions", L.asoiaf.companions, b => b.title],
    ];
    let html = "";
    for (const [name, list, label] of groups) {
      const items = list.filter(b => {
        const lb = label(b);
        return matchItem(st, tagsOf("book", b), lb + " " + name + " " + (b.chapters || "") + " chapters" + (b.read ? " readable" : ""));
      });
      if (!items.length) continue;
      html += `<details class="acc"${active ? " open" : ""}><summary><span>${name}</span><span class="count">${items.length}</span></summary>
        <div class="accbody"><div class="grid auto">${items.map(b => canonCard(b, label(b), smap)).join("")}</div></div></details>`;
    }
    const local = shelf.filter(b => !b.builtIn);
    const mode = nsfwMode();
    const hayOf = (b, name) => (b.title || "") + " " + (b.author || "") + " " + name;
    const upItems = local.filter(b => b.kind !== "fanfic" && matchItem(st, tagsOf("ebook", b), hayOf(b, "Your books")));
    if (upItems.length) {
      html += `<details class="acc"${active ? " open" : ""}><summary><span>Your books</span><span class="count">${upItems.length}</span></summary>
        <div class="accbody"><div class="grid auto">${upItems.map(b => localCard(b)).join("")}</div></div></details>`;
    }
    const fanGate = nsfwSplit(local.filter(b => b.kind === "fanfic"), mode);
    const fanShown = fanGate.shown.filter(x => matchItem(st, tagsOf("ebook", x.item), hayOf(x.item, "Fanfictions")));
    const fanHidden = fanGate.hidden.filter(b => matchItem(st, tagsOf("ebook", b), hayOf(b, "Fanfictions")));
    if (fanShown.length || fanHidden.length) {
      html += `<details class="acc"${active ? " open" : ""}><summary><span>Fanfictions</span><span class="count">${fanShown.length + fanHidden.length}</span></summary>
        <div class="accbody"><div class="grid auto">${fanShown.map(x => localCard(x.item, x)).join("")}</div>
        ${nsfwNotice(fanHidden.length, mode)}
        <div class="row tagmore"><a class="btn sm ghost" href="${href("fanfics")}">${ICON.quill} Post or write a fanfic</a></div></div></details>`;
    }
    const host = $("#bookGroups", root);
    host.innerHTML = html || emptyBox("No books match that filter.", `<button class="btn sm ghost" type="button" data-clear>Clear filter</button>`);
    const c = $("[data-clear]", host); if (c) c.onclick = () => bar.clear();
    $$("[data-tags]", host).forEach(btn => btn.onclick = () => {
      const bk = shelf.find(x => x.id === btn.dataset.tags);
      if (bk) openTagEditor(btn, "ebook", bk, () => { draw(); });
    });
    $$("[data-del]", host).forEach(btn => btn.onclick = () => {
      const id = btn.dataset.del;
      confirmDialog("Delete this book?", "Removed from this browser only.", async () => { await deleteBook(id); toast("Deleted"); await loadShelf(); draw(); });
    });
    const showBtn = $("[data-nsfwshow]", host);
    if (showBtn) showBtn.onclick = () => { setNsfwMode("show"); draw(); };
    $("#libHero", root).innerHTML = active ? "" : heroHtml(shelf, true);
    const sLine = statsLine(), sEl = $("#libStats", root);
    sEl.textContent = sLine;
    sEl.hidden = !sLine;
  }
  draw();
}

/* ---------- Book detail ---------- */
export async function bookView(root, segs) {
  const folder = segs[1];
  const L = await lib();
  const entry = [...L.asoiaf.mainSeries, ...L.asoiaf.prequels, ...L.asoiaf.companions].find(b => b.folder === folder);
  const label = entry ? (entry.volume ? "Vol " + entry.volume + " — " : "") + entry.title : folder;
  const { book, chapters, chars, houses, chapterMeta } = await bookData(folder);
  const bk = book || entry || {};
  const title = bk.realTitle || bk.plannedName || bk.name || (entry && entry.title) || label;
  const builtin = (await jget("src/books/index.json").then(j => j.books || []).catch(() => [])).find(b => b.folder === folder);
  let copy = null;
  if (builtin) { try { copy = (await listBooks()).find(b => b.id === builtin.id) || null; } catch (e) { /* storage unavailable */ } }
  await loadUserTags();

  const povs = bk.povCharacters || [];
  const summary = (bk.wiki || "").split("\n").filter(Boolean).slice(0, 3).join("\n\n");
  const metaBits = [];
  if (bk.released) metaBits.push("Published " + esc(String(bk.released).slice(0, 10)));
  if (bk.numberOfPages) metaBits.push(bk.numberOfPages + " pages");
  if (bk.publisher) metaBits.push(esc(bk.publisher));
  if (bk.isbn) metaBits.push("ISBN " + esc(bk.isbn));
  if (bk.status) metaBits.push(`<span class="badge gold">${esc(bk.status)}</span>`);
  const started = !!(copy && copy.lastAt);
  const pct = Math.round(((copy && copy.lastPct) || 0) * 100);

  root.innerHTML = `
  <a class="btn ghost sm" href="${href("books")}" style="margin-bottom:14px">${ICON.back} Books</a>
  <div class="detailhead">
    <div>${coverHtml({ coverLocal: bk.coverLocal || (entry && entry.coverLocal) }, title)}</div>
    <div>
      <h1>${esc(title)}</h1>
      ${bk.subtitle ? `<p class="small"><em>${esc(bk.subtitle)}</em></p>` : ""}
      <p class="small">${metaBits.join(" · ")}</p>
      <div id="bookTags"></div>
      ${builtin ? `<div class="detailread">
        <a class="btn gold" href="${href("read", builtin.id, (copy && copy.lastChapter) || 0)}">${ICON.reader} ${started ? `Continue — chapter ${(copy.lastChapter || 0) + 1}` : "Read the full book"}</a>
${started ? `<span class="small">${pct}% read</span>` : ""}
      </div>` : `<p class="small" style="margin:14px 0">No readable text for this volume yet.</p>`}
      ${(summary || bk.note) ? acc(
        `${bk.note ? `<p>${esc(bk.note)}</p>` : ""}${summary ? `<p>${esc(summary)}</p>` : ""}${bk.wikiUrl ? `<p class="small" style="margin:0"><a href="${esc(bk.wikiUrl)}" target="_blank" rel="noopener">Wiki ${ICON.external}</a></p>` : ""}`,
        "About this book", "", false) : ""}
      ${povs.length ? acc(`<div class="chips">${povs.slice(0, 40).map(p => chip(p.name, "gold", p.id ? href("characters", p.id) : "")).join("")}</div>`,
        "POV characters", `<span class="count">${povs.length}</span>`) : ""}
      ${bk.adaptation ? `<p class="small"><b>Adaptation:</b> ${esc(bk.adaptation)}</p>` : ""}
    </div>
  </div>

  <details class="acc"><summary><span>Chapters</span><span class="count">${chapters.length}</span></summary><div class="accbody" id="chaptersBody"></div></details>
  <details class="acc" id="secChars"><summary><span>Characters</span><span class="count">${chars.length}</span></summary><div class="accbody" id="charsBody"></div></details>
  <details class="acc" id="secHouses"><summary><span>Houses</span><span class="count">${houses.length}</span></summary><div class="accbody" id="housesBody"></div></details>
  <details class="acc" id="secReviews"><summary><span>Reviews &amp; discussion</span><span class="count" id="revCount"></span></summary><div class="accbody" id="revBody"></div></details>`;

  drawChapters($("#chaptersBody", root), { chapters, title, chapterMeta, builtin });
  tagRow($("#bookTags", root), "book", entry || { folder, title: label });
  let charsReady = false, housesReady = false;
  $("#secChars", root).addEventListener("toggle", e => { if (e.target.open && !charsReady) { charsReady = true; drawChars($("#charsBody", root), { chars }); } });
  $("#secHouses", root).addEventListener("toggle", e => { if (e.target.open && !housesReady) { housesReady = true; drawHouses($("#housesBody", root), { houses }); } });
  let reviewsReady = false;
  const readId = (entry && entry.read) || (builtin && builtin.id) || "";
  const revCountEl = () => $("#revCount", root);
  $("#secReviews", root).addEventListener("toggle", e => {
    if (!e.target.open || reviewsReady) return;
    reviewsReady = true;
    mountReviews($("#revBody", root), {
      itemKey: "book:" + (readId || folder),
      chapters: (entry && entry.readChapters) || chapters.length || 0,
      progress: () => { try { const p = readId ? cfg.get("reader.pos." + readId) : null; return p ? Number(p.ch) || 0 : -1; } catch (err) { return -1; } },
      onCount: n => { const c = revCountEl(); if (c) c.textContent = n ? String(n) : ""; },
    });
  });

  function drawChapters(el, d) {
    if (!d.chapters.length) { el.innerHTML = emptyBox(d.chapterMeta && d.chapterMeta.note ? d.chapterMeta.note : "No chapter list yet for this title."); return; }
    const isPreview = d.chapters.some(c => c.kind === "preview");
    const hasNotes = d.chapters.some(c => c.note);
    const tocIdx = t => (d.builtin && d.builtin.toc ? d.builtin.toc.indexOf(t) : -1);
    const rows = d.chapters.map((c, idx) => {
      const n = c.printedNumber ? String(c.printedNumber) : (c.kind === "prologue" ? "P" : c.kind === "epilogue" ? "E" : String(idx + 1));
      const ri = tocIdx(c.title);
      const ask = `Tell me about the chapter "${c.title}" of ${d.title}${c.pov ? " (POV: " + c.pov + ")" : ""}, including what happens and why it matters.`;
      return `<tr>
        <td class="mono" style="width:44px;color:var(--faint)">${esc(n)}</td>
        <td>${ri >= 0 ? `<a href="${href("read", d.builtin.id, ri)}">${esc(c.title)}</a>` : `<b>${esc(c.title)}</b>`}${c.kind === "preview" ? ` <span class="badge gold">preview</span>` : ""}</td>
        <td>${esc(c.pov || "—")}</td>
        ${hasNotes ? `<td class="notes">${esc(c.note || c.status || "")}</td>` : ""}
        <td style="text-align:right;white-space:nowrap"><a class="icobtn" href="${href("ask")}?q=${encodeURIComponent(ask)}" title="Ask about this chapter" aria-label="Ask about this chapter">${ICON.spark}</a></td>
      </tr>`;
    }).join("");
    el.innerHTML = (isPreview ? `<p class="small" style="margin-bottom:10px">Unpublished — released preview chapters.</p>` : "")
      + `<div class="tablewrap"><table><thead><tr><th>#</th><th>Chapter</th><th>POV</th>${hasNotes ? "<th>Notes</th>" : ""}<th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  function drawChars(el, d) {
    if (!d.chars.length) { el.innerHTML = emptyBox("No character records yet."); return; }
    el.innerHTML = `<div class="searchbar"><div class="fieldwrap">${ICON.search}<input type="search" id="bCharFilter" placeholder="Filter by name, alias, culture or house…" aria-label="Filter characters"></div>
      <span class="small" id="bCharCount"></span></div><div class="grid cards" id="bCharGrid"></div>`;
    const grid = $("#bCharGrid", el);
    const draw = () => {
      const q = ($("#bCharFilter", el).value || "").trim().toLowerCase();
      const hay = c => (c.name + " " + (c.aliases || []).join(" ") + " " + (c.culture || "") + " " + (c.allegianceNames || []).join(" ")).toLowerCase();
      const shown = d.chars.filter(c => !q || hay(c).includes(q));
      $("#bCharCount", el).textContent = shown.length + " shown";
      chunkList(grid, shown, c => `<a class="card click minicard" href="${c.id ? href("characters", c.id) : "#"}">
          ${avatarHtml(c.name || (c.aliases || [])[0] || "?", c.image)}
          <span class="grow"><b>${esc(c.name || (c.aliases || [])[0] || "Unknown")}</b>
            <div class="small" style="margin-top:2px">${esc([(c.aliases || []).filter(a => a !== c.name).slice(0, 2).join(", "), c.culture, (c.allegianceNames || [])[0]].filter(Boolean).join(" · "))}</div></span>
        </a>`, { chunk: 40 });
    };
    $("#bCharFilter", el).addEventListener("input", draw);
    draw();
  }

  function drawHouses(el, d) {
    if (!d.houses.length) { el.innerHTML = emptyBox("No house records yet."); return; }
    el.innerHTML = `<div class="searchbar"><div class="fieldwrap">${ICON.search}<input type="search" id="bHouseFilter" placeholder="Filter by name, region, words or seat…" aria-label="Filter houses"></div></div>
      <div class="grid cards" id="bHouseGrid"></div>`;
    const grid = $("#bHouseGrid", el);
    const draw = () => {
      const q = ($("#bHouseFilter", el).value || "").trim().toLowerCase();
      const hay = h => (h.name + " " + (h.region || "") + " " + (h.words || "") + " " + (h.seats || []).join(" ")).toLowerCase();
      chunkList(grid, d.houses.filter(h => !q || hay(h).includes(q)), h => `<a class="card click hcard" href="${h.id ? href("houses", h.id) : "#"}"><div class="hcrest">${artImg(houseArt(h), { alt: "" })}</div><div class="body">
          <h3>${esc(h.name)}</h3>
          <p class="small" style="margin:0">${esc([h.region && h.region !== "None" ? h.region : "", (h.seats || [])[0] || ""].filter(Boolean).join(" · "))}</p>
          ${h.words ? `<p class="small hwords">“${esc(h.words)}”</p>` : ""}
        </div></a>`, { chunk: 40 });
    };
    $("#bHouseFilter", el).addEventListener("input", draw);
    draw();
  }
}
