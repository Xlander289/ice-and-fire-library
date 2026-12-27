/* views/story-plan.js — the planning tabs of a story workspace: the Outline board (acts and scene cards,
   each linked to the chapter it became), the Story Bible (characters, places, plotlines, timeline, notes)
   and Stats (project totals, goal & pace, writing heatmap, per-chapter words, chapter health). */
import { esc, $, $$, num, href, toast, clamp } from "../core.js";
import { ICON, emptyBox, openLayer, confirmDialog } from "../ui.js";
import { charArtByName, placeArt, motifArt, artImg } from "../art.js";
import {
  newChapter, label, countWords, storyStats, goalInfo, todayWords, lastDays, streakOf, bestStreakOf, appearsIn,
  PLOT_STATUS, ROLE_HINTS, CH_STATUS, STATUSES, canonChars, canonIdNow, storyCast, uid,
} from "../writer.js";
import { askText } from "./story-sheets.js";
import { tagFieldHtml, attachTagField } from "../tags.js";

const sum = a => a.reduce((s, x) => s + (Number(x) || 0), 0);
const rom = n => ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"][n - 1] || String(n + 1);

/* =====================================================================
   Outline — a plot board: columns are acts, cards are scenes
   ===================================================================== */
export function outlineTab(host, ctx) {
  const story = ctx.story;
  const cats = story.cats && story.cats.length ? story.cats : (story.cats = ["Act I", "Act II", "Act III"]);
  const items = story.outline || (story.outline = []);
  const chById = new Map(story.chapters.map(c => [c.id, c]));
  const done = items.filter(i => i.status === "done").length;

  host.innerHTML = `<div class="wr-panel ol-panel">
    <div class="row wr-phead">
      <h2>Outline</h2>
      <span class="small">${items.length ? `${items.length} card${items.length === 1 ? "" : "s"} · ${done} done · ${items.filter(i => i.chId).length} written` : "No cards yet"}</span>
      <span class="grow"></span>
      <button class="btn sm ghost" type="button" data-act="addact">${ICON.plus} Add act</button>
    </div>
    ${items.length || cats.length ? `<div class="olboard">${cats.map((cat, ci) => {
      const cards = items.filter(i => i.cat === cat);
      return `<section class="olcol" data-cat="${ci}">
        <header class="olhead"><b>${esc(cat)}</b><span class="count">${cards.length}</span><span class="grow"></span>
          <button class="icobtn sm olfold" type="button" data-act="fold" data-cat="${ci}" title="Collapse act" aria-label="Collapse ${esc(cat)}" aria-expanded="true">${ICON.chevron}</button>
          <button class="icobtn sm" type="button" data-act="renact" data-cat="${ci}" title="Rename act" aria-label="Rename ${esc(cat)}">${ICON.pencil}</button>
          ${cats.length > 1 ? `<button class="icobtn sm" type="button" data-act="delact" data-cat="${ci}" title="Remove act" aria-label="Remove ${esc(cat)}">${ICON.trash}</button>` : ""}
        </header>
        <div class="olcards">${cards.length ? cards.map(it => {
          const ch = it.chId ? chById.get(it.chId) : null;
          return `<article class="olcard" data-id="${esc(it.id)}">
            <div class="oltop"><span class="olthumb">${artImg(motifArt("plot"), { alt: "" })}</span><span class="badge pst-${esc(it.status)}">${esc(label(PLOT_STATUS, it.status))}</span><span class="grow"></span>
              ${ci > 0 ? `<button class="icobtn sm" type="button" data-act="mv" data-mv="-1" title="Move to ${esc(cats[ci - 1])}" aria-label="Move to previous act"><span class="rot-prev">${ICON.chevron}</span></button>` : ""}
              ${ci < cats.length - 1 ? `<button class="icobtn sm" type="button" data-act="mv" data-mv="1" title="Move to ${esc(cats[ci + 1])}" aria-label="Move to next act">${ICON.chevron}</button>` : ""}
            </div>
            <button class="oltitle" type="button" data-act="edit">${esc(it.title || "Untitled card")}</button>
            ${it.summary ? `<p class="small olsum">${esc(it.summary)}</p>` : ""}
            ${ch ? `<a class="chip olch" href="${href("fanfics", story.id, "write")}?ch=${esc(ch.id)}">${ICON.book} ${esc(ch.t || "Untitled chapter")}</a>`
              : `<button class="btn sm gold olwrite" type="button" data-act="write">${ICON.quill} Write this scene</button>`}
            <div class="olacts"><button class="btn sm ghost" type="button" data-act="edit">${ICON.pencil} Edit</button><span class="grow"></span><button class="icobtn sm" type="button" data-act="del" title="Delete card" aria-label="Delete ${esc(it.title || "card")}">${ICON.trash}</button></div>
          </article>`;
        }).join("") : `<p class="small ol-none">No cards yet.</p>`}</div>
        <button class="btn sm ghost oladd" type="button" data-act="add" data-cat="${ci}">${ICON.plus} Card</button>
      </section>`;
    }).join("")}</div>` : emptyBox("No outline yet — add an act to start.")}</div>`;

  host.onclick = async e => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const act = b.dataset.act;
    const col = b.closest(".olcol");
    const ci = b.dataset.cat !== undefined ? Number(b.dataset.cat) : (col ? Number(col.dataset.cat) : -1);
    const card = b.closest(".olcard");
    const it = card ? items.find(x => x.id === card.dataset.id) : null;
    if (act === "fold") {
      const folded = col.classList.toggle("folded");
      b.setAttribute("aria-expanded", String(!folded)); b.title = folded ? "Expand act" : "Collapse act"; b.setAttribute("aria-label", (folded ? "Expand " : "Collapse ") + (cats[ci] || "act"));
    } else if (act === "addact") {
      askText({ title: "New act", label: "Act name", value: "Act " + rom(cats.length), onOk: async v => { cats.push(v); ctx.touch(); await ctx.flush(); ctx.refresh(); } });
    } else if (act === "renact") {
      askText({ title: "Rename act", label: "Act name", value: cats[ci], onOk: async v => {
        const old = cats[ci]; cats[ci] = v;
        for (const it2 of items) if (it2.cat === old) it2.cat = v;
        ctx.touch(); await ctx.flush(); ctx.refresh();
      } });
    } else if (act === "delact") {
      const old = cats[ci];
      const moved = items.filter(i => i.cat === old).length;
      confirmDialog(`Remove “${old}”?`, moved ? `${moved} card${moved === 1 ? "" : "s"} move to “${cats[ci ? ci - 1 : 1]}”.` : "The act has no cards.", async () => {
        const target = cats[ci ? ci - 1 : 1];
        for (const it2 of items) if (it2.cat === old) it2.cat = target;
        cats.splice(ci, 1);
        ctx.touch(); await ctx.flush(); ctx.refresh();
      }, "Remove");
    } else if (act === "add") {
      openPlotCard(ctx, cats[ci], null, ci);
    } else if (act === "edit" && it) {
      openPlotCard(ctx, it.cat, it, ci);
    } else if (act === "del" && it) {
      confirmDialog("Delete this card?", `“${it.title || "Untitled card"}” is removed from the outline.`, async () => {
        story.outline = items.filter(x => x !== it);
        ctx.touch(); await ctx.flush(); ctx.refresh();
      });
    } else if (act === "mv" && it) {
      const to = cats[clamp(ci + Number(b.dataset.mv), 0, cats.length - 1)];
      it.cat = to;
      ctx.touch(); await ctx.flush(); ctx.refresh();
    } else if (act === "write" && it) {
      const ch = newChapter(it.title || "Untitled chapter");
      ch.notes = [it.summary, it.notes].filter(Boolean).join("\n\n");
      story.chapters.push(ch);
      it.chId = ch.id;
      if (it.status === "idea" || it.status === "planned") it.status = "drafted";
      ctx.goWrite(ch.id);
    }
  };
}

function openPlotCard(ctx, cat, item, ci) {
  const story = ctx.story;
  const cats = story.cats;
  const isNew = !item;
  const it = item || { id: uid(), cat, title: "", summary: "", notes: "", status: "idea", chId: null };
  const html = `<div class="sheet fsheet" role="dialog" aria-modal="true" aria-label="${isNew ? "New outline card" : "Edit outline card"}">
    <div class="sheethead"><h3 class="fshead">${ICON.notes} <span>${isNew ? "New outline card" : "Outline card"}</span></h3><span class="grow"></span>
      <button class="iconbtn sheetclose" type="button" data-x aria-label="Close">${ICON.close}</button></div>
    <div class="sheetbody">
      <label class="field"><span>Title</span><input id="olTitle" type="text" placeholder="What happens here?" autocomplete="off"></label>
      <div class="formgrid three">
        <label class="field"><span>Act</span><select id="olCat">${cats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}</select></label>
        <label class="field"><span>Status</span><select id="olStatus">${PLOT_STATUS.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("")}</select></label>
        <label class="field"><span>Chapter</span><select id="olCh"><option value="">— not written —</option>${story.chapters.map(c => `<option value="${esc(c.id)}">${esc(c.t || "Untitled chapter")}</option>`).join("")}</select></label>
      </div>
      <label class="field"><span>Summary</span><textarea id="olSummary" rows="3" placeholder="The scene in a line or two"></textarea></label>
      <label class="field"><span>Notes</span><textarea id="olNotes" rows="4" placeholder="Beats, dialogue, POV…"></textarea></label>
      <div class="row wr-sheetfoot"><span class="grow"></span>
        <button class="btn ghost" type="button" data-x>Cancel</button><button class="btn gold" type="button" id="olSave">${ICON.save} Save card</button></div>
    </div></div>`;
  openLayer(html, { className: "layer sheetlayer fslayer", onMount(layer, close) {
    const q = s => $(s, layer);
    q("#olTitle").value = it.title; q("#olCat").value = it.cat; q("#olStatus").value = it.status;
    q("#olCh").value = it.chId || ""; q("#olSummary").value = it.summary; q("#olNotes").value = it.notes;
    layer.querySelectorAll("[data-x]").forEach(b => b.onclick = close);
    q("#olSave").onclick = async () => {
      const title = q("#olTitle").value.trim();
      if (!title) { toast("Give the card a title first.", true); q("#olTitle").focus(); return; }
      it.title = title; it.cat = q("#olCat").value; it.status = q("#olStatus").value;
      it.chId = q("#olCh").value || null; it.summary = q("#olSummary").value.trim(); it.notes = q("#olNotes").value.trim();
      if (isNew) story.outline.push(it);
      ctx.touch(); await ctx.flush(); close(); ctx.refresh();
      toast("Card saved");
    };
  } });
}

/* =====================================================================
   Story bible — characters, places, plotlines, timeline, notes
   ===================================================================== */
let bibSub = "characters";
let bibOpen = true;                 /* the active bible sub-tab is an accordion too: click it again to fold the list */
const BIB = {
  characters: {
    one: "Character", add: "Add character", fields: [
      ["name", "Name", "input", "e.g. Jon Snow, or an original character"],
      ["role", "Role", "input", "POV character, antagonist…", ROLE_HINTS],
      ["traits", "Traits", "tags", "brooding, loyal, haunted"],
      ["desc", "Description", "textarea", "Who they are in your story"],
      ["arc", "Arc", "textarea", "Where they start, where they end"],
    ],
  },
  places: { one: "Place", add: "Add place", fields: [["name", "Name", "input", "e.g. Castle Black, Winterfell"], ["desc", "Description", "textarea", "What it looks, sounds and smells like"]] },
  plotlines: { one: "Plotline", add: "Add plotline", fields: [["name", "Name", "input", "e.g. The ice conspiracy"], ["status", "Status", "select", "", PLOT_STATUS], ["desc", "Description", "textarea", "How it starts, escalates and resolves"]] },
  timeline: { one: "Event", add: "Add event", fields: [["when", "When", "input", "298 AC, the night of the feast…"], ["name", "Event", "input", "What happens"], ["desc", "Description", "textarea", "Who is there, what it changes"]] },
};
const SUB_LABEL = { characters: "Characters", places: "Places", plotlines: "Plotlines", timeline: "Timeline", notes: "Notes" };

export async function bibleTab(host, ctx) {
  const story = ctx.story;
  const bible = story.bible;
  let cmap = new Map();
  try { cmap = new Map((await canonChars()).map(c => [String(c.n || "").toLowerCase(), c.i])); } catch (e) { /* no canon index */ }
  let cast = null;
  try { cast = await storyCast(story); } catch (e) { /* roster unavailable */ }
  const subs = ["characters", "places", "plotlines", "timeline", "notes"];
  const counts = { characters: bible.characters.length, places: bible.places.length, plotlines: bible.plotlines.length, timeline: bible.timeline.length, notes: bible.notes.trim() ? 1 : 0 };

  host.innerHTML = `<div class="wr-panel bib-panel">
    <div class="row wr-phead"><h2>Story bible</h2><span class="grow"></span>
      ${bibSub !== "notes" ? `<button class="btn gold sm" type="button" id="bibAdd">${ICON.plus} ${BIB[bibSub].add}</button>` : ""}</div>
    <div class="tabs2 bib-tabs${bibOpen ? "" : " is-collapsed"}" role="tablist">${subs.map(s => `<button class="tab2 ${bibSub === s ? "on" : ""}" type="button" role="tab" aria-selected="${bibSub === s}" aria-expanded="${bibSub === s && bibOpen}" title="${bibSub === s ? (bibOpen ? "Collapse this tab" : "Expand this tab") : SUB_LABEL[s]}" data-sub="${s}">${ICON[s === "characters" ? "users" : s === "places" ? "pin" : s === "plotlines" ? "insights" : s === "timeline" ? "clock" : "notes"]}<span class="tablab">${SUB_LABEL[s]}</span>${counts[s] ? `<span class="count">${counts[s]}</span>` : ""}<span class="tabcaret" aria-hidden="true">${ICON.chevron}</span></button>`).join("")}</div>
    <div id="bibBody"${bibOpen ? "" : " hidden"}></div></div>`;

  const body = $("#bibBody", host);
  const paint = () => {
    if (bibSub === "notes") {
      body.innerHTML = `<textarea id="bibNotes" class="bib-notes" rows="12" placeholder="Notes for the whole story…">${esc(bible.notes || "")}</textarea>`;
      $("#bibNotes", body).addEventListener("input", e => { bible.notes = e.target.value; ctx.touch(); });
      return;
    }
    const list = bible[bibSub] || [];
    if (!list.length) {
      body.innerHTML = emptyBox(`No ${bibSub} yet.`,
        bibSub !== "notes" ? `<button class="btn gold sm" type="button" data-add>${ICON.plus} ${BIB[bibSub].add}</button>` : "");
      const a = $("[data-add]", body); if (a) a.onclick = () => openBibItem(ctx, bibSub, null);
      return;
    }
    body.innerHTML = `<div class="biblist">${list.map(it => {
      if (bibSub === "characters") {
        // the resolver first, so a nickname or epithet lands on the right page ("Ned" → Eddard Stark)
        const ci = canonIdNow(it.name) ?? cmap.get(String(it.name || "").trim().toLowerCase()) ?? null;
        const apps = appearsIn(it.name, story, cast);
        const traits = String(it.traits || "").split(",").map(t => t.trim()).filter(Boolean);
        return `<article class="bibcard" data-id="${esc(it.id)}">
          <div class="bibtop"><span class="bibthumb">${artImg(charArtByName(it.name || "?"), { alt: "" })}</span><b>${esc(it.name || "Unnamed")}</b>${it.role ? `<span class="badge">${esc(it.role)}</span>` : ""}
            ${ci != null ? `<a class="chip bibcanon" href="${href("characters", ci)}">${ICON.book} Canon page</a>` : ""}
            <span class="grow"></span><button class="icobtn sm" type="button" data-edit title="Edit" aria-label="Edit ${esc(it.name || "character")}">${ICON.pencil}</button><button class="icobtn sm" type="button" data-del title="Delete" aria-label="Delete ${esc(it.name || "character")}">${ICON.trash}</button></div>
          ${traits.length ? `<div class="bibtags">${traits.map(t => `<span class="chip">${esc(t)}</span>`).join("")}</div>` : ""}
          ${it.desc ? `<p>${esc(it.desc)}</p>` : ""}
          ${it.arc ? `<p class="small"><i>Arc:</i> ${esc(it.arc)}</p>` : ""}
          <p class="small bibapps">${apps.length ? `Appears in ${apps.length} chapter${apps.length === 1 ? "" : "s"}: ${apps.slice(0, 5).map(esc).join(", ")}${apps.length > 5 ? "…" : ""}` : "Not mentioned in a chapter yet"}</p>
        </article>`;
      }
      if (bibSub === "places") {
        const apps = appearsIn(it.name, story, cast);
        return `<article class="bibcard" data-id="${esc(it.id)}">
          <div class="bibtop"><span class="bibthumb">${artImg(placeArt(it.name || "?"), { alt: "" })}</span><b>${esc(it.name || "Unnamed")}</b><span class="grow"></span><button class="icobtn sm" type="button" data-edit title="Edit" aria-label="Edit ${esc(it.name || "place")}">${ICON.pencil}</button><button class="icobtn sm" type="button" data-del title="Delete" aria-label="Delete ${esc(it.name || "place")}">${ICON.trash}</button></div>
          ${it.desc ? `<p>${esc(it.desc)}</p>` : ""}
          <p class="small bibapps">${apps.length ? `Appears in ${apps.length} chapter${apps.length === 1 ? "" : "s"}: ${apps.slice(0, 5).map(esc).join(", ")}${apps.length > 5 ? "…" : ""}` : "Not mentioned in a chapter yet"}</p></article>`;
      }
      if (bibSub === "plotlines") {
        const apps = appearsIn(it.name, story);
        return `<article class="bibcard" data-id="${esc(it.id)}">
          <div class="bibtop"><span class="bibthumb">${artImg(motifArt("plot"), { alt: "" })}</span><b>${esc(it.name || "Unnamed")}</b><span class="badge pst-${esc(it.status)}">${esc(label(PLOT_STATUS, it.status))}</span><span class="grow"></span><button class="icobtn sm" type="button" data-edit title="Edit" aria-label="Edit plotline">${ICON.pencil}</button><button class="icobtn sm" type="button" data-del title="Delete" aria-label="Delete plotline">${ICON.trash}</button></div>
          ${it.desc ? `<p>${esc(it.desc)}</p>` : ""}
          <p class="small bibapps">${apps.length ? `Named in ${apps.length} chapter${apps.length === 1 ? "" : "s"}` : "Not named in a chapter yet"}</p></article>`;
      }
      return `<article class="bibcard bib-ev" data-id="${esc(it.id)}">
        <div class="bibtop"><span class="bibthumb">${artImg(motifArt("timeline"), { alt: "" })}</span><span class="bibwhen">${esc(it.when || "—")}</span><b>${esc(it.name || "Event")}</b><span class="grow"></span><button class="icobtn sm" type="button" data-edit title="Edit" aria-label="Edit event">${ICON.pencil}</button><button class="icobtn sm" type="button" data-del title="Delete" aria-label="Delete event">${ICON.trash}</button></div>
        ${it.desc ? `<p>${esc(it.desc)}</p>` : ""}</article>`;
    }).join("")}</div>`;
  };
  paint();

  host.onclick = async e => {
    const tab = e.target.closest("[data-sub]");
    if (tab) {
      if (tab.dataset.sub === bibSub) bibOpen = !bibOpen;            /* the open sub-tab folds its list */
      else { bibSub = tab.dataset.sub; bibOpen = true; }
      bibleTab(host, ctx); return;
    }
    const add = e.target.closest("#bibAdd,[data-add]");
    if (add && bibSub !== "notes") { openBibItem(ctx, bibSub, null); return; }
    const card = e.target.closest(".bibcard");
    if (!card) return;
    const it = (bible[bibSub] || []).find(x => x.id === card.dataset.id);
    if (!it) return;
    if (e.target.closest("[data-edit]")) openBibItem(ctx, bibSub, it);
    else if (e.target.closest("[data-del]")) {
      confirmDialog(`Delete this ${BIB[bibSub].one.toLowerCase()}?`, `“${it.name || "Unnamed"}” is removed from the story bible.`, async () => {
        bible[bibSub] = bible[bibSub].filter(x => x !== it);
        ctx.touch(); await ctx.flush(); ctx.refresh();
      });
    }
  };
}

function openBibItem(ctx, kind, item) {
  const def = BIB[kind]; const bible = ctx.story.bible;
  const isNew = !item;
  const it = item || { id: uid() };
  const fieldHtml = ([key, lab, type, ph, opts]) => {
    const v = it[key] == null ? (type === "select" ? opts[0][0] : "") : it[key];
    if (type === "textarea") return `<label class="field"><span>${esc(lab)}</span><textarea data-k="${key}" rows="3" placeholder="${esc(ph || "")}">${esc(v)}</textarea></label>`;
    if (type === "select") return `<label class="field"><span>${esc(lab)}</span><select data-k="${key}">${opts.map(([ov, ol]) => `<option value="${ov}" ${ov === v ? "selected" : ""}>${esc(ol)}</option>`).join("")}</select></label>`;
    if (type === "tags") return `<div class="field tf-field"><span>${esc(lab)}</span>${tagFieldHtml({ attrs: `data-k="${esc(key)}"`, label: lab, placeholder: ph })}</div>`;
    const listId = opts ? `bibList_${key}` : "";
    return `<label class="field"><span>${esc(lab)}</span><input data-k="${key}" type="text" value="${esc(v)}" placeholder="${esc(ph || "")}" autocomplete="off" ${opts ? `list="${listId}"` : ""}>${opts ? `<datalist id="${listId}">${opts.map(o => `<option value="${esc(o)}"></option>`).join("")}</datalist>` : ""}</label>`;
  };
  const html = `<div class="sheet fsheet" role="dialog" aria-modal="true" aria-label="${isNew ? def.add : "Edit " + def.one.toLowerCase()}">
    <div class="sheethead"><h3 class="fshead">${ICON.users} <span>${isNew ? def.add : "Edit " + def.one.toLowerCase()}</span></h3><span class="grow"></span>
      <button class="iconbtn sheetclose" type="button" data-x aria-label="Close">${ICON.close}</button></div>
    <div class="sheetbody">${def.fields.map(fieldHtml).join("")}
      <div class="row wr-sheetfoot"><span class="grow"></span>
        <button class="btn ghost" type="button" data-x>Cancel</button><button class="btn gold" type="button" id="bibSave">${ICON.save} Save ${def.one.toLowerCase()}</button></div>
    </div></div>`;
  openLayer(html, { className: "layer sheetlayer fslayer", onMount(layer, close) {
    layer.querySelectorAll("[data-x]").forEach(b => b.onclick = close);
    /* a traits box is a pill box: its chips are the pills inside the field (tagFieldHtml / attachTagField) */
    const tagFields = {};
    layer.querySelectorAll("input.tinput[data-k]").forEach(inp => {
      const c = attachTagField(inp); if (!c) return;
      tagFields[inp.dataset.k] = c;
      if (it[inp.dataset.k]) c.set(String(it[inp.dataset.k]).split(","));
    });
    $("#bibSave", layer).onclick = async () => {
      const get = k => { if (tagFields[k]) return tagFields[k].value(); const el = layer.querySelector(`[data-k="${k}"]`); return el ? el.value.trim() : ""; };
      for (const [key, lab] of def.fields) it[key] = get(key);
      if (!it.name && !it.when) { toast(`Give this ${def.one.toLowerCase()} a name first.`, true); return; }
      if (kind === "timeline" && !it.name) it.name = it.when;
      if (isNew) bible[kind].push(it);
      ctx.touch(); await ctx.flush(); close(); ctx.refresh();
      toast(`${def.one} saved`);
    };
  } });
}

/* =====================================================================
   Stats — the project's numbers, its goal, its streak and its chapter health
   ===================================================================== */
export function statsTab(host, ctx) {
  const story = ctx.story;
  const st = storyStats(story);
  const g = goalInfo(story);
  const byDay = story.wordsByDay || {};
  const days7 = sum(lastDays(byDay, 7).map(x => x[1]));
  const logged = sum(Object.values(byDay));
  const streak = streakOf(byDay), best = bestStreakOf(byDay);
  const todayN = todayWords(byDay);
  const tiles = [
    ["Words", num(st.words), `${st.written} of ${st.chapters} chapters written`],
    ["Average chapter", num(st.avg), "words"],
    ["Longest chapter", num(st.longest), st.longestT || ""],
    ["Paragraphs", num(st.paragraphs), `${st.dialoguePct}% open on dialogue`],
    ["Reading time", st.words ? Math.max(1, st.readMin) + " min" : "—", "at 230 wpm"],
    ["Written today", num(todayN), `${num(days7)} in the last 7 days`],
    ["Streak", streak ? streak + (streak === 1 ? " day" : " days") : "—", best > streak ? "best " + best : (streak ? "keep it going" : "write today to start one")],
    ["Logged total", num(logged), "words across the day log"],
  ];
  const statusCounts = CH_STATUS.map(([v, l]) => [l, story.chapters.filter(c => c.status === v).length]);
  const emptyChs = story.chapters.filter(c => !String(c.x || "").trim());
  const maxW = Math.max(1, ...story.chapters.map(c => countWords(c.x)));

  host.innerHTML = `<div class="wr-panel st-panel">
    <div class="row wr-phead"><h2>Stats</h2><span class="small">${esc(story.title || "Untitled story")} · ${esc(label(STATUSES, story.status))}</span></div>
    <div class="st-tiles">${tiles.map(([l, v, s]) => `<div class="st-tile"><b>${esc(String(v))}</b><span>${esc(l)}</span>${s ? `<i>${esc(s)}</i>` : ""}</div>`).join("")}</div>

    <details class="acc wr-acc"><summary><span>${ICON.target} Goal & pace</span><span class="count">${g.total ? `${num(g.words)} / ${num(g.total)} words · ${g.pct}%` : "No overall goal"}</span></summary>
      <div class="accbody">
        <div class="st-goalbar"><i style="width:${g.pct}%"></i></div>
        <p class="small" id="gPace">${goalLine(g)}</p>
        <div class="formgrid three">
          <label class="field"><span>Daily goal (words)</span><input id="gDaily" type="number" min="0" step="50" value="${Number(story.goal.daily) || 0}"></label>
          <label class="field"><span>Overall goal (words)</span><input id="gTotal" type="number" min="0" step="1000" value="${Number(story.goal.total) || 0}"></label>
          <label class="field"><span>Deadline</span><input id="gDeadline" type="date" value="${esc(story.goal.deadline || "")}"></label>
        </div>
        <div class="row"><button class="btn gold sm" type="button" id="gSave">${ICON.save} Save goal</button></div>
      </div></details>

    ${logged ? `<details class="acc wr-acc ins-heat-d"><summary><span>${ICON.clock} Writing days — last 12 weeks</span><span class="count">${Object.keys(byDay).filter(k => byDay[k] > 0).length} ${Object.keys(byDay).filter(k => byDay[k] > 0).length === 1 ? "day" : "days"}</span></summary>
      <div class="accbody">${heatHtml(byDay)}<div class="ins-key"><i class="hl l1" title="under 100 words"></i><span>under 100</span><i class="hl l2" title="100 to 300 words"></i><span>100–300</span><i class="hl l3" title="300 to 800 words"></i><span>300–800</span><i class="hl l4" title="800 words or more"></i><span>800+</span></div></div></details>` : ""}

    <details class="acc wr-acc"><summary><span>${ICON.insights} Words by chapter</span><span class="count">${num(st.words)}</span></summary>
      <div class="accbody"><div class="st-bars">${story.chapters.map((c, i) => {
        const w = countWords(c.x);
        return `<div class="st-barrow"><span class="st-bart">${i + 1}. ${esc(c.t || "Untitled chapter")}</span><span class="st-bar"><i style="width:${Math.round(w / maxW * 100)}%"></i></span><span class="st-bw">${num(w)}</span></div>`;
      }).join("")}</div></div></details>

    <details class="acc wr-acc"><summary><span>${ICON.check} Chapter health</span><span class="count">${emptyChs.length ? `${emptyChs.length} empty` : "all written"}</span></summary>
      <div class="accbody">
        <div class="st-health">${statusCounts.map(([l, n]) => `<span class="chip">${esc(l)}: ${n}</span>`).join("")}</div>
        ${emptyChs.length ? `<p class="small">Still empty: ${emptyChs.map(c => esc(c.t || "Untitled chapter")).join(", ")}</p>` : `<p class="small">Every chapter has words in it.</p>`}
        <p class="small">${story.snapshots.length ? `${story.snapshots.length} snapshot${story.snapshots.length === 1 ? "" : "s"} kept` : "No snapshots yet."}</p>
      </div></details>
  </div>`;

  host.onclick = async e => {
    if (e.target.closest("#gSave")) {
      story.goal = {
        daily: Math.max(0, Math.round(Number($("#gDaily", host).value) || 0)),
        total: Math.max(0, Math.round(Number($("#gTotal", host).value) || 0)),
        deadline: $("#gDeadline", host).value || "",
      };
      ctx.touch(); await ctx.flush(); ctx.refresh();
      toast("Goal saved");
    }
  };
}
function goalLine(g) {
  if (!g.total) return "No overall goal set.";
  if (g.words >= g.total) return `Goal reached — ${num(g.words)} words written.`;
  const bits = [`${num(g.left)} words to go`];
  if (g.daysLeft != null) bits.push(g.overdue ? "the deadline has passed" : `${g.daysLeft} day${g.daysLeft === 1 ? "" : "s"} to the deadline`);
  if (g.perDay) bits.push(`${num(g.perDay)} words a day to finish in time`);
  return bits.join(" · ");
}
function heatHtml(byDay) {
  const weeks = 12;
  const todayD = new Date(); todayD.setUTCHours(0, 0, 0, 0);
  const start = new Date(todayD);
  start.setUTCDate(start.getUTCDate() - (weeks * 7 - 1));
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  let html = "";
  for (let i = 0; i < weeks * 7 + 7; i++) {
    const d = new Date(start); d.setUTCDate(start.getUTCDate() + i);
    if (d > todayD) break;
    const k = d.toISOString().slice(0, 10);
    const w = Math.round(Number(byDay[k]) || 0);
    const lv = w <= 0 ? 0 : w < 100 ? 1 : w < 300 ? 2 : w < 800 ? 3 : 4;
    html += `<i class="hl l${lv}" title="${k} · ${w ? num(w) + " words" : "no writing"}"></i>`;
  }
  return `<div class="ins-heat" role="img" aria-label="Writing heatmap for the last ${weeks} weeks">${html}</div>`;
}
