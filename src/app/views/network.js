/* views/network.js — the Library Network: a shared serial-fiction platform (publish, read, stone, review,
   comment). Everything here talks to the server script in index.html through net.js.
   Routes: #/network (front page: trending, top rated, new & hot, fresh ink, genre + search) and
   #/network/<id> (story page: chapters, power stones, reviews). Reading opens the immersive reader at
   #/read/net.<id>/<chapter>. The story workspace publishes through openPublishSheet(). */
import { esc, href, $, $$, cfg, toast, num, debounce, route } from "../core.js";
import { ICON, openLayer, emptyBox, confirmDialog } from "../ui.js";
import { NET, netCover, netState, netName, setNetName, netProve, netToken } from "../net.js";
import { account } from "../account.js";
import { tagFieldHtml } from "../tags.js";
import { fandomFieldHtml, attachFandomField, attachFreeTags, fandomsToNames, ratingSegHtml, mountRatingSeg } from "../fanfic-ui.js";
import { RATINGS, fanficMeta, fandomList, fandomName, fandomLine } from "../fanfic-tags.js";
import { renderMarkdownMedia, attachPublicMedia, PUBLIC_MEDIA_NOTE } from "../media.js";
import { viewportImages, pruneOrphanAvatars, schedulePrune, BLANK, packBundle, resizeImage, uploadAsset } from "../cloud.js";
import { cloudItemFromStory, cloudCoverHtml, cloudAvatarHtml, cloudActionsHtml, mountCloudActions, refreshCloudActions } from "../cloud-actions.js";
import { vaultItem, onVaultChange, isPinned } from "../cloud-vault.js";

/* Genres = a universal core (any story fits: Fantasy … Short stories) + the ASOIAF / Game of Thrones shelves this
   library is actually about. Keep in sync with G in index.html and GENRE_HUE in net.js. */
export const GENRES = ["Fantasy", "Romance", "Adventure", "Mystery", "Horror", "Historical", "Action", "Drama", "Comedy", "Sci-Fi", "Poetry", "Short stories",
  "Westerosi politics", "Night's Watch", "Beyond the Wall", "Targaryen & dragons", "Dance of the Dragons", "Essos & the Free Cities", "AU & crossover"];
const STATUS = ["Ongoing", "Completed", "Hiatus"];
const stLabel = s => STATUS[Number(s) || 0] || "Ongoing";
const stClass = s => ["ongoing", "completed", "hiatus"][Number(s) || 0] || "ongoing";
const errMsg = e => String((e && e.message) || e || "Something went wrong.");

function ago(sec) {
  const t = Number(sec) || 0;
  if (!t) return "just now";
  const d = Math.max(0, Math.floor(Date.now() / 1000) - t);
  if (d < 60) return "just now";
  if (d < 3600) return Math.floor(d / 60) + " min ago";
  if (d < 86400) return Math.floor(d / 3600) + " h ago";
  if (d < 86400 * 30) return Math.floor(d / 86400) + " d ago";
  return new Date(t * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
const kfmt = n => { n = Number(n) || 0; return n >= 10000 ? (Math.round(n / 100) / 10) + "k" : num(n); };
function stars(n) { return [1, 2, 3, 4, 5].map(i => `<span class="${i <= Math.round(Number(n) || 0) ? "on" : ""}">${ICON.star}</span>`).join(""); }

/* ---------- shared bits ---------- */
function netNote() {
  const st = netState();
  if (st.status === "open") return "Stories, reviews and comments are stored on the shared Library Network server and visible to everyone.";
  if (st.status === "blocked" || st.status === "error") return st.error;
  return st.error || "Connecting to the Network…";
}
function failHtml(e) {
  return `<div class="errorbox" role="alert"><p><b>Couldn't reach the Network.</b><br>${esc(errMsg(e))}</p><button class="btn sm ghost" type="button" data-retry>Try again</button></div>`;
}
function cardHtml(s, opts = {}) {
  const item = cloudItemFromStory(s);
  const saved = !!vaultItem(item.ref), down = isPinned(item.ref);
  return `<div class="ntcard cl-card" ${dataAttrs(s)}>
    <a class="ntc-link" href="${href("network", s.id)}">
      <span class="ntc-c">${cloudCoverHtml(s)}</span>
      <span class="ntc-b">
        ${s.nsfw || s.crossover || s.hasBundle || saved ? `<span class="ntc-flags">${s.nsfw ? `<span class="ntflag nsfw" title="Adult — ${esc(s.ratingLabel)}">18+</span>` : ""}${s.crossover ? `<span class="ntflag xo" title="Crossover — ${esc((s.fandoms || []).join(" + "))}">Crossover</span>` : ""}${s.hasBundle ? `<span class="ntflag clflag" title="Compressed cloud bundle">Cloud</span>` : ""}${saved ? `<span class="cl-vbadge cl-badge ${down ? "dn" : "sv"}">${down ? "Downloaded" : "Saved only"}</span>` : ""}</span>` : ""}
        <b class="ntc-t">${esc(s.title)}</b>
        <span class="ntc-a">${cloudAvatarHtml(s.avatar, s.author)}<span>${esc(s.author)}</span></span>
        <span class="ntc-m"><span>${ICON.spark2}${kfmt(s.stones)}</span><span>${ICON.eye}${kfmt(s.reads)}</span><span>${s.chapters} ch</span></span>
      </span>
    </a>
    ${cloudActionsHtml(item)}
  </div>`;
}
function rankHtml(s, i) {
  return `<a class="ntrank" href="${href("network", s.id)}">
    <span class="ntrank-n${i < 3 ? " top" : ""}">${i + 1}</span>
    <span class="ntc-c">${cloudCoverHtml(s)}</span>
    <span class="ntrank-b"><b>${esc(s.title)}</b><span class="small">${esc(s.author)} · ${esc(s.genre)} · ${esc(stLabel(s.status))}${s.crossover ? " · Crossover" : ""}${s.nsfw ? " · 18+" : ""}</span><span class="small ntr-meta">${ICON.spark2}${kfmt(s.stones)} · ${ICON.eye}${kfmt(s.reads)} · ${s.chapters} ch</span></span>
  </a>`;
}
function bindCards(host) {
  let stopView = null;
  const paint = () => {
    if (stopView) stopView();
    for (const card of $$(".cl-card", host)) {
      const s = card.dataset;
      mountCloudActions(card, {
        ref: s.ref, netId: Number(s.netId), title: s.title, author: s.author, genre: s.genre,
        coverThumb: s.coverThumb, coverThumbHash: s.coverThumbHash,
        coverFull: s.coverFull, coverFullHash: s.coverFullHash,
        bundleUrl: s.bundleUrl, bundleHash: s.bundleHash, chapters: Number(s.chapters) || 0,
      });
    }
    stopView = viewportImages(host);
    const hashes = [...new Set($$("img[data-cl-kind='avatar']", host).map(i => i.dataset.clHash).filter(Boolean))];
    pruneOrphanAvatars(hashes);
    schedulePrune();
  };
  paint();
  return () => { if (stopView) stopView(); };
}
function dataAttrs(s) {
  return `data-ref="net.${s.id}" data-net-id="${s.id}" data-title="${esc(s.title)}" data-author="${esc(s.author)}" data-genre="${esc(s.genre)}" data-cover-thumb="${esc(s.coverThumb || "")}" data-cover-thumb-hash="${esc(s.coverThumbHash || "")}" data-cover-full="${esc(s.coverFull || "")}" data-cover-full-hash="${esc(s.coverFullHash || "")}" data-bundle-url="${esc(s.bundleUrl || "")}" data-bundle-hash="${esc(s.bundleHash || "")}" data-chapters="${s.chapters || 0}"`;
}

/* =====================================================================
   FRONT PAGE + STORY PAGE
   ===================================================================== */
export async function networkView(root, segs) {
  if (segs[1] !== undefined) return netStoryView(root, segs[1]);
  // adult stories are hidden by default (AO3-style rating filter); the choice is remembered on this device
  const st = { genre: "", q: "", safe: cfg.get("net.safe", true) !== false, xo: cfg.get("net.xo", false) === true,
    sort: "hot", window: "all", tags: [], cursor: "", items: [], total: 0, facets: [], loading: false, rev: 0, shelvesLoaded: false };
  const SORTS = [["hot", "Trending"], ["power", "Power"], ["popular", "Most read"], ["top", "Top rated"], ["collection", "Most saved"], ["fresh", "Fresh ink"]];
  root.innerHTML = `<div class="ntpage">
    <div class="nt-head">
      <div class="nt-head-t"><h1>Network</h1><p class="nt-tag">Serials from everyone reading this library.</p></div>
      <span class="grow"></span>
      <a class="btn sm gold" href="${href("fanfics")}">${ICON.quill} Write</a>
    </div>
    <div class="nt-bar">
      <div class="tfield ntf"><span class="tfi">${ICON.search}</span><input class="tinput" id="ntQ" type="search" placeholder="Search stories, authors, tags…" aria-label="Search the Network" autocomplete="off"></div>
      <div class="nt-tgls" id="ntTgls" role="group" aria-label="Story filters">
        <button type="button" class="ntg nt-tgl" data-tgl="safe" aria-pressed="${st.safe}" title="Hide Mature and Explicit stories">${ICON.shieldCheck} Hide adult</button>
        <button type="button" class="ntg nt-tgl" data-tgl="xo" aria-pressed="${st.xo}" title="Only crossovers (two or more fandoms)">Crossover only</button>
      </div>
      <div class="nt-chips" id="ntGenres" role="group" aria-label="Genres"></div>
    </div>
    <p class="nt-note small" id="ntNote">${esc(netNote())}</p>
    <div id="ntBody"><p class="loading"><span class="spinner"></span>Connecting to the Network…</p></div>
  </div>`;
  const body = $("#ntBody", root);
  const note = $("#ntNote", root);
  let live = true, stopCards = null, stopSentinel = null, loadGen = 0;
  const onNet = () => { if (live) note.textContent = netNote(); };
  addEventListener("netchange", onNet);
  const tick = setInterval(() => { if (!root.isConnected) { live = false; clearInterval(tick); } }, 1500);

  const qp = () => ({ nsfw: st.safe ? "hide" : "all", crossover: st.xo ? 1 : 0, window: st.window,
    genre: st.genre, q: st.q, tag: st.tags.join(",") });
  const filtering = () => !!(st.genre || st.q || st.tags.length);
  const shelvesKey = () => [st.window, st.safe ? "hide" : "all", st.xo ? 1 : 0].join("|");

  function paintChips() {
    $("#ntGenres", root).innerHTML = [["", "All"], ...GENRES.map(g => [g, g])].map(([g, l]) => `<button type="button" class="ntg${st.genre === g ? " on" : ""}" data-g="${esc(g)}" aria-pressed="${st.genre === g}">${esc(l)}</button>`).join("");
    $$("[data-g]", $("#ntGenres", root)).forEach(b => b.onclick = () => { st.genre = b.dataset.g; load(true); });
    $$("[data-tgl]", $("#ntTgls", root)).forEach(b => {
      const on = b.dataset.tgl === "safe" ? st.safe : st.xo;
      b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on));
      b.onclick = () => { if (b.dataset.tgl === "safe") { st.safe = !st.safe; cfg.set("net.safe", st.safe); } else { st.xo = !st.xo; cfg.set("net.xo", st.xo); } load(true); };
    });
  }
  $("#ntQ", root).addEventListener("input", debounce(() => { st.q = $("#ntQ", root).value.trim(); load(true); }, 320));

  function paintScaffold() {
    body.innerHTML = `<div id="ntShelves"></div>
      <section class="nt-browse">
        <div class="nt-browse-head"><h2>Browse</h2><span class="grow"></span>
          <div class="nt-sorts" id="ntSorts" role="group" aria-label="Rankings">${SORTS.map(([k, l]) => `<button type="button" class="ntg cl-sort${st.sort === k ? " on" : ""}" data-sort="${k}" aria-pressed="${st.sort === k}">${l}</button>`).join("")}</div>
          <div class="nt-wins" id="ntWins" role="group" aria-label="Time window">${[["all", "All time"], ["week", "Week"], ["month", "Month"]].map(([k, l]) => `<button type="button" class="ntg cl-win${st.window === k ? " on" : ""}" data-win="${k}" aria-pressed="${st.window === k}">${l}</button>`).join("")}</div>
        </div>
        <div class="nt-tags" id="ntTags" role="group" aria-label="Popular tags"></div>
        <div id="ntBrowseWrap"></div>
      </section>
      <p class="small nt-total" id="ntTotal"></p>`;
    $$("[data-sort]", body).forEach(b => b.onclick = () => { st.sort = b.dataset.sort; paintScaffold(); load(true); });
    $$("[data-win]", body).forEach(b => b.onclick = () => { st.window = b.dataset.win; st.shelvesLoaded = false; paintScaffold(); load(true); });
  }
  function paintTags() {
    const el = $("#ntTags", body); if (!el) return;
    const active = st.tags.map(t => `<button type="button" class="ntg on" data-tag="${esc(t)}" aria-pressed="true">#${esc(t)} ×</button>`).join("");
    const facet = st.facets.slice(0, 18).filter(f => !st.tags.includes(f.tag)).map(f => `<button type="button" class="ntg" data-tag="${esc(f.tag)}" aria-pressed="false">#${esc(f.tag)} <span class="count">${f.count}</span></button>`).join("");
    el.innerHTML = active + facet;
    $$("[data-tag]", el).forEach(b => b.onclick = () => {
      const t = b.dataset.tag;
      st.tags = st.tags.includes(t) ? st.tags.filter(x => x !== t) : [...st.tags, t].slice(0, 6);
      load(true);
    });
  }
  function mountBrowse() {
    if (stopCards) stopCards();
    const wrap = $("#ntBrowseWrap", body); if (!wrap) return;
    stopCards = bindCards(wrap);
    const more = $("#ntMore", wrap);
    if (more) more.onclick = () => load(false);
    if (stopSentinel) stopSentinel();
    const sentinel = $("#ntSentinel", wrap);
    if (sentinel && typeof IntersectionObserver === "function") {
      const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting) && !st.loading && st.cursor) load(false); }, { rootMargin: "500px" });
      io.observe(sentinel); stopSentinel = () => io.disconnect();
    }
  }
  function paintBrowse() {
    const wrap = $("#ntBrowseWrap", body); if (!wrap) return;
    const list = st.items;
    if (!list.length) {
      wrap.innerHTML = `<p class="nt-none">No stories match${st.q ? ` “${esc(st.q)}”` : ""}${st.genre ? ` in ${esc(st.genre)}` : ""}${st.tags.length ? ` with ${st.tags.map(t => "#" + esc(t)).join(" ")}` : ""}${st.safe ? " while adult stories are hidden" : ""}${st.xo ? " (crossovers only)" : ""}. <button class="btn sm ghost" type="button" data-clear>Clear filters</button>${st.safe ? ` <button class="btn sm ghost" type="button" data-showadult>Show adult stories</button>` : ""}</p>`;
      setupEmpty(); mountBrowse(); return;
    }
    wrap.innerHTML = `<p class="small nt-count">${st.total} stor${st.total === 1 ? "y" : "ies"}${filtering() ? " found" : ""}</p>
      <div class="nt-grid" id="ntBrowseGrid">${list.map(s => cardHtml(s)).join("")}</div>
      ${st.cursor ? `<button class="btn sm ghost nt-load" type="button" id="ntMore">${st.loading ? "Loading…" : "Load more"}</button><div id="ntSentinel" class="nt-sentinel" aria-hidden="true"></div>` : ""}`;
    mountBrowse();
  }
  function paintShelves(rk, hero) {
    const el = $("#ntShelves", body); if (!el) return;
    if (!hero) { el.innerHTML = ""; return; }
    const boards = (rk && rk.boards) || [];
    const byKey = k => (boards.find(b => b.key === k) || {}).items || [];
    const heroCover = cloudCoverHtml(hero, { pinned: isPinned("net." + hero.id) });
    el.innerHTML = `
      <section class="nt-hero">
        <a class="nt-hero-c" href="${href("network", hero.id)}" aria-hidden="true" tabindex="-1">${heroCover}</a>
        <div class="nt-hero-b">
          <span class="nt-kicker">${ICON.flame} #1 trending now</span>
          <h2><a href="${href("network", hero.id)}">${esc(hero.title)}</a></h2>
          <p class="nt-by">by <b>${esc(hero.author)}</b> · ${esc(hero.genre)} · ${esc(stLabel(hero.status))}</p>
          <div class="nt-hero-stats"><span><b>${kfmt(hero.reads)}</b> reads</span><span><b>${kfmt(hero.stones)}</b> stones</span><span><b>${hero.reviews}</b> reviews</span><span><b>${hero.chapters}</b> chapters</span></div>
          <div class="nt-hero-acts"><a class="btn sm gold" href="${href("read", "net." + hero.id, 0)}">${ICON.book} Read now</a><a class="btn sm ghost" href="${href("network", hero.id)}">Story page</a></div>
          ${cloudActionsHtml(cloudItemFromStory(hero))}
        </div>
      </section>
      ${byKey("power").length ? `<section class="nt-shelf"><h3>Power ranking</h3><div class="nt-ranks">${byKey("power").slice(0, 6).map((s, i) => rankHtml(s, i)).join("")}</div></section>` : ""}
      ${byKey("popular").length ? `<section class="nt-shelf"><h3>New &amp; hot</h3><div class="nt-row">${byKey("popular").slice(0, 8).map(s => cardHtml(s)).join("")}</div></section>` : ""}
      ${byKey("top").length ? `<section class="nt-shelf"><h3>Top rated</h3><div class="nt-ranks">${byKey("top").slice(0, 6).map((s, i) => rankHtml(s, i)).join("")}</div></section>` : ""}
      ${byKey("fresh").length ? `<section class="nt-shelf"><h3>Fresh ink</h3><div class="nt-row">${byKey("fresh").slice(0, 8).map(s => cardHtml(s)).join("")}</div></section>` : ""}`;
    const heroActs = el.querySelector(".nt-hero-b .cl-acts");
    if (heroActs) mountCloudActions(heroActs, cloudItemFromStory(hero));
    if (stopCards) stopCards();
    stopCards = bindCards(el);
  }

  async function load(reset = true) {
    if (st.loading && !reset) return;
    const g = ++loadGen;
    st.loading = true;
    if (reset) {
      st.cursor = ""; st.items = [];
      const wrap = $("#ntBrowseWrap", body); if (wrap) wrap.innerHTML = "";
      if (filtering()) { const sh = $("#ntShelves", body); if (sh) sh.innerHTML = ""; }
    }
    if (!body.querySelector(".nt-browse")) paintScaffold();
    if (filtering()) st.shelvesLoaded = false;
    try {
      const sk = shelvesKey();
      if (st.shelvesLoaded !== sk && !filtering()) {
        const [rk, first] = await Promise.all([
          NET.rankings({ nsfw: st.safe ? "hide" : "all", crossover: st.xo ? 1 : 0, window: st.window }),
          NET.browse({ ...qp(), sort: "hot", limit: 6 }),
        ]);
        if (g !== loadGen || !live) return;
        st.facets = rk.tags || first.tags || [];
        st.shelvesLoaded = sk;
        paintShelves(rk, first.items[0]);
        const total = $("#ntTotal", body);
        if (total) total.innerHTML = `${first.total} stor${first.total === 1 ? "y" : "ies"} on the Network · <button class="linkbtn" type="button" id="ntModBtn">Moderate</button>`;
        const mb = $("#ntModBtn", body);
        if (mb) mb.onclick = openMod;
        if (!first.total) {
          const hiddenAdult = st.safe ? (await NET.catalog({ nsfw: "only", limit: 1 }).catch(() => ({ total: 0 }))).total : 0;
          if (g !== loadGen || !live) return;
          $("#ntShelves", body).innerHTML = hiddenAdult
            ? `<div class="nt-emptybig">${netCover(7, "Adult", "Fantasy")}<div><h2>${hiddenAdult} adult stor${hiddenAdult === 1 ? "y is" : "ies are"} hidden.</h2><button class="btn sm gold" type="button" data-showadult>${ICON.eye} Show adult stories</button></div></div>`
            : `<div class="nt-emptybig">${netCover(7, "Write", "Fantasy")}<div><h2>No stories yet.</h2><a class="btn sm gold" href="${href("fanfics")}">${ICON.quill} Open Fanfictions</a></div></div>`;
          setupEmpty();
        }
      }
      const j = await NET.browse({ ...qp(), sort: st.sort, cursor: st.cursor, limit: 12 });
      if (g !== loadGen || !live) return;
      st.items = reset ? j.items : st.items.concat(j.items);
      st.total = j.total; st.cursor = j.nextCursor || ""; st.rev = j.rev;
      if (j.tags && j.tags.length) st.facets = j.tags;
      paintTags();
      paintBrowse();
    } catch (e) {
      if (g === loadGen && live) {
        body.innerHTML = failHtml(e);
        const r = $("[data-retry]", body); if (r) r.onclick = () => load(true);
      }
    } finally { if (g === loadGen) st.loading = false; }
  }
  function setupEmpty() {
    const c = $("[data-clear]", body);
    if (c) c.onclick = () => { st.genre = ""; st.q = ""; st.tags = []; st.xo = false; cfg.set("net.xo", false); $("#ntQ", root).value = ""; paintChips(); load(true); };
    const a = $("[data-showadult]", body);
    if (a) a.onclick = () => { st.safe = false; cfg.set("net.safe", false); st.xo = false; st.genre = ""; st.q = ""; st.tags = []; $("#ntQ", root).value = ""; paintChips(); load(true); };
  }
  onVaultChange(() => {
    if (!live) return;
    for (const card of $$(".cl-card", body)) {
      const ref = card.dataset.ref, down = isPinned(ref), saved = !!vaultItem(ref);
      refreshCloudActions(card, { ref });
      const b = card.querySelector(".cl-vbadge");
      if (b) { b.className = "cl-vbadge cl-badge " + (down ? "dn" : "sv"); b.textContent = down ? "Downloaded" : "Saved only"; }
      else if (saved && !b) {
        const flags = card.querySelector(".ntc-flags");
        if (flags) flags.insertAdjacentHTML("beforeend", `<span class="cl-vbadge cl-badge ${down ? "dn" : "sv"}">${down ? "Downloaded" : "Saved only"}</span>`);
      } else if (!saved && b) b.remove();
    }
  });
  paintChips();
  load(true);
}

/* ---------- dev moderation (only works for someone who can edit this generator) ---------- */
async function openMod() {
  const ok = await netProve();
  if (!ok) { toast("Only the generator's owner can moderate the Network.", true); return; }
  let j;
  try { j = await NET.mod(); } catch (e) { toast(errMsg(e), true); return; }
  const html = `<div class="sheet netsheet" role="dialog" aria-modal="true" aria-label="Moderate the Network">
    <header class="sheethead"><h2>Moderate the Network</h2><span class="grow"></span><button class="iconbtn sheetclose" type="button" data-close aria-label="Close" title="Close">${ICON.close}</button></header>
    <div class="sheetbody" id="modBody"></div></div>`;
  openLayer(html, { className: "layer sheetlayer", onMount(layer, close) {
    layer.querySelector("[data-close]").onclick = close;
    const el = $("#modBody", layer);
    function paint() {
      const rep = j.reported || [], sto = j.stories || [];
      el.innerHTML = `<h3>Reported comments <span class="count">${rep.length}</span></h3>
        ${rep.length ? rep.map(c => `<div class="modrow"><p class="rev-body">${renderMarkdownMedia(c.body)}</p><p class="small">${esc(c.author)} · ${c.reports} report${c.reports === 1 ? "" : "s"} · ${esc(ago(c.created))}${c.hidden ? " · hidden" : ""}</p><div class="row tight"><button class="btn sm ghost" type="button" data-hidec="${c.id}" data-on="${c.hidden ? "0" : "1"}">${c.hidden ? "Unhide" : "Hide"}</button></div></div>`).join("") : `<p class="small">Nothing reported.</p>`}
        <h3>Reported or hidden stories <span class="count">${sto.length}</span></h3>
        ${sto.length ? sto.map(s => `<div class="modrow"><p><b>${esc(s.title)}</b> <span class="small">${esc(s.author)} · ${s.reads} reads${s.hidden ? " · hidden" : ""}</span></p><div class="row tight"><button class="btn sm ghost" type="button" data-hides="${s.id}" data-on="${s.hidden ? "0" : "1"}">${s.hidden ? "Unhide" : "Hide"}</button></div></div>`).join("") : `<p class="small">Nothing reported.</p>`}`;
      $$("[data-hidec]", el).forEach(b => b.onclick = async () => { try { await NET.hide("comment", Number(b.dataset.hidec), b.dataset.on === "1"); j = await NET.mod(); paint(); } catch (e) { toast(errMsg(e), true); } });
      $$("[data-hides]", el).forEach(b => b.onclick = async () => { try { await NET.hide("story", Number(b.dataset.hides), b.dataset.on === "1"); j = await NET.mod(); paint(); } catch (e) { toast(errMsg(e), true); } });
    }
    paint();
  } });
}

/* =====================================================================
   STORY PAGE (#/network/<id>)
   ===================================================================== */
async function netStoryView(root, sid) {
  root.innerHTML = `<p class="loading"><span class="spinner"></span>Opening the story…</p>`;
  let s, chs;
  try {
    const j = await NET.story(sid);
    s = j.story; chs = s.chapterList || [];
  } catch (e) {
    root.innerHTML = `<div class="ntpage">${failHtml(e)}<p style="margin-top:14px"><a class="btn sm ghost" href="${href("network")}">${ICON.back} Back to the Network</a></p></div>`;
    const r = $("[data-retry]", root); if (r) r.onclick = () => netStoryView(root, sid);
    return;
  }
  const pos = cfg.get("reader.pos.net." + s.id, null);
  const contCh = pos && pos.ch ? Math.min(chs.length - 1, Number(pos.ch) || 0) : 0;
  let showAll = chs.length <= 15;
  const storyItem = cloudItemFromStory(s);
  root.innerHTML = `<article class="nts nts-page">
    <a class="nts-back" href="${href("network")}">${ICON.back} Network</a>
    <div class="nts-hero">
      <div class="nts-cover">${cloudCoverHtml(s, { pinned: isPinned(storyItem.ref) })}</div>
      <div class="nts-info">
        <h1>${esc(s.title)}</h1>
        <p class="nts-by">${cloudAvatarHtml(s.avatar, s.author)} by <b>${esc(s.author)}</b></p>
        <div class="nts-badges">
          ${s.rating ? `<span class="pill rate rate-${esc(String(s.ratingLabel || "").toLowerCase().split(" ")[0])}${s.nsfw ? " nsfw" : ""}" title="Rating">${s.nsfw ? ICON.flame : ""}${esc(s.ratingLabel)}</span>` : ""}
          ${s.crossover ? `<span class="pill xo" title="Two or more fandoms">Crossover</span>` : ""}
          ${(s.fandoms || []).map(f => `<span class="pill fandom">${esc(f)}</span>`).join("")}
          <span class="pill">${esc(s.genre)}</span><span class="pill st-${stClass(s.status)}">${esc(stLabel(s.status))}</span>${(s.tags || []).map(t => `<span class="pill tag">#${esc(t)}</span>`).join("")}</div>
        ${s.nsfw ? `<p class="small nts-adult">${ICON.flame} Adult story — ${esc(s.ratingLabel)}.</p>` : ""}
        <p class="nts-sum">${esc(s.summary || "No summary yet.")}</p>
        <div class="nts-stats">
          <span><b id="ntReads">${num(s.reads)}</b> reads</span>
          <span><b id="ntStones">${num(s.stones)}</b> power stones</span>
          <span><b>${s.reviews}</b> reviews</span>
          <span><b>${chs.length}</b> chapters</span>
          <span><b>${num(s.words)}</b> words</span>
        </div>
        <div class="nts-acts">
          <a class="btn sm gold" id="ntReadBtn" href="${href("read", "net." + s.id, contCh)}">${ICON.book} ${contCh ? "Continue — chapter " + (contCh + 1) : "Start reading"}</a>
          <button class="btn sm ghost" id="ntStone" type="button">${ICON.spark2} Power stone</button>
          ${cloudActionsHtml(storyItem, { expanded: true })}
        </div>
        <p class="small nts-upd">${s.lastch ? "Last chapter " + ago(s.lastch) : "Created " + ago(s.created)} · ${num(s.words)} words</p>
      </div>
    </div>
    <section class="nts-chaps" id="ntChaps">
      <h2>Chapters <span class="count">${chs.length}</span></h2>
      ${chs.length ? `<ol class="ntchap" id="ntChapList"></ol>${chs.length > 15 ? `<button class="btn sm ghost nts-more" type="button" id="ntMore">Show all ${chs.length} chapters</button>` : ""}` : `<p class="small">No chapters published yet.</p>`}
    </section>
    <section class="nts-reviews">
      <h2>Reviews <span class="count" id="ntRevCount"></span></h2>
      <div id="ntRevHost"></div>
    </section>
    <p class="small nts-foot">${s.hidden ? "Hidden by the moderator. " : ""}<button class="linkbtn" type="button" id="ntReport">Report story</button></p>
  </article>`;

  function paintChaps() {
    const el = $("#ntChapList", root); if (!el) return;
    const list = showAll ? chs : chs.slice(0, 15);
    el.innerHTML = list.map((c, i) => `<li><a class="ntchap-a" href="${href("read", "net." + s.id, chs.indexOf(c))}"><span class="ntchap-no">${c.no}</span><span class="ntchap-t">${esc(c.title)}</span><span class="ntchap-w">${num(c.words)} words</span><span class="ntchap-c">${ICON.message}${c.comments || 0}</span></a></li>`).join("");
  }
  paintChaps();
  mountCloudActions(root, storyItem);
  let stopStoryImgs = viewportImages(root);
  const offVault = onVaultChange(() => refreshCloudActions(root, storyItem));
  setTimeout(() => { if (!root.isConnected) { offVault(); stopStoryImgs(); } }, 30000);
  const more = $("#ntMore", root);
  if (more) more.onclick = () => { showAll = true; paintChaps(); more.remove(); };

  $("#ntStone", root).onclick = async e => {
    const b = e.currentTarget; b.disabled = true;
    try {
      const r = await NET.stone(s.id);
      $("#ntStones", root).textContent = num(r.stones);
      toast(r.counted ? "Power stone given — thank you." : "You already gave this story a stone today. Come back tomorrow.");
    } catch (e) { toast(errMsg(e), true); } finally { b.disabled = false; }
  };
  $("#ntReport", root).onclick = async e => {
    e.currentTarget.disabled = true;
    try { await NET.report("story", s.id); toast("Reported — the moderator will look at it."); }
    catch (err) { e.currentTarget.disabled = false; toast(errMsg(err), true); }
  };
  mountNetReviews($("#ntRevHost", root), s, $("#ntRevCount", root));
}

/* ---------- reviews on a network story (same look as the local reviews panel) ---------- */
async function mountNetReviews(host, s, countEl) {
  let items = [], rating = 5, spoiler = false, draft = "", name = netName(), open = false;
  const revealed = new Set(), reported = new Set();
  host.innerHTML = `<p class="small rev-loading"><span class="spinner"></span>Opening reviews…</p>`;
  try { items = (await NET.reviews(s.id)).items.filter(r => r.parent < 0); }
  catch (e) { host.innerHTML = `<p class="small">Couldn't load reviews: ${esc(errMsg(e))}</p>`; return; }

  function revHtml(r) {
    const gated = r.spoiler && !revealed.has(r.id);
    return `<article class="rev-item${gated ? " hidden-sp" : ""}" data-rev="${r.id}">
      <div class="rev-meta"><span class="rev-stars" title="${r.stars} of 5">${stars(r.stars)}</span><b>${esc(r.author || "reader")}</b><span class="small">${esc(ago(r.created))}</span></div>
      ${gated ? `<p class="rev-hint">${ICON.eye} Spoiler review <button class="btn sm ghost" type="button" data-rev-reveal="${r.id}">Show spoiler</button></p>` : `<p class="rev-body">${renderMarkdownMedia(r.body)}</p>`}
      <div class="row tight rev-acts"><button class="btn sm ghost" type="button" data-rev-report="${r.id}"${reported.has(r.id) ? " disabled" : ""}>${reported.has(r.id) ? "Reported" : "Report"}</button></div>
    </article>`;
  }
  function grab() {
    const b = $("#ntRevBody", host); if (b) draft = b.value;
    const n = $("#ntRevName", host); if (n) name = n.value;
  }
  function paint() {
    const rated = items.filter(r => r.stars > 0);
    const avg = rated.length ? Math.round(rated.reduce((a, r) => a + r.stars, 0) / rated.length * 10) / 10 : 0;
    if (countEl) countEl.textContent = items.length ? String(items.length) : "";
    host.innerHTML = `<div class="rev-top">
        <div class="rev-sum">${rated.length ? `<b>${avg}</b><span class="rev-stars">${stars(avg)}</span><span class="small">${rated.length} rating${rated.length === 1 ? "" : "s"}</span>` : `<span class="small">No reviews yet — be the first.</span>`}</div>
        <button class="btn sm ghost" type="button" id="ntRevOpen">${ICON.pencil} Write a review</button>
      </div>
      ${open ? `<div class="rev-form" id="ntRevForm">
        <div class="rev-rate" role="group" aria-label="Your rating">${[1, 2, 3, 4, 5].map(n => `<button type="button" class="rev-star${n <= rating ? " on" : ""}" data-rev-star="${n}" aria-label="${n} star${n === 1 ? "" : "s"}">${ICON.star}</button>`).join("")}<b id="ntRevVal">${rating} of 5</b></div>
        <div class="rev-formrow">
          <input class="rev-inp" id="ntRevName" type="text" maxlength="32" placeholder="Your name" aria-label="Your name" value="${esc(name)}" autocomplete="nickname">
          <label class="checkline rev-sp"><input type="checkbox" id="ntRevSp"${spoiler ? " checked" : ""}><span>Spoiler</span></label>
        </div>
        <textarea class="rev-inp" id="ntRevBody" rows="4" maxlength="400" placeholder="What did you think?" aria-label="Your review">${esc(draft)}</textarea>
        <div class="rev-formrow"><button class="btn sm gold" type="button" id="ntRevPost">Post review</button><button class="icobtn sm" type="button" id="ntRevAttach" title="Attach an image" aria-label="Attach an image">${ICON.paperclip}</button><span class="errline" id="ntRevErr" hidden></span></div>
        <p class="small nt-pnote">${PUBLIC_MEDIA_NOTE}</p>
      </div>` : ""}
      <div class="rev-list" id="ntRevList">${items.length ? items.map(revHtml).join("") : `<p class="small nt-none">No reviews yet.</p>`}</div>`;
    bind();
  }
  function bind() {
    const o = $("#ntRevOpen", host); if (o) o.onclick = () => { grab(); open = !open; paint(); if (open) { const b = $("#ntRevBody", host); if (b) b.focus(); } };
    $$("[data-rev-star]", host).forEach(b => b.onclick = () => { grab(); rating = Number(b.dataset.revStar) || 5; paint(); });
    const sp = $("#ntRevSp", host); if (sp) sp.onchange = e => { spoiler = !!e.target.checked; };
    const post = $("#ntRevPost", host);
    if (post) post.onclick = async () => {
      grab(); const body = draft.trim(); const err = $("#ntRevErr", host);
      const showErr = m => { if (err) { err.textContent = m; err.hidden = false; } };
      if (body.length < 2) { showErr("Write something first."); return; }
      if (new TextEncoder().encode(body).length > 400) { showErr("Too long — keep it under 400 bytes."); return; }
      post.disabled = true;
      try {
        const r = await NET.postReview({ story: s.id, name: (name || "").trim().slice(0, 32), stars: rating, spoiler, body });
        items.unshift(r.review);
        draft = ""; spoiler = false; open = false;
        if (name) setNetName(name);
        paint(); toast("Review posted — thank you.");
      } catch (e) { post.disabled = false; showErr(errMsg(e)); }
    };
    attachPublicMedia($("#ntRevAttach", host), pic => {
      grab();
      draft = (draft.trim() + (draft.trim() ? " " : "") + pic.md).slice(0, 400);
      const b = $("#ntRevBody", host); if (b) b.value = draft;
      toast("Image attached");
    });
    $$("[data-rev-reveal]", host).forEach(b => b.onclick = () => { revealed.add(Number(b.dataset.revReveal)); paint(); });
    $$("[data-rev-report]", host).forEach(b => b.onclick = async () => {
      const id = Number(b.dataset.revReport); b.disabled = true;
      try { await NET.report("comment", id); reported.add(id); paint(); toast("Reported — the moderator will look at it."); }
      catch (e) { b.disabled = false; toast(errMsg(e), true); }
    });
  }
  paint();
}

/* =====================================================================
   CHAPTER COMMENTS (opened from the reader's tools panel)
   ===================================================================== */
export function openChapterComments(cid, title) {
  let items = [], name = netName(), draft = "", replyTo = -1;
  const reported = new Set();
  const html = `<div class="sheet netsheet cmtsheet" role="dialog" aria-modal="true" aria-label="Chapter comments">
    <header class="sheethead"><h2>Comments</h2><span class="grow"></span><button class="iconbtn sheetclose" type="button" data-close aria-label="Close" title="Close">${ICON.close}</button></header>
    <div class="sheetbody" id="cmBody"><p class="loading"><span class="spinner"></span>Opening comments…</p></div></div>`;
  openLayer(html, { className: "layer sheetlayer", onMount(layer, close) {
    layer.querySelector("[data-close]").onclick = close;
    const body = $("#cmBody", layer);
    const agoT = t => ago(t);
    function rowHtml(c, indent) {
      return `<div class="cmrow${indent ? " reply" : ""}" data-cm="${c.id}">
        <div class="rev-meta"><b>${esc(c.author || "reader")}</b><span class="small">${esc(agoT(c.created))}</span></div>
        <p class="rev-body">${renderMarkdownMedia(c.body)}</p>
        <div class="row tight rev-acts">
          ${indent ? "" : `<button class="btn sm ghost" type="button" data-cm-reply="${c.id}">Reply</button>`}
          <button class="btn sm ghost" type="button" data-cm-report="${c.id}"${reported.has(c.id) ? " disabled" : ""}>${reported.has(c.id) ? "Reported" : "Report"}</button>
        </div>
      </div>`;
    }
    function paint() {
      const tops = items.filter(c => c.parent < 0);
      const list = tops.length ? tops.map(t => rowHtml(t, false) + items.filter(r => r.parent === t.id).map(r => rowHtml(r, true)).join("")).join("") : `<p class="small nt-none">No comments yet — start the discussion.</p>`;
      body.innerHTML = `<p class="small cm-sub">${esc(title || "This chapter")} · ${items.length} comment${items.length === 1 ? "" : "s"}</p>
        <div class="cm-list" id="cmList">${list}</div>
        <div class="rev-form cm-form">
          ${replyTo >= 0 ? `<p class="small cm-replying">Replying to a comment <button class="linkbtn" type="button" id="cmCancel">Cancel</button></p>` : ""}
          <input class="rev-inp" id="cmName" type="text" maxlength="32" placeholder="Your name" aria-label="Your name" value="${esc(name)}" autocomplete="nickname">
          <textarea class="rev-inp" id="cmBodyIn" rows="3" maxlength="400" placeholder="Say something about this chapter…" aria-label="Your comment">${esc(draft)}</textarea>
          <div class="rev-formrow"><button class="btn sm gold" type="button" id="cmPost">Post comment</button><button class="icobtn sm" type="button" id="cmAttach" title="Attach an image" aria-label="Attach an image">${ICON.paperclip}</button><span class="errline" id="cmErr" hidden></span></div>
          <p class="small nt-pnote">${PUBLIC_MEDIA_NOTE}</p>
        </div>`;
      const inEl = $("#cmBodyIn", body);
      if (inEl) inEl.addEventListener("input", () => { draft = inEl.value; });
      const nm = $("#cmName", body); if (nm) nm.addEventListener("input", () => { name = nm.value; });
      const post = $("#cmPost", body);
      if (post) post.onclick = async () => {
        const err = $("#cmErr", body), showErr = m => { if (err) { err.textContent = m; err.hidden = false; } };
        draft = inEl ? inEl.value : draft;
        if (draft.trim().length < 2) { showErr("Write something first."); return; }
        if (new TextEncoder().encode(draft.trim()).length > 400) { showErr("Too long — keep it under 400 bytes."); return; }
        post.disabled = true;
        try {
          const r = await NET.postComment({ chapter: cid, name: (name || "").trim().slice(0, 32), body: draft.trim(), parent: replyTo });
          items.push(r.comment);
          if (name) setNetName(name);
          draft = ""; replyTo = -1; paint();
        } catch (e) { post.disabled = false; showErr(errMsg(e)); }
      };
      attachPublicMedia($("#cmAttach", body), pic => {
        draft = (draft.trim() + (draft.trim() ? " " : "") + pic.md).slice(0, 400);
        if (inEl) inEl.value = draft;
        toast("Image attached");
      });
      const cc = $("#cmCancel", body); if (cc) cc.onclick = () => { if (inEl) draft = inEl.value; replyTo = -1; paint(); };
      $$("[data-cm-reply]", body).forEach(b => b.onclick = () => { if (inEl) draft = inEl.value; replyTo = Number(b.dataset.cmReply); paint(); const f = $("#cmBodyIn", body); if (f) f.focus(); });
      $$("[data-cm-report]", body).forEach(b => b.onclick = async () => {
        const id = Number(b.dataset.cmReport); b.disabled = true;
        try { await NET.report("comment", id); reported.add(id); if (inEl) draft = inEl.value; paint(); }
        catch (e) { b.disabled = false; toast(errMsg(e), true); }
      });
    }
    paintLoading();
    async function paintLoading() {
      try { items = (await NET.comments(cid)).items; paint(); }
      catch (e) { body.innerHTML = `<p class="small">Couldn't open comments: ${esc(errMsg(e))}</p>`; }
    }
  } });
}

/* =====================================================================
   PUBLISH SHEET (opened from the story workspace header)
   ===================================================================== */
/* A first guess at the right shelf from the story's own tagging (the author can always change it). */
function guessGenre(story) {
  const m = fanficMeta(story);
  const tags = (story.tags || []).join(" ").toLowerCase();
  if (m.cross) return "AU & crossover";
  if (m.tags.includes("house of the dragon (tv)") || /dance of the dragons|rhaenyra|daemon targaryen|alicent|aemond/.test(tags)) return "Dance of the Dragons";
  if (/beyond the wall|wildling|free folk|mance rayder|ygritte/.test(tags)) return "Beyond the Wall";
  if (/night's watch|night watch|castle black|jon snow/.test(tags)) return "Night's Watch";
  if (m.tags.includes("tales of dunk and egg")) return "Adventure";
  if (/braavos|pentos|volantis|meereen|slaver's bay|essos|qarth|asshai/.test(tags)) return "Essos & the Free Cities";
  if (/politics|intrigue|king's landing|small council|court|throne/.test(tags)) return "Westerosi politics";
  if (m.tags.includes("fire & blood") || /targaryen|dragon/.test(tags)) return "Targaryen & dragons";
  return "Fantasy";
}
function hashText(t) {
  const s = String(t || "");
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (s.length.toString(36) + "." + (h >>> 0).toString(36));
}

export async function openPublishSheet({ story, save }) {
  if (save && save.flush) { try { await save.flush(); } catch (e) { /* reported in the workspace */ } }
  const key = "net.pub." + story.id;
  let map = cfg.get(key, null);
  if (!map || typeof map !== "object") map = { nid: 0, chapters: {} };
  if (!map.chapters) map.chapters = {};
  const acc = account();
  const defName = netName() || story.author || (acc && (acc.displayName || acc.username)) || "";
  const chList = story.chapters || [];
  const meta = fanficMeta(story);
  const storyFandoms = meta.tags.length ? meta.tags : ["a song of ice and fire"];
  const storyRating = meta.rating;
  const saveMap = () => cfg.set(key, map);
  let fandomsField = null, tagsField = null, ratingSeg = null;
  const html = `<div class="sheet pubsheet" role="dialog" aria-modal="true" aria-label="Publish to the Network">
    <header class="sheethead"><h2>Publish to the Network</h2><span class="grow"></span><button class="iconbtn sheetclose" type="button" data-close aria-label="Close" title="Close">${ICON.close}</button></header>
    <div class="sheetbody" id="pubBody"></div></div>`;
  openLayer(html, { className: "layer sheetlayer", onMount(layer, close) {
    layer.querySelector("[data-close]").onclick = close;
    const body = $("#pubBody", layer);
    let busy = false;

    function paintXo() {
      const el = $("#pbXo", body); if (!el) return;
      const m = fanficMeta({ fandoms: fandomsField ? fandomsField.list() : [] });
      if (m.cross) { el.hidden = false; el.innerHTML = `<b>Crossover</b> — ${esc(m.fandoms.join(" + "))}`; }
      else el.hidden = true;
    }

    function paint() {
      const live = !!map.nid;
      const defGenre = story.genre || guessGenre(story);
      body.innerHTML = `
        <p class="small pub-note">Public — stored on the shared Library Network server, visible to every visitor. ${live ? `<a href="${href("network", map.nid)}" id="pbOpen">Open the story page</a>` : ""}</p>
        <div class="formgrid pub-meta">
          <label class="field"><span>Pen name</span><input id="pbName" type="text" maxlength="38" value="${esc(defName)}" autocomplete="nickname"></label>
          <label class="field"><span>Genre</span><select id="pbGenre">${GENRES.map(g => `<option${defGenre === g ? " selected" : ""}>${esc(g)}</option>`).join("")}</select></label>
          <label class="field"><span>Status</span><select id="pbStatus"><option value="0">Ongoing</option><option value="1">Completed</option><option value="2">Hiatus</option></select></label>
        </div>
        <label class="field pub-sum"><span>Summary</span><textarea id="pbSum" rows="3" maxlength="290">${esc(story.summary || "")}</textarea></label>
        ${fandomFieldHtml("pbFandoms", { placeholder: "Add another fandom for a crossover…" })}
        <p class="small pub-xo" id="pbXo" hidden></p>
        <div class="field pub-rating"><span>Rating</span>${ratingSegHtml("pbRating", storyRating)}</div>
        <div class="field tf-field"><span>Tags</span>${tagFieldHtml({ id: "pbTags", label: "Tags", placeholder: "e.g. slow burn, canon divergence, court intrigue" })}</div>
        <div class="field pub-bundle">
          <span>Cloud bundle</span>
          <div class="row tight">
            <label class="btn sm ghost filebtn">${ICON.image} Cover${story.coverLocal ? " ✓" : ""}<input type="file" id="pbCover" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" hidden></label>
            <button class="btn sm gold" type="button" id="pbBundle">${ICON.upload} Pack &amp; upload bundle</button>
            <span class="small" id="pbBundleState"></span>
          </div>
          <small>Cover images are uploaded to the configured upload host and visible to everyone.</small>
        </div>
        <div class="row tight pub-acts">
          <button class="btn sm gold" type="button" id="pbSave">${live ? "Update story details" : "Publish story"}</button>
          ${live ? `<button class="btn sm ghost danger" type="button" id="pbRemove">Remove from the Network</button>` : `<span class="small pub-state">Not on the Network yet.</span>`}
        </div>
        <span class="errline" id="pbErr" hidden></span>
        <h3 class="pub-h3">Chapters <span class="count">${chList.length}</span></h3>
        <div class="pub-chaps" id="pbChaps"></div>`;
      // AO3-style fields: fandoms (two or more = crossover), the rating, and free tags
      fandomsField = attachFandomField($("#pbFandoms", body), { onChange: paintXo });
      if (fandomsField) fandomsField.set(storyFandoms);
      ratingSeg = mountRatingSeg($("#pbRating", body));
      ratingSeg.set(storyRating);
      tagsField = attachFreeTags($("#pbTags", body));
      if (tagsField) tagsField.set(story.tags || []);
      paintXo();
      paintChaps();
      const errEl = $("#pbErr", body);
      const err = m => { errEl.textContent = m; errEl.hidden = false; };
      let coverThumb = null, coverThumbHash = "", coverFull = null, coverFullHash = "";
      const covIn = $("#pbCover", body), bState = $("#pbBundleState", body);
      if (covIn) covIn.onchange = async () => {
        const f = covIn.files && covIn.files[0]; if (!f) return;
        bState.textContent = "Preparing cover…";
        try {
          const [thumb, full] = await Promise.all([resizeImage(f, 300, "image/webp"), resizeImage(f, 1200, "image/webp")]);
          coverThumb = await uploadAsset(thumb); coverThumbHash = coverThumb.hash;
          coverFull = await uploadAsset(full); coverFullHash = coverFull.hash;
          bState.textContent = "Cover ready — pack the bundle to save it.";
        } catch (e2) { bState.textContent = errMsg(e2); }
      };
      const pbBundle = $("#pbBundle", body);
      if (pbBundle) pbBundle.onclick = async () => {
        if (busy) return;
        if (!map.nid) { err("Publish the story first."); return; }
        if (!chList.length) { err("Write at least one chapter first."); return; }
        busy = true; pbBundle.disabled = true; errEl.hidden = true;
        bState.textContent = "Compressing chapters…";
        try {
          const pack = await packBundle(chList);
          bState.textContent = "Uploading bundle…";
          const up = await uploadAsset(new Blob([pack.bytes], { type: "application/gzip" }));
          const meta = { url: up.url, hash: pack.hash, enc: pack.enc, size: pack.size, words: pack.words, chapters: pack.chapters };
          if (coverThumb) { meta.coverThumb = coverThumb.url; meta.coverThumbHash = coverThumbHash; }
          if (coverFull) { meta.coverFull = coverFull.url; meta.coverFullHash = coverFullHash; }
          await NET.saveBundle({ id: map.nid, token: netToken(), meta });
          bState.textContent = `Cloud bundle ready (${Math.round(pack.size / 1024)} KB).`;
          toast("Compressed cloud bundle uploaded.");
        } catch (e2) { bState.textContent = errMsg(e2); err(errMsg(e2)); }
        finally { busy = false; pbBundle.disabled = false; }
      };
      const readMeta = () => ({
        id: map.nid || 0, title: story.title || "Untitled", author: ($("#pbName", body).value || "").trim() || "Anonymous",
        genre: $("#pbGenre", body).value, status: Number($("#pbStatus", body).value) || 0,
        tags: tagsField ? tagsField.value() : "",
        fandoms: fandomsToNames(fandomsField ? fandomsField.list() : []),
        rating: Math.max(0, RATINGS.findIndex(r => r[0] === (ratingSeg ? ratingSeg.value() : ""))),
        summary: ($("#pbSum", body).value || "").trim(),
      });
      $("#pbSave", body).onclick = async e => {
        if (busy) return; busy = true; e.currentTarget.disabled = true; errEl.hidden = true;
        const m = readMeta();
        try {
          const r = await NET.saveStory(m);
          map.nid = r.story.id; saveMap();
          // keep the local story record in step with what was just published
          story.tags = m.tags.split(",").map(s => s.trim()).filter(Boolean);
          story.fandoms = fandomList(m.fandoms); story.fandom = story.fandoms.length ? fandomName(story.fandoms[0]) : story.fandom;
          story.rating = (ratingSeg ? ratingSeg.value() : story.rating) || "";
          story.genre = m.genre;
          if (save && save.touch) { try { save.touch(); } catch (e3) { /* workspace already gone */ } }
          if (m.author && m.author !== "Anonymous") setNetName(m.author);
          toast(map.chapters && Object.keys(map.chapters).length ? "Story details updated." : "Story published — now publish its chapters.");
          busy = false; paint();
        } catch (e2) { busy = false; err(errMsg(e2)); const b = $("#pbSave", body); if (b) b.disabled = false; }
      };
      const rm = $("#pbRemove", body);
      if (rm) rm.onclick = () => {
        confirmDialog("Remove from the Network?", "Readers will no longer find this story. Your chapters stay safe in this browser.", async () => {
          try { await NET.removeStory(map.nid); } catch (e2) { /* it may already be gone */ }
          map = { nid: 0, chapters: {} }; saveMap(); toast("Removed from the Network."); paint();
        }, "Remove");
      };
    }

    function paintChaps() {
      const host = $("#pbChaps", body); if (!host) return;
      host.innerHTML = chList.map((c, i) => {
        const ck = c.id || ("i" + i), rec = map.chapters[ck], text = String(c.x || "");
        const words = (text.match(/\S+/g) || []).length;
        const stale = rec && rec.h !== hashText(text);
        let state, acts = "";
        if (!rec) { state = "Not published"; acts = `<button class="btn sm gold" type="button" data-pub="${i}">Publish</button>`; }
        else { state = `Live · chapter ${rec.no}${stale ? " · edited since" : ""}`; acts = `${stale ? `<button class="btn sm gold" type="button" data-pub="${i}">Update</button>` : ""}<button class="btn sm ghost" type="button" data-unpub="${i}">Remove</button>`; }
        return `<div class="pubrow"><span class="pubrow-t"><b>${esc(c.t || "Chapter " + (i + 1))}</b><span class="small">${num(words)} words · ${esc(state)}</span></span><span class="grow"></span>${acts}</div>`;
      }).join("") || `<p class="small">This story has no chapters yet.</p>`;
      const errEl = $("#pbErr", body);
      const err = m => { errEl.textContent = m; errEl.hidden = false; };
      $$("[data-pub]", host).forEach(b => b.onclick = async () => {
        if (!map.nid) { err("Publish the story first."); return; }
        if (busy) return;
        const i = Number(b.dataset.pub), c = chList[i], ck = c.id || ("i" + i), rec = map.chapters[ck];
        const text = String(c.x || "").trim();
        if (text.length < 20) { err("“" + (c.t || "Chapter " + (i + 1)) + "” is empty — write something first."); return; }
        busy = true; b.disabled = true; errEl.hidden = true;
        try {
          const r = await NET.saveChapter({ story: map.nid, id: rec ? rec.cid : 0, title: c.t || "", text });
          map.chapters[ck] = { cid: r.chapter.id, no: r.chapter.no, h: hashText(String(c.x || "")) };
          saveMap();
          toast(`Chapter ${r.chapter.no} is live.`);
          busy = false; paint();
        } catch (e2) { busy = false; b.disabled = false; err(errMsg(e2)); }
      });
      $$("[data-unpub]", host).forEach(b => b.onclick = async () => {
        const i = Number(b.dataset.unpub), c = chList[i], ck = c.id || ("i" + i), rec = map.chapters[ck];
        if (!rec) return;
        b.disabled = true;
        try { await NET.removeChapter(rec.cid); } catch (e2) { /* already gone */ }
        delete map.chapters[ck]; saveMap(); toast("Chapter removed from the Network."); paint();
      });
    }
    paint();
  } });
}

/* route helper for the reader's back link */
export const netHref = id => href("network", id);
