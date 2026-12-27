/* views/fanfics.js — Fanfictions: the writer's dashboard. The shelf of stories written in this browser,
   the daily writing goal and streak, search / status filter / sort, and the entry points into the workspace
   (#/fanfics/<id> — see views/story.js): new story (with templates), story settings, backups and EPUB/TXT
   import. Each story is a local book record, so the same record opens in the reader at #/read/<id>/<chapter>;
   nothing here is uploaded. */
import { esc, href, $, $$, num, toast, navigate, debounce } from "../core.js";
import { ICON, pageHead, emptyBox, coverHtml, confirmDialog, openLayer } from "../ui.js";
import { listBooks, getBook, saveBook, deleteBook, storageAvailable } from "../books-store.js";
import { extractFile, extractUrl, normalizeUrl, IMPORT_ACCEPT } from "../fic-import.js";
import {
  STATUSES, TEMPLATES, blankStory, templateStory, normalizeStory, newChapter, splitTags, label, ago, countWords,
  splitFanficText, guessFanficTitle,
  dailyGoal, setDailyGoal, todayWords, writerStats, streakOf, penName, rememberPen, parseBackup,
} from "../writer.js";
import { account } from "../account.js";
import { tagFieldHtml } from "../tags.js";
import { fandomFieldHtml, attachFandomField, attachFreeTags, ratingSegHtml, ratingOptionsHtml, mountRatingSeg, ratingBadge, crossoverBadge } from "../fanfic-ui.js";
import { fandomList, fandomName, fanficTagList, nsfwInfo } from "../fanfic-tags.js";
import { NSFW_HINT_ON, NSFW_HINT_OFF, nsfwMode, nsfwOn, setNsfwMode, toggleNsfw, nsfwSplit, nsfwNotice, nsfwReveal } from "../nsfw.js";
import { leaveStory } from "./story.js";
import { openStorySettings } from "./story-sheets.js";

const flt = { q: "", st: "", sort: "updated" };
const SORTS = [["updated", "Last edited"], ["words", "Word count"], ["title", "Title"], ["progress", "Progress"]];
/* the NSFW switch: one button in the filter bar beside the search box — off = adult works hidden,
   on = it glows and everything shows */
const nsfwToggleHtml = () => { const on = nsfwOn(); return `<button type="button" class="nsfwbtn${on ? " on" : ""}" id="fanNsfw" aria-pressed="${on}" title="${esc(on ? NSFW_HINT_ON : NSFW_HINT_OFF)}">${ICON.flame}<span>NSFW</span></button>`; };

export async function fanficsView(root) {
  leaveStory();
  if (!storageAvailable()) {
    root.innerHTML = pageHead("Fanfictions") + emptyBox("Local storage isn't available in this preview. Save the generator and open it in a normal browser tab.");
    return;
  }
  root.innerHTML = pageHead("Fanfictions", "",
    `<button class="btn ghost sm" type="button" id="impStory">${ICON.upload} Import</button><button class="btn ghost sm" type="button" id="newStory">${ICON.quill} New project</button><button class="btn gold sm" type="button" id="postStory">${ICON.plus} Post a fanfic</button>`)
    + `<details class="acc wr-acc dash-acc" id="fanGoalAcc"><summary><span>${ICON.flame} Writing goal</span><span class="count" id="fanGoalSum"></span></summary><div class="accbody"><div class="wgoal" id="fanGoal"></div></div></details>
    <div class="wr-bar">
      <div class="wr-search"><span class="wsi">${ICON.search}</span><input id="fanQ" type="search" placeholder="Search your stories…" aria-label="Search your stories" autocomplete="off"></div>
      ${nsfwToggleHtml()}
      <div class="seg sm wr-stseg" id="fanStatus" role="group" aria-label="Filter by status"></div>
      <select id="fanSort" class="mini wr-sort" aria-label="Sort stories"></select>
    </div>
    <p class="small shelfstats" id="fanStats" hidden></p>
    <div id="fanNsfwNote"></div>
    <div id="fanList" class="shelf"></div>`;

  const listEl = $("#fanList", root), statsEl = $("#fanStats", root), goalEl = $("#fanGoal", root), noteEl = $("#fanNsfwNote", root);
  let mine = [];
  const wordCount = b => Number(b.chapterWords) || Number(b.words) || 0;

  function paintGoal() {
    const st = writerStats();
    const dg = dailyGoal();
    const today = todayWords(st.byDay);
    const pct = Math.min(100, Math.round(today / dg * 100));
    const streak = streakOf(st.byDay);
    goalEl.innerHTML = `<div class="wg-text"><b>Today</b><span>${num(today)} of ${num(dg)} words</span>${streak ? `<span class="wg-streak">${ICON.flame}${streak}-day streak</span>` : ""}<span class="grow"></span>${st.total ? `<span class="small">${num(st.total)} words logged</span>` : ""}</div>
      <div class="wg-bar"><i style="width:${pct}%"></i></div>
      <div class="wg-opts"><span class="small">Daily goal</span><div class="seg sm" role="group" aria-label="Daily writing goal">${[250, 500, 750, 1000].map(g => `<button type="button" data-dg="${g}" class="${dg === g ? "on" : ""}">${num(g)}</button>`).join("")}</div></div>`;
    const sum = $("#fanGoalSum", root);
    if (sum) sum.textContent = `Today ${num(today)} of ${num(dg)} words${streak ? ` · ${streak}-day streak` : ""}`;
  }
  goalEl.onclick = e => {
    const b = e.target.closest("[data-dg]"); if (!b) return;
    setDailyGoal(Number(b.dataset.dg)); paintGoal(); draw();
  };

  function card(b, x = {}) {
    const words = wordCount(b);
    const st = b.status || "draft";
    const to = href("fanfics", b.id);
    const goalT = Number(b.goalTotal) || 0;
    const pct = goalT ? Math.min(100, Math.round(words / goalT * 100)) : Math.max(0, Math.round((b.lastPct || 0) * 100));
    const progLabel = goalT ? `${pct}% of ${num(goalT)} goal` : (pct ? (pct >= 100 ? "Finished reading" : `${pct}% read`) : "Not read yet");
    return `<article class="shcard pcard">
      <a class="shcover" href="${to}" aria-label="${esc(b.title)}">${coverHtml(b, b.title)}</a>
      <div class="shmeta">
        <div class="pctop"><span class="badge st-${esc(st)}">${esc(label(STATUSES, st))}</span>${b.postedAt ? `<span class="badge posted">${ICON.check}Posted</span>` : ""}${ratingBadge(b)}${crossoverBadge(b)}${b.fandom ? `<span class="pcfandom">${esc(b.fandoms && b.fandoms.length > 1 ? b.fandom + " +" + (b.fandoms.length - 1) : b.fandom)}</span>` : ""}</div>
        <a class="shtitle" href="${to}">${esc(b.title || "Untitled story")}</a>
        <div class="shauthor">${esc([b.author || "you", `${b.chapters} chapter${b.chapters === 1 ? "" : "s"}`, num(words) + " words"].join(" · "))}</div>
        ${b.summary ? `<p class="small shsum">${esc(b.summary)}</p>` : ""}
        <div class="shbar" title="${esc(progLabel)}"><i style="width:${pct}%"></i></div>
        <div class="shrow"><span class="shpct">${esc(progLabel)}</span><span class="grow"></span><span class="small pcupd">${esc(b.postedAt ? "Posted " + ago(b.postedAt) : ago(b.updated))}</span></div>
        <div class="shacts">
          <a class="btn sm gold" href="${to}">${ICON.quill} Write</a>
          <a class="btn sm ghost" href="${href("read", b.id, b.lastChapter || 0)}">${ICON.book} Read</a>
          <span class="grow"></span>
          <button class="icobtn sm" type="button" data-set="${esc(b.id)}" title="Story settings" aria-label="Settings for ${esc(b.title)}">${ICON.settings}</button>
          <button class="icobtn sm" type="button" data-del="${esc(b.id)}" title="Delete story" aria-label="Delete ${esc(b.title)}">${ICON.trash}</button>
        </div>
      </div>
    </article>`;
  }

  async function draw() {
    const all = await listBooks(true).catch(() => []);
    mine = all.filter(b => b.kind === "fanfic");
    const mode = nsfwMode();
    const nsfwEl = $("#fanNsfw", root);
    const nsfwNow = mode === "show";
    nsfwEl.classList.toggle("on", nsfwNow);
    nsfwEl.setAttribute("aria-pressed", String(nsfwNow));
    nsfwEl.title = nsfwNow ? NSFW_HINT_ON : NSFW_HINT_OFF;
    const titleOf = {};
    for (const b of mine) titleOf[b.id] = b.title;
    // status filter (with counts)
    const counts = Object.fromEntries(STATUSES.map(([v]) => [v, 0]));
    for (const b of mine) counts[b.status || "draft"] = (counts[b.status || "draft"] || 0) + 1;
    $("#fanStatus", root).innerHTML = [["", "All", mine.length], ...STATUSES.map(([v, l]) => [v, l, counts[v] || 0])]
      .map(([v, l, n]) => `<button type="button" data-st="${v}" class="${flt.st === v ? "on" : ""}" aria-pressed="${flt.st === v}">${esc(l)} <i>${n}</i></button>`).join("");
    const sortEl = $("#fanSort", root);
    sortEl.innerHTML = SORTS.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("");
    sortEl.value = flt.sort;
    // filter + sort
    const q = flt.q.trim().toLowerCase().replace(/^#/, "");
    const list = mine.filter(b => (!flt.st || (b.status || "draft") === flt.st)
      && (!q || [b.title, b.author, b.summary, b.fandom, (b.fandoms || []).join(" "), (b.tags || []).join(" "), fanficTagList(b).join(" ")].join(" ").toLowerCase().includes(q)));
    const prog = b => Number(b.goalTotal) ? wordCount(b) / Number(b.goalTotal) : (b.lastPct || 0);
    list.sort((a, b) => flt.sort === "words" ? wordCount(b) - wordCount(a)
      : flt.sort === "title" ? String(a.title || "").localeCompare(String(b.title || ""))
      : flt.sort === "progress" ? prog(b) - prog(a)
      : (b.updated || 0) - (a.updated || 0));
    const words = mine.reduce((s, b) => s + wordCount(b), 0);
    statsEl.textContent = mine.length ? `${mine.length} ${mine.length === 1 ? "story" : "stories"} · ${num(words)} words written` : "";
    statsEl.hidden = !mine.length;
    const gate = nsfwSplit(list, mode);
    const shown = gate.shown;
    const unfiltered = !flt.st && !q;
    const hiddenN = gate.hidden.length;
    /* when nothing at all is shown the empty box carries the Show button instead of the notice */
    noteEl.innerHTML = (!shown.length && unfiltered && hiddenN) ? "" : nsfwNotice(hiddenN, mode);
    listEl.innerHTML = mine.length
      ? (shown.length ? shown.map(x => card(x.item)).join("")
        : (!unfiltered || !gate.hidden.length
          ? emptyBox("No stories match that search.", `<button class="btn ghost sm" type="button" data-clear>Clear filters</button>`)
          : emptyBox("Adult stories are hidden.", `<button class="btn gold sm" type="button" data-nsfwshow>${ICON.eye} Show adult stories</button>`)))
      : emptyBox("No stories yet.", `<button class="btn gold sm" type="button" data-post>${ICON.plus} Post a fanfic</button> <button class="btn ghost sm" type="button" data-new>${ICON.quill} New project</button>`);

    const nw = $("[data-new]", listEl); if (nw) nw.onclick = () => openNewStory(draw);
    const ps = $("[data-post]", listEl); if (ps) ps.onclick = () => openPostStory(draw);
    const cl = $("[data-clear]", listEl); if (cl) cl.onclick = () => { flt.q = ""; flt.st = ""; $("#fanQ", root).value = ""; draw(); };
    $$("[data-del]", listEl).forEach(b => b.onclick = () => {
      const id = b.dataset.del;
      confirmDialog("Delete this story?", `“${titleOf[id] || "Untitled story"}” and its chapters, bible and outline are removed from this browser only.`, async () => { await deleteBook(id); toast("Deleted"); draw(); paintGoal(); });
    });
    $$("[data-set]", listEl).forEach(b => b.onclick = async () => {
      const id = b.dataset.set;
      let story = null;
      try { story = normalizeStory(await getBook(id)); } catch (e) { story = null; }
      if (!story) { toast("That story couldn't be opened", true); return; }
      openStorySettings({ story, save: { touch() { /* saved on flush */ }, flush: async () => { await saveBook(story); } }, onDone: () => { draw(); paintGoal(); } });
    });
  }

  $("#fanQ", root).addEventListener("input", debounce(e => { flt.q = e.target.value || ""; draw(); }, 160));
  $("#fanStatus", root).onclick = e => { const b = e.target.closest("[data-st]"); if (!b) return; flt.st = b.dataset.st; draw(); };
  $("#fanSort", root).onchange = e => { flt.sort = e.target.value; draw(); };
  $("#fanNsfw", root).onclick = () => { toggleNsfw(); draw(); };
  const onNsfwShow = () => { setNsfwMode("show"); draw(); };
  for (const el of [noteEl, listEl]) el.addEventListener("click", e => { if (e.target.closest("[data-nsfwshow]")) onNsfwShow(); });
  $("#newStory", root).onclick = () => openNewStory(draw);
  $("#postStory", root).onclick = () => openPostStory(draw);
  $("#impStory", root).onclick = () => openImport(draw);

  paintGoal();
  draw();
}

/* ---------- post a fanfic: paste it, tag it AO3-style, post ---------- */
function openPostStory(redraw) {
  const who = (account() && (account().displayName || account().username)) || penName() || "";
  const html = `<div class="sheet postsheet" role="dialog" aria-modal="true" aria-label="Post a fanfic">
    <div class="sheethead"><h3 class="fshead">${ICON.quill} <span>Post a fanfic</span></h3><span class="grow"></span>
      <button class="iconbtn sheetclose" type="button" data-x aria-label="Close">${ICON.close}</button></div>
    <div class="sheetbody">
      <p class="posthint">Paste a story, or load a <b>ZIP</b>, <b>PDF</b>, <b>DOCX</b>, <b>HTML</b>, <b>EPUB</b>, <b>MD</b> or <b>TXT</b> — or fetch a story page URL. <b>Chapter 1</b>, <b>Prologue</b>, <b># Heading</b> or an ALL-CAPS line starts a chapter; <b>***</b> is a scene break.</p>
      <div class="fstextwrap">
        <textarea id="pfText" class="fstext" spellcheck="false" placeholder="Paste your fanfic here…"></textarea>
        <div class="postmeta"><span class="small" id="pfCount">0 words</span><span class="grow"></span>
          <input type="file" id="pfFile" accept="${IMPORT_ACCEPT}" hidden>
          <button class="btn sm ghost" type="button" id="pfPick">${ICON.upload} Load a file</button></div>
      </div>
      <div class="posturl">
        <input id="pfUrl" type="url" placeholder="example.com/…" autocomplete="off" spellcheck="false" aria-label="story page URL">
        <button class="btn sm ghost" type="button" id="pfFetch">${ICON.globe} Fetch URL</button>
      </div>
      <p class="small pful">A URL is sent to the configured fetch proxy, which returns the page to this browser; uploaded files are read here only.</p>
      <div class="formgrid">
        <label class="field"><span>Title</span><input id="pfTitle" type="text" placeholder="Leave empty to use your first line" autocomplete="off"></label>
        <label class="field"><span>Pen name</span><input id="pfAuthor" type="text" value="${esc(who)}" placeholder="Optional" autocomplete="off"></label>
      </div>
      <div class="postfld postfld-f"><span>Fandoms <i class="tf-hint">2+ = crossover</i></span>${fandomFieldHtml("pfFandoms", { placeholder: "A Song of Ice and Fire" })}</div>
      <div class="postfld"><span>Rating</span>${ratingSegHtml("pfRating", "")}</div>
      <div class="fsfoot"><span class="small" id="pfNote"></span><span class="grow"></span>
        <button class="btn ghost" type="button" data-x>Cancel</button>
        <button class="btn gold" type="button" id="pfPost">${ICON.check} Post fanfic</button></div>
    </div></div>`;
  openLayer(html, { className: "layer sheetlayer fslayer", onMount(layer, close) {
    const q = s => $(s, layer);
    layer.querySelectorAll("[data-x]").forEach(b => b.onclick = close);
    const textEl = q("#pfText"), titleEl = q("#pfTitle"), authorEl = q("#pfAuthor"), countEl = q("#pfCount"), noteEl = q("#pfNote");
    let titleTouched = false, authorTouched = false, timer = null;
    const fandomsField = attachFandomField(q("#pfFandoms"));
    if (fandomsField) fandomsField.set(["a song of ice and fire"]);
    const ratingSeg = mountRatingSeg(q("#pfRating"));
    let fandomsTouched = false;
    const fandomBox = q("#pfFandoms").closest(".tfield") || q("#pfFandoms");
    for (const ev of ["input", "change", "mousedown", "click", "keydown"]) fandomBox.addEventListener(ev, () => { fandomsTouched = true; }, true);

    const measure = () => {
      const text = textEl.value;
      if (!text.trim()) { countEl.textContent = "0 words"; return; }
      const { chapters, title, author } = splitFanficText(text);
      const words = chapters.reduce((n, c) => n + countWords(c.x), 0);
      countEl.textContent = `${chapters.length} chapter${chapters.length === 1 ? "" : "s"} · ${num(words)} words`;
      if (!titleTouched && !titleEl.value.trim()) titleEl.value = title || guessFanficTitle(text);
      if (!authorTouched && !authorEl.value.trim() && author) authorEl.value = author;
    };
    textEl.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(measure, 180); });
    titleEl.addEventListener("input", () => { titleTouched = !!titleEl.value.trim(); });
    authorEl.addEventListener("input", () => { authorTouched = !!authorEl.value.trim(); });

    /* any uploaded file / fetched URL lands here: markdown with `# chapter` headings + guessed metadata */
    const applyDoc = (doc, label) => {
      textEl.value = doc.text;
      if (doc.title && (!titleEl.value.trim() || !titleTouched)) titleEl.value = doc.title;
      if (doc.author && (!authorEl.value.trim() || !authorTouched)) authorEl.value = doc.author;
      if (doc.fandoms && doc.fandoms.length && !fandomsTouched && fandomsField) fandomsField.set(doc.fandoms);
      clearTimeout(timer); measure();
      noteEl.textContent = `Loaded ${doc.chapters} chapter${doc.chapters === 1 ? "" : "s"} from ${label}.`;
      textEl.focus();
    };
    q("#pfPick").onclick = () => q("#pfFile").click();
    q("#pfFile").onchange = async () => {
      const f = q("#pfFile").files && q("#pfFile").files[0]; q("#pfFile").value = ""; if (!f) return;
      try {
        toast("Reading the file…");
        applyDoc(await extractFile(f), f.name);
      } catch (e) { toast(e.message || "Couldn't read that file", true); }
    };
    const fetchBtn = q("#pfFetch"), urlEl = q("#pfUrl");
    fetchBtn.onclick = async () => {
      const raw = urlEl.value.trim();
      if (!raw) { toast("Paste a story page URL first.", true); urlEl.focus(); return; }
      let label = raw;
      try { const u = new URL(normalizeUrl(raw)); label = u.hostname.replace(/^www\./, "") + (u.pathname && u.pathname !== "/" ? u.pathname : ""); } catch (e) { /* keep the raw text */ }
      fetchBtn.disabled = true; noteEl.textContent = "Fetching the page…";
      try { applyDoc(await extractUrl(raw), label); }
      catch (e) { noteEl.textContent = ""; toast(e.message || "Couldn't fetch that page", true); }
      finally { fetchBtn.disabled = false; }
    };
    urlEl.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); fetchBtn.click(); } });

    const post = async () => {
      const text = textEl.value;
      if (!text.trim()) { toast("Paste the story first.", true); textEl.focus(); return; }
      const { chapters } = splitFanficText(text);
      const clean = chapters.map((c, i) => ({ ...newChapter(c.t || "Chapter " + (i + 1)), x: c.x })).filter(c => c.x.trim());
      if (!clean.length) { toast("There's no story text to post yet.", true); return; }
      const title = titleEl.value.trim() || guessFanficTitle(text) || "Untitled fanfic";
      const author = authorEl.value.trim();
      const words = clean.reduce((n, c) => n + countWords(c.x), 0);
      const first = clean[0].x.split(/\n{2,}/).map(b => b.replace(/\s+/g, " ").trim()).find(b => b && b !== "* * *") || "";
      const summary = first.length > 150 ? first.slice(0, 150).replace(/\s+\S*$/, "") + "…" : first;
      const fandomTags = fandomList(fandomsField ? fandomsField.list() : "a song of ice and fire");
      const story = templateStory("blank", {
        title, author, fandoms: fandomTags, fandom: fandomName(fandomTags[0] || "a song of ice and fire"), rating: ratingSeg.value(),
        status: "complete", postedAt: Date.now(), summary, tags: [], cats: ["Scenes"],
      });
      story.chapters = clean;
      story.lastChId = clean[0].id;
      let meta;
      try { meta = await saveBook(story); } catch (e) { toast("Couldn't post the story", true); return; }
      if (nsfwInfo(story).nsfw) nsfwReveal(meta.id);   /* the author just posted it — open it without the gate */
      rememberPen(author);
      close();
      if (redraw) redraw();
      toast(`Posted “${title}” — ${clean.length} chapter${clean.length === 1 ? "" : "s"} · ${num(words)} words`);
      navigate(href("read", meta.id, 0));
    };
    q("#pfPost").onclick = post;
    textEl.addEventListener("keydown", e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); post(); } });
    setTimeout(() => textEl.focus(), 60);
  } });
}

/* ---------- new project (a story to write here) ---------- */
function openNewStory(redraw) {
  const who = (account() && (account().displayName || account().username)) || penName() || "";
  const html = `<div class="sheet fsheet nsfsheet" role="dialog" aria-modal="true" aria-label="New project">
    <div class="sheethead"><h3 class="fshead">${ICON.quill} <span>New project</span></h3><span class="grow"></span>
      <button class="iconbtn nsimbtn" type="button" id="nsImport" aria-label="Import a file or URL" aria-expanded="false" aria-controls="nsImportPanel" title="Import a file or URL">${ICON.upload}</button>
      <button class="iconbtn sheetclose" type="button" data-x aria-label="Close">${ICON.close}</button></div>
    <div class="sheetbody">
      <div class="nsimport" id="nsImportPanel" hidden>
        <input type="file" id="nsFile" accept="${IMPORT_ACCEPT}" hidden>
        <div class="nsrow">
          <button class="btn ghost nspick" type="button" id="nsPick" aria-label="Upload a file" title="Upload a file">${ICON.upload}</button>
          <div class="nsurl">
            <input id="nsUrl" type="url" placeholder="example.com/…" autocomplete="off" spellcheck="false" aria-label="story page URL">
            <button class="btn gold nsfetch" type="button" id="nsFetch" title="Fetch this URL">${ICON.globe}<span>Fetch</span></button>
          </div>
        </div>
        <p class="small pful">A URL is sent to the configured fetch proxy, which returns the page to this browser; a file is read here only.</p>
      </div>
      <div class="formgrid">
        <label class="field"><span>Title</span><input id="nsTitle" type="text" placeholder="The story’s name…" autocomplete="off"></label>
        <label class="field"><span>Pen name</span><input id="nsAuthor" type="text" value="${esc(who)}" placeholder="Optional" autocomplete="off"></label>
      </div>
      <div class="formgrid three">
        <label class="field"><span>Status</span><select id="nsStatus">${STATUSES.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("")}</select></label>
        <label class="field"><span>Rating</span><select id="nsRating">${ratingOptionsHtml("")}</select></label>
        <label class="field"><span>Starting point</span><select id="nsTpl">${TEMPLATES.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("")}</select></label>
      </div>
      <label class="field"><span>Summary</span><input id="nsSummary" type="text" placeholder="One line about the story (optional)" autocomplete="off"></label>
      ${fandomFieldHtml("nsFandoms")}
      <div class="field tf-field"><span>Tags</span>${tagFieldHtml({ id: "nsTags", label: "Tags", placeholder: "e.g. slow burn, court intrigue, jon snow/daenerys targaryen" })}</div>
      <div class="row wr-sheetfoot"><span class="small nsnote" id="nsNote"></span><span class="grow"></span>
        <button class="btn ghost" type="button" data-x>Cancel</button>
        <button class="btn gold" type="button" id="nsCreate">${ICON.quill} Create project</button></div>
    </div></div>`;
  openLayer(html, { className: "layer sheetlayer fslayer", onMount(layer, close) {
    const q = s => $(s, layer);
    layer.querySelectorAll("[data-x]").forEach(b => b.onclick = close);
    const tagsField = attachFreeTags(q("#nsTags"));
    const fandomsField = attachFandomField(q("#nsFandoms"));
    if (fandomsField) fandomsField.set(["a song of ice and fire"]);
    const titleEl = q("#nsTitle"), authorEl = q("#nsAuthor"), tplEl = q("#nsTpl"), noteEl = q("#nsNote"), summaryEl = q("#nsSummary");
    let titleTouched = false, authorTouched = false, fandomsTouched = false, pendingDoc = null;
    titleEl.addEventListener("input", () => { titleTouched = !!titleEl.value.trim(); });
    authorEl.addEventListener("input", () => { authorTouched = !!authorEl.value.trim(); });
    const fandomBox = q("#nsFandoms").closest(".tfield") || q("#nsFandoms");
    for (const ev of ["input", "change", "mousedown", "click", "keydown"]) fandomBox.addEventListener(ev, () => { fandomsTouched = true; }, true);
    const docOpt = d => {
      let opt = tplEl.querySelector(`option[value="doc"]`);
      if (opt) opt.textContent = `Imported — ${d.chapters} chapter${d.chapters === 1 ? "" : "s"}`;
      else { opt = document.createElement("option"); opt.value = "doc"; opt.textContent = `Imported — ${d.chapters} chapter${d.chapters === 1 ? "" : "s"}`; tplEl.insertBefore(opt, tplEl.firstChild); }
      tplEl.value = "doc";
    };
    tplEl.addEventListener("change", () => {
      if (tplEl.value === "doc" && pendingDoc) return;
      pendingDoc = null; noteEl.textContent = "";
      const opt = tplEl.querySelector(`option[value="doc"]`); if (opt) opt.remove();
    });

    /* the import popover: upload icon + URL box with a Fetch pill */
    const impBtn = q("#nsImport"), panel = q("#nsImportPanel"), urlEl = q("#nsUrl"), fetchBtn = q("#nsFetch");
    const setPanel = open => {
      panel.hidden = !open;
      impBtn.classList.toggle("on", open);
      impBtn.setAttribute("aria-expanded", String(open));
      if (open) urlEl.focus();
    };
    impBtn.onclick = () => setPanel(panel.hidden);

    /* a file or a fetched URL fills the sheet: title, pen name, summary, fandoms, and the chapter text becomes the starting point */
    const applyDoc = (doc, label) => {
      const { chapters } = splitFanficText(doc.text);
      const n = chapters.length;
      if (!n) { toast("That file has no readable text", true); return; }
      pendingDoc = { text: doc.text, chapters: n };
      if (doc.title && (!titleEl.value.trim() || !titleTouched)) titleEl.value = doc.title;
      if (doc.author && (!authorEl.value.trim() || !authorTouched)) authorEl.value = doc.author;
      if (doc.fandoms && doc.fandoms.length && !fandomsTouched && fandomsField) fandomsField.set(doc.fandoms);
      if (!summaryEl.value.trim()) {
        const first = doc.text.split(/\n{2,}/).map(b => b.replace(/^#+\s.*$/gm, "").replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\s+/g, " ").trim()).find(b => b && b !== "* * *" && b.length >= 40) || "";
        if (first) summaryEl.value = first.length > 150 ? first.slice(0, 150).replace(/\s+\S*$/, "") + "…" : first;
      }
      docOpt(pendingDoc);
      noteEl.textContent = `Loaded ${n} chapter${n === 1 ? "" : "s"} from ${label}.`;
    };
    q("#nsPick").onclick = () => q("#nsFile").click();
    q("#nsFile").onchange = async () => {
      const f = q("#nsFile").files && q("#nsFile").files[0]; q("#nsFile").value = ""; if (!f) return;
      noteEl.textContent = "Reading the file…";
      try { applyDoc(await extractFile(f), f.name); }
      catch (e) { noteEl.textContent = ""; toast(e.message || "Couldn't read that file", true); }
    };
    fetchBtn.onclick = async () => {
      const raw = urlEl.value.trim();
      if (!raw) { toast("Paste a story page URL first.", true); urlEl.focus(); return; }
      let label = raw;
      try { const u = new URL(normalizeUrl(raw)); label = u.hostname.replace(/^www\./, "") + (u.pathname && u.pathname !== "/" ? u.pathname : ""); } catch (e) { /* keep the raw text */ }
      fetchBtn.disabled = true; noteEl.textContent = "Fetching the page…";
      try { applyDoc(await extractUrl(raw), label); }
      catch (e) { noteEl.textContent = ""; toast(e.message || "Couldn't fetch that page", true); }
      finally { fetchBtn.disabled = false; }
    };
    urlEl.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); fetchBtn.click(); } });

    const go = async () => {
      const title = titleEl.value.trim();
      if (!title) { toast("Give the story a title first.", true); titleEl.focus(); return; }
      const author = authorEl.value.trim();
      const fandomTags = fandomList(fandomsField ? fandomsField.list() : "a song of ice and fire");
      const useDoc = tplEl.value === "doc" && pendingDoc;
      const story = templateStory(useDoc ? "blank" : tplEl.value, {
        title, author, fandoms: fandomTags, fandom: fandomName(fandomTags[0] || "a song of ice and fire"),
        rating: q("#nsRating").value, status: q("#nsStatus").value,
        summary: summaryEl.value.trim(), tags: splitTags(tagsField ? tagsField.value() : ""),
      });
      if (useDoc) {
        const clean = splitFanficText(pendingDoc.text).chapters.map((c, i) => ({ ...newChapter(c.t || "Chapter " + (i + 1)), x: c.x })).filter(c => c.x.trim());
        if (clean.length) { story.chapters = clean; story.lastChId = clean[0].id; }
      }
      let meta;
      try { meta = await saveBook(story); } catch (e) { toast("Couldn't save the story", true); return; }
      if (nsfwInfo(story).nsfw) nsfwReveal(meta.id);
      rememberPen(author);
      close();
      toast(useDoc ? `Created “${title}” — ${story.chapters.length} chapter${story.chapters.length === 1 ? "" : "s"}` : `Created “${title}”`);
      if (redraw) redraw();
      navigate(href("fanfics", meta.id));
    };
    q("#nsCreate").onclick = go;
    titleEl.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); go(); } });
  } });
}

/* ---------- import: a story backup or an EPUB/TXT turned into a story ---------- */
function openImport(redraw) {
  const html = `<div class="sheet fsheet" role="dialog" aria-modal="true" aria-label="Import">
    <div class="sheethead"><h3 class="fshead">${ICON.upload} <span>Import</span></h3><span class="grow"></span>
      <button class="iconbtn sheetclose" type="button" data-x aria-label="Close">${ICON.close}</button></div>
    <div class="sheetbody">
      <div class="impgrid">
        <div class="impcard"><b>${ICON.history} Story backup</b><p class="small">A .json backup from a story's workspace.</p><button class="btn sm ghost" type="button" id="impJson">${ICON.upload} Choose backup file</button></div>
        <div class="impcard"><b>${ICON.book} EPUB · DOCX · PDF · ZIP · HTML · MD · TXT</b><p class="small">Any of those, turned into one chapter per section.</p><button class="btn sm ghost" type="button" id="impBook">${ICON.upload} Choose story file</button></div>
      </div>
      <input type="file" id="impJsonFile" accept=".json,application/json" hidden>
      <input type="file" id="impBookFile" accept="${IMPORT_ACCEPT}" hidden>
      <div class="row wr-sheetfoot"><span class="grow"></span><button class="btn ghost" type="button" data-x>Close</button></div>
    </div></div>`;
  openLayer(html, { className: "layer sheetlayer fslayer", onMount(layer, close) {
    const q = s => $(s, layer);
    layer.querySelectorAll("[data-x]").forEach(b => b.onclick = close);
    const jf = q("#impJsonFile"), bf = q("#impBookFile");
    q("#impJson").onclick = () => jf.click();
    q("#impBook").onclick = () => bf.click();
    jf.onchange = async () => {
      const f = jf.files && jf.files[0]; jf.value = ""; if (!f) return;
      try {
        const story = parseBackup(await f.text());
        const meta = await saveBook(story);
        close(); toast(`Imported “${meta.title}”`);
        if (redraw) redraw();
        navigate(href("fanfics", meta.id));
      } catch (e) { toast(e.message || "Couldn't import that backup", true); }
    };
    bf.onchange = async () => {
      const f = bf.files && bf.files[0]; bf.value = ""; if (!f) return;
      try {
        toast("Reading the file…");
        const doc = await extractFile(f);
        const chapters = (doc && doc.text ? splitFanficText(doc.text).chapters : []).map((c, i) => ({ ...newChapter(c.t || "Chapter " + (i + 1)), x: c.x || "" }));
        if (!chapters.length) { toast("That file has no readable text", true); return; }
        const story = blankStory({
          title: doc.title || f.name.replace(/\.[^.]+$/, ""), author: doc.author || "", summary: "", source: "import",
          fandoms: doc.fandoms || [], fandom: doc.fandoms && doc.fandoms.length ? fandomName(doc.fandoms[0]) : "",
          chapters, cats: ["Scenes"],
        });
        const meta = await saveBook(story);
        close(); toast(`Imported “${meta.title}”`);
        if (redraw) redraw();
        navigate(href("fanfics", meta.id));
      } catch (e) { toast(e.message || "Couldn't read that file", true); }
    };
  } });
}
