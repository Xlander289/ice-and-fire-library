/* community.js — promoted from night/community/index.js. local-first reading circles: reviews and threads that live in your browser,
   with the one rule a fan community lives or dies by — never spoil past the reader's progress.
   No server: everything is a kv folder (or any { get,set,keys,delete } adapter).

   createCommunity(store) →
     await load()
     addReview(itemKey, { author, rating, title, body, spoiler, spoilerChapter })
     listReviews(itemKey, { sort: "top"|"new"|"helpful", viewer, progress })   ← spoilers redacted to [spoiler hidden]
     toggleHelpful(reviewId, user)
     addThread(itemKey, { author, title, body, spoiler, spoilerChapter })
     addPost(threadId, { author, body, spoiler, spoilerChapter })
     listThreads(itemKey, { progress, viewer, sort })
     getThread(id, { progress, viewer })
     removePost(threadId, postId, user) · removeReview(id, user) · removeThread(id, user)
     report(kind, id, reason, user) · stats()

   pure helpers: rankHot(), wilson(), sortList(), gate(), moderate(), sanitizeBody(), rateOk() */

export const HOT_DEFAULT = { gravity: 1.8, halfLifeHours: 36 };

/* ---------- ranking ---------- */
export function hotScore({ up = 0, down = 0, createdAt = 0 }, now = Date.now(), opts = {}) {
  const { gravity, halfLifeHours } = { ...HOT_DEFAULT, ...opts };
  const score = up - down;
  const ageH = Math.max(0, (now - createdAt) / 3600000);
  const decay = Math.pow(0.5, ageH / halfLifeHours);
  const sign = score >= 0 ? 1 : -1;
  return Math.round((sign * Math.log10(1 + Math.abs(score)) + score / Math.pow(ageH + 2, gravity)) * decay * 1000) / 1000;
}
/* Wilson score lower bound — the honest "best" sort for a handful of votes */
export function wilson(up = 0, down = 0, z = 1.96) {
  const n = up + down;
  if (!n) return 0;
  const p = up / n;
  const z2 = z * z;
  const centre = p + z2 / (2 * n);
  const margin = z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n);
  return Math.round(((centre - margin) / (1 + z2 / n)) * 10000) / 10000;
}
export function sortList(list, sort = "top", now = Date.now()) {
  const a = list.slice();
  if (sort === "new") return a.sort((x, y) => y.createdAt - x.createdAt);
  if (sort === "helpful") return a.sort((x, y) => (y.upvotes || 0) - (x.upvotes || 0) || y.createdAt - x.createdAt);
  if (sort === "score") return a.sort((x, y) => y.score - x.score || y.createdAt - x.createdAt);
  return a.sort((x, y) => hotScore({ up: (x.upvotes || 0) + (x.score || 0) * 0.5, down: x.downvotes || 0, createdAt: x.createdAt }, now) - hotScore({ up: (y.upvotes || 0) + (y.score || 0) * 0.5, down: y.downvotes || 0, createdAt: y.createdAt }, now));
}

/* ---------- moderation ---------- */
const BLOCK = [
  /\b(?:kill|hang|rape)\s+(?:yourself|urself)\b/i,
  /\b(?:n[i1]gg|f[a@]gg?)\w*\b/i,
  /\b(?:cp|csam|loli|shota)\b/i,
];
export function moderate(text) {
  const s = String(text || "");
  const hits = BLOCK.filter(re => re.test(s)).map(re => String(re).slice(0, 22));
  return { ok: !hits.length, hits };
}
export function sanitizeBody(text, max = 4000) {
  return String(text == null ? "" : text).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
}
/* simple flood control: at most `max` posts per window, and a gap between two of them */
export function rateOk(history = [], now = Date.now(), opts = {}) {
  const { minGapMs = 15000, maxPerHour = 12 } = opts;
  const t = (history || []).map(Number).filter(n => n > 0).sort((a, b) => a - b);
  const last = t[t.length - 1] || 0;
  const inHour = t.filter(x => now - x < 3600000).length;
  if (last && now - last < minGapMs) return { ok: false, reason: "slow", waitMs: minGapMs - (now - last) };
  if (inHour >= maxPerHour) return { ok: false, reason: "hour", waitMs: 3600000 - (now - t[t.length - maxPerHour]) };
  return { ok: true };
}

/* ---------- spoiler gate ---------- */
/* progress = chapter index the reader has reached on that item (or -1 when unknown).
   A spoiler is only ever shown once the reader is at or past the chapter it spoils. */
export function gate(post, progress) {
  if (!post) return { hidden: false };
  if (!post.spoiler && !(post.spoilerChapter > 0)) return { hidden: false };
  const at = Number(progress);
  const need = Math.max(1, Number(post.spoilerChapter) || 1);
  if (!Number.isFinite(at) || at < 0) return { hidden: true, reason: "unknown-progress", need, body: `Spoiler — shown after chapter ${need}` };
  if (at + 1 < need) return { hidden: true, reason: "too-early", need, body: `Spoiler for chapter ${need} — you are on chapter ${at + 1}` };
  return { hidden: false };
}

/* ---------- store-backed community ---------- */
export function createCommunity(store, opts = {}) {
  const now = opts.now || (() => Date.now());
  const uid = opts.uid || (() => Math.random().toString(36).slice(2, 10));
  const reviews = new Map(), threads = new Map(), reports = [];
  const cap = (s, n) => String(s || "").slice(0, n);
  const key = id => "comm:" + id;

  async function put(kind, obj) { await store.set(key(kind + ":" + obj.id), JSON.parse(JSON.stringify(obj))); }
  async function del(kind, id) { await store.delete(key(kind + ":" + id)); }

  const api = {
    async load() {
      reviews.clear(); threads.clear(); reports.length = 0;
      for (const k of await store.keys()) {
        if (!String(k).startsWith("comm:")) continue;
        const v = await store.get(k);
        if (!v) continue;
        if (v.kind === "review") reviews.set(v.id, v);
        else if (v.kind === "thread") threads.set(v.id, v);
        else if (v.kind === "report") reports.push(v);
      }
      return api;
    },

    /* ----- reviews ----- */
    async addReview(itemKey, r = {}) {
      const body = sanitizeBody(r.body);
      const m = moderate(body + " " + (r.title || ""));
      if (!m.ok) return { error: "moderation", hits: m.hits };
      if (body.length < 2 && !(Number(r.rating) >= 1)) return { error: "empty" };
      const rl = rateOk(r.history || [], now());
      if (!rl.ok) return { error: "rate", ...rl };
      const rev = {
        kind: "review", id: uid(), itemKey: String(itemKey), author: cap(r.author || "reader", 40),
        rating: Math.max(0, Math.min(5, Math.round(Number(r.rating) || 0))), title: cap(sanitizeBody(r.title, 120), 120), body,
        spoiler: !!r.spoiler, spoilerChapter: Math.max(0, Number(r.spoilerChapter) || 0),
        upvotes: 0, downvotes: 0, voters: [], createdAt: now(), editedAt: 0,
      };
      reviews.set(rev.id, rev); await put("review", rev);
      return { review: rev };
    },
    listReviews(itemKey, o = {}) {
      const progress = o.progress;
      const list = [...reviews.values()].filter(r => r.itemKey === String(itemKey)).map(r => {
        const g = gate(r, progress);
        return { ...r, hidden: g.hidden, hint: g.body || "", body: g.hidden ? "" : r.body, title: g.hidden ? "" : r.title, upvotes: (r.voters || []).filter(v => v.v === 1).length, downvotes: (r.voters || []).filter(v => v.v === -1).length, mine: o.viewer ? (r.voters || []).some(v => v.u === o.viewer) : false, isMine: o.viewer && r.author === o.viewer };
      });
      const sorted = sortList(list.map(r => ({ ...r, score: r.rating - 2.5 })), o.sort || "top", now());
      return sorted.map(({ score, ...r }) => r);
    },
    async toggleHelpful(id, user) {
      const r = reviews.get(String(id)); if (!r) return null;
      const u = String(user || "anon");
      r.voters = r.voters || [];
      const at = r.voters.findIndex(v => v.u === u && v.v === 1);
      if (at >= 0) r.voters.splice(at, 1); else r.voters.push({ u, v: 1 });
      await put("review", r);
      return { upvotes: r.voters.filter(v => v.v === 1).length, mine: at < 0 };
    },
    async removeReview(id, user) {
      const r = reviews.get(String(id)); if (!r) return false;
      if (user != null && r.author !== user) return false;
      reviews.delete(String(id)); await del("review", r.id); return true;
    },

    /* ----- threads ----- */
    async addThread(itemKey, t = {}) {
      const body = sanitizeBody(t.body);
      const m = moderate(body + " " + (t.title || ""));
      if (!m.ok) return { error: "moderation", hits: m.hits };
      if (!String(t.title || "").trim()) return { error: "title" };
      const rl = rateOk(t.history || [], now()); if (!rl.ok) return { error: "rate", ...rl };
      const author = cap(t.author || "reader", 40);
      const th = {
        kind: "thread", id: uid(), itemKey: String(itemKey), title: cap(sanitizeBody(t.title, 140), 140), author,
        pinned: !!t.pinned, locked: false, createdAt: now(), voters: [],
        posts: [{ id: uid(), author, body, spoiler: !!t.spoiler, spoilerChapter: Math.max(0, Number(t.spoilerChapter) || 0), createdAt: now() }],
      };
      threads.set(th.id, th); await put("thread", th);
      return { thread: th };
    },
    async addPost(threadId, p = {}) {
      const th = threads.get(String(threadId)); if (!th) return { error: "missing" };
      if (th.locked) return { error: "locked" };
      const body = sanitizeBody(p.body); const m = moderate(body);
      if (!m.ok) return { error: "moderation", hits: m.hits };
      if (body.length < 1) return { error: "empty" };
      const rl = rateOk(p.history || [], now()); if (!rl.ok) return { error: "rate", ...rl };
      const post = { id: uid(), author: cap(p.author || "reader", 40), body, spoiler: !!p.spoiler, spoilerChapter: Math.max(0, Number(p.spoilerChapter) || 0), createdAt: now() };
      th.posts.push(post); await put("thread", th);
      return { post };
    },
    _viewThread(th, o = {}) {
      const posts = th.posts.map(p => { const g = gate(p, o.progress); return { ...p, hidden: g.hidden, hint: g.body || "", body: g.hidden ? "" : p.body }; });
      return { ...th, posts, postCount: th.posts.length, visibleCount: posts.filter(p => !p.hidden).length, upvotes: (th.voters || []).filter(v => v.v === 1).length, upvoted: o.viewer ? (th.voters || []).some(v => v.u === o.viewer) : false };
    },
    getThread(id, o = {}) { const th = threads.get(String(id)); return th ? api._viewThread(th, o) : null; },
    listThreads(itemKey, o = {}) {
      const list = [...threads.values()].filter(t => t.itemKey === String(itemKey)).map(t => api._viewThread(t, o));
      const sorted = sortList(list, o.sort || "top", now());
      return sorted.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
    },
    async toggleThreadVote(id, user, v = 1) {
      const th = threads.get(String(id)); if (!th) return null;
      const u = String(user || "anon"); th.voters = th.voters || [];
      const at = th.voters.findIndex(x => x.u === u);
      if (at >= 0 && th.voters[at].v === v) th.voters.splice(at, 1); else if (at >= 0) th.voters[at].v = v; else th.voters.push({ u, v });
      await put("thread", th);
      return { up: th.voters.filter(x => x.v === 1).length, down: th.voters.filter(x => x.v === -1).length };
    },
    async removePost(threadId, postId, user) {
      const th = threads.get(String(threadId)); if (!th) return false;
      const at = th.posts.findIndex(p => p.id === String(postId)); if (at < 0) return false;
      if (user != null && th.posts[at].author !== user && th.author !== user) return false;
      th.posts.splice(at, 1); await put("thread", th); return true;
    },
    async lockThread(threadId, user) {
      const th = threads.get(String(threadId)); if (!th) return false;
      if (user != null && th.author !== user) return false;
      th.locked = !th.locked; await put("thread", th); return th.locked;
    },
    async removeThread(id, user) {
      const th = threads.get(String(id)); if (!th) return false;
      if (user != null && th.author !== user) return false;
      threads.delete(String(id)); await del("thread", th.id); return true;
    },

    /* ----- reports ----- */
    async report(kind, id, reason, user) {
      const rep = { kind: "report", id: uid(), targetKind: kind, target: String(id), reason: cap(sanitizeBody(reason, 300), 300), by: cap(user || "anon", 40), createdAt: now() };
      reports.push(rep); await put("report", rep); return rep;
    },
    reports: () => reports.slice(),

    stats() {
      const rs = [...reviews.values()], ts = [...threads.values()];
      const posts = ts.reduce((n, t) => n + t.posts.length, 0);
      const avg = rs.length ? Math.round((rs.reduce((n, r) => n + r.rating, 0) / rs.length) * 100) / 100 : 0;
      return { reviews: rs.length, threads: ts.length, posts, reports: reports.length, avgRating: avg };
    },
  };
  return api;
}

/* a tiny in-memory store with the IndexedDB key-value store folder shape, for tests and offline previews */
export function memoryStore(seed = {}) {
  const m = new Map(Object.entries(seed));
  return { get: async k => (m.has(k) ? m.get(k) : undefined), set: async (k, v) => { m.set(k, v); }, delete: async k => { m.delete(k); }, keys: async () => [...m.keys()], _map: m };
}
