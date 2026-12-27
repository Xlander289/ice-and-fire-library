/* views/story-sheets.js — the sheets that hang off a story: story settings (title, pen name, fandom, status,
   rating, tags, cover, delete), the export sheet (Markdown / text / HTML / backup JSON, with the compiled
   preview) and a tiny one-field prompt used for new acts and renames. */
import { esc, $, toast, navigate, href } from "../core.js";
import { ICON, openLayer, confirmDialog } from "../ui.js";
import { deleteBook } from "../books-store.js";
import { downloadText } from "../insights.js";
import { coverArt, artImg } from "../art.js";
import { tagFieldHtml } from "../tags.js";
import { STATUSES, RATINGS, splitTags, coverFromFile, label, exportStory, compiledHtml, COMPILED_CSS, storyStats, ago } from "../writer.js";
import { fandomFieldHtml, attachFandomField, attachFreeTags } from "../fanfic-ui.js";
import { fandomList, fandomName, nsfwInfo } from "../fanfic-tags.js";
import { nsfwReveal } from "../nsfw.js";

/* ---------- one-field prompt ---------- */
export function askText({ title, label: lab = "Name", value = "", placeholder = "", okLabel = "Save", onOk }) {
  openLayer(`<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <h3>${esc(title)}</h3>
    <label class="field"><span>${esc(lab)}</span><input id="askIn" type="text" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off" spellcheck="false"></label>
    <div class="row" style="justify-content:flex-end"><button class="btn ghost" type="button" data-no>Cancel</button><button class="btn gold" type="button" data-yes>${esc(okLabel)}</button></div></div>`,
    { onMount(layer, close) {
      const inp = $("#askIn", layer);
      const ok = () => { const v = inp.value.trim(); if (!v) { toast("Type something first.", true); inp.focus(); return; } close(); onOk(v); };
      layer.querySelector("[data-no]").onclick = close;
      layer.querySelector("[data-yes]").onclick = ok;
      inp.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); ok(); } });
      setTimeout(() => { try { inp.focus(); inp.select(); } catch (e) { /* noop */ } }, 50);
    } });
}

/* ---------- story settings ---------- */
export function openStorySettings({ story, save, onDone }) {
  const html = `<div class="sheet fsheet" role="dialog" aria-modal="true" aria-label="Story settings">
    <div class="sheethead"><h3 class="fshead">${ICON.settings} <span>Story settings</span></h3><span class="grow"></span>
      <button class="iconbtn sheetclose" type="button" data-x aria-label="Close">${ICON.close}</button></div>
    <div class="sheetbody">
      <div class="formgrid">
        <label class="field"><span>Title</span><input id="stTitle" type="text" placeholder="The story’s name…" autocomplete="off"></label>
        <label class="field"><span>Pen name</span><input id="stAuthor" type="text" placeholder="Optional" autocomplete="off"></label>
      </div>
      <div class="formgrid three">
        <label class="field"><span>Status</span><select id="stStatus">${STATUSES.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("")}</select></label>
        <label class="field"><span>Rating</span><select id="stRating">${RATINGS.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("")}</select></label>
        <label class="field"><span>Adult</span><select id="stAdult"><option value="">Automatic</option><option value="yes">Adult</option><option value="no">Clean</option></select></label>
      </div>
      <label class="field"><span>Summary</span><textarea id="stSummary" rows="2" placeholder="One or two lines about the story"></textarea></label>
      ${fandomFieldHtml("stFandoms")}
      <div class="field tf-field"><span>Tags</span>${tagFieldHtml({ id: "stTags", label: "Tags", placeholder: "e.g. slow burn, court intrigue, jon snow/ygritte" })}</div>
      <div class="coveredit">
        <div class="coverbox" id="stCover">${coverPreview(story)}</div>
        <div class="covercol">
          <span class="small">Cover</span>
          <p class="small">PNG, JPEG, WebP, GIF or AVIF</p>
          <div class="row tight"><button class="btn sm ghost" type="button" id="stPick">${ICON.image} Choose image</button><button class="btn sm ghost" type="button" id="stClear">${ICON.trash} Remove</button></div>
          <input type="file" id="stFile" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" hidden>
        </div>
      </div>
      <div class="row wr-sheetfoot">
        <button class="btn sm ghost danger" type="button" id="stDelete">${ICON.trash} Delete story</button>
        <span class="grow"></span>
        <button class="btn ghost" type="button" data-x>Cancel</button>
        <button class="btn gold" type="button" id="stSave">${ICON.save} Save changes</button>
      </div>
    </div></div>`;
  openLayer(html, { className: "layer sheetlayer fslayer", onMount(layer, close) {
    const q = s => $(s, layer);
    const title = q("#stTitle"), author = q("#stAuthor"), status = q("#stStatus"), rating = q("#stRating"), adult = q("#stAdult"), summary = q("#stSummary"), cover = q("#stCover");
    const tagsField = attachFreeTags(q("#stTags"));
    const fandomsField = attachFandomField(q("#stFandoms"));
    title.value = story.title || ""; author.value = story.author || "";
    if (fandomsField) fandomsField.set(fandomList(Array.isArray(story.fandoms) && story.fandoms.length ? story.fandoms : story.fandom || "a song of ice and fire"));
    status.value = story.status || "draft"; rating.value = story.rating || ""; adult.value = story.adult === "yes" || story.adult === "no" ? story.adult : "";
    summary.value = story.summary || ""; if (tagsField) tagsField.set(story.tags);
    let cov = story.coverLocal || "";
    const repaintCover = () => { cover.innerHTML = coverPreview({ title: title.value || story.title, coverLocal: cov, author: author.value }); };
    const file = q("#stFile");
    q("#stPick").onclick = () => file.click();
    file.onchange = async () => {
      const f = file.files && file.files[0]; file.value = "";
      if (!f) return;
      try { cov = await coverFromFile(f); repaintCover(); toast("Cover ready — save to keep it"); }
      catch (e) { toast(e.message || "Couldn't use that image", true); }
    };
    q("#stClear").onclick = () => { cov = ""; repaintCover(); };
    title.addEventListener("input", repaintCover);
    q("#stDelete").onclick = () => {
      confirmDialog("Delete this story?", `“${story.title || "Untitled story"}” and its chapters, bible and outline are removed from this browser only.`, async () => {
        close();
        await deleteBook(story.id);
        toast("Deleted");
        if (onDone) onDone({ deleted: true });
      });
    };
    layer.querySelectorAll("[data-x]").forEach(b => b.onclick = close);
    q("#stSave").onclick = async () => {
      const t = title.value.trim();
      if (!t) { toast("Give the story a title first.", true); title.focus(); return; }
      story.title = t;
      story.author = author.value.trim();
      story.fandoms = fandomList(fandomsField ? fandomsField.list() : story.fandoms || story.fandom);
      story.fandom = story.fandoms.length ? fandomName(story.fandoms[0]) : "";
      story.status = status.value;
      story.rating = rating.value;
      story.adult = adult.value === "yes" || adult.value === "no" ? adult.value : "";
      story.summary = summary.value.trim();
      story.tags = splitTags(tagsField ? tagsField.value() : "");
      story.coverLocal = cov || undefined;
      save.touch();
      await save.flush();
      if (nsfwInfo(story).nsfw) nsfwReveal(story.id);   /* the author's own story: never gated this session */
      close();
      toast(`Saved “${story.title}”`);
      if (onDone) onDone();
    };
  } });
}
function coverPreview(story) {
  const src = story.coverLocal;
  return `<div class="nocover">${src ? `<img src="${esc(src)}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:inherit">` : `${artImg(coverArt(story.id || story.title || "untitled"), { alt: "", cls: "artfill" })}<span class="t">${esc(story.title || "Untitled story")}</span>`}</div>`;
}

/* ---------- export + compiled preview ---------- */
const FORMATS = [["md", "Markdown"], ["txt", "Plain text"], ["html", "HTML book"], ["json", "Backup JSON"]];
export function openExport({ story, chapterId }) {
  let fmt = "md", scope = "story";
  const html = `<div class="sheet fsheet xp-sheet" role="dialog" aria-modal="true" aria-label="Export story">
    <div class="sheethead"><h3 class="fshead">${ICON.download} <span>Export “${esc(story.title || "Untitled story")}”</span></h3><span class="grow"></span>
      <button class="iconbtn sheetclose" type="button" data-x aria-label="Close">${ICON.close}</button></div>
    <div class="sheetbody">
      <p class="small" id="xpMeta"></p>
      <div class="xp-row"><span class="small">Format</span><div class="seg sm" id="xpFmt" role="group" aria-label="Format">${FORMATS.map(([v, l]) => `<button type="button" data-fmt="${v}" class="${v === fmt ? "on" : ""}">${esc(l)}</button>`).join("")}</div></div>
      <div class="xp-row" id="xpScopeRow"><span class="small">Scope</span><div class="seg sm" id="xpScope" role="group" aria-label="Scope"><button type="button" data-scope="story" class="${scope === "story" ? "on" : ""}">Whole story</button><button type="button" data-scope="ch" class="${scope === "ch" ? "on" : ""}">This chapter</button></div></div>
      <p class="small xp-note">Backup JSON restores the whole workspace.</p>
      <div class="row wr-sheetfoot">
        <button class="btn ghost sm" type="button" id="xpPrev">${ICON.reader} Preview</button>
        <span class="grow"></span>
        <button class="btn ghost" type="button" id="xpCopy">${ICON.copy} Copy</button>
        <button class="btn gold" type="button" id="xpDl">${ICON.download} Download</button>
      </div>
    </div></div>`;
  openLayer(html, { className: "layer sheetlayer fslayer", onMount(layer, close) {
    const q = s => $(s, layer);
    const st = storyStats(story);
    const ch = chapterId ? story.chapters.find(c => c.id === chapterId) : null;
    const meta = q("#xpMeta"), scopeRow = q("#xpScopeRow"), prev = q("#xpPrev");
    const paint = () => {
      const bits = [];
      if (fmt === "json") bits.push("Everything in the workspace for this story");
      else if (scope === "ch" && ch) bits.push(`“${ch.t || "Untitled chapter"}” · ${(ch.x || "").match(/\S+/g)?.length || 0} words`);
      else bits.push(`${st.chapters} chapters · ${st.words.toLocaleString("en-US")} words · about ${st.readMin} min read`);
      meta.textContent = bits.join(" · ");
      scopeRow.hidden = fmt === "json";
      prev.hidden = fmt === "json";
    };
    const fileBase = () => (story.title || "story").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "story";
    const ext = () => fmt === "md" ? "md" : fmt === "txt" ? "txt" : fmt === "html" ? "html" : "json";
    const build = () => exportStory(story, fmt, fmt !== "json" && scope === "ch" ? chapterId : null);
    layer.querySelectorAll("[data-fmt]").forEach(b => b.onclick = () => {
      fmt = b.dataset.fmt;
      layer.querySelectorAll("[data-fmt]").forEach(x => x.classList.toggle("on", x === b));
      paint();
    });
    layer.querySelectorAll("[data-scope]").forEach(b => b.onclick = () => {
      scope = b.dataset.scope;
      layer.querySelectorAll("[data-scope]").forEach(x => x.classList.toggle("on", x === b));
      paint();
    });
    layer.querySelectorAll("[data-x]").forEach(b => b.onclick = close);
    q("#xpDl").onclick = () => {
      const ok = downloadText(`${fileBase()}${fmt === "json" ? ".backup" : ""}.${ext()}`, build(), fmt === "md" ? "text/markdown" : fmt === "html" ? "text/html" : fmt === "json" ? "application/json" : "text/plain");
      toast(ok ? "Downloaded" : "Download was blocked in this browser", !ok);
    };
    q("#xpCopy").onclick = async () => {
      try { await navigator.clipboard.writeText(build()); toast("Copied to the clipboard"); }
      catch (e) { toast("Couldn't copy — download the file instead", true); }
    };
    q("#xpPrev").onclick = () => { close(); openPreview({ story, chapterId: scope === "ch" ? chapterId : null }); };
    paint();
  } });
}

export function openPreview({ story, chapterId }) {
  const html = `<div class="sheet xp-book" role="dialog" aria-modal="true" aria-label="Compiled preview">
    <div class="sheethead"><h3 class="fshead">${ICON.reader} <span>Compiled preview</span></h3><span class="grow"></span>
      <a class="btn sm ghost" href="${href("read", story.id, 0)}" data-read>${ICON.book} Open in the reader</a>
      <button class="iconbtn sheetclose" type="button" data-x aria-label="Close">${ICON.close}</button></div>
    <div class="sheetbody"><style>${COMPILED_CSS}</style><div class="xp-doc">${compiledHtml(story, chapterId || null)}</div></div></div>`;
  openLayer(html, { className: "layer sheetlayer xp-layer", onMount(layer, close) {
    layer.querySelectorAll("[data-x]").forEach(b => b.onclick = close);
  } });
}

export const storyUpdatedLine = story => story.updated ? `Last edited ${ago(story.updated)}` : "";
