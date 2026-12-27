/* fanfic-ui.js — the AO3-style tagging controls shared by the fanfiction sheets (post, new project,
   story settings, publish to the Network): a multi-fandom box (two or more = crossover), the rating
   picker, the free-form tag box (suggestions are canon ASOIAF/GOT tags, anything else can be typed) and
   the badge row that shows a work's rating / crossover state. */
import { esc } from "./core.js";
import { ICON } from "./ui.js";
import { tagFieldHtml, attachTagField } from "./tags.js";
import { FANDOMS, RATINGS, fandomName, fanficMeta, ratingLabel, ratingShort, isNsfwRating, suggestFanficTags, fandomLine } from "./fanfic-tags.js";

const FANDOM_SUGGEST = FANDOMS.map(f => ({ tag: f[0], n: "Fandom" }));
/** Suggestions for a fandom box: canon fandoms first, then anything else the resolver knows. */
function suggestFandom(q) {
  const nq = String(q || "").toLowerCase().replace(/^#+/, "");
  if (!nq) return [];
  const starts = FANDOM_SUGGEST.filter(f => f.tag.startsWith(nq));
  const has = FANDOM_SUGGEST.filter(f => !f.tag.startsWith(nq) && f.tag.includes(nq));
  const extra = suggestFanficTags(nq).filter(s => !FANDOM_SUGGEST.some(f => f.tag === s.tag)).slice(0, 3);
  return [...starts, ...has, ...extra].slice(0, 8);
}

export function fandomFieldHtml(id, { placeholder = "Add a fandom…" } = {}) {
  return `<div class="field tf-field"><span>Fandoms <i class="tf-hint">2+ = crossover</i></span>${tagFieldHtml({ id, label: "Fandoms", placeholder })}</div>`;
}
export function attachFandomField(el, opts = {}) {
  return attachTagField(el, { suggest: suggestFandom, ...opts });
}
export function attachFreeTags(el) {
  return attachTagField(el, { suggest: q => suggestFanficTags(q) });
}
/** "a, b" (tag values) → "A Song of Ice and Fire, House of the Dragon (TV)" for records and the Network. */
export function fandomsToNames(tags) {
  return [...new Set((tags || []).map(t => fandomName(t)).filter(Boolean))].join(", ");
}

export function ratingOptionsHtml(cur) {
  return RATINGS.map(([v, l]) => `<option value="${esc(v)}"${v === (cur || "") ? " selected" : ""}>${esc(l)}</option>`).join("");
}
/** A segmented rating picker (AO3's five ratings) with the adult pair marked. */
export function ratingSegHtml(id, cur) {
  const c = RATINGS.some(r => r[0] === cur) ? (cur || "") : "";
  return `<div class="seg sm rating-seg" id="${id}" role="group" aria-label="Rating">${RATINGS.map(([v, l]) => `<button type="button" data-r="${esc(v)}" class="${v === c ? "on" : ""}${isNsfwRating(v) ? " adult" : ""}" aria-pressed="${v === c}">${esc(v ? ratingShort(v) : "NR")} <span>${esc(l)}</span></button>`).join("")}</div>`;
}
/** Wires a ratingSegHtml: returns { value() } reading the pressed button. */
export function mountRatingSeg(seg) {
  if (!seg) return { value: () => "" };
  const first = seg.querySelector(".on");
  let cur = first ? (first.dataset.r || "") : "";
  seg.onclick = e => {
    const b = e.target.closest("[data-r]"); if (!b) return;
    cur = b.dataset.r || "";
    seg.querySelectorAll("[data-r]").forEach(x => { const on = x === b; x.classList.toggle("on", on); x.setAttribute("aria-pressed", String(on)); });
  };
  return { value: () => cur, set: v => { cur = RATINGS.some(r => r[0] === v) ? (v || "") : ""; seg.querySelectorAll("[data-r]").forEach(x => { const on = (x.dataset.r || "") === cur; x.classList.toggle("on", on); x.setAttribute("aria-pressed", String(on)); }); } };
}

/** Badge pills for a fanfic: rating (adult ones flagged) and crossover (fandoms listed). */
export function ratingBadge(item) {
  const m = fanficMeta(item);
  if (!m.rating) return m.nsfw ? `<span class="badge nsfw">${ICON.flame}${esc(m.level === 1 ? "Mature" : "NSFW")}</span>` : "";
  return `<span class="badge rate rate-${esc(m.rating)}${m.nsfw ? " nsfw" : ""}" title="${esc(ratingLabel(m.rating))}">${esc(ratingLabel(m.rating))}</span>`;
}
export function crossoverBadge(item) {
  const m = fanficMeta(item);
  return m.cross ? `<span class="badge xo" title="${esc(m.fandoms.join(" + "))}">Crossover</span>` : "";
}
export function fandomChips(item) {
  const m = fanficMeta(item);
  return m.fandoms.map(f => `<span class="pill fandom">${esc(f)}</span>`).join("");
}
export { fandomLine };
