/* cloud-actions.js — three collapsible, fadable icons shared by browse cards, story pages and the personal library:
   Save to Library (metadata + thumbnail + progress synced to username/vault),
   Download (pin compressed bundle + full-resolution cover for offline reading),
   Export (expands PDF / EPUB / MD icons generated on demand from the bundle). */
import { esc } from "./core.js";
import { ICON, toast } from "./ui.js";
import { netCover, netBundleChapters, NET } from "./net.js";
import { cloudImageUrl, cacheGet, BLANK } from "./cloud.js";
import { saveToLibrary, removeSaved, downloadForOffline, unpin, getPinnedBundle, vaultItem, isPinned } from "./cloud-vault.js";
import { downloadExport } from "./export-on-demand.js";

export function cloudItemFromStory(s) {
  return {
    ref: "net." + s.id, netId: s.id, kind: "net", title: s.title, author: s.author, genre: s.genre,
    coverThumb: s.coverThumb || "", coverThumbHash: s.coverThumbHash || "",
    coverFull: s.coverFull || "", coverFullHash: s.coverFullHash || "",
    bundleUrl: s.bundleUrl || "", bundleHash: s.bundleHash || "",
    chapters: s.chapters || 0, progress: s.progress || { ch: 0, pct: 0, at: 0 },
  };
}
export function cloudCoverHtml(s, { pinned = false } = {}) {
  if (s.coverThumb) return `<img class="cl-img" src="${BLANK}" data-cl-src="${esc(s.coverThumb)}" data-cl-kind="thumb" data-cl-hash="${esc(s.coverThumbHash || "")}" data-cl-pinned="${pinned ? "1" : "0"}" alt="" loading="lazy" decoding="async">`;
  return netCover(s.seed, s.title, s.genre);
}
export function cloudAvatarHtml(av, name) {
  const ini = esc(String(name || "?").trim().slice(0, 1).toUpperCase());
  if (av && av.url64) return `<img class="cl-ava" src="${BLANK}" data-cl-src="${esc(av.url64)}" data-cl-kind="avatar" data-cl-hash="${esc(av.hash || "")}" alt="" loading="lazy" decoding="async">`;
  return `<span class="cl-ava ini">${ini}</span>`;
}
export function cloudActionsHtml(item, { expanded = false } = {}) {
  const saved = !!vaultItem(item.ref), down = isPinned(item.ref);
  return `<div class="cl-acts${expanded ? " open" : ""}" data-cl-ref="${esc(item.ref)}">
    <button type="button" class="cl-act${saved ? " on" : ""}" data-cl-save title="${saved ? "Saved in your library — click to remove" : "Save to Library"}" aria-label="${saved ? "Remove from Library" : "Save to Library"}" aria-pressed="${saved}">${ICON[saved ? "bookmarkFill" : "bookmark"]}</button>
    <button type="button" class="cl-act${down ? " on" : ""}" data-cl-dl title="${down ? "Downloaded — available offline" : "Download for offline reading"}" aria-label="${down ? "Remove offline download" : "Download for offline reading"}" aria-pressed="${down}">${ICON.download}</button>
    <button type="button" class="cl-act" data-cl-exp title="Export" aria-label="Export" aria-expanded="${expanded}">${ICON.exportOut}</button>
    <div class="cl-exp" hidden>
      <button type="button" class="cl-fmt" data-cl-fmt="pdf" title="Export PDF">PDF</button>
      <button type="button" class="cl-fmt" data-cl-fmt="epub" title="Export EPUB">EPUB</button>
      <button type="button" class="cl-fmt" data-cl-fmt="md" title="Export Markdown">MD</button>
    </div>
  </div>`;
}
export function refreshCloudActions(host, item) {
  const box = host.querySelector(".cl-acts");
  if (!box) return;
  const saved = !!vaultItem(item.ref), down = isPinned(item.ref);
  const sb = box.querySelector("[data-cl-save]"), db = box.querySelector("[data-cl-dl]");
  if (sb) { sb.classList.toggle("on", saved); sb.innerHTML = ICON[saved ? "bookmarkFill" : "bookmark"]; sb.title = saved ? "Saved in your library — click to remove" : "Save to Library"; sb.setAttribute("aria-label", saved ? "Remove from Library" : "Save to Library"); sb.setAttribute("aria-pressed", String(saved)); }
  if (db) { db.classList.toggle("on", down); db.title = down ? "Downloaded — available offline" : "Download for offline reading"; db.setAttribute("aria-label", down ? "Remove offline download" : "Download for offline reading"); db.setAttribute("aria-pressed", String(down)); }
}
async function bundleChapters(item) {
  const pin = await getPinnedBundle(item.ref);
  let meta = null;
  if (item.netId) { try { const j = await NET.bundle(item.netId); meta = j.bundle || null; } catch (e) { /* offline */ } }
  if (!meta) meta = { url: item.bundleUrl, hash: item.bundleHash, enc: "gzip" };
  const chapters = await netBundleChapters(meta, { pinnedBytes: pin });
  if (!chapters) throw new Error("This story has no cloud bundle yet.");
  return chapters;
}
export function mountCloudActions(host, item, { onChange } = {}) {
  const box = host.querySelector(".cl-acts");
  if (!box) return;
  const stop = e => { e.preventDefault(); e.stopPropagation(); };
  const sb = box.querySelector("[data-cl-save]"), db = box.querySelector("[data-cl-dl]"), eb = box.querySelector("[data-cl-exp]"), ex = box.querySelector(".cl-exp");
  if (sb) sb.onclick = async e => {
    stop(e);
    if (vaultItem(item.ref)) { await removeSaved(item.ref); toast("Removed from your library."); }
    else {
      if (!(await saveToLibrary(item))) { toast("Sign in to sync your library.", true); return; }
      toast("Saved to your library.");
    }
    refreshCloudActions(host, item);
    if (onChange) onChange();
  };
  if (db) db.onclick = async e => {
    stop(e);
    if (isPinned(item.ref)) {
      await unpin(item.ref); toast("Offline download removed.");
    } else {
      let meta = null;
      if (item.netId && !/^https:/.test(item.bundleUrl || "")) { try { const j = await NET.bundle(item.netId); meta = j.bundle; } catch (err) { /* offline */ } }
      const use = meta || { url: item.bundleUrl, hash: item.bundleHash, coverFull: item.coverFull, coverFullHash: item.coverFullHash };
      let full = null;
      if (use.coverFull) { try { full = await (await fetch(use.coverFull, { mode: "cors" })).blob(); } catch (err) { /* no cover */ } }
      try { await downloadForOffline({ ...item, ...use }, { fullBlob: full }); toast("Downloaded — ready offline."); }
      catch (err) { toast(String(err.message || err), true); return; }
    }
    refreshCloudActions(host, item);
    if (onChange) onChange();
  };
  if (eb) eb.onclick = e => {
    stop(e);
    const open = ex.hidden;
    ex.hidden = !open;
    box.classList.toggle("open", open);
    eb.setAttribute("aria-expanded", String(open));
  };
  if (ex) ex.onclick = async e => {
    const btn = e.target.closest("[data-cl-fmt]"); if (!btn) return;
    stop(e);
    const fmt = btn.dataset.clFmt;
    btn.disabled = true;
    try {
      const chapters = await bundleChapters(item);
      const name = downloadExport(fmt, chapters, { title: item.title, author: item.author, ref: item.ref });
      toast("Exported " + name);
    } catch (err) { toast(String(err.message || err), true); }
    finally { btn.disabled = false; }
  };
}
