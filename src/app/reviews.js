/* reviews.js — reviews and discussion threads for a book or a story, kept in this browser
   (kv folder icefireCommunity). The one rule a fan community lives by: a spoiler is never shown
   before the reader has reached the chapter it spoils — the gate is fed with the reader's saved
   chapter for that item, and anything hidden can still be opened by hand ("Show spoiler").
   Mounted by views/library.js (book detail) and views/story.js (story workspace tab). */
import { esc, $, $$, cfg, toast } from "./core.js";
import { ICON, confirmDialog } from "./ui.js";
import { createCommunity, memoryStore, gate, sortList } from "./community.js";
import { account } from "./account.js";
import { ago } from "./writer.js";
import { renderMarkdownMedia, attachMediaPicker, mediaToken } from "./media.js";

/* one engine for the whole page; the kv folder is created on first use */
let engineP = null;
function engine() {
  if (!engineP) {
    engineP = (async () => {
      let store = null;
      try { store = (window.root && window.root.kv && window.root.kv.icefireCommunity) || null; } catch (e) { store = null; }
      const c = createCommunity(store || memoryStore(), {});
      try { await c.load(); } catch (e) { /* empty community */ }
      return c;
    })();
  }
  return engineP;
}
/* flood control: the timestamps of what this tab just posted */
const postTimes = [];
const notePost = () => { postTimes.push(Date.now()); if (postTimes.length > 40) postTimes.shift(); };
const tooFast = () => postTimes.length > 0 && Date.now() - postTimes[postTimes.length - 1] < 15000;

const stars = n => "★".repeat(Math.max(0, Math.min(5, Math.round(n || 0)))) + "☆".repeat(5 - Math.max(0, Math.min(5, Math.round(n || 0))));
const viewerName = () => { try { const a = account(); return (a && (a.displayName || a.username)) || ""; } catch (e) { return ""; } };
/* signed in → the profile name; signed out → "reader" with a per-browser guest id behind the helpful votes */
const authorName = () => viewerName() || "reader";
const guestId = () => {
  let g = "";
  try { g = String(cfg.get("community.guest", "") || ""); } catch (e) { g = ""; }
  if (!g) { g = "g-" + Math.random().toString(36).slice(2, 10); try { cfg.set("community.guest", g); } catch (e) { /* noop */ } }
  return g;
};
const viewerId = () => viewerName() || guestId();

/**
 * mountReviews(host, { itemKey, chapters, progress, onCount })
 *   itemKey   "book:agot" | "story:<id>" …
 *   chapters  how many chapters exist (spoiler chapter picker); 0 hides the picker
 *   progress  function → chapter index the reader has reached (or -1 when unknown)
 */
export async function mountReviews(host, opts = {}) {
  if (!host) return null;
  const itemKey = String(opts.itemKey || "item");
  const chapters = Math.max(0, Number(opts.chapters) || 0);
  const progress = () => { try { const p = Number(opts.progress ? opts.progress() : -1); return Number.isFinite(p) ? p : -1; } catch (e) { return -1; } };
  const st = {
    sort: "top", revOpen: false, thrOpen: false, threadId: "", revealed: new Set(), err: "", errType: "",
    revDraft: { rating: 0, title: "", body: "" }, thrDraft: { title: "", body: "" }, repDraft: "",
  };
  host.innerHTML = `<p class="small rev-loading"><span class="spinner"></span>Opening reviews…</p>`;
  let comm;
  try { comm = await engine(); await comm.load(); } catch (e) { host.innerHTML = `<p class="small">Reviews aren't available here.</p>`; return null; }
  if (!host.isConnected) return null;

  const spoilerPicker = (id, picked) => `<label class="checkline rev-sp"><input type="checkbox" id="${id}Sp"${picked ? " checked" : ""}><span>Spoiler</span></label>
    ${chapters ? `<label class="field rev-spch" id="${id}SpChWrap"><span>Spoils from chapter</span><input type="number" id="${id}SpCh" min="1" max="${chapters}" step="1" value="${Math.min(chapters, Math.max(1, progress() + 1))}" inputmode="numeric"></label>` : ""}`;
  const spoilVal = (id) => {
    const sp = $("#" + id + "Sp", host), ch = $("#" + id + "SpCh", host);
    const on = !!(sp && sp.checked);
    return { spoiler: on, spoilerChapter: on ? Math.max(1, Math.min(chapters || 9999, Number(ch && ch.value) || 1)) : 0 };
  };
  const wireSpoiler = (id) => {
    const sp = $("#" + id + "Sp", host), wrap = $("#" + id + "SpChWrap", host);
    if (sp && wrap) { wrap.hidden = !sp.checked; sp.onchange = () => { wrap.hidden = !sp.checked; }; }
  };

  function reviewHtml(r, g) {
    const own = !!r.isMine || r.author === authorName();
    const voted = !!r.mine;
    const head = r.hidden || g.hidden ? "" : (r.title ? `<b class="rev-title">${esc(r.title)}</b>` : "");
    const body = g.hidden
      ? `<p class="rev-hint">${ICON.eye} ${esc(g.body || "Spoiler")} <button class="btn sm ghost" type="button" data-reveal="${esc(r.id)}">Show spoiler</button></p>`
      : `${head}${r.body ? `<p class="rev-body">${renderMarkdownMedia(r.body)}</p>` : ""}`;
    return `<article class="rev-item${g.hidden ? " hidden-sp" : ""}" data-rev="${esc(r.id)}">
      <div class="rev-meta"><span class="rev-stars" title="${r.rating || 0} of 5">${stars(r.rating)}</span><b>${esc(r.author || "reader")}</b><span class="small">${esc(ago(r.createdAt))}</span></div>
      ${body}
      <div class="row tight rev-acts">
        <button class="btn sm ghost${voted ? " on" : ""}" type="button" data-help="${esc(r.id)}" aria-pressed="${voted}" title="Mark as helpful">${ICON.up} Helpful${r.upvotes ? ` · ${r.upvotes}` : ""}</button>
        ${own ? `<button class="btn sm ghost" type="button" data-delrev="${esc(r.id)}" title="Delete your review" aria-label="Delete your review">${ICON.trash}</button>`
          : `<button class="btn sm ghost" type="button" data-reprev="${esc(r.id)}" title="Report this review">Report</button>`}
      </div>
    </article>`;
  }

  function postHtml(p, g) {
    const own = p.author === authorName();
    return `<div class="rev-post${g.hidden ? " hidden-sp" : ""}" data-post="${esc(p.id)}">
      <div class="rev-meta"><b>${esc(p.author || "reader")}</b><span class="small">${esc(ago(p.createdAt))}</span>${own ? `<span class="grow"></span><button class="icobtn sm" type="button" data-delpost="${esc(p.id)}" title="Delete your post" aria-label="Delete your post">${ICON.trash}</button>` : ""}</div>
      ${g.hidden ? `<p class="rev-hint">${ICON.eye} ${esc(g.body || "Spoiler")} <button class="btn sm ghost" type="button" data-reveal="${esc(p.id)}">Show spoiler</button></p>` : `<p class="rev-body">${renderMarkdownMedia(p.body)}</p>`}
    </div>`;
  }

  function threadHtml(t) {
    const open = st.threadId === t.id;
    const prog = progress();
    const posts = open ? t.posts.map(p => postHtml(p, st.revealed.has(p.id) ? { hidden: false } : gate(p, prog))).join("") : "";
    const own = t.author === authorName();
    return `<article class="rev-thread${open ? " open" : ""}" data-thr="${esc(t.id)}">
      <button class="rev-ttop" type="button" data-act="open-thread" data-id="${esc(t.id)}" aria-expanded="${open}">
        <span class="rev-tic">${ICON.message}</span>
        <b class="rev-title">${esc(t.title)}</b>
        <span class="small">${esc(t.author || "reader")} · ${esc(ago(t.createdAt))} · ${t.postCount} post${t.postCount === 1 ? "" : "s"}${t.visibleCount < t.postCount ? ` · ${t.postCount - t.visibleCount} hidden` : ""}</span>
        <span class="grow"></span>
        ${t.locked ? `<span class="badge">locked</span>` : ""}
        <span class="rev-votes">${ICON.up} ${t.upvotes || 0}</span>
      </button>
      ${open ? `<div class="rev-tbody">
        ${posts}
        ${t.locked ? `<p class="small rev-locked">This thread is locked.</p>` : `<div class="rev-reply">
          <textarea class="rev-inp" id="repBody" rows="2" placeholder="Reply in this thread…" aria-label="Reply">${esc(st.repDraft)}</textarea>
          <div class="rev-spoilerrow">${spoilerPicker("rep", false)}</div>
        </div>`}
        <div class="row tight rev-formrow">
          <span class="grow"></span>
          <button class="icobtn sm" type="button" id="repAttach" title="Attach an image" aria-label="Attach an image">${ICON.paperclip}</button>
          ${own ? `<button class="btn sm ghost" type="button" data-act="lock" data-id="${esc(t.id)}">${t.locked ? "Unlock" : "Lock"}</button><button class="btn sm ghost" type="button" data-act="rmthread" data-id="${esc(t.id)}" title="Delete thread" aria-label="Delete thread">${ICON.trash}</button>` : ""}
          ${t.locked ? "" : `<button class="btn sm gold" type="button" data-act="reply" data-id="${esc(t.id)}">${ICON.send} Reply</button>`}
        </div>
      </div>` : ""}
    </article>`;
  }

  function paint() {
    const prog = progress();
    // a huge finite progress keeps every body in the payload (gate() treats a non-finite one as unknown)
    const all = comm.listReviews(itemKey, { sort: "new", viewer: viewerId(), progress: 1e9 });
    // the gate runs on the reader's real progress in reviewHtml, so hidden bodies stay available for "Show spoiler"
    const rows = sortList(all.map(r => ({ ...r, score: (r.rating || 0) - 2.5 })), st.sort);
    const rated = rows.filter(r => r.rating > 0);
    const avg = rated.length ? Math.round((rated.reduce((n, r) => n + r.rating, 0) / rated.length) * 10) / 10 : 0;
    const threads = comm.listThreads(itemKey, { progress: prog, viewer: viewerId(), sort: "new" });
    const name = viewerName();
    const progLabel = prog >= 0 ? `Chapter ${prog + 1}` : "no progress saved";
    const rv = st.revDraft, th = st.thrDraft;
    host.innerHTML = `<div class="rev">
      <div class="rev-top">
        <div class="rev-sum">${rated.length ? `<b>${avg}</b><span class="rev-stars">${stars(avg)}</span><span class="small">${rated.length} rating${rated.length === 1 ? "" : "s"}${rows.length > rated.length ? ` · ${rows.length} review${rows.length === 1 ? "" : "s"}` : ""}</span>` : `<span class="small">No reviews yet — be the first.</span>`}</div>
        <span class="grow"></span>
        <div class="seg sm rev-sort" role="group" aria-label="Sort reviews">${[["top", "Top"], ["new", "New"], ["helpful", "Helpful"]].map(([k, l]) => `<button type="button" data-sort="${k}" class="${st.sort === k ? "on" : ""}" aria-pressed="${st.sort === k}">${l}</button>`).join("")}</div>
        <button class="btn sm gold" type="button" data-act="newrev" aria-expanded="${st.revOpen}">${ICON.pencil} Write a review</button>
      </div>
      <div class="rev-note small">${ICON.eye} Spoilers hidden until chapter <b>${esc(progLabel)}</b>.</div>
      ${st.revOpen ? `<div class="rev-form" id="revForm">
        <div class="rev-rate" role="group" aria-label="Your rating">${[1, 2, 3, 4, 5].map(n => `<button type="button" class="rev-star${n <= rv.rating ? " on" : ""}" data-star="${n}" aria-label="${n} star${n === 1 ? "" : "s"}">${ICON.star}</button>`).join("")}<b id="revRateVal">${rv.rating ? rv.rating + " of 5" : "No rating"}</b></div>
        <input class="rev-inp" id="revTitle" type="text" value="${esc(rv.title)}" placeholder="Headline (optional)" maxlength="120" aria-label="Review headline" autocomplete="off">
        <textarea class="rev-inp" id="revBody" rows="4" placeholder="What did you think?" aria-label="Your review">${esc(rv.body)}</textarea>
        <div class="rev-spoilerrow">${spoilerPicker("rev", false)}</div>
        ${st.errType === "rev" && st.err ? `<p class="errline rev-err" role="alert">${esc(st.err)}</p>` : ""}
        <div class="row tight rev-formrow">
          <span class="small">Posting as <b>${esc(name || "reader")}</b></span>
          <span class="grow"></span>
          <button class="icobtn sm" type="button" id="revAttach" title="Attach an image" aria-label="Attach an image">${ICON.paperclip}</button>
          <button class="btn sm ghost" type="button" data-act="cancelrev">Cancel</button>
          <button class="btn sm gold" type="button" id="revPost">Post review</button>
        </div>
      </div>` : ""}
      <div class="rev-list">${rows.map(r => reviewHtml(r, st.revealed.has(r.id) ? { hidden: false } : gate(r, prog))).join("") || `<p class="small rev-empty">No reviews yet.</p>`}</div>

      <div class="rev-discuss">
        <div class="rev-dhead"><b>${ICON.message} Discussion</b><span class="count">${threads.length}</span><span class="grow"></span><button class="btn sm ghost" type="button" data-act="newthr" aria-expanded="${st.thrOpen}">${ICON.plus} New thread</button></div>
        ${st.thrOpen ? `<div class="rev-form" id="thrForm">
          <input class="rev-inp" id="thrTitle" type="text" value="${esc(th.title)}" placeholder="Thread title" maxlength="140" aria-label="Thread title" autocomplete="off">
          <textarea class="rev-inp" id="thrBody" rows="3" placeholder="Start the discussion…" aria-label="First post">${esc(th.body)}</textarea>
          <div class="rev-spoilerrow">${spoilerPicker("thr", false)}</div>
          ${st.errType === "thr" && st.err ? `<p class="errline rev-err" role="alert">${esc(st.err)}</p>` : ""}
          <div class="row tight rev-formrow"><span class="small">Posting as <b>${esc(name || "reader")}</b></span><span class="grow"></span><button class="icobtn sm" type="button" id="thrAttach" title="Attach an image" aria-label="Attach an image">${ICON.paperclip}</button><button class="btn sm ghost" type="button" data-act="cancelthr">Cancel</button><button class="btn sm gold" type="button" id="thrPost">${ICON.send} Post thread</button></div>
        </div>` : ""}
        <div class="rev-list">${threads.map(threadHtml).join("") || `<p class="small rev-empty">No threads yet.</p>`}</div>
      </div>
    </div>`;
    wireSpoiler("rev"); wireSpoiler("thr"); wireSpoiler("rep");
    const wireAttach = (btnId, inpId, key) => {
      const btn = $("#" + btnId, host), inp = $("#" + inpId, host);
      if (!btn || !inp) return;
      attachMediaPicker(btn, rec => {
        const md = `![${(rec.alt || "image").replace(/[[\]]/g, "")}](${mediaToken(rec)})`;
        st[key] = (String(st[key] || "").trim() + (String(st[key] || "").trim() ? " " : "") + md).slice(0, 4000);
        inp.value = st[key];
        inp.focus();
        toast("Image attached — saved on this device.");
      });
    };
    wireAttach("revAttach", "revBody", "revDraft");
    wireAttach("thrAttach", "thrBody", "thrDraft");
    wireAttach("repAttach", "repBody", "repDraft");
    try { opts.onCount && opts.onCount(rows.length + threads.length); } catch (e) { /* noop */ }
  }

  const fail = (res, type) => {
    st.errType = type; st.err = "";
    if (!res || !res.error) return false;
    if (res.error === "moderation") st.err = "That wording trips the moderation filter — rephrase it.";
    else if (res.error === "rate") st.err = res.reason === "slow" ? "Too fast — wait a few seconds before posting again." : "Too many posts this hour — try again later.";
    else if (res.error === "title") st.err = "Give the thread a title.";
    else if (res.error === "empty") st.err = "Write a few words first.";
    else if (res.error === "locked") st.err = "This thread is locked.";
    else st.err = "Couldn't post that.";
    toast(st.err, true);
    return true;
  };

  host.oninput = e => {
    const t = e.target;
    if (t.id === "revTitle") st.revDraft.title = t.value;
    else if (t.id === "revBody") st.revDraft.body = t.value;
    else if (t.id === "thrTitle") st.thrDraft.title = t.value;
    else if (t.id === "thrBody") st.thrDraft.body = t.value;
    else if (t.id === "repBody") st.repDraft = t.value;
  };
  host.onkeydown = e => {
    if (e.key !== "Enter" || e.shiftKey) return;
    if (e.target.id === "revTitle") { e.preventDefault(); const b = $("#revPost", host); if (b) b.click(); }
    else if (e.target.id === "thrTitle") { e.preventDefault(); const b = $("#thrPost", host); if (b) b.click(); }
  };

  host.onclick = async e => {
    const t = e.target;
    const sortBtn = t.closest("[data-sort]");
    if (sortBtn) { st.sort = sortBtn.dataset.sort; paint(); return; }
    const star = t.closest("[data-star]");
    if (star) { st.revDraft.rating = Number(star.dataset.star) || 0; paint(); const ta = $("#revBody", host); return; }
    const rvBtn = t.closest("[data-reveal]");
    if (rvBtn) { st.revealed.add(rvBtn.dataset.reveal); paint(); return; }
    const hp = t.closest("[data-help]");
    if (hp) { await comm.toggleHelpful(hp.dataset.help, viewerId()); paint(); return; }
    const dr = t.closest("[data-delrev]");
    if (dr) {
      confirmDialog("Delete this review?", "It is removed from this browser for good.", async () => { await comm.removeReview(dr.dataset.delrev, null); paint(); toast("Review deleted"); }, "Delete");
      return;
    }
    const rp = t.closest("[data-reprev]");
    if (rp) {
      await comm.report("review", rp.dataset.reprev, "reported by " + viewerId(), viewerId());
      toast("Reported — kept with the reports in this browser"); return;
    }
    const dp = t.closest("[data-delpost]");
    if (dp) {
      const th = dp.closest("[data-thr]"); if (!th) return;
      await comm.removePost(th.dataset.thr, dp.dataset.delpost, authorName());
      paint(); return;
    }
    /* form submit buttons */
    if (t.closest("#revPost")) {
      const d = st.revDraft;
      const body = String(d.body || "").trim(), title = String(d.title || "").trim(), rating = Number(d.rating) || 0;
      if (!body && !rating) { st.errType = "rev"; st.err = "Write a few words or pick a rating."; toast(st.err, true); paint(); return; }
      if (tooFast()) { st.errType = "rev"; st.err = "Too fast — wait a few seconds before posting again."; toast(st.err, true); paint(); return; }
      const res = await comm.addReview(itemKey, { author: authorName(), rating, title, body, ...spoilVal("rev"), history: postTimes });
      if (fail(res, "rev")) { paint(); return; }
      notePost(); st.revOpen = false; st.err = ""; st.revDraft = { rating: 0, title: "", body: "" }; paint(); toast("Review posted");
      return;
    }
    if (t.closest("#thrPost")) {
      const d = st.thrDraft;
      if (tooFast()) { st.errType = "thr"; st.err = "Too fast — wait a few seconds before posting again."; toast(st.err, true); paint(); return; }
      const res = await comm.addThread(itemKey, { author: authorName(), title: String(d.title || "").trim(), body: String(d.body || ""), ...spoilVal("thr"), history: postTimes });
      if (fail(res, "thr")) { paint(); return; }
      notePost(); st.thrOpen = false; st.err = ""; st.thrDraft = { title: "", body: "" }; st.threadId = res.thread.id; paint(); toast("Thread posted");
      return;
    }
    const act = t.closest("[data-act]");
    if (!act) return;
    const a = act.dataset.act, id = act.dataset.id;
    if (a === "newrev") { st.revOpen = !st.revOpen; st.err = ""; st.errType = ""; paint(); const ta = $("#revBody", host); if (st.revOpen && ta) ta.focus(); return; }
    if (a === "cancelrev") { st.revOpen = false; st.err = ""; paint(); return; }
    if (a === "newthr") { st.thrOpen = !st.thrOpen; st.err = ""; st.errType = ""; paint(); const ti = $("#thrTitle", host); if (st.thrOpen && ti) ti.focus(); return; }
    if (a === "cancelthr") { st.thrOpen = false; st.err = ""; paint(); return; }
    if (a === "open-thread") { st.threadId = st.threadId === id ? "" : id; st.repDraft = ""; paint(); return; }
    if (a === "lock") { await comm.lockThread(id, authorName()); paint(); return; }
    if (a === "rmthread") {
      confirmDialog("Delete this thread?", "Every post in it goes too.", async () => { await comm.removeThread(id, null); st.threadId = ""; paint(); toast("Thread deleted"); }, "Delete");
      return;
    }
    if (a === "reply") {
      if (tooFast()) { toast("Too fast — wait a few seconds before posting again.", true); return; }
      const res = await comm.addPost(id, { author: authorName(), body: st.repDraft, ...spoilVal("rep"), history: postTimes });
      if (fail(res, "rep")) { paint(); return; }
      notePost(); st.repDraft = ""; st.revealed.add(res.post.id); paint(); return;
    }
  };

  paint();
  return { paint, refresh: paint, stats: () => comm.stats() };
}
