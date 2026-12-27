/* views/cloud-library.js — personal library synced to username + vault (#/library).
   Offline: automatically only the vault library, with Downloaded / Saved only badges and a sync outbox. */
import { esc, href, $, $$, toast } from "../core.js";
import { ICON, emptyBox } from "../ui.js";
import { vaultInfo, vaultLibrary, flushOutbox, removeSaved, onVaultChange, isOffline } from "../cloud-vault.js";
import { viewportImages, pruneOrphanAvatars, schedulePrune, BLANK } from "../cloud.js";
import { cloudCoverHtml, cloudActionsHtml, mountCloudActions, refreshCloudActions, cloudItemFromStory } from "../cloud-actions.js";
import { netCover } from "../net.js";
import { account } from "../account.js";

export async function cloudLibraryView(root) {
  let stopImgs = null;
  const off = onVaultChange(() => paint());
  const tick = setInterval(() => { if (!root.isConnected) { clearInterval(tick); off(); if (stopImgs) stopImgs(); } }, 1500);

  function itemMeta(it) {
    // accept both cloud fanfic items (net.N) and local book/fanfic references
    const s = {
      id: Number(String(it.ref).replace(/^net\./, "")) || 0, seed: (Number(String(it.ref).replace(/\D/g, "")) || 7) * 97,
      title: it.title || "Untitled", author: it.author || "Anonymous", genre: it.genre || "Fantasy",
      coverThumb: it.coverThumb || "", coverThumbHash: it.coverThumbHash || "", coverFull: it.coverFull || "",
      coverFullHash: it.coverFullHash || "", bundleUrl: it.bundleUrl || "", bundleHash: it.bundleHash || "",
      chapters: it.chapters || 0, hasBundle: !!it.bundleUrl,
    };
    return { s, item: it.kind === "net" ? cloudItemFromStory({ ...s, id: s.id }) : { ...it } };
  }
  function cardHtml(it, pending) {
    const { s, item } = itemMeta(it);
    const readHref = it.kind === "net" ? href("read", "net." + s.id, it.progress && it.progress.ch || 0)
      : href("read", it.ref, (it.progress && it.progress.ch) || 0);
    const pct = Math.round((it.progress && it.progress.pct) || 0);
    return `<div class="cl-libcard cl-card" ${it.kind === "net" ? `data-ref="net.${s.id}" data-net-id="${s.id}" data-title="${esc(s.title)}" data-author="${esc(s.author)}" data-genre="${esc(s.genre)}" data-cover-thumb="${esc(s.coverThumb)}" data-cover-thumb-hash="${esc(s.coverThumbHash)}" data-cover-full="${esc(s.coverFull)}" data-cover-full-hash="${esc(s.coverFullHash)}" data-bundle-url="${esc(s.bundleUrl)}" data-bundle-hash="${esc(s.bundleHash)}" data-chapters="${s.chapters}"` : `data-ref="${esc(it.ref)}"`}>
      <a class="cl-libcover" href="${readHref}" aria-label="Read ${esc(s.title)}">${cloudCoverHtml(s, { pinned: !!it.downloaded })}</a>
      <div class="cl-libbody">
        <div class="cl-libbadges">
          <span class="cl-badge ${it.downloaded ? "dn" : "sv"}">${it.downloaded ? "Downloaded" : "Saved only"}</span>
          ${it.downloaded && !it.offlineReady ? `<span class="cl-badge sv">Cover only</span>` : ""}
          ${pending.has(it.ref) ? `<span class="cl-badge q">Queued for sync</span>` : ""}
        </div>
        <b class="cl-libt"><a href="${readHref}">${esc(s.title)}</a></b>
        <span class="cl-liba">${esc(s.author || "Anonymous")}</span>
        ${pct ? `<span class="cl-libp"><span style="width:${pct}%"></span></span><small class="small">${pct}% read</small>` : ""}
        <div class="cl-libacts">
          <a class="btn sm ghost" href="${readHref}">${it.downloaded && it.kind === "net" ? ICON.book : ICON.book} Read</a>
          ${it.kind === "net" ? cloudActionsHtml(item, { expanded: true }) : `<button type="button" class="cl-act" data-cl-remove="${esc(it.ref)}" title="Remove" aria-label="Remove">${ICON.trash}</button>`}
        </div>
      </div>
    </div>`;
  }

  function paint() {
    const info = vaultInfo(), off = isOffline(), items = vaultLibrary();
    const pending = new Set(info.pendingRefs);
    const a = account();
    root.innerHTML = `<div class="ntpage cl-libpage">
      <div class="nt-head">
        <div class="nt-head-t"><h1>My library</h1><p class="nt-tag">${a ? "@" + esc(a.username) : "Sign in to sync your library"}</p></div>
        <span class="grow"></span>
        <a class="btn sm ghost" href="${href("network")}">${ICON.globe} Browse</a>
        ${info.outbox ? `<button class="btn sm gold" type="button" id="clSync">${ICON.refresh} Sync ${info.outbox}</button>` : ""}
      </div>
      <p class="nt-note small" id="clLibNote">${off && info.signedIn ? "Offline — showing your vault library. Edits are queued for sync." : info.signedIn ? "Saved books and fanfics synced to your username and vault." : "Sign in to sync your saved books and reading progress."}</p>
      ${!info.signedIn ? `<div class="nt-emptybig">${netCover(7, "Vault", "Fantasy")}<div><h2>No synced library yet.</h2><button class="btn sm gold" type="button" id="clSignIn">${ICON.user} Sign in</button></div></div>` : ""}
      <div class="cl-libgrid">${items.map(it => cardHtml(it, pending)).join("")}</div>
      ${info.signedIn && !items.length ? `<p class="nt-none">${off ? "No downloaded stories in your vault yet." : "Nothing saved yet — save a story from Browse."}</p>` : ""}
    </div>`;
    const sync = $("#clSync", root);
    if (sync) sync.onclick = async () => { const ok = await flushOutbox(); toast(ok ? "Library synced." : "Still offline — edits stay in the sync outbox.", !ok); };
    const si = $("#clSignIn", root);
    if (si) si.onclick = () => { location.hash = "#settings"; import("../settings.js").then(m => m.openSettings("settings")); };
    for (const card of $$(".cl-card", root)) {
      const ref = card.dataset.ref;
      const it = items.find(x => x.ref === ref);
      if (!it) continue;
      if (card.dataset.netId) mountCloudActions(card, itemMeta(it).item, { onChange: paint });
      const rm = card.querySelector("[data-cl-remove]");
      if (rm) rm.onclick = async () => { await removeSaved(ref); toast("Removed from your library."); paint(); };
    }
    if (stopImgs) stopImgs();
    stopImgs = viewportImages(root);
    pruneOrphanAvatars([...new Set($$("img[data-cl-kind='avatar']", root).map(i => i.dataset.clHash).filter(Boolean))]);
    schedulePrune();
  }
  paint();
}
