/* nsfw.js — the adult-content switch for fanfictions.
   Detection lives in fanfic-tags.js (nsfwInfo: rating + weighted tag words + prose scan + the author's own
   "Adult / Clean" override). Here: one switch — cfg `fanfic.nsfw` = hide (default, no key) | show —
   read by every surface (the Fanfictions dashboard, the Books "Fanfictions" group, tag results and
   the reader gate), plus the session-only set of works the reader has chosen to open.
   There is no blur: either adult works are held back, or the switch is on (it glows) and everything shows. */
import { cfg } from "./core.js";
import { ICON } from "./ui.js";
import { nsfwInfo } from "./fanfic-tags.js";

export const NSFW_KEY = "fanfic.nsfw";
export const NSFW_HINT_ON = "Adult stories are showing — click to hide them";
export const NSFW_HINT_OFF = "Adult stories are hidden — click to show everything";
/** Current mode: "hide" (default) | "show". Anything else (including an old "blur") means hide. */
export function nsfwMode() { return cfg.get(NSFW_KEY, "") === "show" ? "show" : "hide"; }
export const nsfwOn = () => nsfwMode() === "show";
/** Writes the switch ("hide" is the default and leaves no key behind). */
export function setNsfwMode(m) {
  cfg.set(NSFW_KEY, m === "show" ? "show" : undefined);
  return nsfwMode();
}
export function toggleNsfw() { return setNsfwMode(nsfwOn() ? "hide" : "show"); }

/* works the reader asked to open this session — a page reload forgets them */
const revealed = new Set();
export const nsfwRevealed = id => revealed.has(String(id));
export const nsfwReveal = id => { if (id !== undefined && id !== null && id !== "") revealed.add(String(id)); return true; };

/** Splits a list of works by the switch → { shown: [{ item, info }], hidden: [item], adult }.
    hide → adult works are left out; show → everything is listed. */
export function nsfwSplit(items, mode = nsfwMode()) {
  const shown = [], hidden = [];
  let adult = 0;
  for (const item of items || []) {
    const info = nsfwInfo(item);
    if (info.nsfw) {
      adult++;
      if (mode !== "show") { hidden.push(item); continue; }
    }
    shown.push({ item, info });
  }
  return { shown, hidden, adult };
}

/** The one-line notice under a list when adult works are held back: "N adult stories hidden [Show]". */
export function nsfwNotice(hidden, mode = nsfwMode(), one = "story", many = "stories") {
  const n = Number(hidden) || 0;
  if (!n || mode === "show") return "";
  return `<div class="nsfwnote" role="status">${ICON.flame}<span>${n} adult ${n === 1 ? one : many} hidden</span><button class="btn sm ghost" type="button" data-nsfwshow>Show</button></div>`;
}

/** Why a work is adult, in a few words: "Explicit — rating and tags". */
export function nsfwWhyText(info) {
  const words = { rating: "rating", tag: "tags", text: "prose", author: "author" };
  const why = (info && info.why) || [];
  return info && info.label ? `${info.label} — ${why.map(w => words[w] || w).join(" + ") || "rating"}` : "";
}
