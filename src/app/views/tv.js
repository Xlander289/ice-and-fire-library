/* views/tv.js — Seasons, episodes, episode detail. */
import { esc, href, lib, seasonData, $, $$ } from "../core.js";
import { ICON, pageHead, emptyBox, chip } from "../ui.js";
import { seasonArt, placeArt, artImg } from "../art.js";
import { buildFilterBar, tagsOf, matchItem, tagRow, loadUserTags, allEpisodes } from "../tags.js";

const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII"];

export async function tvView(root) {
  const L = await lib();
  const seasons = L.gameOfThrones.seasons;
  root.innerHTML = pageHead("Seasons & Episodes", "8 seasons · 73 episodes")
    + `<div id="tvFilterBar"></div>
       <div id="epResults"></div>
       <details class="acc pageacc" id="seasonsAcc" open><summary><span>All seasons</span><span class="count">${seasons.length}</span></summary><div class="accbody"><div id="seasonGrid" class="grid cards">${seasons.map(s => `
         <a class="card click scard" href="${href("tv", s.season)}">
           <div class="sthumb">${artImg(seasonArt(s.season), { alt: "" })}</div>
           <div class="body">
             <div class="row tight" style="margin-bottom:4px"><span class="badge gold">Season ${s.season}</span><span class="badge">${s.episodes} episodes</span></div>
             <h3 style="margin:8px 0 4px">${esc(s.basedOn || "Season " + s.season)}</h3>
             <p class="small" style="margin:0">${esc((s.titles || []).slice(0, 3).join(" · "))}${(s.titles || []).length > 3 ? " …" : ""}</p>
           </div>
         </a>`).join("")}</div></div></details>`;

  const resEl = $("#epResults", root), gridEl = $("#seasonGrid", root);
  await loadUserTags();
  const bar = await buildFilterBar($("#tvFilterBar", root), {
    placeholder: "Search episodes or add #tags — e.g. #season 1, #finale, …", scope: "episode",
    onChange: () => apply(),
  });
  let eps = null, run = 0;
  async function apply() {
    const my = ++run;
    const st = bar.state();
    if (!st.tags.length && !st.texts.length) { resEl.innerHTML = ""; gridEl.hidden = false; return; }
    if (!eps) { resEl.innerHTML = `<p class="loading"><span class="spinner"></span>Loading all episodes…</p>`; eps = await allEpisodes(); }
    if (my !== run) return;
    const hits = eps.filter(e => matchItem(st, tagsOf("episode", e), [e.title, e.code, e.directedBy, e.writtenBy, (e.sceneCharacters || []).join(" "), e.description, "season " + e.season].join(" ")));
    gridEl.hidden = true;
    resEl.innerHTML = hits.length
      ? `<p class="small" style="margin-bottom:8px">${hits.length} episode${hits.length > 1 ? "s" : ""} match</p><div class="epgrid">${hits.map(epCard).join("")}</div>`
      : emptyBox("No episodes match that filter.", `<button class="btn sm ghost" type="button" data-clear>Clear filter</button>`);
    const c = resEl.querySelector("[data-clear]"); if (c) c.onclick = () => bar.clear();
  }
  apply();
}

function epCard(e) {
  const code = e.code || `S${e.season}E${e.episode}`;
  return `<a class="epcard" href="${href("tv", e.season, e.episode)}">
    <span class="epleft"><span class="epthumb">${artImg(seasonArt(e.season), { alt: "" })}</span><span class="code">${esc(code)}</span></span>
    <span><h3>${esc(e.title)}</h3>
      <span class="meta">${esc([e.airDate, e.directedBy ? "dir. " + e.directedBy : "", e.usViewersMillions ? e.usViewersMillions + "M viewers" : ""].filter(Boolean).join(" · "))}</span>
      <p>${esc(e.description || "")}</p></span>
  </a>`;
}

export async function seasonView(root, segs) {
  const n = Number(segs[1]);
  const s = await seasonData(n);
  root.innerHTML = `<a class="btn ghost sm" href="${href("tv")}" style="margin-bottom:14px">${ICON.back} All seasons</a>
    ${pageHead(`Season ${n} — ${ROMAN[n] || n}`, [s.basedOn ? "Based on " + s.basedOn : "", `${(s.episodes || []).length} episodes`].filter(Boolean).join(" · "))}
    <div class="sbanner">${artImg(seasonArt(n), { alt: "Season " + n, eager: true })}</div>
    <div class="epgrid">${(s.episodes || []).map(epCard).join("")}</div>`;
}

export async function episodeView(root, segs) {
  const n = Number(segs[1]), num = Number(segs[2]);
  const s = await seasonData(n);
  const eps = s.episodes || [];
  const i = eps.findIndex(e => e.episode === num);
  const e = eps[i] ? { ...eps[i], season: eps[i].season || n, _finale: i === eps.length - 1 } : null;
  if (!e) { root.innerHTML = emptyBox("That episode doesn't exist."); return; }
  const prev = eps[i - 1], next = eps[i + 1];
  const ask = `Recap season ${n} episode ${e.episode}, "${e.title}", and explain how it differs from the books.`;

  root.innerHTML = `
  <div class="row" style="margin-bottom:14px">
    <a class="btn ghost sm" href="${href("tv", n)}">${ICON.back} Season ${n}</a>
    <span class="grow"></span>
    ${prev ? `<a class="btn ghost sm" href="${href("tv", n, prev.episode)}">← ${esc(prev.code || "E" + prev.episode)}</a>` : ""}
    ${next ? `<a class="btn ghost sm" href="${href("tv", n, next.episode)}">${esc(next.code || "E" + next.episode)} →</a>` : ""}
  </div>
  <div class="panelbox" style="padding:22px">
    <p class="small" style="color:var(--gold);letter-spacing:.12em">${esc(e.code || `S${n}E${e.episode}`)} · SEASON ${n}${ROMAN[n] ? " · " + ROMAN[n] : ""}</p>
    <h1 style="margin:6px 0 10px">${esc(e.title)}</h1>
    <div class="row tight" style="margin-bottom:10px">
      ${e.airDate ? `<span class="badge">${esc(e.airDate)}</span>` : ""}
      ${e.usViewersMillions ? `<span class="badge">${esc(e.usViewersMillions)}M US viewers</span>` : ""}
      ${e.sceneCount ? `<span class="badge">${esc(e.sceneCount)} scenes</span>` : ""}
    </div>
    <div id="epTags" style="margin-bottom:14px"></div>
    <p style="color:var(--text2);max-width:72ch">${esc(e.description || "")}</p>
    <dl class="kv" style="margin:16px 0">
      ${e.directedBy ? `<dt>Directed by</dt><dd>${esc(e.directedBy)}</dd>` : ""}
      ${e.writtenBy ? `<dt>Written by</dt><dd>${esc(e.writtenBy)}</dd>` : ""}
      ${e.openingSequenceLocations && e.openingSequenceLocations.length ? `<dt>Opening credits</dt><dd>${esc(e.openingSequenceLocations.join(", "))}</dd>` : ""}
      ${e.sceneLocations && e.sceneLocations.length ? `<dt>Locations</dt><dd>${esc(e.sceneLocations.join(", "))}</dd>` : ""}
    </dl>
    ${(e.sceneCharacters || []).length ? `<details class="acc" style="margin-top:18px"><summary><span>Characters in this episode</span><span class="count">${e.sceneCharacters.length}</span></summary><div class="accbody"><div class="chips">${e.sceneCharacters.map(c => chip(c, "ice")).join("")}</div></div></details>` : ""}
    <div class="row" style="margin-top:20px">
      <a class="btn gold" href="${href("ask")}?q=${encodeURIComponent(ask)}">${ICON.spark} Ask about this episode</a>
      ${e.fandomUrl ? `<a class="btn ghost sm" href="${esc(e.fandomUrl)}" target="_blank" rel="noopener">Fandom wiki ${ICON.external}</a>` : ""}
      ${e.wikipediaUrl ? `<a class="btn ghost sm" href="${esc(e.wikipediaUrl)}" target="_blank" rel="noopener">Wikipedia ${ICON.external}</a>` : ""}
      ${e.imdbLink ? `<a class="btn ghost sm" href="${esc(e.imdbLink)}" target="_blank" rel="noopener">IMDb ${ICON.external}</a>` : ""}
    </div>
  </div>`;
  await loadUserTags();
  tagRow($("#epTags", root), "episode", e);
}
