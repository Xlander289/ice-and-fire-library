/* views/tags.js — the tag browser (#/tags) and one tag's results (#/tags/<tag>, #/tags?t=a,b&q=…).
   The browser leads with the AO3-style fanfiction tags (Fanfictions → Fandoms · AO3 · Free tags, all six
   canon fandoms always offered), then the library's own groups: Books, In the reader, Episodes, Characters,
   Houses, Places. Results search the whole library with Fanfictions listed first. */
import { esc, href, $, $$, lib, searchIndex, placesData, num, debounce } from "../core.js";
import { ICON, pageHead, emptyBox } from "../ui.js";
import { charArtByName, houseArt, placeArt, artImg } from "../art.js";
import { listBooks } from "../books-store.js";
import { normTag, tokensFromQuery, queryFromTokens, filterState, matchItem, vocabulary, loadUserTags, userTagStats, attachTokenField, suggestFrom, allEpisodes, tagsOf, prettyTokens } from "../tags.js";
import { fanficMeta, fandomShort, fandomSlug, FANDOMS, ratingLabel } from "../fanfic-tags.js";
import { nsfwMode, setNsfwMode, nsfwSplit, nsfwNotice } from "../nsfw.js";

const KIND_META = {
  fanfic: { label: "Fanfictions", one: "Fanfic", go: null },
  book: { label: "Books", one: "Book", go: "books" },
  ebook: { label: "In the reader", one: "Readable", go: "books" },
  episode: { label: "Episodes", one: "Episode", go: "tv" },
  character: { label: "Characters", one: "Character", go: "characters" },
  house: { label: "Houses", one: "House", go: "houses" },
  place: { label: "Places", one: "Place", go: "places" },
};
const ORDER = ["fanfic", "book", "ebook", "episode", "character", "house", "place"];
/* the derived AO3 flags (see fanfic-tags.js fanficTagList) shown as their own row */
const AO3_FLAGS = ["crossover", "nsfw", "explicit", "mature"];
const FREE_TOP = 36;
function tagArt(kind, label) {
  if (kind === "character") return charArtByName(label);
  if (kind === "house") return houseArt({ name: label });
  return placeArt(kind + "|" + label);
}
const chipLink = (tag, n, i, mine) => `<a class="tgchip${mine ? " mine" : ""}" href="${href("tags", tag)}" data-tag="${esc(tag)}" style="--i:${Math.min(i || 0, 16)}">#${esc(tag)}<b>${n}</b></a>`;

/* ---------- Fandoms block: the fandom chips · AO3 flags · free tags ---------- */
/* the author-typed tags + status + reading state of the stories (no fandoms, flags, or kind tags) */
function ficFandomSlugs(fics) {
  const out = new Set();
  for (const b of fics) for (const name of fanficMeta(b).fandoms) {
    const slug = fandomSlug(name);
    if (slug) out.add(slug);
  }
  return out;
}
function ficFreeTags(fics, vocab) {
  const fslugs = ficFandomSlugs(fics);
  return vocab.filter(v => !fslugs.has(v.tag) && !AO3_FLAGS.includes(v.tag) && v.tag !== "fanfic" && v.tag !== "written");
}
const freeChips = (list, more) => list.map((v, i) => chipLink(v.tag, v.n, i)).join("")
  + (more ? `<button class="tgchip more" type="button" data-more="free">Show all ${num(more)}</button>` : "");
const fandomChip = (f, i) => `<a class="tgchip fandom${f.n ? "" : " zero"}" href="${href("tags", f.slug)}" data-tag="${esc(f.slug)}" style="--i:${Math.min(i, 16)}">${esc(f.label)}${f.n ? `<b>${num(f.n)}</b>` : ""}</a>`;
function fandomBlock(fics, vocab) {
  const canonIdx = new Map(FANDOMS.map((f, i) => [fandomSlug(f[0]), i]));
  const fmap = new Map();
  for (const b of fics) {
    for (const name of fanficMeta(b).fandoms) {
      const slug = fandomSlug(name);
      if (!slug) continue;
      const e = fmap.get(slug) || { slug, label: fandomShort(name), n: 0 };
      e.n++; fmap.set(slug, e);
    }
  }
  // every canon fandom is always offered (count 0 until something is written in it)
  for (const f of FANDOMS) {
    const slug = fandomSlug(f[0]);
    if (slug && !fmap.has(slug)) fmap.set(slug, { slug, label: fandomShort(f[0]), n: 0 });
  }
  const fandoms = [...fmap.values()].sort((a, b) =>
    (canonIdx.has(a.slug) ? canonIdx.get(a.slug) : 99) - (canonIdx.has(b.slug) ? canonIdx.get(b.slug) : 99)
    || b.n - a.n || a.label.localeCompare(b.label));
  const used = fandoms.filter(f => f.n).length;
  const byTag = new Map(vocab.map(v => [v.tag, v]));
  const flags = AO3_FLAGS.filter(t => byTag.has(t));
  const rest = ficFreeTags(fics, vocab);
  const rows = [];
  if (fandoms.length) {
    rows.push(`<div class="chips tagstrip fffirst" data-ff="fandoms">${fandoms.map(fandomChip).join("")}</div>`);
  }
  if (flags.length) {
    rows.push(`<div class="ffrow"><span class="fflbl">AO3</span><div class="chips tagstrip" data-ff="flags">${flags.map((t, i) => chipLink(t, byTag.get(t).n, i)).join("")}</div></div>`);
  }
  if (rest.length) {
    rows.push(`<div class="ffrow"><span class="fflbl">Free tags</span><div class="chips tagstrip" data-ff="free">${freeChips(rest.slice(0, FREE_TOP), rest.length > FREE_TOP ? rest.length : 0)}</div></div>`);
  }
  if (!fics.length) {
    rows.push(`<div class="ffrow"><div class="chips"><a class="btn ghost sm" href="${href("fanfics")}">${ICON.quill} Write the first story</a></div></div>`);
  } else {
    rows.push(`<div class="ffrow"><div class="chips"><a class="small" href="${href("fanfics")}">All fanfictions →</a></div></div>`);
  }
  const count = fics.length
    ? `${num(fics.length)} ${fics.length === 1 ? "story" : "stories"} · ${num(used)} ${used === 1 ? "fandom" : "fandoms"} · ${num(vocab.length)} tags`
    : `${num(fandoms.length)} canon fandoms`;
  return `<details class="acc ficblock"><summary><span class="acci">${ICON.quill}</span><span>Fandoms</span><span class="count">${count}</span></summary>
    <div class="accbody ffblock">${rows.join("")}</div></details>`;
}

/* one library group: 24 chips + "Show all N" */
function kindBlock(kind, label, list) {
  const top = list.slice(0, 24);
  return `<details class="acc" data-grp="${kind}"><summary><span>${label}</span><span class="count">${num(list.length)} tags</span></summary>
    <div class="accbody">
      <div class="chips tagstrip" data-strip="${kind}">${top.map((v, i) => chipLink(v.tag, v.n, i)).join("")}</div>
      ${list.length > top.length ? `<div class="row tagmore"><button class="btn sm ghost" type="button" data-more="${kind}">Show all ${num(list.length)}</button></div>` : ""}
    </div></details>`;
}
/* what each library group's strip is built from (Books merges the canon volumes and the reader copies) */
const GRP_SCOPE = { book: ["book", "ebook"], episode: "episode", character: "character", house: "house", place: "place" };
const GRP_LABEL = { book: "Books", episode: "Episodes", character: "Characters", house: "Houses", place: "Places" };
const GRP_ORDER = ["book", "episode", "character", "house", "place"];

export async function tagsView(root, segs) {
  const routeTag = segs[1] ? normTag(decodeURIComponent(segs[1])) : "";
  const tokens = routeTag ? [{ type: "tag", value: routeTag }] : tokensFromQuery(routeQuery());
  await loadUserTags();
  const vocab = await vocabulary("all");
  const tagSet = new Set(vocab.map(v => v.tag));
  root.innerHTML = `<div id="tagHead"></div>
    <div class="searchbar tagbar tagpagebar"><div class="tfield search" data-tfield>
      <span class="tfi">${ICON.hash}</span><span class="tpills" data-pills></span>
      <input class="tinput" type="text" placeholder="Filter by tags…" autocomplete="off" spellcheck="false" aria-label="Filter by tags">
      <div class="tsugs" data-sug hidden></div>
    </div></div>
    <div id="tagBody"><p class="loading"><span class="spinner"></span>Gathering tags…</p></div>`;
  const field = attachTokenField(root.querySelector("[data-tfield]"), {
    tokens, tagSet, placeholder: "Filter by tags…",
    suggest: q => suggestFrom(vocab, q),
    onChange: () => { writeTagsUrl(); run(); },
    onQuery: debounce(() => run(), 170),
  });
  function writeTagsUrl() {
    const qs = queryFromTokens(field.list());
    try { history.replaceState(null, "", href("tags") + qs); } catch (e) { /* noop */ }
  }
  let running = 0;
  async function run() {
    const my = ++running;
    const st = filterState(field.list(), field.tail());
    if (!st.tags.length && !st.texts.length) { await paintBrowser(my); return; }
    await paintResults(st, my);
  }

  /* ---------- browser: Books, Fandoms, then the rest of the library groups ---------- */
  async function paintBrowser(my) {
    const head = $("#tagHead", root), body = $("#tagBody", root);
    const mine = userTagStats();
    let html = "";
    if (mine.length) {
      html += `<details class="acc"><summary><span class="acci">${ICON.tag}</span><span>Your tags</span><span class="count">${mine.length}</span></summary>
        <div class="accbody"><div class="chips tagstrip">${mine.map((m, i) => chipLink(m.tag, m.n, i, true)).join("")}</div></div></details>`;
    }
    for (const kind of GRP_ORDER) {
      if (kind !== "book") continue;
      const list = await vocabulary(GRP_SCOPE.book);
      if (my !== running) return;
      if (list.length) html += kindBlock("book", GRP_LABEL.book, list);
    }
    let fics = [];
    try { fics = (await listBooks()).filter(b => b.kind === "fanfic"); } catch (e) { /* storage unavailable */ }
    const ficVocab = await vocabulary("fanfic");
    if (my !== running) return;
    html += fandomBlock(fics, ficVocab);
    for (const kind of GRP_ORDER) {
      if (kind === "book") continue;
      const list = await vocabulary(GRP_SCOPE[kind]);
      if (my !== running) return;
      if (!list.length) continue;
      html += kindBlock(kind, GRP_LABEL[kind], list);
    }
    if (my !== running) return;
    head.innerHTML = pageHead("Tags", vocab.length ? `${num(vocab.length)} tags` : "");
    body.innerHTML = html || emptyBox("No tags yet.");
    $$("[data-more]", body).forEach(b => b.onclick = async () => {
      const kind = b.dataset.more;
      if (kind === "free") {
        const fstrip = $('[data-ff="free"]', body);
        if (fstrip) fstrip.innerHTML = freeChips(ficFreeTags(fics, ficVocab), 0);
        return;
      }
      const list = await vocabulary(GRP_SCOPE[kind] || kind), strip = $(`[data-strip="${kind}"]`, body);
      if (strip) strip.innerHTML = list.map((v, i) => chipLink(v.tag, v.n, i)).join("");
      const row = b.closest(".tagmore"); if (row) row.remove(); else b.remove();
    });
  }

  /* ---------- results: everything that carries the pills ---------- */
  async function paintResults(st, my) {
    const [L, ix, eps, pd] = await Promise.all([lib(), searchIndex(), allEpisodes(), placesData().catch(() => null)]);
    let shelf = [];
    try { shelf = await listBooks(); } catch (e) { /* storage unavailable */ }
    const qs = queryFromTokens(field.list());
    const shelfFics = shelf.filter(b => b.kind === "fanfic");
    const shelfRest = shelf.filter(b => b.kind !== "fanfic");
    const chN = b => `${b.chapters} chapter${b.chapters === 1 ? "" : "s"}`;
    const mode = nsfwMode();
    const ficGate = nsfwSplit(shelfFics, mode);
    const ficHay = (b, m) => [b.title, b.author, m.fandoms.join(" "), (b.tags || []).join(" "), "fanfic"].join(" ");
    const sources = {
      fanfic: ficGate.shown.map(x => {
        const b = x.item;
        const m = fanficMeta(b);
        const sub = [m.fandoms.map(fandomShort).join(" × "), ratingLabel(m.rating), m.cross ? "Crossover" : "", chN(b)].filter(Boolean).join(" · ");
        return { label: b.title || "Untitled story", sub, href: href("fanfics", b.id), tags: tagsOf("ebook", b), hay: ficHay(b, m) };
      }),
      book: [...L.asoiaf.mainSeries, ...L.asoiaf.prequels, ...L.asoiaf.companions].map(b => {
        const label = (b.volume ? "Vol " + b.volume + " — " : "") + b.title;
        return { label, sub: chN(b), href: href("books", b.folder), tags: tagsOf("book", b), hay: label + " " + (b.released || "") };
      }),
      ebook: shelfRest.map(b => ({ label: b.title, sub: [b.author, chN(b)].filter(Boolean).join(" · "), href: href("read", b.id, b.lastChapter || 0), tags: tagsOf("ebook", b), hay: b.title + " " + (b.author || "") + " " + (b.builtIn ? "asoiaf" : "imported") })),
      episode: eps.map(e => ({ label: e.title, sub: [e.code, e.airDate].filter(Boolean).join(" · "), href: href("tv", e.season, e.episode), tags: tagsOf("episode", e), hay: [e.title, e.code, e.directedBy, e.writtenBy, (e.sceneCharacters || []).join(" "), e.description].join(" ") })),
      character: (ix.chars || []).map(c => ({ label: c.n, sub: [(c.a || [])[0], c.c, (c.h || [])[0]].filter(Boolean).join(" · "), href: href("characters", c.i), tags: tagsOf("character", c), hay: [c.n, (c.a || []).join(" "), c.c, (c.h || []).join(" ")].join(" ") })),
      house: (ix.houses || []).map(h => ({ label: h.n, sub: [h.r, h.w].filter(Boolean).join(" · "), href: href("houses", h.i), tags: tagsOf("house", h), hay: [h.n, h.r, h.w, (h.s || []).join(" ")].join(" ") })),
      place: ((pd && pd.bookSeats) || []).map(s => ({ label: s.place, sub: [s.region, (s.houses || [])[0]].filter(Boolean).join(" · "), href: href("places") + qs, tags: tagsOf("place", s), hay: [s.place, s.region, (s.houses || []).join(" ")].join(" ") })),
    };
    const groups = [];
    let total = 0, hiddenTotal = 0;
    for (const kind of ORDER) {
      const hits = sources[kind].filter(it => matchItem(st, it.tags, it.hay));
      const hid = kind === "fanfic" ? ficGate.hidden.filter(b => matchItem(st, tagsOf("ebook", b), ficHay(b, fanficMeta(b)))).length : 0;
      if (!hits.length && !hid) continue;
      total += hits.length;
      hiddenTotal += hid;
      groups.push({ kind, total: hits.length, hits: hits.slice(0, 12), note: nsfwNotice(hid, mode) });
    }
    if (my !== running) return;
    const label = prettyTokens(field.list());
    $("#tagHead", root).innerHTML = `<div class="pagehead taghead"><div class="t"><h1 class="tagtitle">${esc(label)}</h1>
      <p>${total ? `${num(total)} match${total === 1 ? "" : "es"}` : (hiddenTotal ? `${num(hiddenTotal)} adult hidden` : "No matches")}</p></div>
      <span class="grow"></span><button class="btn sm ghost" type="button" id="tagClearAll">${ICON.close} Clear</button></div>`;
    const clr = $("#tagClearAll", root); if (clr) clr.onclick = () => field.clear();
    $("#tagBody", root).innerHTML = groups.map(g => {
      const meta = KIND_META[g.kind];
      return `<div class="section tagsec"><h2>${meta.label}</h2><span class="count">${num(g.total)}</span><span class="grow"></span>${meta.go ? `<a class="small" href="${href(meta.go) + qs}">See all in ${meta.label} →</a>` : ""}</div>
        <div class="grid auto tagresgrid">${g.hits.map(it => `<a class="card click tagres" href="${it.href}">
          <span class="rkind">${meta.one}</span>
          ${artImg(tagArt(g.kind, it.label), { alt: "", cls: "tagthumb" })}
          <b>${esc(it.label)}</b>
          ${it.sub ? `<span class="small">${esc(it.sub)}</span>` : ""}
          <span class="rtags">${it.tags.slice(0, 4).map(t => `<i>#${esc(t)}</i>`).join("")}</span>
        </a>`).join("")}</div>${g.note || ""}`;
    }).join("") || emptyBox(`${label} doesn't match anything yet.`, `<a class="btn ghost sm" href="${href("tags")}">Browse all tags</a>`);
    const sn = $("[data-nsfwshow]", $("#tagBody", root));
    if (sn) sn.onclick = () => { setNsfwMode("show"); run(); };
  }

  await run();
}

function routeQuery() {
  try {
    const raw = (location.hash || "").split("?")[1] || "";
    return new URLSearchParams(raw);
  } catch (e) { return new URLSearchParams(); }
}
