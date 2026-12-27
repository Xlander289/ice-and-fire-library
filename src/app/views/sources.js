/* views/sources.js — provenance, overview, further listening. */
import { esc, lib, sourcesData, jopt, D } from "../core.js";
import { ICON, pageHead } from "../ui.js";

export async function sourcesView(root) {
  const [L, data, media] = await Promise.all([lib(), sourcesData(), jopt(D + "ASOIAF/media/media.json")]);
  const links = (media && media.links) || [];
  const overview = [
    ["Books", "5 novels in full, The Winds of Winter previews, prequels and companions."],
    ["TV", "8 seasons, 73 episodes — dates, crew, viewership, summaries, cast."],
    ["Characters & houses", "2,100+ book characters, show cast, 444 houses."],
    ["Places", "227 seats and regions, plus the show's story regions."],
    ["Full text", "Novel text in each volume folder as Markdown — src/ASOIAF/Main_series/Vol_N_…/text/."],
    ["Books & reader", "The five main novels read in the reader (marked Available); import your own EPUB or TXT as a book, or write a fanfiction — uploads and stories stay in this browser."],
  ];
  root.innerHTML = pageHead("Sources")
    + `<details class="acc"><summary><span>What's in the library</span><span class="count">${overview.length}</span></summary><div class="accbody">
        <dl class="kv">${overview.map(([t, d]) => `<dt>${esc(t)}</dt><dd>${esc(d)}</dd>`).join("")}</dl>
      </div></details>`
    + (data ? `<details class="acc"><summary><span>Data sources</span><span class="count">${data.sources.length}</span></summary><div class="accbody">
        <div class="tablewrap"><table><thead><tr><th>Source</th><th>URL</th></tr></thead><tbody>${data.sources.map(s => `<tr><td>${esc(s.name)}</td><td><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.url)}</a></td></tr>`).join("")}</tbody></table></div>
      </div></details>` : "")
    + (links.length ? `<details class="acc"><summary><span>Further listening</span><span class="count">${links.length}</span></summary><div class="accbody"><div class="chips">${links.map(l => `<a class="chip" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)} ${ICON.external}</a>`).join("")}</div></div></details>` : "")
    + `<p class="small" style="margin-top:14px">Metadata and short wiki summaries · data built ${esc(String(L.generatedAt || "").slice(0, 10))}.</p>`;
}
