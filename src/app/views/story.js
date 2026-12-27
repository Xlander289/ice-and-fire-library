/* views/story.js — a story's workspace (#/fanfics/<id>[/<tab>]): the header, the tab bar, the writing studio
   (chapter rail + big editor + tools: notes, X-Ray, prose check, find & replace, target & sprint, snapshots,
   AI co-writer) and the chapters manager. The planning tabs live in story-plan.js, the sheets in story-sheets.js.
   Autosave writes the whole record (chapters + bible + outline + goals) to IndexedDB key-value store; nothing is uploaded
   except what you explicitly send to the AI co-writer from its panel. */
import { esc, $, $$, num, href, navigate, route, toast, fold, cfg } from "../core.js";
import { ICON, emptyBox, pageHead, confirmDialog } from "../ui.js";
import { getBook, saveBook, storageAvailable } from "../books-store.js";
import { attachMediaPicker, attachMediaDrop, mediaToken } from "../media.js";
import {
  normalizeStory, newChapter, countWords, storyStats, todayWords, dailyGoal, label, ago, hhmm, bumpWordDay,
  mentions, findReplace, takeSnapshot, restoreSnapshot, snapshotWords, STATUSES, CH_STATUS, uid, storyCast, warmEntities,
  fandomLine,
} from "../writer.js";
import { ratingBadge, crossoverBadge } from "../fanfic-ui.js";
import { scoreProse, deslop, getHumanizeConfig, styleProfile, buildStyleBrief, rewriteSystem } from "../humanize.js";
import { runAI, getConfig as getAIConfig } from "../ai.js";
import { outlineTab, bibleTab, statsTab } from "./story-plan.js";
import { openStorySettings, openExport } from "./story-sheets.js";
import { analyse, topNotes } from "../craft.js";
import { mountReviews } from "../reviews.js";
import { openPublishSheet } from "./network.js";

const TABS = [["write", "Write", "quill"], ["chapters", "Chapters", "notes"], ["outline", "Outline", "insights"], ["bible", "Story bible", "users"], ["stats", "Stats", "target"], ["reviews", "Reviews", "message"]];

let leave = null;
/** Called when the view is replaced (route change): flushes any pending save and clears timers. */
export function leaveStory() { const l = leave; leave = null; if (l) { try { l(); } catch (e) { /* noop */ } } }

export async function storyView(root, segs) {
  leaveStory();
  if (!storageAvailable()) { root.innerHTML = pageHead("Fanfictions") + emptyBox("Local storage isn't available in this preview. Save the generator and open it in a normal browser tab."); return; }
  root.innerHTML = `<p class="loading"><span class="spinner"></span>Opening the workspace…</p>`;
  let book = null;
  try { book = await getBook(segs[1]); } catch (e) { book = null; }
  if (!book || book.kind !== "fanfic") {
    root.innerHTML = pageHead("Fanfictions") + emptyBox("That story isn't in this browser.", `<a class="btn ghost" href="${href("fanfics")}">Open Fanfictions</a>`);
    return;
  }
  const story = normalizeStory(book);
  let tab = TABS.some(t => t[0] === segs[2]) ? segs[2] : "write";
  let tabCollapsed = false;                    /* the active tab is an accordion: click it again to fold the panel */
  let curCh = story.chapters.find(c => c.id === (route.query.get("ch") || story.lastChId)) || story.chapters[0];

  /* ---------- saving: every edit is debounced, flushed on tab change, chapter change and route change ---------- */
  let dirty = false, saveTimer = null, saving = null, lastWords = storyStats(story).words, savedAt = story.updated || Date.now();
  let tabCleanup = null;
  const paintSave = txt => { const a = root.querySelector("#wrSave"); if (a) a.textContent = txt; };
  async function flush() {
    clearTimeout(saveTimer); saveTimer = null;
    if (saving) { try { await saving; } catch (e) { /* reported below */ } if (!dirty) return; }
    if (!dirty) return;
    dirty = false;
    paintSave("Saving…");
    const total = storyStats(story).words;
    if (total !== lastWords) { bumpWordDay(story, total - lastWords); lastWords = total; }
    story.updated = Date.now();
    saving = saveBook(story);
    try { await saving; saving = null; savedAt = Date.now(); paintSave("Saved " + hhmm(savedAt)); paintHead(); paintToday(); }
    catch (e) { saving = null; dirty = true; paintSave("Not saved"); toast("Couldn't save the story" + ((e && e.message) ? " — " + e.message : ""), true); }
  }
  function touch() { dirty = true; paintSave("Editing…"); clearTimeout(saveTimer); saveTimer = setTimeout(flush, 900); }
  const save = { touch, flush };

  /* ---------- header + tabs ---------- */
  root.innerHTML = `<div class="wr-page">
    <div class="wr-head">
      <div class="wr-titlewrap">
        <a class="wr-crumb" href="${href("fanfics")}">${ICON.quill} Fanfictions</a>
        <h1 class="wr-title" id="wrTitle"></h1>
        <div class="wr-sub" id="wrSub"></div>
      </div>
      <div class="wr-hacts">
        <a class="btn sm ghost" id="wrRead" href="#">${ICON.book} Preview</a>
        <button class="btn sm ghost" id="wrPub" type="button">${ICON.globe} Publish</button>
        <button class="btn sm ghost" id="wrExport" type="button">${ICON.download} Export</button>
        <button class="btn sm ghost" id="wrSet" type="button">${ICON.settings} Story settings</button>
      </div>
    </div>
    <div class="tabs2 wr-tabs" role="tablist" aria-label="Story workspace">${TABS.map(([v, l, ic]) => `<button class="tab2" type="button" role="tab" data-tab="${v}">${ICON[ic]}<span class="tablab">${l}</span><span class="tabcaret" aria-hidden="true">${ICON.chevron}</span></button>`).join("")}</div>
    <div class="wr-tabwrap" id="wrTabWrap"><div id="wrTab"></div></div>
  </div>`;

  function paintHead() {
    const st = storyStats(story);
    const idx = Math.max(0, story.chapters.findIndex(c => c.id === curCh.id));
    const t = root.querySelector("#wrTitle"); if (t) t.textContent = story.title || "Untitled story";
    const sub = root.querySelector("#wrSub");
    if (sub) sub.innerHTML = `${story.postedAt ? `<span class="badge posted">${ICON.check}Posted</span>` : ""}<span class="badge st-${esc(story.status)}">${esc(label(STATUSES, story.status))}</span>${ratingBadge(story)}${crossoverBadge(story)}<span>${num(st.words)} words</span><span>${st.chapters} chapter${st.chapters === 1 ? "" : "s"}</span>${story.fandom ? `<span>${esc(fandomLine(story.fandoms || story.fandom, false))}</span>` : ""}<span>Edited ${esc(ago(story.updated || savedAt))}</span>`;
    const r = root.querySelector("#wrRead"); if (r) r.href = href("read", story.id, idx);
    root.querySelectorAll("[data-tab]").forEach(b => { const on = b.dataset.tab === tab; b.classList.toggle("on", on); b.setAttribute("aria-selected", String(on)); b.setAttribute("aria-expanded", String(on && !tabCollapsed)); });
    paintCollapse();
  }
  function paintCollapse() {
    const wrap = root.querySelector("#wrTabWrap"), bar = root.querySelector(".wr-tabs"), on = root.querySelector('.wr-tabs [data-tab].on');
    if (wrap) wrap.hidden = tabCollapsed;
    if (bar) bar.classList.toggle("is-collapsed", tabCollapsed);
    if (on) { on.setAttribute("aria-expanded", String(!tabCollapsed)); on.title = tabCollapsed ? "Expand this tab" : "Collapse this tab"; }
  }
  function paintToday() {
    const el = root.querySelector("#wrGoalMini"); if (!el) return;
    const dg = Number(story.goal.daily) || dailyGoal();
    const t = todayWords(story.wordsByDay);
    el.innerHTML = `<i style="width:${Math.min(100, Math.round(t / dg * 100))}%"></i><span>Today ${num(t)} / ${num(dg)}</span>`;
  }
  function renderTab() {
    if (tabCleanup) { try { tabCleanup(); } catch (e) { /* noop */ } tabCleanup = null; }
    const host = root.querySelector("#wrTab"); if (!host) return;
    if (tab === "write") tabCleanup = mountWrite(host, S);
    else if (tab === "chapters") mountChapters(host, S);
    else if (tab === "outline") outlineTab(host, S);
    else if (tab === "bible") bibleTab(host, S);
    else if (tab === "reviews") tabCleanup = mountReviewsTab(host, S);
    else statsTab(host, S);
    paintHead();
  }
  function ensureCh() {
    if (!story.chapters.some(c => c.id === curCh.id)) { curCh = story.chapters[0]; story.lastChId = curCh.id; }
  }
  async function goTab(t) {
    if (t === tab) return;
    await flush();
    location.hash = t === "write" ? href("fanfics", story.id, "write") + "?ch=" + encodeURIComponent(curCh.id) : href("fanfics", story.id, t);
  }
  async function goWrite(chId) {
    const c = story.chapters.find(x => x.id === chId);
    if (c) { curCh = c; story.lastChId = c.id; }
    touch();
    await flush();
    const h = href("fanfics", story.id, "write") + "?ch=" + encodeURIComponent(curCh.id);
    if (location.hash === h) { tab = "write"; renderTab(); }
    else location.hash = h;
  }
  const S = {
    story, touch, flush, save, refresh: renderTab, ensureCh, goWrite, goTab, paintHead,
    getCh: () => curCh,
    setCh: id => {
      const c = story.chapters.find(x => x.id === id);
      if (c) { curCh = c; story.lastChId = c.id; }
      return curCh;
    },
    openSettings: () => openStorySettings({ story, save, onDone: info => { if (info && info.deleted) { navigate(href("fanfics")); return; } paintHead(); paintSave("Saved " + hhmm(savedAt)); renderTab(); } }),
    openExport: () => openExport({ story, chapterId: curCh.id }),
  };

  root.querySelector(".wr-tabs").onclick = e => {
    const b = e.target.closest("[data-tab]"); if (!b) return;
    if (b.dataset.tab !== tab) { tabCollapsed = false; goTab(b.dataset.tab); return; }
    tabCollapsed = !tabCollapsed;      /* clicking the open tab folds its panel, clicking again unfolds it */
    paintCollapse();
  };
  root.querySelector("#wrExport").onclick = () => S.openExport();
  root.querySelector("#wrPub").onclick = () => openPublishSheet({ story, save: S.save });
  root.querySelector("#wrSet").onclick = () => S.openSettings();

  /* leaving the workspace (hash change anywhere, tab hidden) saves first */
  const onHash = () => { flush(); };
  const onHide = () => { flush(); };
  addEventListener("hashchange", onHash);
  addEventListener("pagehide", onHide);
  leave = () => {
    removeEventListener("hashchange", onHash);
    removeEventListener("pagehide", onHide);
    if (tabCleanup) { try { tabCleanup(); } catch (e) { /* noop */ } tabCleanup = null; }
    clearTimeout(saveTimer);
    flush();
  };

  paintSave(dirty ? "Editing…" : "Saved " + hhmm(savedAt));
  renderTab();
}

/* =====================================================================
   Write — the studio: chapter rail, the page, the tools panel
   ===================================================================== */
function mountWrite(host, S) {
  const story = S.story;
  let ch = S.getCh() || story.chapters[0];
  const opt = (pairs) => pairs.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("");
  const acc = (key, icon, title, count, body) => `<details class="acc wr-acc" data-acc="${key}"><summary><span>${icon}${esc(title)}</span>${count ? `<span class="count">${count}</span>` : ""}</summary><div class="accbody">${body}</div></details>`;

  host.innerHTML = `<div class="wr-studio" id="wrStudio">
    <aside class="wr-rail" aria-label="Chapters">
      <div class="wr-railhead"><b>Chapters</b><span class="count" id="railCount"></span><span class="grow"></span><button class="icobtn sm" type="button" id="wrAddCh" title="New chapter" aria-label="New chapter">${ICON.plus}</button></div>
      <div class="wr-chlist" id="wrChList"></div>
    </aside>
    <section class="wr-main" aria-label="Editor">
      <div class="wr-top">
        <input id="wrChTitle" class="wr-chtitle" type="text" placeholder="Chapter title" autocomplete="off" aria-label="Chapter title">
        <select id="wrChStatus" class="mini wr-chst" aria-label="Chapter status">${opt(CH_STATUS)}</select>
        <button class="icobtn sm" type="button" id="wrMediaBtn" title="Insert image, GIF, video or audio" aria-label="Insert media">${ICON.imageGen}</button>
      </div>
      <textarea id="wrText" class="wr-text" spellcheck="true" placeholder="Write here… ## for a sub-heading"></textarea>
      <div class="wr-foot">
        <span class="small" id="wrCounts"></span>
        <span class="wr-goal" id="wrGoalMini" title="Today’s writing toward the daily goal"></span>
        <span class="grow"></span>
        <span class="small wr-save" id="wrSave" aria-live="polite"></span>
        <button class="btn sm ghost" type="button" id="wrFocus" title="Hide the side panels">${ICON.expand} Focus</button>
        <a class="btn sm ghost" id="wrReadCh" href="#">${ICON.book} Preview</a>
      </div>
    </section>
    <aside class="wr-tools" id="wrTools" aria-label="Chapter tools">
      ${acc("notes", ICON.notes, "Chapter notes", "", `<textarea id="wrNotes" class="wr-notes" rows="5" placeholder="Chapter notes…"></textarea>`)}
      ${acc("xray", ICON.eye, "X-Ray", "", `<div id="xrOut"></div>`)}
      ${acc("prose", ICON.insights, "Prose check", "", `<div class="row tight"><button class="btn sm ghost" type="button" id="prScore">${ICON.insights} Score</button><button class="btn sm ghost" type="button" id="prClean">${ICON.spark2} Clean clichés</button></div><div id="prOut" class="pr-out"></div>`)}
      ${acc("critique", ICON.target, "Critique", "", `<div class="row tight cr-opts"><label class="small">POV <select id="crPov" class="mini" aria-label="Point of view for the head-hop check"></select></label><button class="btn sm ghost" type="button" id="crGo">${ICON.spark2} Critique this chapter</button></div><div id="crOut" class="cr-out"></div>`)}
      ${acc("find", ICON.search, "Find & replace", "", `<div class="fr-grid"><input id="frFind" type="text" placeholder="Find in this chapter" aria-label="Find" autocomplete="off"><input id="frRepl" type="text" placeholder="Replace with" aria-label="Replace with" autocomplete="off"></div><div class="row tight" style="margin-top:8px"><button class="btn sm ghost" type="button" id="frGo">Replace all</button><span class="small" id="frCount"></span></div>`)}
      ${acc("sprint", ICON.clock, "Target & sprint", "", `<label class="field"><span>Chapter word target</span><input id="wrTarget" type="number" min="0" step="100" value="0"></label><div class="row tight"><select id="spSel" class="mini" aria-label="Sprint length"><option value="10">10 min</option><option value="15" selected>15 min</option><option value="25">25 min</option></select><button class="btn sm ghost" type="button" id="spGo">${ICON.clock} Start sprint</button></div><p class="small" id="spOut">No sprint running.</p>`)}
      ${acc("snaps", ICON.history, "Snapshots", "", `<div class="row tight"><button class="btn sm ghost" type="button" id="snTake">${ICON.history} Save snapshot</button></div><div id="snList"></div>`)}
      ${acc("ai", ICON.spark, "AI co-writer", "", `<label class="field"><span>What should it do?</span><select id="aiAct"><option value="continue">Continue the scene</option><option value="polish">Polish the chapter (rewrite)</option><option value="summarize">Summarise this chapter</option><option value="ideas">Suggest what happens next</option><option value="custom">Custom instruction</option></select></label><label class="field"><span>Extra instruction</span><input id="aiAsk" type="text" placeholder="Optional — e.g. keep it tense, end on a cliffhanger" autocomplete="off"></label><div class="row tight"><button class="btn sm gold" type="button" id="aiGo">${ICON.spark} Run</button><button class="btn sm ghost" type="button" id="aiStop" hidden>${ICON.stop} Stop</button></div><p class="small ai-where" id="aiWhere"></p><div id="aiOut" class="ai-out" aria-live="polite"></div><div class="row tight" id="aiUseRow" hidden><button class="btn sm ghost" type="button" id="aiUse">${ICON.plus} Insert at end</button><button class="btn sm ghost" type="button" id="aiCopy">${ICON.copy} Copy</button></div>`)}
    </aside>
  </div>`;

  const q = s => host.querySelector(s);
  const text = q("#wrText"), titleIn = q("#wrChTitle"), stSel = q("#wrChStatus"), countsEl = q("#wrCounts");
  const words = () => countWords(text.value);
  const edited = () => { ch.t = titleIn.value; ch.status = stSel.value; ch.x = text.value; ch.updated = Date.now(); S.touch(); };
  const insertMedia = rec => {
    const a = text.selectionStart, b = text.selectionEnd;
    const before = text.value.slice(0, a), after = text.value.slice(b);
    const sep = before && !/\n\n$/.test(before) ? "\n\n" : "";
    const snippet = `${sep}![${(rec.alt || "image").replace(/[[\]]/g, "")}](${mediaToken(rec)})\n\n`;
    text.value = before + snippet + after;
    const pos = a + snippet.length;
    text.selectionStart = text.selectionEnd = pos;
    edited(); paintCounts(); text.focus();
    toast("Media inserted — it stays on this device.");
  };
  attachMediaPicker(q("#wrMediaBtn"), insertMedia);
  attachMediaDrop(text, insertMedia);

  function paintCounts() {
    const w = words(), paras = text.value.split(/\n{2,}/).filter(b => b.trim()).length;
    const tgt = Number(ch.target) || 0;
    countsEl.textContent = `${num(w)} words · ${num(paras)} paragraph${paras === 1 ? "" : "s"} · ${Math.max(w ? 1 : 0, Math.round(w / 230))} min read${tgt ? ` · target ${num(tgt)} (${Math.min(100, Math.round(w / tgt * 100))}%)` : ""}`;
  }
  function sizeTa() { text.style.height = "auto"; text.style.height = Math.max(320, text.scrollHeight + 6) + "px"; }
  function paintRail() {
    const list = q("#wrChList"); if (!list) return;
    list.innerHTML = story.chapters.map((c, i) => {
      const w = countWords(c.x), on = c.id === ch.id;
      return `<button class="wr-chrow${on ? " on" : ""}" type="button" data-ch="${esc(c.id)}" ${on ? 'aria-current="true"' : ""}>
        <span class="wr-chn">${i + 1}</span>
        <span class="wr-cht"><b>${esc(c.t || "Untitled chapter")}</b><i>${num(w)} words${c.notes && c.notes.trim() ? " · notes" : ""}</i></span>
        <span class="wr-chdot cst-${esc(c.status)}" title="${esc(label(CH_STATUS, c.status))}"></span>
      </button>`;
    }).join("");
    q("#railCount").textContent = String(story.chapters.length);
  }
  function paintRead() {
    const idx = Math.max(0, story.chapters.indexOf(ch));
    q("#wrReadCh").href = href("read", story.id, idx);
    S.paintHead();
  }
  function loadCh() {
    titleIn.value = ch.t || "";
    stSel.value = ch.status || "draft";
    text.value = ch.x || "";
    q("#wrNotes").value = ch.notes || "";
    q("#wrTarget").value = Number(ch.target) || 0;
    sizeTa(); paintCounts(); paintRail(); paintRead();
    const xd = q('details[data-acc="xray"]'); if (xd && xd.open) scanXray();   // keep an open X-Ray on the new chapter
    if (q("#crPov")) { const cro = q("#crOut"); if (cro) cro.innerHTML = ""; paintCrPov(); const cd = q('details[data-acc="critique"]'); if (cd && cd.open) runCritique(); }
  }
  async function selectChapter(id) {
    if (id === ch.id) return;
    edited();
    await S.flush();
    ch = story.chapters.find(c => c.id === id) || story.chapters[0];
    S.setCh(ch.id);
    loadCh();
    S.paintHead();
  }

  text.addEventListener("input", () => { edited(); paintCounts(); sizeTa(); });
  titleIn.addEventListener("input", () => { edited(); paintRail(); });
  stSel.addEventListener("change", () => { edited(); paintRail(); });
  q("#wrChList").onclick = e => { const b = e.target.closest("[data-ch]"); if (b) selectChapter(b.dataset.ch); };
  q("#wrAddCh").onclick = async () => {
    edited();
    const c = newChapter("Chapter " + (story.chapters.length + 1));
    story.chapters.push(c);
    ch = c; S.setCh(c.id);
    S.touch(); loadCh(); sizeTa();
    try { titleIn.focus(); titleIn.select(); } catch (e) { /* noop */ }
    await S.flush();
  };
  q("#wrNotes").addEventListener("input", e => { ch.notes = e.target.value; edited(); paintRail(); });
  q("#wrTarget").addEventListener("input", e => { ch.target = Math.max(0, Math.round(Number(e.target.value) || 0)); edited(); paintCounts(); });
  q("#wrFocus").onclick = () => {
    const on = host.querySelector("#wrStudio").classList.toggle("focus");
    q("#wrFocus").innerHTML = on ? `${ICON.shrink} Focus` : `${ICON.expand} Focus`;
  };
  const onResize = () => sizeTa();
  addEventListener("resize", onResize);

  /* ---------- accordions: opened on demand ---------- */
  host.querySelectorAll("details[data-acc]").forEach(d => d.addEventListener("toggle", () => { if (d.open) openAcc(d.dataset.acc); }));

  /* X-Ray */
  async function scanXray() {
    const out = q("#xrOut");
    if (!out) return;
    out.innerHTML = `<p class="small"><span class="spinner"></span> Reading this chapter for names, epithets and context…</p>`;
    let m = { chars: [], places: [], canon: [] };
    try { m = await mentions(ch.x, story); } catch (e) { /* offline */ }
    let cast = null;
    try { cast = await storyCast(story); } catch (e) { /* roster unavailable */ }
    if (!out.isConnected) return;
    const bits = [];
    if (m.chars.length) bits.push(`<div class="xr-group"><span class="small">From your story bible</span>${m.chars.map(c => `<div class="xr-item"><b>${esc(c.name)}</b>${c.role ? `<span class="badge">${esc(c.role)}</span>` : ""}${c.desc ? `<p class="small">${esc(c.desc)}</p>` : ""}</div>`).join("")}</div>`);
    if (m.places.length) bits.push(`<div class="xr-group"><span class="small">Places</span><div class="xr-chips">${m.places.map(p => `<span class="chip">${ICON.pin}${esc(p.name)}</span>`).join("")}</div></div>`);
    if (m.canon.length) {
      const rows = m.canon.map(c => {
        const first = !!(cast && cast.firstAt.get(c.i) === ch.id);
        const as = (c.as || []).filter(a => fold(a.s) !== fold(c.n)).slice(0, 3).map(a => `“${a.s}”${a.n > 1 ? ` ×${a.n}` : ""}`);
        const note = as.length ? `named ${as.join(", ")}` : `${c.count} mention${c.count === 1 ? "" : "s"}`;
        return `<div class="xr-item xr-char"><a href="${href("characters", c.i)}"><b>${esc(c.n)}</b></a>${first ? `<span class="badge xr-first">First appearance</span>` : ""}<span class="xr-as">${esc(note)}</span></div>`;
      }).join("");
      bits.push(`<div class="xr-group"><span class="small">In the library${m.canon.length > 1 ? ` — ${m.canon.length} figures, most-mentioned first` : ""}</span>${rows}</div>`);
    }
    out.innerHTML = bits.length ? bits.join("") : `<p class="small">Nothing found in this chapter yet.</p>`;
  }

  /* Prose */
  const gradeClass = g => g === "reads human" ? "gr-a" : g === "solid" ? "gr-b" : g === "a bit stiff" ? "gr-c" : "gr-d";
  function paintScore(r, extra = "") {
    const mm = r.metrics || {};
    q("#prOut").innerHTML = `<div class="pr-head"><b>${r.score}</b><span class="pr-grade ${gradeClass(r.grade)}">${esc(r.grade)}</span></div>
      <p class="small">${esc((r.notes || []).join(" · ") || "No obvious flags.")}</p>
      <p class="small">${Math.round(mm.words || 0)} words · avg sentence ${Math.round(mm.avg || 0)} · dialogue ${Math.round((mm.dialogueShare || 0) * 100)}% · rhythm ${(Number(mm.burstiness) || 0).toFixed(2)}</p>${extra ? `<p class="small">${esc(extra)}</p>` : ""}`;
  }
  q("#prScore").onclick = () => {
    const r = scoreProse(text.value);
    if (!r.metrics || r.grade === "n/a") { q("#prOut").innerHTML = `<p class="small">Write a few sentences first — there's nothing to score yet.</p>`; return; }
    paintScore(r);
  };
  q("#prClean").onclick = () => {
    const src = text.value;
    if (!src.trim()) { toast("Nothing to clean yet.", true); return; }
    const before = scoreProse(src), res = deslop(src), cleaned = res.text;
    if (cleaned === src) { q("#prOut").innerHTML = `<p class="small">No AI clichés found — the text is unchanged.</p>`; return; }
    takeSnapshot(story, "Before cleaning clichés");
    const after = scoreProse(cleaned);
    text.value = cleaned; edited(); sizeTa(); paintCounts();
    paintScore(after, `Cleaned ${res.changes.reduce((a, c) => a + c.n, 0)} phrase${res.changes.reduce((a, c) => a + c.n, 0) === 1 ? "" : "s"} — score ${before.score} → ${after.score}. A snapshot of the earlier text was kept.`);
    toast("Clichés cleaned — snapshot kept");
  };

  /* Critique — the craft engine (craft.js): countable notes that quote the line that caused them */
  const bibleChars = () => ((story.bible && story.bible.characters) || []).map(c => String(c.name || "").trim()).filter(Boolean);
  function autoPov() {
    const list = (story.bible && story.bible.characters) || [];
    const p = list.find(c => /pov|point[\s-]?of[\s-]?view/i.test(String(c.role || "")));
    return p ? String(p.name || "").trim() : (list.find(c => String(c.name || "").trim()) ? String(list[0].name).trim() : "");
  }
  function paintCrPov() {
    const sel = q("#crPov"); if (!sel) return;
    const bs = bibleChars(), auto = autoPov(), cur = sel.value;
    sel.innerHTML = `<option value="">Auto${auto ? " — " + esc(auto) : " — no one in the bible yet"}</option>${bs.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join("")}`;
    if (cur && bs.includes(cur)) sel.value = cur;
  }
  function runCritique() {
    const out = q("#crOut"); if (!out) return;
    const src = text.value;
    if (countWords(src) < 40) { out.innerHTML = `<p class="small">Write about forty words first — there's nothing to critique yet.</p>`; return; }
    const chars = bibleChars();
    const cast = [];
    for (const n of chars) { cast.push(n); const first = n.split(/\s+/)[0]; if (first.length >= 3 && first !== n && !cast.includes(first)) cast.push(first); }
    const pov = (q("#crPov") && q("#crPov").value) || autoPov();
    const rep = analyse(src, { pov, cast });
    if (rep.score === null) { out.innerHTML = `<p class="small">Too short to score yet.</p>`; return; }
    const subs = [["voice", "Voice"], ["clarity", "Clarity"], ["rhythm", "Rhythm"], ["pov", "POV"], ["show", "Showing"]];
    const notes = topNotes(rep, 12);
    out.innerHTML = `<div class="cr-head"><b>${rep.score}</b><span class="small">of 100</span><span class="grow"></span><span class="small">${num(rep.stats.words)} words · ${rep.stats.sentences} sentences · avg ${rep.stats.avgSentence} · dialogue ${Math.round(rep.stats.dialogueShare * 100)}%</span></div>
      <div class="cr-subs">${subs.map(([k, l]) => `<div class="cr-sub"><span class="small">${l}</span><i><b style="width:${Math.max(0, Math.min(100, rep.subs[k]))}%"></b></i><em>${rep.subs[k]}</em></div>`).join("")}</div>
      ${notes.length ? `<div class="cr-notes">${notes.map(n => `<div class="cr-note sev-${esc(n.severity)}">
        <div class="cr-nhead"><span class="badge cr-sev">${n.severity === "warn" ? "fix" : "soft"}</span><b>${esc(String(n.kind).replace(/-/g, " "))}</b><span class="count">${n.count}</span></div>
        <p class="small">${esc(n.advice)}</p>
        ${(n.examples || []).length ? `<ul class="cr-ex">${n.examples.slice(0, 3).map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
      </div>`).join("")}</div>` : `<p class="small">No notes — attribution, rhythm and POV come out clean.</p>`}
      ${!cast.length ? `<p class="small">Add story-bible characters to check for head-hops.</p>` : (!pov ? `<p class="small">Pick a POV character for the head-hop check.</p>` : "")}`;
  }
  q("#crGo").onclick = runCritique;
  q("#crPov").onchange = () => { if (q("#crOut") && q("#crOut").innerHTML) runCritique(); };
  paintCrPov();

  /* Find & replace */
  q("#frGo").onclick = () => {
    const f = q("#frFind").value;
    if (!f) { q("#frCount").textContent = "Type something to find first."; return; }
    const r = findReplace(text.value, f, q("#frRepl").value);
    if (!r.count) { q("#frCount").textContent = "No matches in this chapter."; return; }
    takeSnapshot(story, "Before find & replace");
    text.value = r.text; edited(); sizeTa(); paintCounts();
    q("#frCount").textContent = `Replaced ${r.count} match${r.count === 1 ? "" : "es"}.`;
  };

  /* Target & sprint */
  let sp = null, spInt = null;
  const paintSp = () => {
    const out = q("#spOut"); if (!out) return;
    const go = q("#spGo");
    if (!sp) { out.textContent = "No sprint running."; go.innerHTML = `${ICON.clock} Start sprint`; return; }
    const left = sp.endAt - Date.now();
    if (left <= 0) {
      clearInterval(spInt); spInt = null;
      const w = Math.max(0, words() - sp.w0);
      sp = null; out.textContent = "Sprint finished."; go.innerHTML = `${ICON.clock} Start sprint`;
      toast(`Sprint finished — ${num(w)} words written`);
      return;
    }
    const secs = Math.ceil(left / 1000);
    const w = Math.max(0, words() - sp.w0);
    out.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")} left · ${num(w)} words${sp.target ? ` of ${num(sp.target)}` : ""}`;
  };
  q("#spGo").onclick = () => {
    if (sp) { clearInterval(spInt); spInt = null; sp = null; paintSp(); return; }
    const mins = Number(q("#spSel").value) || 15;
    sp = { endAt: Date.now() + mins * 60000, w0: words(), target: Number(ch.target) || 0 };
    q("#spGo").innerHTML = `${ICON.stop} Stop sprint`;
    spInt = setInterval(paintSp, 500); paintSp();
  };

  /* Snapshots */
  function paintSnaps() {
    const list = q("#snList"); if (!list) return;
    const snaps = story.snapshots || [];
    list.innerHTML = snaps.length ? snaps.map(s => `<div class="snrow" data-sn="${esc(s.id)}"><div class="sninfo"><b>${esc(s.label)}</b><span class="small">${esc(ago(s.at))} · ${num(snapshotWords(s))} words</span></div><span class="grow"></span><button class="btn sm ghost" type="button" data-restore>Restore</button></div>`).join("")
      : `<p class="small">No snapshots yet.</p>`;
  }
  q("#snTake").onclick = () => { edited(); takeSnapshot(story, ch.t ? `Before editing “${ch.t}”` : "Snapshot"); S.touch(); paintSnaps(); toast("Snapshot saved"); };
  q("#snList").onclick = e => {
    const b = e.target.closest("[data-restore]"); if (!b) return;
    const sid = b.closest(".snrow").dataset.sn;
    const snap = (story.snapshots || []).find(s => s.id === sid); if (!snap) return;
    confirmDialog("Restore this snapshot?", `The story goes back to its text from ${ago(snap.at)} (${num(snapshotWords(snap))} words). The current text is snapshotted first.`, async () => {
      takeSnapshot(story, "Before restoring a snapshot");
      restoreSnapshot(story, sid);
      ch = story.chapters.find(c => c.id === ch.id) || story.chapters[0];
      S.setCh(ch.id); loadCh(); paintSnaps(); S.touch(); await S.flush(); toast("Snapshot restored");
    }, "Restore");
  };

  /* AI co-writer (the only thing here that sends text off the device) */
  const aiWhere = q("#aiWhere");
  const providerLabel = () => {
    try {
      const c = getAIConfig();
      if (c.provider === "builtin") return "Built-in assistant";
      if (c.provider === "local") return "your local model";
      try { return new URL(c.baseUrl).host; } catch (e) { return "your API endpoint"; }
    } catch (e) { return "your AI provider"; }
  };
  const paintWhere = () => { aiWhere.textContent = `Sent to ${providerLabel()}.`; };
  const bibleLine = () => {
    const b = story.bible || {};
    const cs = (b.characters || []).filter(c => c.name).slice(0, 8).map(c => c.name + (c.role ? ` (${c.role})` : ""));
    const ps = (b.places || []).filter(p => p.name).slice(0, 5).map(p => p.name);
    const pl = (b.plotlines || []).filter(p => p.name).slice(0, 4).map(p => p.name);
    return [cs.length ? "Characters: " + cs.join(", ") : "", ps.length ? "Places: " + ps.join(", ") : "", pl.length ? "Plotlines: " + pl.join(", ") : ""].filter(Boolean).join(". ");
  };
  let aiRun = null, aiText = "", aiAction = "continue";
  q("#aiStop").onclick = () => { if (aiRun) { try { aiRun.stop(); } catch (e) { /* noop */ } } };
  q("#aiGo").onclick = async () => {
    if (aiRun) return;
    const act = q("#aiAct").value, extra = q("#aiAsk").value.trim();
    const src = text.value.trim();
    if (!src) { toast("Write something in the chapter first.", true); text.focus(); return; }
    if (act === "custom" && !extra) { toast("Type an instruction for the co-writer.", true); q("#aiAsk").focus(); return; }
    edited(); await S.flush();
    const tail = src.length > 9000 ? src.slice(-9000) : src;
    const base = `You are a co-writer on a fanfiction set in the world of A Song of Ice and Fire / Game of Thrones. Story: "${story.title || "Untitled"}". Chapter: "${ch.t || "Untitled chapter"}".${story.summary ? " Premise: " + story.summary : ""}${bibleLine() ? " Story bible — " + bibleLine() + "." : ""}`;
    const hz = getHumanizeConfig();
    let prof = null; try { prof = await styleProfile(); } catch (e) { prof = null; }
    const brief = buildStyleBrief(hz, prof);
    let sys, qtext;
    if (act === "continue") {
      sys = base + ` Continue the chapter from where the text stops. Match its voice, tense, point of view and pacing. Reply with prose only — no preamble, no commentary, no title — 180 to 350 words.${extra ? " " + extra : ""}`;
      qtext = `Continue from the end of this chapter:\n\n${tail}`;
    } else if (act === "polish") {
      sys = rewriteSystem(hz && hz.enabled ? hz : { ...hz, enabled: true }, prof);
      qtext = `${extra ? extra + "\n\n" : ""}Rewrite this chapter passage:\n\n${tail}`;
    } else if (act === "summarize") {
      sys = base + ` Summarise what happens in this chapter for the author's notes: 3 to 6 short bullet points, no preamble.${extra ? " " + extra : ""}`;
      qtext = `Chapter:\n\n${tail}`;
    } else if (act === "ideas") {
      sys = base + ` Suggest what could happen next. Give 3 concrete options, one line each with a one-sentence reason. No preamble.${extra ? " " + extra : ""}`;
      qtext = `Chapter so far:\n\n${tail}`;
    } else {
      sys = base + ` Follow the author's instruction exactly: ${extra}`;
      qtext = `Chapter:\n\n${tail}`;
    }
    const out = q("#aiOut"), useRow = q("#aiUseRow"), go = q("#aiGo"), stop = q("#aiStop");
    aiText = ""; aiAction = act; out.textContent = ""; out.classList.add("on"); useRow.hidden = true; go.disabled = true; stop.hidden = false;
    const paint = () => { out.textContent = aiText; out.scrollTop = out.scrollHeight; };
    try {
      const r = runAI({ question: qtext, history: [], systemPrompt: sys, styleBrief: act === "polish" ? "" : brief, useContext: false, onChunk: d => { aiText += d; paint(); } });
      aiRun = { stop: r.stop };
      await r.done;
      if (act === "polish") { const clean = deslop(aiText).text; if (clean !== aiText) { aiText = clean; paint(); } }
      q("#aiUse").innerHTML = act === "polish" ? `${ICON.check} Replace chapter text` : `${ICON.plus} Insert at end`;
      useRow.hidden = !aiText.trim();
    } catch (e) {
      out.textContent = (e && e.message) || "The co-writer couldn't run.";
    } finally { aiRun = null; go.disabled = false; stop.hidden = true; }
  };
  q("#aiUse").onclick = () => {
    const t = aiText.trim(); if (!t) return;
    if (aiAction === "polish") {
      takeSnapshot(story, "Before AI rewrite");
      text.value = t; edited(); sizeTa(); paintCounts();
      toast("Chapter replaced — a snapshot of the old text was kept");
    } else {
      const cur = text.value.replace(/\s+$/, "");
      text.value = (cur ? cur + "\n\n" : "") + t; edited(); sizeTa(); paintCounts();
      const end = text.value.length; try { text.focus(); text.setSelectionRange(end, end); } catch (e) { /* noop */ }
      toast("Inserted at the end of the chapter");
    }
    q("#aiUseRow").hidden = true;
  };
  q("#aiCopy").onclick = async () => { try { await navigator.clipboard.writeText(aiText); toast("Copied"); } catch (e) { toast("Couldn't copy", true); } };

  function openAcc(key) {
    if (key === "xray") scanXray();
    else if (key === "snaps") paintSnaps();
    else if (key === "ai") paintWhere();
    else if (key === "critique") { paintCrPov(); const o = q("#crOut"); if (o && !o.innerHTML.trim()) runCritique(); }
  }

  function loadAll() {
    loadCh();
    S.paintHead();
    const el = host.querySelector("#wrGoalMini");
    if (el) { const dg = Number(story.goal.daily) || dailyGoal(); const t = todayWords(story.wordsByDay); el.innerHTML = `<i style="width:${Math.min(100, Math.round(t / dg * 100))}%"></i><span>Today ${num(t)} / ${num(dg)}</span>`; }
  }
  loadAll();

  return () => {
    removeEventListener("resize", onResize);
    if (spInt) { clearInterval(spInt); spInt = null; }
    if (aiRun) { try { aiRun.stop(); } catch (e) { /* noop */ } aiRun = null; }
  };
}

/* =====================================================================
   Chapters — the manager: order, rename, status, word counts, duplicates
   ===================================================================== */
function mountChapters(host, S) {
  const story = S.story;
  function paint() {
    const st = storyStats(story);
    host.innerHTML = `<div class="wr-panel ch-panel">
      <div class="row wr-phead">
        <h2>Chapters</h2>
        <span class="small">${st.chapters} chapter${st.chapters === 1 ? "" : "s"} · ${num(st.words)} words · ${num(st.paragraphs)} paragraphs</span>
        <span class="grow"></span>
        <button class="btn gold sm" type="button" id="chAdd">${ICON.plus} New chapter</button>
      </div>
      <div class="chlist">${story.chapters.map((c, i) => {
        const w = countWords(c.x);
        return `<div class="chrow" data-id="${esc(c.id)}">
          <div class="chord"><button class="icobtn sm" type="button" data-mv="-1" ${i === 0 ? "disabled" : ""} title="Move up" aria-label="Move ${esc(c.t || "chapter")} up">${ICON.up}</button><button class="icobtn sm" type="button" data-mv="1" ${i === story.chapters.length - 1 ? "disabled" : ""} title="Move down" aria-label="Move ${esc(c.t || "chapter")} down">${ICON.down}</button></div>
          <span class="chnum">${i + 1}</span>
          <input class="chinp cht" data-k="t" type="text" value="${esc(c.t || "")}" placeholder="Chapter title" aria-label="Title of chapter ${i + 1}" autocomplete="off">
          <select class="mini chst" data-k="status" aria-label="Status of chapter ${i + 1}">${CH_STATUS.map(([v, l]) => `<option value="${v}" ${c.status === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>
          <span class="chw">${num(w)} words</span>
          <span class="chup small">${c.x && c.x.trim() ? esc(ago(c.updated)) : "empty"}</span>
          <div class="chacts"><button class="btn sm ghost" type="button" data-open>${ICON.quill} Write</button><button class="icobtn sm" type="button" data-dup title="Duplicate chapter" aria-label="Duplicate ${esc(c.t || "chapter")}">${ICON.copy}</button><button class="icobtn sm" type="button" data-del title="Delete chapter" aria-label="Delete ${esc(c.t || "chapter")}">${ICON.trash}</button></div>
        </div>`;
      }).join("")}</div></div>`;
  }
  paint();
  host.oninput = e => {
    const row = e.target.closest(".chrow"); if (!row) return;
    const c = story.chapters.find(x => x.id === row.dataset.id); if (!c) return;
    const k = e.target.dataset.k; if (!k) return;
    c[k] = e.target.value; c.updated = Date.now(); S.touch();
  };
  host.onchange = host.oninput;      // the status select reports through change as well
  host.onclick = async e => {
    const row = e.target.closest(".chrow"); const id = row && row.dataset.id;
    const c = row && story.chapters.find(x => x.id === id);
    if (e.target.closest("#chAdd")) {
      const ch = newChapter("Chapter " + (story.chapters.length + 1));
      story.chapters.push(ch); S.touch(); await S.flush();
      await S.goWrite(ch.id);
      return;
    }
    if (!c) return;
    const i = story.chapters.indexOf(c);
    if (e.target.closest("[data-open]")) {
      await S.goWrite(c.id);
    } else if (e.target.closest("[data-mv]")) {
      const dir = Number(e.target.closest("[data-mv]").dataset.mv);
      const j = i + dir;
      if (j < 0 || j >= story.chapters.length) return;
      [story.chapters[i], story.chapters[j]] = [story.chapters[j], story.chapters[i]];
      S.touch(); await S.flush(); paint();
    } else if (e.target.closest("[data-dup]")) {
      const copy = { ...c, id: uid(), t: (c.t || "Untitled chapter") + " (copy)", updated: Date.now() };
      story.chapters.splice(i + 1, 0, copy);
      S.touch(); await S.flush(); paint();
    } else if (e.target.closest("[data-del]")) {
      if (story.chapters.length <= 1) { toast("A story needs at least one chapter.", true); return; }
      confirmDialog("Delete this chapter?", `“${c.t || "Untitled chapter"}” (${num(countWords(c.x))} words) is removed from the story.`, async () => {
        story.chapters.splice(i, 1);
        S.ensureCh(); S.touch(); await S.flush(); paint(); S.paintHead();
      });
    }
  };
}

/* =====================================================================
   Reviews — reviews and discussion for this story (reviews.js, kept in this browser)
   ===================================================================== */
function mountReviewsTab(host, S) {
  const story = S.story;
  host.innerHTML = `<div class="wr-panel rev-panel"><div class="row wr-phead"><h2>Reviews</h2></div><div id="revHost"></div></div>`;
  const p = mountReviews($("#revHost", host), {
    itemKey: "story:" + story.id,
    chapters: story.chapters.length,
    progress: () => { try { const rp = cfg.get("reader.pos." + story.id); return rp ? Number(rp.ch) || 0 : -1; } catch (e) { return -1; } },
  });
  return () => { if (p && p.catch) p.catch(() => {}); };
}
