/* views/ref.js — Characters, Houses, Places. */
import { esc, href, searchIndex, bookCharacters, bookHouses, tvCharacters, placesData, tvPlacesData, $, $$, num } from "../core.js";
import { ICON, pageHead, emptyBox, chip, chunkList, avatarHtml } from "../ui.js";
import { tvArtMap, charArt, charArtByName, houseArt, placeArt, artImg } from "../art.js";
import { buildFilterBar, tagsOf, matchItem, tagRow, loadUserTags } from "../tags.js";

const BOOK_FOLDER = {
  1: ["ASOIAF/Main_series/Vol_1_-_A_Game_of_Thrones", "A Game of Thrones"],
  2: ["ASOIAF/Main_series/Vol_2_-_A_Clash_of_Kings", "A Clash of Kings"],
  3: ["ASOIAF/Main_series/Vol_3_-_A_Storm_of_Swords", "A Storm of Swords"],
  4: ["ASOIAF/Prequels/A_Knight_of_the_Seven_Kingdoms", "The Hedge Knight"],
  5: ["ASOIAF/Main_series/Vol_4_-_A_Feast_for_Crows", "A Feast for Crows"],
  6: ["ASOIAF/Prequels/A_Knight_of_the_Seven_Kingdoms", "The Sworn Sword"],
  7: ["ASOIAF/Prequels/A_Knight_of_the_Seven_Kingdoms", "The Mystery Knight"],
  8: ["ASOIAF/Main_series/Vol_5_-_A_Dance_with_Dragons", "A Dance with Dragons"],
  9: ["ASOIAF/Prequels/Fire_and_Blood", "The Princess and the Queen"],
  10: ["ASOIAF/Prequels/Fire_and_Blood", "The Rogue Prince"],
  11: ["ASOIAF/The_World_of_Ice_and_Fire", "The World of Ice & Fire"],
  12: ["ASOIAF/Prequels/A_Knight_of_the_Seven_Kingdoms", "A Knight of the Seven Kingdoms"],
};
const bookChip = id => { const b = BOOK_FOLDER[id]; return b ? chip(b[1], "", href("books", b[0])) : ""; };
const acc = (inner, title, extra = "", open = false) =>
  `<details class="acc" ${open ? "open" : ""}><summary><span>${title}</span>${extra}</summary><div class="accbody">${inner}</div></details>`;

/* ---------- Characters ---------- */
export async function charactersView(root) {
  root.innerHTML = pageHead("Characters")
    + `<div id="charFilterBar"></div>
      <div class="row" style="margin:-4px 0 12px">
        <div class="seg" id="charSeg" role="tablist">
          <button data-m="all" class="on">Book</button><button data-m="pov">POV</button><button data-m="tv">TV cast</button>
        </div>
        <p class="small" id="charCount" style="margin:0"></p>
      </div>
      <div id="castWrap"></div>
      <details class="acc pageacc" id="charsAcc" open><summary><span>Book characters</span><span class="count" id="bookCharCount"></span></summary><div class="accbody"><div class="grid cards" id="charGrid"></div></div></details>`;

  const [idx, tv] = await Promise.all([searchIndex(), tvCharacters().catch(() => [])]);
  const chars = idx.chars;
  const tvMap = tvArtMap(tv);
  const grid = $("#charGrid", root), tvWrap = $("#castWrap", root);
  let head = $("#charsAcc", root);
  let mode = "all";
  await loadUserTags();
  const bar = await buildFilterBar($("#charFilterBar", root), {
    placeholder: "Search characters — a name, an alias, or #tags like #pov, #stark, …", scope: "character",
    onChange: () => draw(),
  });

  tvWrap.innerHTML = acc(`<div class="grid auto" id="castGrid">${tv.map((c, i) => `<a class="card click" href="${href("characters", "tv", i)}">
      <div class="ptile">${artImg(c.img ? { src: c.img, w: 240, h: 360, photo: true } : charArtByName(c.name, tvMap), { alt: c.name || "" })}</div>
      <div class="body"><h3>${esc(c.name)}</h3><p class="small" style="margin:0">${esc(c.actorName || "")}</p></div></a>`).join("")}</div>`,
    "Game of Thrones cast", `<span class="count">${tv.length}</span>`);

  const draw = () => {
    const st = bar.state();
    const hasQuery = st.tags.length + st.texts.length > 0;
    const hay = c => (c.n + " " + (c.a || []).join(" ") + " " + (c.c || "") + " " + (c.h || []).join(" ")).toLowerCase();
    const list = chars.filter(c => (mode !== "pov" || (c.pov || []).length) && (!hasQuery || matchItem(st, tagsOf("character", c), hay(c))));
    $("#charCount", root).textContent = `${num(chars.length)} book characters · ${tv.length} in the show`;
    const tvMode = mode === "tv";
    head.hidden = tvMode; grid.hidden = tvMode; tvWrap.hidden = !tvMode;
    if (tvMode) {
      const accEl = tvWrap.querySelector("details");
      if (accEl && st.texts.length) accEl.open = true;
      tvWrap.querySelectorAll("#castGrid .card").forEach(el => el.hidden = st.texts.length > 0 && !st.texts.every(t => el.textContent.toLowerCase().includes(t)));
      return;
    }
    $("#bookCharCount", root).textContent = num(list.length);
    if (!list.length) {
      grid.innerHTML = emptyBox("No characters match that filter.", `<button class="btn sm ghost" type="button" data-clear>Clear filter</button>`);
      const clr = $("#charGrid [data-clear]", root); if (clr) clr.onclick = () => bar.clear();
      return;
    }
    chunkList(grid, list, c => `<a class="card click minicard" href="${href("characters", c.i)}">
        ${avatarHtml(c.n, charArt(c, tvMap).src)}
        <span class="grow" style="min-width:0"><b>${esc(c.n)}</b> ${(c.pov || []).length ? `<span class="badge gold">POV</span>` : ""}
          <div class="small" style="margin-top:2px">${esc([(c.a || []).filter(a => a !== c.n).slice(0, 2).join(", "), c.c, (c.h || [])[0]].filter(Boolean).join(" · "))}</div>
        </span></a>`, { chunk: 60 });
  };
  $$("#charSeg button", root).forEach(b => b.onclick = () => { $$("#charSeg button", root).forEach(x => x.classList.toggle("on", x === b)); mode = b.dataset.m; draw(); });
  draw();
}

export async function tvCharacterView(root, segs) {
  const c = (await tvCharacters())[Number(segs[2])];
  if (!c) { root.innerHTML = emptyBox("Character not found."); return; }
  root.innerHTML = `<a class="btn ghost sm" href="${href("characters")}" style="margin-bottom:14px">${ICON.back} Characters</a>
    <div class="detailhead char">
      <div class="card" style="overflow:hidden">${artImg(c.img ? { src: c.img, w: 240, h: 360, photo: true } : charArtByName(c.name), { alt: c.name || "", cls: "partrait", eager: true })}</div>
      <div><h1>${esc(c.name)}</h1>
        <dl class="kv">
          ${c.title ? `<dt>Title</dt><dd>${esc(c.title)}</dd>` : ""}
          ${c.actorName ? `<dt>Played by</dt><dd>${esc(c.actorName)}</dd>` : ""}
          ${c.family ? `<dt>Family</dt><dd>${esc(c.family)}</dd>` : ""}
          ${c.houseName ? `<dt>House</dt><dd>${esc(c.houseName)}</dd>` : ""}
        </dl>
      </div></div>`;
}

export async function characterView(root, segs) {
  const id = Number(segs[1]);
  root.innerHTML = `<p class="loading"><span class="spinner"></span></p>`;
  const all = await bookCharacters();
  const c = all.find(x => x.id === id);
  if (!c) { root.innerHTML = emptyBox("Character not found."); return; }
  const tv = await tvCharacters().catch(() => []);
  const tvMap = tvArtMap(tv);
  const nm = (c.name || (c.aliases || [])[0] || "").toLowerCase();
  const tvm = tv.find(t => t.name.toLowerCase() === nm) || tv.find(t => (t.lastName && nm.endsWith(String(t.lastName).toLowerCase()) && nm.includes(String(t.firstName || " ").toLowerCase())));
  const name = c.name || (c.aliases || [])[0] || "Unknown";
  const ask = `Tell me about ${name} in A Song of Ice and Fire: who they are, their house, their story arc and their fate.`;
  const aliases = c.aliases || [];
  const aliasHtml = aliases.length ? (aliases.length > 5
    ? `<details class="acc"><summary><span>Also known as</span><span class="count">${aliases.length}</span></summary><div class="accbody" style="padding-top:10px"><div class="chips">${aliases.map(a => chip(a)).join("")}</div></div></details>`
    : `<p class="small">Also known as ${esc(aliases.join(", "))}</p>`) : "";
  root.innerHTML = `
  <a class="btn ghost sm" href="${href("characters")}" style="margin-bottom:14px">${ICON.back} Characters</a>
  <div class="detailhead char">
    <div class="card" style="overflow:hidden">${artImg(charArt(c, tvMap), { alt: name, cls: "partrait", eager: true })}</div>
    <div>
      <h1>${esc(name)}</h1>
      <div id="charTags"></div>
      ${aliasHtml}
      <dl class="kv" style="margin-top:12px">
        ${c.gender ? `<dt>Gender</dt><dd>${esc(c.gender)}</dd>` : ""}
        ${c.culture ? `<dt>Culture</dt><dd>${esc(c.culture)}</dd>` : ""}
        ${c.born ? `<dt>Born</dt><dd>${esc(c.born)}</dd>` : ""}
        ${c.died ? `<dt>Died</dt><dd>${esc(c.died)}</dd>` : ""}
        ${(c.titles || []).length ? `<dt>Titles</dt><dd>${esc(c.titles.join(", "))}</dd>` : ""}
        ${(c.allegianceNames || []).length ? `<dt>Allegiance</dt><dd><div class="chips">${c.allegiances.map((hid, i) => chip(c.allegianceNames[i] || "House", "", hid ? href("houses", hid) : "")).join("") || esc(c.allegianceNames.join(", "))}</div></dd>` : ""}
        ${c.father && c.father.name ? `<dt>Father</dt><dd>${esc(c.father.name)}</dd>` : ""}
        ${c.mother && c.mother.name ? `<dt>Mother</dt><dd>${esc(c.mother.name)}</dd>` : ""}
        ${c.spouse && c.spouse.name ? `<dt>Spouse</dt><dd>${esc(c.spouse.name)}</dd>` : ""}
        ${tvm ? `<dt>In the show</dt><dd>${esc([tvm.title, tvm.actorName ? "played by " + tvm.actorName : ""].filter(Boolean).join(" · "))}</dd>` : ""}
      </dl>
      ${((c.books || []).length || (c.povBooks || []).length) ? acc(
        `${(c.books || []).length ? `<div class="chips">${c.books.map(bookChip).join("")}</div>` : ""}
         ${(c.povBooks || []).length ? `<p class="small" style="margin:12px 0 6px"><b>POV chapters in</b></p><div class="chips">${c.povBooks.map(b => chip("POV · " + ((BOOK_FOLDER[b] || ["", String(b)])[1]), "gold", BOOK_FOLDER[b] ? href("books", BOOK_FOLDER[b][0]) : "")).join("")}</div>` : ""}`,
        "Appearances",
        `<span class="count">${[(c.books || []).length ? c.books.length + ((c.books || []).length === 1 ? " book" : " books") : "", (c.povBooks || []).length ? c.povBooks.length + " POV" : ""].filter(Boolean).join(" · ")}</span>`) : ""}
      <div class="row" style="margin-top:20px"><a class="btn gold" href="${href("ask")}?q=${encodeURIComponent(ask)}">${ICON.spark} Ask about ${esc(name)}</a></div>
    </div>
  </div>`;
  await loadUserTags();
  tagRow($("#charTags", root), "character", c);
}

/* ---------- Houses ---------- */
export async function housesView(root) {
  root.innerHTML = pageHead("Houses")
    + `<div id="houseFilterBar"></div>
       <details class="acc pageacc" id="housesAcc" open><summary><span>Noble houses</span><span class="count" id="houseCount"></span></summary><div class="accbody"><div class="grid cards" id="houseGrid"></div></div></details>`;
  const houses = await bookHouses();
  const grid = $("#houseGrid", root);
  await loadUserTags();
  const bar = await buildFilterBar($("#houseFilterBar", root), {
    placeholder: "Search houses — name, words, seat, or #tags like #north, #riverlands, …", scope: "house",
    onChange: () => draw(),
  });
  const draw = () => {
    const st = bar.state();
    const list = houses.filter(h => matchItem(st, tagsOf("house", h), h.name + " " + (h.words || "") + " " + (h.seats || []).join(" ") + " " + (h.region || "")));
    $("#houseCount", root).textContent = `${num(list.length)} of ${num(houses.length)}`;
    if (!list.length) {
      grid.innerHTML = emptyBox("No houses match that filter.", `<button class="btn sm ghost" type="button" data-clear>Clear filter</button>`);
      const clr = $("#houseGrid [data-clear]", root); if (clr) clr.onclick = () => bar.clear();
      return;
    }
    chunkList(grid, list, h => `<a class="card click hcard" href="${href("houses", h.id)}"><div class="hcrest">${artImg(houseArt(h), { alt: "" })}</div><div class="body">
        <h3>${esc(h.name)}</h3>
        <p class="small" style="margin:0">${esc([(h.seats || [])[0] || "", h.region && h.region !== "None" ? h.region.replace(/^The /, "") : ""].filter(Boolean).join(" · "))}</p>
        ${h.words ? `<p class="hwords">“${esc(h.words)}”</p>` : ""}
      </div></a>`, { chunk: 48 });
  };
  draw();
}

export async function houseView(root, segs) {
  const id = Number(segs[1]);
  root.innerHTML = `<p class="loading"><span class="spinner"></span></p>`;
  const houses = await bookHouses();
  const h = houses.find(x => x.id === id);
  if (!h) { root.innerHTML = emptyBox("House not found."); return; }
  const all = await bookCharacters();
  const sworn = all.filter(c => (c.allegianceNames || []).includes(h.name));
  const ask = `Tell me about ${h.name}: its seat, words, history, notable members and role in the story.`;
  root.innerHTML = `<a class="btn ghost sm" href="${href("houses")}" style="margin-bottom:14px">${ICON.back} Houses</a>
    <div class="hbanner">${artImg(houseArt(h), { alt: "Banner of " + h.name, eager: true })}</div>
    <h1>${esc(h.name)}</h1>
    <div id="houseTags"></div>
    ${h.words ? `<p style="font-family:var(--serif);font-style:italic;color:var(--gold2);font-size:1.15rem">“${esc(h.words)}”</p>` : ""}
    <div class="panelbox" style="margin:14px 0">
      <dl class="kv">
        ${h.region && h.region !== "None" ? `<dt>Region</dt><dd>${esc(h.region)}</dd>` : ""}
        ${h.coatOfArms ? `<dt>Arms</dt><dd>${esc(h.coatOfArms)}</dd>` : ""}
        ${(h.seats || []).length ? `<dt>Seat${h.seats.length > 1 ? "s" : ""}</dt><dd>${esc(h.seats.join(", "))}</dd>` : ""}
        ${(h.titles || []).length ? `<dt>Titles</dt><dd>${esc(h.titles.join(", "))}</dd>` : ""}
        ${h.currentLord && h.currentLord.name ? `<dt>Current lord</dt><dd>${esc(h.currentLord.name)}</dd>` : ""}
        ${h.heir && h.heir.name ? `<dt>Heir</dt><dd>${esc(h.heir.name)}</dd>` : ""}
        ${h.overlord && h.overlord.name ? `<dt>Overlord</dt><dd>${h.overlord.id ? chip(h.overlord.name, "", href("houses", h.overlord.id)) : esc(h.overlord.name)}</dd>` : ""}
        ${h.founded ? `<dt>Founded</dt><dd>${esc(h.founded)}</dd>` : ""}
        ${h.diedOut ? `<dt>Died out</dt><dd>${esc(h.diedOut)}</dd>` : ""}
        ${(h.ancestralWeapons || []).length ? `<dt>Ancestral weapons</dt><dd>${esc(h.ancestralWeapons.join(", "))}</dd>` : ""}
        ${h.swornMemberCount ? `<dt>Sworn members</dt><dd>${h.swornMemberCount}</dd>` : ""}
      </dl>
    </div>
    <div class="row" style="margin-bottom:16px"><a class="btn gold" href="${href("ask")}?q=${encodeURIComponent(ask)}">${ICON.spark} Ask about ${esc(h.name)}</a></div>
    ${(h.cadetBranches || []).length ? acc(`<div class="chips">${h.cadetBranches.map(b => chip(b.name || "Branch", "", b.id ? href("houses", b.id) : "")).join("")}</div>`, "Cadet branches", `<span class="count">${h.cadetBranches.length}</span>`) : ""}
    ${sworn.length ? acc(`<div class="grid cards">${sworn.slice(0, 120).map(c => `<a class="card click minicard mid" href="${href("characters", c.id)}">
        ${avatarHtml(c.name || "?", charArt(c).src)}<span class="grow"><b>${esc(c.name || "Unknown")}</b><div class="small">${esc([c.culture, (c.aliases || []).find(a => a !== c.name)].filter(Boolean).join(" · "))}</div></span></a>`).join("")}</div>${sworn.length > 120 ? `<p class="small">Showing the first 120 of ${sworn.length}.</p>` : ""}`,
      "Sworn members", `<span class="count">${sworn.length}</span>`) : `<p class="small">No sworn members listed.</p>`}`;
  await loadUserTags();
  tagRow($("#houseTags", root), "house", h);
}

/* ---------- Places ---------- */
export async function placesView(root) {
  root.innerHTML = pageHead("Places")
    + `<div id="placeFilterBar"></div>
       <details class="acc pageacc" id="placesAcc" open><summary><span>All places</span></summary><div class="accbody"><div id="placeList"></div></div></details>`;
  const [p, tvp] = await Promise.all([placesData(), tvPlacesData()]);
  const seats = (p && p.bookSeats) || [];
  const listEl = $("#placeList", root);
  await loadUserTags();
  const bar = await buildFilterBar($("#placeFilterBar", root), {
    placeholder: "Search places, regions or houses — or #tags like #north, #stark, …", scope: "place",
    onChange: () => draw(),
  });
  const draw = () => {
    const st = bar.state();
    const active = st.tags.length + st.texts.length > 0;
    const list = seats.filter(s => matchItem(st, tagsOf("place", s), s.place + " " + (s.region || "") + " " + (s.houses || []).join(" ")));
    let html = `<p class="small" style="margin-bottom:10px">${list.length} places</p>`;
    if (list.length) {
      html += `<div class="tablewrap"><table><thead><tr><th>Place</th><th>Region</th><th>Held by</th></tr></thead><tbody>${list.slice(0, 300).map(s => `<tr>
        <td><b>${esc(s.place)}</b></td><td>${esc((s.region || "—").replace(/^The /, ""))}</td>
        <td><div class="chips">${(s.houses || []).slice(0, 4).map(hn => chip(hn.replace(/^House /, ""))).join("")}</div></td></tr>`).join("")}</tbody></table></div>`;
      if (list.length > 300) html += `<p class="small" style="margin-top:8px">First 300 of ${list.length}.</p>`;
    } else html += emptyBox("No places match that filter.", `<button class="btn sm ghost" type="button" data-clear>Clear filter</button>`);
    const tvRegions = (tvp && tvp.locations && tvp.locations.regions) || [];
    if (tvRegions.length && !active) {
      html += acc(`<div class="grid cards">${tvRegions.map(r => `<div class="card static pcard"><div class="pthumb">${artImg(placeArt(r.location), { alt: "" })}</div><div class="body"><h3>${esc(r.location)}</h3><p class="small" style="margin:0">${esc((r.subLocation || []).slice(0, 12).join(" · "))}</p></div></div>`).join("")}</div>`, "Story regions in the show", `<span class="count">${tvRegions.length}</span>`);
    }
    listEl.innerHTML = html;
    const clr = listEl.querySelector("[data-clear]"); if (clr) clr.onclick = () => bar.clear();
  };
  draw();
}
