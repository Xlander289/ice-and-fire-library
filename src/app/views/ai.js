/* views/ai.js — the assistant: chat, illustrations, roleplay photo, read-aloud, dictation. Model settings live in Settings → AI. */
import { esc, $, $$, toast, slug } from "../core.js";
import { ICON, pageHead, confirmDialog } from "../ui.js";
import { openSettings } from "../settings.js";
import {
  PROVIDERS, getConfig, runAI, getImageConfig,
  chatMessages, saveChat, clearChat, onChatChange, commitVariants, newGroupId,
  getVoiceConfig, speakText, stopSpeaking, ttsAvailable, dictationAvailable,
  getExtraContext, setExtraContext, onExtraContext,
} from "../ai.js";
import { onSpeechStatus, onSpeechProgress } from "../speech.js";
import { decorateWords, setActiveWord, undecorateWords } from "../speech-highlight.js";
import {
  getHumanizeConfig, setHumanizeConfig, HSTRENGTH, HSPICE,
  buildStyleBrief, rewriteSystem, deslop, scoreProse, styleProfile,
  isCreativeRequest,
} from "../humanize.js";
import {
  RoleplayState, activePhotoState, activePhotoCharId, savePhotoChar, setActivePhotoChar,
  deletePhotoChar, listPhotoChars, makePhotoAIConfig, runRpImageTurn,
} from "../photo.js";
import {
  LOOKS, LOOK_IDS, lookFor, getImagingConfig, setImagingConfig,
  buildShotPrompt, buildShotNegative, directPrompt, generateShots,
} from "../imaging.js";
import {
  renderMarkdownMedia, attachMediaPicker, attachMediaDrop, saveMediaFile,
  mediaToken, getMedia, resolveToken,
} from "../media.js";

const SUGGESTIONS = [
  "Compare Jon Snow and Daenerys Targaryen as leaders",
  "Trace Arya Stark's journey from Winterfell to Braavos and back",
  "What is the order of the Night's Watch, and who has led it?",
  "Explain the houses of the Riverlands and their lords",
  "Which episodes of Game of Thrones cover A Storm of Swords?",
  "Give me a 5-question quiz on A Game of Thrones",
];
const IMG_SUGGESTIONS = [
  "The Iron Throne in the Great Hall of the Red Keep, torchlit",
  "Winterfell under fresh snowfall at dusk",
  "Daenerys and Drogon above a sea of clouds",
  "The Wall at dawn, seen from the top of the world",
];
const PHOTO_SUGGESTIONS = [
  "She leans on the parapet above the yard, watching the boys train.",
  "He sets the cup down on the table and looks up as the door opens.",
  "She pulls her cloak tighter and glances back at the gate.",
  "He rests a hand on the pommel of his sword, waiting by the stables.",
];
const IMG_COUNTS = [1, 2, 4];

function inline(s) {
  return s.replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/(^|\W)\*([^*\n]+)\*/g, "$1<em>$2</em>")
    .replace(/(^|\W)_([^_\n]+)_/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
}
export function mdToHtml(src) {
  const media = [];
  const raw = String(src || "").replace(/!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"([^"]*)")?\s*\)/g, m => {
    const f = renderMarkdownMedia(m);
    if (f) { media.push(f); return `\u0001M${media.length - 1}\u0001`; }
    return m;
  });
  const lines = raw.split("\n");
  const restore = s => s.replace(/\u0001M(\d+)\u0001/g, (_, k) => media[Number(k)] || "");
  const inl = s => restore(inline(s));
  let html = "", list = null, para = [];
  const flushPara = () => { if (para.length) { html += "<p>" + inl(para.join(" ")) + "</p>"; para = []; } };
  const closeList = () => { if (list) { html += `</${list}>`; list = null; } };
  const mediaLine = /^\s*\u0001M\d+\u0001\s*$/;
  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, "");
    if (!line.trim()) { flushPara(); closeList(); continue; }
    if (mediaLine.test(line)) { flushPara(); closeList(); html += restore(line); continue; }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) { flushPara(); closeList(); html += `<h3>${inl(h[2])}</h3>`; continue; }
    const bq = line.match(/^>\s?(.*)$/);
    if (bq) { flushPara(); closeList(); html += `<blockquote>${inl(bq[1])}</blockquote>`; continue; }
    const ul = line.match(/^\s*[-*•]\s+(.*)$/);
    if (ul) { flushPara(); if (list !== "ul") { closeList(); html += "<ul>"; list = "ul"; } html += `<li>${inl(ul[1])}</li>`; continue; }
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (ol) { flushPara(); if (list !== "ol") { closeList(); html += "<ol>"; list = "ol"; } html += `<li>${inl(ol[1])}</li>`; continue; }
    closeList();
    // a new spoken line starts its own paragraph, the way dialogue is printed in a novel
    if (/^["“]/.test(line.trim()) && para.length) flushPara();
    para.push(line.trim());
  }
  flushPara(); closeList();
  return html;
}

let running = null;   // { stop }
let mode = "chat";    // "chat" | "image" | "photo"
let pendingMedia = []; // { url: "media:<id>", alt, type } — attached to the next chat message
let speakingEl = null;
let speakingDec = null;
let streamingMsg = null;   // message object currently being generated
let followChat = true;     // auto-scroll only while the reader is near the bottom
let vSlideDir = "";        // "prev" | "next" — sideways motion when switching retry variants

function destLabel(conf) {
  return conf.provider === "builtin" ? "Built-in assistant"
    : conf.provider === "local" ? (conf.baseUrl || "your localhost model")
      : (conf.baseUrl || "your API endpoint");
}
function imageDestLabel() {
  const ic = getImageConfig();
  return ic.provider === "builtin" ? "Built-in studio" : ic.provider === "openai" ? (ic.baseUrl || "your image endpoint") : "no image service";
}

export async function askView(root) {
  const micAvailable = dictationAvailable();
  root.innerHTML = `${pageHead("Assistant", "",
    `<button class="btn sm ghost" id="aiSet" type="button" title="Open Settings → AI">${ICON.settings}<span>AI settings</span></button>`)}
  <div class="aigrid">
    <div>
      <div class="sugg" id="sugg"></div>
      <div class="chat" id="chat" aria-live="polite"></div>
      <div class="askbar">
        <div class="hzbar" id="hzbar">
          <button class="chip btnlike hzchip" id="hzBtn" type="button" aria-pressed="false"></button>
          <button class="chip btnlike hzchip" id="spiceBtn" type="button" hidden></button>
          <span class="grow"></span>
          <button class="iconbtn" id="modeBtn" type="button" title="Photo studio" aria-label="Photo studio" aria-pressed="false">${ICON.image}</button>
          <button class="iconbtn" id="photoBtn" type="button" title="Photo mode" aria-label="Photo mode" aria-pressed="false">${ICON.camera}</button>
        </div>
        <div class="imgpane" id="imgPane" hidden>
          <div class="lookrow" id="lookRow" role="group" aria-label="Photographic look"></div>
          <div class="imgopts">
            <span class="imglbl">Shots</span>
            <div class="seg sm imgcount" id="imgCount" role="group" aria-label="Shots per prompt">${IMG_COUNTS.map(n => `<button type="button" data-n="${n}">${n}</button>`).join("")}</div>
            <label class="checkline imgcheck"><input type="checkbox" id="imgEnhance"><span>AI directs the shot</span></label>
          </div>
        </div>
        <div class="photopane" id="photoPane" hidden>
          <div class="phototop">
            <span class="photosum" id="photoSum"></span>
            <button class="btn sm ghost" id="photoToggle" type="button">Edit</button>
          </div>
          <div class="photoedit" id="photoEdit" hidden>
            <div class="formgrid">
              <label class="field"><span>Character name</span><input type="text" id="phName" placeholder="e.g. Jon Snow" spellcheck="false"></label>
              <label class="field"><span>Seed</span><input type="number" id="phSeed" min="0" max="4294967295" step="1" placeholder="auto" inputmode="numeric"></label>
              <label class="field span2"><span>Identity <i class="small">word-for-word</i></span><textarea id="phIdentity" rows="2" placeholder="A lean young man of nineteen with a long face, dark brown hair and grey eyes…"></textarea></label>
              <label class="field span2"><span>Outfit</span><input type="text" id="phOutfit" placeholder="black boiled leather jerkin, roughspun cloak"></label>
              <label class="field span2"><span>Scene</span><input type="text" id="phScene" placeholder="the muddy yard at Winterfell under an overcast sky"></label>
            </div>
            <div class="row tight photorow">
              <button class="btn sm gold" id="phSave" type="button">${ICON.save} Save character</button>
              <select id="phPick" class="grow" aria-label="Saved characters"></select>
              <button class="btn sm ghost" id="phNew" type="button" title="Start a new character sheet">${ICON.plus} New</button>
              <button class="btn sm ghost" id="phDel" type="button" title="Delete this character">${ICON.trash} Delete</button>
            </div>
          </div>
        </div>
        <div class="askbox">
          <div class="askfield">
            <div class="attachprev" id="attachPrev" hidden></div>
            <textarea id="askInput" rows="1" placeholder="Ask anything about the books or the show…" aria-label="Your question"></textarea>
          </div>
          <button class="iconbtn" id="genImgBtn" type="button" title="Generate image from prompt" aria-label="Generate image">${ICON.imageGen}</button>
          <button class="iconbtn" id="attachBtn" type="button" title="Attach an image" aria-label="Attach an image">${ICON.paperclip}</button>
          <button class="iconbtn" id="micBtn" type="button" title="Dictate your question" aria-label="Dictate"${micAvailable ? "" : " hidden"}>${ICON.mic}</button>
          <button class="btn ghost" id="sendBtn" type="button" aria-label="Send"></button>
        </div>
        <p class="small" id="aiNote" style="margin:8px 2px 0"></p>
      </div>
    </div>
    <aside>
      <div id="extraChip" class="aiaside-extra" hidden></div>
      <details class="acc aiaside">
        <summary><span class="aiaside-t">${ICON.bot} Assistant</span></summary>
        <div class="accbody">
          <dl class="kv">
            <dt>Engine</dt><dd id="sumProv"></dd>
          </dl>
          <div class="notice">Sent to <b id="destName"></b>.</div>
          <div class="row" style="margin-top:10px">
            <button class="btn sm ghost" id="clearChat" type="button">${ICON.trash} Clear chat</button>
          </div>
        </div>
      </details>
    </aside>
  </div>`;

  const chatEl = $("#chat", root), input = $("#askInput", root), sendBtn = $("#sendBtn", root);
  const modeBtn = $("#modeBtn", root), photoBtn = $("#photoBtn", root), micBtn = $("#micBtn", root), suggEl = $("#sugg", root);
  const photoEdit = $("#photoEdit", root), photoToggle = $("#photoToggle", root);

  paintSugg();
  paintSummary();
  paintHz();
  paintImagePane();
  paintMode();
  paintAttach();
  paintChat();
  paintExtra();
  renderControls(false);

  /* ---------- summary + notes ---------- */
  function paintSummary() {
    const conf = getConfig();
    $("#sumProv", root).textContent = (PROVIDERS[conf.provider] || PROVIDERS.builtin).label + (conf.model && conf.provider !== "builtin" ? " · " + conf.model : "");
    $("#destName", root).textContent = destLabel(conf);
    paintNote();
  }
  function paintNote() {
    let s;
    if (mode === "image") {
      const ic = getImagingConfig();
      s = ic.enhance
        ? `Sent to ${destLabel(getConfig())}, then ${imageDestLabel()}.`
        : `Sent to ${imageDestLabel()}.`;
    } else if (mode === "photo") {
      const off = getImageConfig().provider === "off";
      s = `Chat sent to ${destLabel(getConfig())}`
        + (off ? " · image generation is off." : `, prompt to ${imageDestLabel()}.`);
    } else s = `Sent to ${destLabel(getConfig())}.`;
    if (micAvailable) s += " Dictation: browser speech recognition.";
    if (pendingMedia.length) s += getConfig().provider === "builtin"
      ? " Attached media is shown here and stored on this device; it isn't sent to Built-in assistant."
      : ` Attached media is sent to ${destLabel(getConfig())} with your message.`;
    $("#aiNote", root).textContent = s;
  }
  function paintAttach() {
    const box = $("#attachPrev", root);
    if (!box) return;
    box.hidden = !pendingMedia.length;
    box.innerHTML = pendingMedia.map((a, k) => `<span class="attachchip"><img src="${esc(resolveToken(a.url) || "")}" alt=""><span>${esc(a.alt || "image")}</span><button type="button" data-rmmedia="${k}" title="Remove attachment" aria-label="Remove attachment">${ICON.close}</button></span>`).join("");
    $$("[data-rmmedia]", box).forEach(b => b.onclick = () => { pendingMedia.splice(Number(b.dataset.rmmedia), 1); paintAttach(); paintNote(); });
  }
  function paintSugg() {
    const list = mode === "photo" ? PHOTO_SUGGESTIONS : mode === "image" ? IMG_SUGGESTIONS : SUGGESTIONS;
    suggEl.innerHTML = list.map(s => `<button type="button">${esc(s)}</button>`).join("");
    $$("button", suggEl).forEach(b => b.onclick = () => send(b.textContent));
  }
  function paintHz() {
    const hz = getHumanizeConfig();
    const hb = $("#hzBtn", root), sp = $("#spiceBtn", root);
    hb.classList.toggle("on", hz.enabled);
    hb.setAttribute("aria-pressed", String(hz.enabled));
    hb.innerHTML = `${ICON.spark2}<span>${hz.enabled ? "Humanizer · " + (HSTRENGTH[hz.strength] || HSTRENGTH.standard).label : "Humanizer: off"}</span>`;
    hb.title = hz.enabled
      ? "Turn the humanizer off (applies to story and prose replies)"
      : "Turn the humanizer on";
    sp.hidden = !hz.enabled;
    sp.classList.toggle("on", hz.spice !== "off");
    sp.textContent = `Spice: ${(HSPICE[hz.spice] || HSPICE.off).label.toLowerCase()}`;
    sp.title = (HSPICE[hz.spice] || HSPICE.off).hint;
  }
  function paintExtra() {
    const ex = getExtraContext();
    const box = $("#extraChip", root);
    box.hidden = !ex;
    box.innerHTML = ex
      ? `<div class="row tight"><span class="chip gold">${ICON.reader} ${esc(ex.label)}</span><button class="btn sm ghost" type="button" id="dropExtra">Remove</button></div>`
      : "";
    const d = $("#dropExtra", root);
    if (d) d.onclick = () => { setExtraContext(null); paintExtra(); };
  }
  function paintMode() {
    const isImg = mode === "image", isPh = mode === "photo";
    modeBtn.classList.toggle("on", isImg); modeBtn.setAttribute("aria-pressed", String(isImg));
    modeBtn.title = isImg ? "Back to questions" : "Photo studio";
    photoBtn.classList.toggle("on", isPh); photoBtn.setAttribute("aria-pressed", String(isPh));
    photoBtn.title = isPh ? "Back to questions" : "Photo mode";
    input.placeholder = isImg ? "Describe the scene…"
      : isPh ? "What happens next?"
        : "Ask anything about the books or the show…";
    $("#imgPane", root).hidden = !isImg;
    $("#photoPane", root).hidden = !isPh;
    $("#hzbar", root).hidden = mode !== "chat";
  }
  function paintImagePane() {
    const ic = getImagingConfig(), look = lookFor("studio");
    const row = $("#lookRow", root);
    row.innerHTML = LOOK_IDS.map(id => `<button type="button" class="chip btnlike lookchip${id === look.id ? " on" : ""}" data-look="${id}" aria-pressed="${id === look.id}" title="${esc(LOOKS[id].hint)}">${ICON[LOOKS[id].icon] || ICON.camera}<span>${esc(LOOKS[id].label)}</span></button>`).join("");
    $$("button", row).forEach(b => b.onclick = () => { setImagingConfig({ look: b.dataset.look }); paintImagePane(); paintNote(); });
    $$("#imgCount button", root).forEach(b => {
      const on = Number(b.dataset.n) === ic.batch;
      b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on));
      b.onclick = () => { setImagingConfig({ batch: Number(b.dataset.n) }); paintImagePane(); };
    });
    const cb = $("#imgEnhance", root);
    cb.checked = ic.enhance;
    cb.onchange = () => { setImagingConfig({ enhance: cb.checked }); paintNote(); };
  }

  /* ---------- photo mode: character sheet ---------- */
  function paintPhoto() {
    const st = activePhotoState();
    const chars = listPhotoChars();
    const sum = $("#photoSum", root);
    if (st && st.identity) {
      sum.innerHTML = `${ICON.camera}<b>${esc(st.name || st.character_id)}</b><span class="photodim"> · ${esc((st.outfit || "no outfit yet").slice(0, 46))} · ${esc((st.scene || "no scene yet").slice(0, 46))}</span>`;
      sum.title = `${st.identity}\nOutfit: ${st.outfit || "—"}\nScene: ${st.scene || "—"}\nSeed: ${st.resolvedSeed()}`;
    } else {
      sum.textContent = "No character yet — press Edit.";
      sum.title = "";
    }
    const pick = $("#phPick", root);
    if (pick) {
      const active = activePhotoCharId() || (st ? st.character_id : "");
      pick.innerHTML = `<option value="">New character…</option>` + Object.values(chars).map(c => `<option value="${esc(c.character_id)}"${c.character_id === active ? " selected" : ""}>${esc(c.name || c.character_id)}</option>`).join("");
    }
    const del = $("#phDel", root);
    if (del) del.disabled = !(st && chars[st.character_id]);
  }
  function fillPhotoFields() {
    const st = activePhotoState();
    $("#phName", root).value = st ? (st.name || st.character_id) : "";
    $("#phIdentity", root).value = st ? st.identity : "";
    $("#phOutfit", root).value = st ? st.outfit : "";
    $("#phScene", root).value = st ? st.scene : "";
    $("#phSeed", root).value = st && st.seed !== null ? String(st.seed) : "";
  }
  function setPhotoEditor(open) {
    photoEdit.hidden = !open;
    photoToggle.innerHTML = open ? "Done" : `${ICON.pencil} Edit`;
  }
  function setMode(m) {
    mode = m;
    paintMode(); paintSugg(); paintNote(); paintChat();
    if (mode === "image") paintImagePane();
    if (mode === "photo") {
      paintPhoto(); fillPhotoFields();
      const st = activePhotoState();
      setPhotoEditor(!(st && st.identity));
    }
    input.focus();
  }

  /* ---------- chat painting ---------- */
  function captureScroll() {
    followChat = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 160;
  }
  function scrollChat(force = false) {
    if (!force && !followChat) return;
    const last = chatEl.lastElementChild;
    if (last) last.scrollIntoView({ block: "nearest", behavior: "auto" });
  }
  function variantGroup(idx) {
    const chat = chatMessages();
    const m = chat[idx];
    if (!m || !m.group) return null;
    let start = idx, end = idx;
    while (start > 0 && chat[start - 1].group === m.group) start--;
    while (end + 1 < chat.length && chat[end + 1].group === m.group) end++;
    const rel = chat.slice(start, end + 1).findIndex(x => x.sel);
    return { start, end, count: end - start + 1, vi: rel >= 0 ? rel : end - start };
  }
  function paintChat(opts = {}) {
    const force = typeof opts === "boolean" ? opts : !!opts.forceScroll;
    if (force) followChat = true;
    const chat = chatMessages();
    chatEl.innerHTML = chat.length ? "" : `<div class="empty">No messages yet.</div>`;
    for (let i = 0; i < chat.length; i++) {
      const g = chat[i].group ? variantGroup(i) : null;
      const selIdx = g ? g.start + g.vi : i;
      if (i !== selIdx) continue;
      chatEl.appendChild(bubble(chat[selIdx], selIdx, g, chat.length));
    }
    scrollChat(force);
  }
  function bubble(m, i, g, chatLen) {
    const el = document.createElement("div");
    el.className = "msg " + (m.role === "user" ? "user" : "bot");
    if (streamingMsg === m) el.classList.add("streaming");
    const st = m.style, ph = m.photo;
    const shots = (m.role !== "user" && !ph) ? (Array.isArray(m.shots) && m.shots.length ? m.shots : (m.img ? [{ url: m.img, prompt: m.prompt || "", seed: null }] : [])) : [];
    const canSpeak = m.role !== "user" && ttsAvailable() && m.text && !m.img && !shots.length && !(m.media && m.media.length);
    const attachHtml = (Array.isArray(m.media) && m.media.length)
      ? renderMarkdownMedia(m.media.map(a => `![${String(a.alt || "image").replace(/[[\]]/g, "")}](${a.url})`).join("\n"))
      : "";
    const badge = (m.role !== "user" && st && getHumanizeConfig().badge)
      ? `<span class="stylebadge" title="Humanizer ${st.score}/100 · ${esc(st.grade)} · ${st.avg} words/sentence · ${st.dlg}% dialogue · ${st.slop} AI cliché${st.slop === 1 ? "" : "s"}${st.notes && st.notes.length ? " · " + esc(st.notes.join(", ")) : ""}">human ${st.score}</span>`
      : "";
    const grid = shots.length ? `<div class="shots n${shots.length}">${shots.map((s, k) => {
      const bar = s.url ? `<figcaption class="shotbar">${s.seed !== null && s.seed !== undefined ? `<span class="chip">seed ${esc(String(s.seed))}</span>` : ""}<span class="grow"></span><button class="icobtn sm" type="button" data-more="${k}" title="More like this — same prompt, next seed" aria-label="More like this">${ICON.refresh}</button><button class="icobtn sm" type="button" data-cp="${k}" title="Copy this prompt" aria-label="Copy prompt">${ICON.copy}</button><button class="icobtn sm" type="button" data-dl="${k}" title="Download this picture" aria-label="Download">${ICON.download}</button></figcaption>` : "";
      const body = s.url ? `<img class="msgimg" data-mmedia="1" src="${esc(s.url)}" alt="Generated photograph">` : (s.error ? `<div class="shotfail">${esc(String(s.error).slice(0, 140))}</div>` : `<div class="shotwait"><span class="spinner"></span></div>`);
      return `<figure class="shot">${body}${bar}</figure>`;
    }).join("")}</div>` : "";
    const listItems = shots.filter(s => s.prompt).map(s => `<li>${esc(s.prompt)}${s.seed !== null && s.seed !== undefined ? ` <span class="shotseed">· seed ${esc(String(s.seed))}</span>` : ""}</li>`);
    const shotMeta = listItems.length && !ph ? `<details class="shotmeta"><summary>${ICON.camera} ${esc(m.lookLabel || "Photograph")}${m.directed ? " · directed" : ""} · ${shots.length} shot${shots.length === 1 ? "" : "s"}</summary><ol class="shotlist">${listItems.join("")}</ol></details>` : "";
    const errLine = m.error ? `<p class="shoterr">⚠️ ${esc(m.error)}</p>` : "";
    const photoCap = ph ? `<div class="photocap">
        <div class="phototags">${ph.shot_type ? `<span class="chip">${ICON.camera} ${esc(ph.shot_type)}</span>` : ""}${ph.hands_state ? `<span class="chip">hands: ${esc(ph.hands_state)}</span>` : ""}<span class="chip gold" title="Same character, same seed">seed ${esc(String(ph.seed))}</span></div>
        <p class="photoprompt">${esc(ph.prompt || "")}</p>
        ${ph.noimg ? `<p class="small" style="margin:0 0 8px">Image generation is off — prompt only.</p>` : ""}
        <div class="row tight">
          <button class="btn sm ghost" type="button" data-copy>${ICON.copy} Copy prompt</button>
          <button class="btn sm ghost" type="button" data-use title="Open in Photo studio">${ICON.pencil} Use prompt</button>
        </div>
      </div>` : "";
    const acts = [];
    if (canSpeak) acts.push(`<button class="icobtn" type="button" data-speak title="Read aloud" aria-label="Read this answer aloud">${ICON.volume}</button>`);
    if (m.role !== "user" && m.text && !m.error) acts.push(`<button class="icobtn" type="button" data-copytext title="Copy reply" aria-label="Copy this reply">${ICON.copy}</button>`);
    if (m.role !== "user") acts.push(`<button class="icobtn" type="button" data-retry${running ? " disabled" : ""} title="Retry this reply" aria-label="Retry this reply">${ICON.retry}</button>`);
    acts.push(`<button class="icobtn" type="button" data-del title="Delete this message and all after it" aria-label="Delete this message and all messages after it">${ICON.trash}</button>`);
    const vcount = g && g.count > 1 ? `<span class="vcount" title="Reply variants">${g.vi + 1} / ${g.count}</span>` : "";
    const body = `<div class="md">${m.role === "user" ? esc(m.text) : (m.text ? mdToHtml(m.text) : "")}</div>
      ${attachHtml}
      ${ph && m.img ? `<img class="msgimg" data-mmedia="1" src="${esc(m.img)}" alt="Generated candid photograph">` : ""}
      ${grid}
      ${photoCap}
      ${shotMeta}
      ${errLine}`;
    const vrow = g && g.count > 1
      ? `<div class="vrow${vSlideDir ? " slide-" + vSlideDir : ""}">
          ${g.vi > 0 ? `<button class="vnav" type="button" data-vprev title="Previous reply" aria-label="Previous reply">${ICON.back}</button>` : ""}
          <div class="vbody">${body}</div>
          ${g.vi < g.count - 1 ? `<button class="vnav" type="button" data-vnext title="Next reply" aria-label="Next reply">${ICON.chevron}</button>` : ""}
        </div>`
      : body;
    const foot = i === chatLen - 1 && m.role === "assistant"
      ? `<div class="msgfoot"><button class="icobtn" type="button" data-cont${running ? " disabled" : ""} title="Continue this reply" aria-label="Continue this reply">${ICON.cont}</button></div>`
      : "";
    el.innerHTML = `<div class="who">${m.role === "user" ? "You" : (ph ? "Camera" : "Assistant")}${badge}${vcount}<span class="msgacts">${acts.join("")}</span></div>
      ${vrow}${foot}`;
    const prev = el.querySelector("[data-vprev]"), next = el.querySelector("[data-vnext]");
    if (prev) prev.onclick = () => switchVariant(g, -1);
    if (next) next.onclick = () => switchVariant(g, 1);
    el.querySelector("[data-del]").onclick = () => confirmDelete(m);
    const retryBtn = el.querySelector("[data-retry]");
    if (retryBtn) retryBtn.onclick = () => retryVariant(m, i);
    const contBtn = el.querySelector("[data-cont]");
    if (contBtn) contBtn.onclick = () => continueReply(m, i);
    const copyText = el.querySelector("[data-copytext]");
    if (copyText) copyText.onclick = async () => {
      try { await navigator.clipboard.writeText(m.text || ""); toast("Reply copied"); }
      catch (e) { toast("Couldn't copy — your browser blocked the clipboard.", true); }
    };
    if (canSpeak) {
      const btn = el.querySelector("[data-speak]");
      btn.onclick = () => {
        if (speakingEl === el) { stopSpeaking(); setSpeaking(null); return; }
        setSpeaking(el);
        const ok = speakText(m.text, () => { if (speakingEl === el) setSpeaking(null); });
        if (!ok) setSpeaking(null);
      };
    }
    if (ph) {
      const cp = el.querySelector("[data-copy]"), us = el.querySelector("[data-use]");
      if (cp) cp.onclick = async () => {
        try { await navigator.clipboard.writeText(ph.prompt || ""); toast("Prompt copied"); }
        catch (e) { toast("Couldn't copy — your browser blocked the clipboard.", true); }
      };
      if (us) us.onclick = () => { setMode("image"); input.value = ph.prompt || ""; autosize(); input.focus(); };
    }
    if (shots.length) {
      const copy = async k => {
        try { await navigator.clipboard.writeText(shots[k].prompt || ""); toast("Prompt copied"); }
        catch (e) { toast("Couldn't copy — your browser blocked the clipboard.", true); }
      };
      el.querySelectorAll("[data-cp]").forEach(b => b.onclick = () => copy(Number(b.dataset.cp)));
      el.querySelectorAll("[data-dl]").forEach(b => b.onclick = () => downloadShot(shots[Number(b.dataset.dl)]));
      el.querySelectorAll("[data-more]").forEach(b => b.onclick = () => moreLikeThis(m, Number(b.dataset.more)));
    }
    return el;
  }
  function switchVariant(g, dir) {
    if (running) return;
    const chat = chatMessages();
    const target = chat[g.start + g.vi + dir];
    if (!target) return;
    vSlideDir = dir < 0 ? "prev" : "next";
    for (let k = g.start; k <= g.end; k++) chat[k].sel = k === g.start + g.vi + dir;
    if (speakingEl) setSpeaking(null);
    if (ttsAvailable()) stopSpeaking();
    saveChat();
    paintChat();
    vSlideDir = "";
    const row = chatEl.querySelector(".vrow");
    if (row) row.scrollIntoView({ block: "nearest", behavior: "auto" });
  }
  function confirmDelete(m) {
    confirmDialog(
      "Delete messages?",
      "Are you sure you want to delete this message? All messages after it will be deleted.",
      () => {
        const chat = chatMessages();
        const idx = chat.indexOf(m);
        if (idx < 0) return;
        if (running) running.stop && running.stop();
        if (speakingEl) setSpeaking(null);
        if (ttsAvailable()) stopSpeaking();
        chat.splice(idx);
        streamingMsg = null;
        saveChat(); paintChat({ forceScroll: true }); renderControls(false);
      }
    );
  }
  function downloadShot(shot) {
    if (!shot || !shot.url) return;
    try {
      const a = document.createElement("a");
      a.href = shot.url;
      const ext = /^data:image\/png/.test(shot.url) ? "png" : /^data:image\/gif/.test(shot.url) ? "gif" : /^data:image\/jpeg/.test(shot.url) ? "jpg" : "webp";
      a.download = `westeros-${shot.seed !== null && shot.seed !== undefined ? shot.seed : Date.now()}.${ext}`;
      document.body.appendChild(a); a.click(); a.remove();
    } catch (e) { toast("Couldn't download the picture.", true); }
  }
  function setSpeaking(el) {
    if (speakingDec) { undecorateWords(speakingDec); speakingDec = null; }
    if (speakingEl) { speakingEl.classList.remove("speaking"); delete speakingEl.dataset.voiceLoading; const b = speakingEl.querySelector("[data-speak]"); if (b) { b.innerHTML = ICON.volume; b.title = "Read aloud"; } }
    speakingEl = el;
    if (el) {
      el.classList.add("speaking");
      const md = el.querySelector(".md");
      if (md) speakingDec = decorateWords(md, 0);
      const b = el.querySelector("[data-speak]");
      if (b) b.innerHTML = ICON.volumeOff;
    }
  }

  /* ---------- sending ---------- */
  function renderControls(busy) {
    sendBtn.innerHTML = busy ? ICON.stop : ICON.send;
    sendBtn.setAttribute("aria-label", busy ? "Stop generating" : "Send");
    sendBtn.classList.toggle("gold", !busy);
    sendBtn.onclick = () => { if (running) { running.stop && running.stop(); } else send(input.value); };
  }
  function normalizeHistory(list) {
    return list
      .filter(m => m.role === "user" || (m.text && !m.img && !m.photo && !m.shots && !m.error))
      .map(m => ({ role: m.role, text: m.text || "" }));
  }
  function pushBot(fields = {}) {
    const bot = { role: "assistant", text: "", ...fields };
    chatMessages().push(bot);
    saveChat(); paintChat({ forceScroll: true });
    return bot;
  }

  async function send(text) {
    text = (text || "").trim();
    const media = pendingMedia.slice();
    if ((!text && !media.length) || running) return;
    pendingMedia = []; paintAttach(); paintNote();
    if (speakingEl) setSpeaking(null);
    if (ttsAvailable()) stopSpeaking();
    commitVariants();                 // the selected answer above stays, its alternatives vanish
    captureScroll();
    const chat = chatMessages();
    chat.push({ role: "user", text, ...(media.length ? { media } : {}) });
    saveChat(); paintChat({ forceScroll: true });
    input.value = ""; autosize();
    if (mode === "photo") return generatePhotoTurn(pushBot({ text: "", img: "", pending: true }));
    if (mode === "image") {
      const look = lookFor("studio");
      return generateImageTurn(pushBot({ text: "", pending: true, lookId: look.id, lookLabel: look.label, prompts: [], shots: placeholderShots(getImagingConfig().batch) }), text);
    }
    const history = normalizeHistory(chat.slice(0, -1));
    const bot = pushBot({ text: "" });
    const images = media.length && getConfig().provider !== "builtin"
      ? media.map(a => ({ dataUrl: resolveToken(a.url), alt: a.alt })).filter(x => /^data:image\//.test(x.dataUrl || "")).slice(0, 2)
      : [];
    await generateText(bot, { question: text, history, append: false, images });
  }
  /** One-click picture generation from whatever is typed in the composer. */
  async function sendImageNow() {
    const prompt = (input.value || "").trim();
    if (!prompt) { input.focus(); toast("Describe what you want to see first."); return; }
    if (running) return;
    if (mode !== "chat") setMode("chat");
    if (speakingEl) setSpeaking(null);
    if (ttsAvailable()) stopSpeaking();
    commitVariants();
    captureScroll();
    const look = lookFor("studio");
    const count = Number(getImagingConfig().batch) || 1;
    chatMessages().push({ role: "user", text: prompt });
    input.value = ""; autosize();
    const bot = pushBot({ text: "", pending: true, lookId: look.id, lookLabel: look.label, prompts: [], shots: placeholderShots(count) });
    await generateImageTurn(bot, prompt);
  }

  /** Retry an assistant reply: slide the old one aside and add a new variant beside it. */
  async function retryVariant(m, idx) {
    if (running) return;
    if (speakingEl) setSpeaking(null);
    if (ttsAvailable()) stopSpeaking();
    const chat = chatMessages();
    const g = m.group ? variantGroup(idx) : null;
    const start = g ? g.start : idx, end = g ? g.end : idx;
    const prefix = chat.slice(0, start);
    let userIdx = -1;
    for (let k = prefix.length - 1; k >= 0; k--) if (prefix[k].role === "user") { userIdx = k; break; }
    const question = userIdx >= 0 ? prefix[userIdx].text : "";
    const history = normalizeHistory(userIdx >= 0 ? prefix.slice(0, userIdx) : prefix);
    const group = m.group || newGroupId();
    for (let k = start; k <= end; k++) { chat[k].group = group; chat[k].sel = false; }
    captureScroll();
    const bot = { role: "assistant", group, sel: true, text: "" };
    chat.splice(end + 1, 0, bot);
    vSlideDir = "next";
    saveChat(); paintChat({ forceScroll: true });
    vSlideDir = "";
    if (mode === "image") return generateImageTurn(bot, question);
    if (mode === "photo") return generatePhotoTurn(bot);
    await generateText(bot, { question, history, append: false });
  }

  /** Continue from the latest assistant reply. */
  async function continueReply(m, idx) {
    if (running) return;
    const chat = chatMessages();
    if (idx !== chat.length - 1 || m.role !== "assistant") return;
    if (speakingEl) setSpeaking(null);
    if (ttsAvailable()) stopSpeaking();
    commitVariants();
    const last = chatMessages()[chatMessages().length - 1];
    captureScroll();
    if (mode === "image") {
      const src = (last.shots || [])[0];
      if (src && src.prompt) return moreLikeThis(last, 0);
      return;
    }
    if (mode === "photo") return generatePhotoTurn(pushBot({ text: "", img: "", pending: true }));
    const history = normalizeHistory(chatMessages().slice(0, -1));
    history.push({ role: "assistant", text: last.text || "" });
    await generateText(last, {
      question: "Continue your previous answer.",
      history, append: true,
      task: "Continue the Assistant's previous reply naturally, without repeating it.",
    });
  }

  /** One text-generation turn — new answer, retry variant, or continuation of the last answer. */
  async function generateText(bot, { question, history, append = false, task = "", images = [] }) {
    running = { stop() {} };          // guard against double-clicks before the AI call starts
    renderControls(true);
    const hz = getHumanizeConfig();
    const creative = hz.enabled && isCreativeRequest(append ? (bot.text || "") : question, history);
    const prof = creative ? await styleProfile() : null;
    const brief = creative ? buildStyleBrief(hz, prof) : "";
    const draftOnly = creative && hz.strength === "rewrite";
    const baseLen = append ? bot.text.length : 0;
    let firstChunk = true;
    streamingMsg = bot;
    paintChat({ forceScroll: true });
    let raf = 0;
    const setStage = html => {
      const mdEl = chatEl.querySelector(".msg.streaming .md");
      if (mdEl) mdEl.innerHTML = html;
      scrollChat();
    };
    const paint = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => { raf = 0; setStage(mdToHtml(bot.text)); });
    };
    const onChunk = t => {
      if (append && firstChunk && bot.text && !/\s$/.test(bot.text) && !/^\s/.test(t)) bot.text += "\n\n";
      firstChunk = false;
      bot.text += t;
      paint();
    };
    try {
      const h = runAI({ question, history, onChunk, styleBrief: draftOnly ? "" : brief, task, images });
      running = h;
      await h.done;
      if (draftOnly && !append && bot.text.trim().split(/\s+/).length > 20) {
        const draft = bot.text;
        bot.text = "";
        setStage(`<p class="small" style="margin:0"><span class="spinner" style="display:inline-block;vertical-align:middle;margin-right:8px"></span>Rewriting it the way a novelist would…</p>`);
        try {
          const r = runAI({ question: draft, history: [], onChunk, systemPrompt: rewriteSystem(hz, prof), useContext: false });
          running = r;
          await r.done;
          if (!bot.text.trim()) bot.text = draft;
        } catch (e2) {
          const mt2 = (e2 && e2.message) || String(e2);
          bot.text = /abort|stopped/i.test(mt2) || (e2 && e2.name === "AbortError") ? draft : draft + "\n\n⚠️ The rewrite pass failed: " + mt2;
        }
      }
    } catch (e) {
      const msgText = (e && e.message) || String(e);
      if (!/abort|stopped/i.test(msgText) && !(e && e.name === "AbortError")) {
        if (!bot.text) bot.text = "⚠️ " + msgText;
        else bot.text += "\n\n⚠️ " + msgText;
      }
    } finally {
      running = null;
      streamingMsg = null;
      const fresh = append ? bot.text.slice(baseLen) : bot.text;
      if (creative && hz.deslop && fresh) {
        try {
          const d = deslop(fresh);
          if (d.changes.length) bot.text = append ? bot.text.slice(0, baseLen) + d.text : d.text;
        } catch (e) { /* keep the streamed text */ }
      }
      if (creative && bot.text && !/^⚠️/.test(bot.text)) {
        try {
          const sc = scoreProse(bot.text);
          if (sc.metrics.sentences >= 2) bot.style = { score: sc.score, grade: sc.grade, avg: sc.metrics.avg, dlg: Math.round(sc.metrics.dialogueShare * 100), slop: sc.metrics.slopTotal, notes: sc.notes };
        } catch (e) { /* scoring is optional */ }
      }
      saveChat(); paintChat({ forceScroll: true }); renderControls(false);
      const v = getVoiceConfig();
      const spoken = append ? bot.text.slice(baseLen) : bot.text;
      if (v.read && spoken && !/^⚠️/.test(spoken)) {
        const last = chatEl.lastElementChild;
        setSpeaking(last);
        speakText(spoken, () => { if (speakingEl === last) setSpeaking(null); });
      }
      input.focus();
    }
  }

  /* ---------- photo studio (photoreal image generation) ---------- */
  function placeholderShots(count) { return Array.from({ length: count }, () => ({ url: "", prompt: "", seed: null, pending: true })); }

  async function fillBatch(bot, { prompts, negative, count, seed = null, maxDim }) {
    streamingMsg = bot;
    const setStage = s => { bot.text = s; paintChat(); };
    setStage(count > 1 ? `Taking ${count} photographs…` : "Taking the photograph…");
    try {
      const shots = await generateShots({
        prompts, negative, count, seed, maxDim: maxDim || (count > 1 ? 680 : 880),
        onShot: (i, s) => { bot.shots[i] = { ...s, pending: false }; paintChat(); },
      });
      bot.shots = shots;
      const failed = shots.filter(s => s.error);
      if (failed.length === shots.length) bot.error = failed[0].error;
      else if (failed.length) bot.error = `${failed.length} of ${count} shots failed: ${failed[0].error}`;
    } catch (e) {
      bot.error = (e && e.message) || String(e);
    } finally {
      bot.text = "";
      delete bot.pending;
      streamingMsg = null;
      running = null;
      saveChat(); paintChat(); renderControls(false);
      input.focus();
    }
  }

  async function generateImageTurn(bot, text) {
    const ic = getImagingConfig(), look = lookFor("studio"), count = ic.batch;
    Object.assign(bot, { text: "", pending: true, lookId: look.id, lookLabel: look.label, prompts: [], shots: placeholderShots(count) });
    delete bot.error; delete bot.directed;
    streamingMsg = bot;
    running = { stop() { /* a photograph can't be stopped mid-frame */ } };
    renderControls(true);
    paintChat({ forceScroll: true });
    try {
      bot.text = "Directing the shot…"; paintChat();
      let prompts = [text];
      if (ic.enhance) {
        const d = await directPrompt({ text, count, look });
        if (d.prompts.length) prompts = d.prompts;
        bot.directed = d.source === "ai";
      }
      bot.prompts = prompts.map(p => buildShotPrompt(p, look, ic.extra));
      bot.negative = buildShotNegative(look, { extra: ic.negative });
    } catch (e) {
      bot.error = (e && e.message) || String(e);
      bot.text = ""; delete bot.pending; running = null;
      streamingMsg = null;
      saveChat(); paintChat({ forceScroll: true }); renderControls(false);
      return;
    }
    await fillBatch(bot, { prompts: bot.prompts, negative: bot.negative, count, seed: null, maxDim: count > 1 ? 680 : 880 });
  }

  /** "More like this" — the same prompt again, starting from the shot's own seed + 1. */
  async function moreLikeThis(m, k) {
    if (running) return;
    const src = (m.shots || [])[k];
    if (!src || !src.prompt) return;
    const ic = getImagingConfig(), count = ic.batch;
    const seed = src.seed !== null && src.seed !== undefined && Number.isFinite(Number(src.seed)) ? Number(src.seed) + 1 : null;
    const negative = m.negative || buildShotNegative(lookFor("studio"), { extra: ic.negative });
    const chat = chatMessages();
    chat.push({ role: "assistant", text: "", pending: true, lookId: m.lookId || "", lookLabel: m.lookLabel || "", directed: false, negative, prompts: [src.prompt], shots: placeholderShots(count) });
    saveChat(); paintChat({ forceScroll: true });
    const bot = chatMessages()[chatMessages().length - 1];
    running = { stop() { /* one-shot */ } };
    renderControls(true);
    await fillBatch(bot, { prompts: [src.prompt], negative, count, seed, maxDim: count > 1 ? 680 : 880 });
  }

  /* ---------- roleplay photo mode ---------- */
  async function generatePhotoTurn(bot) {
    streamingMsg = bot;
    running = { stop() { /* a photograph can't be stopped mid-frame */ } };
    renderControls(true);
    paintChat({ forceScroll: true });
    const say = (msg, spin) => {
      const mdEl = chatEl.querySelector(".msg.streaming .md");
      if (mdEl) mdEl.innerHTML = `<p class="small" style="margin:0">${spin ? '<span class="spinner" style="display:inline-block;vertical-align:middle;margin-right:8px"></span>' : ""}${esc(msg)}</p>`;
      scrollChat();
    };
    try {
      const st = activePhotoState();
      if (!st || st.identity.trim().length < 8) throw new Error("Describe the character first — press Edit.");
      say("Framing the shot…", true);
      // the roleplay transcript so far, without earlier camera captions
      const history = chatMessages()
        .filter(m => m.role === "user" || (m.text && !m.img && !m.photo && !m.shots && !m.error))
        .map(m => ({ role: m.role, content: m.text || "" }));
      const config = makePhotoAIConfig();
      const out = await runRpImageTurn({
        state: st, chatHistory: history, config,
        onStep: step => { if (step === "image") say("Developing the photograph…", true); },
      });
      // the model may have moved the scene or changed the outfit; the seed is pinned from here on
      savePhotoChar(out.state);
      paintPhoto(); fillPhotoFields();
      const p = out.payload, im = out.image;
      bot.photo = {
        prompt: p.prompt, negative_prompt: p.negative_prompt, shot_type: p.shot_type, hands_state: p.hands_state,
        seed: p.seed, outfit: out.state.outfit, scene: out.state.scene, model: p.model,
      };
      if (im && im.url) bot.img = im.url;
      else if (im && im.error) bot.text = "⚠️ " + im.error;
      else bot.photo.noimg = true;
    } catch (e) {
      bot.text = "⚠️ " + ((e && e.message) || String(e));
    } finally {
      delete bot.pending;
      streamingMsg = null;
      running = null;
      saveChat(); paintChat(); renderControls(false);
      input.focus();
    }
  }

  function autosize() { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 200) + "px"; }

  /* ---------- mode buttons + one-click image generation + attachments ---------- */
  modeBtn.onclick = () => setMode(mode === "image" ? "chat" : "image");
  photoBtn.onclick = () => setMode(mode === "photo" ? "chat" : "photo");
  $("#genImgBtn", root).onclick = () => sendImageNow();
  const addMedia = rec => {
    if (pendingMedia.length >= 4) { toast("Up to 4 attachments per message.", true); return; }
    pendingMedia.push({ url: mediaToken(rec), alt: rec.alt || rec.name || "image", type: rec.type });
    paintAttach(); paintNote();
    toast("Image attached");
  };
  attachMediaPicker($("#attachBtn", root), addMedia);
  attachMediaDrop($(".askbar", root), addMedia);
  attachMediaDrop(chatEl, addMedia);

  /* ---------- photo character sheet ---------- */
  photoToggle.onclick = () => setPhotoEditor(photoEdit.hidden);
  $("#phSave", root).onclick = () => {
    const name = $("#phName", root).value.trim();
    const identity = $("#phIdentity", root).value.trim();
    if (!name) { toast("Give the character a name.", true); $("#phName", root).focus(); return; }
    if (identity.length < 8) { toast("Describe the character first.", true); $("#phIdentity", root).focus(); return; }
    const cur = activePhotoState();
    const same = cur && (cur.name || cur.character_id).toLowerCase() === name.toLowerCase();
    const id = same ? cur.character_id : (slug(name) || "character");
    const seedRaw = $("#phSeed", root).value.trim();
    const seed = seedRaw === "" ? null : Math.max(0, Math.min(4294967295, Math.floor(Number(seedRaw)) || 0));
    const st = new RoleplayState({ character_id: id, name, identity, outfit: $("#phOutfit", root).value.trim(), scene: $("#phScene", root).value.trim(), seed });
    savePhotoChar(st, name);
    fillPhotoFields(); paintPhoto(); setPhotoEditor(false);
    toast(`Saved ${name} · seed ${st.resolvedSeed()}`);
  };
  $("#phPick", root).onchange = e => { setActivePhotoChar(e.target.value || ""); fillPhotoFields(); paintPhoto(); };
  $("#phNew", root).onclick = () => { setActivePhotoChar(""); fillPhotoFields(); paintPhoto(); setPhotoEditor(true); $("#phName", root).focus(); };
  $("#phDel", root).onclick = () => {
    const st = activePhotoState();
    if (!st || !listPhotoChars()[st.character_id]) return;
    confirmDialog("Delete this character?", `“${st.name || st.character_id}”, its outfit and its scene will be removed from this browser.`, () => {
      deletePhotoChar(st.character_id); fillPhotoFields(); paintPhoto(); toast("Character deleted");
    });
  };

  /* ---------- dictation ---------- */
  if (micAvailable) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    let rec = null;
    micBtn.onclick = () => {
      if (rec) { try { rec.stop(); } catch (e) { /* noop */ } return; }
      try {
        rec = new SR();
        rec.lang = navigator.language || "en-US";
        rec.interimResults = true;
        rec.continuous = false;
        const base = input.value ? input.value.trim() + " " : "";
        rec.onresult = ev => {
          let txt = "";
          for (let i = 0; i < ev.results.length; i++) txt += ev.results[i][0].transcript;
          input.value = base + txt;
          autosize();
        };
        rec.onerror = ev => { toast("Dictation error: " + (ev.error || "unknown"), true); };
        rec.onend = () => { rec = null; micBtn.classList.remove("on"); micBtn.title = "Dictate your question"; };
        micBtn.classList.add("on"); micBtn.title = "Stop dictating";
        rec.start();
      } catch (e) { rec = null; micBtn.classList.remove("on"); toast("Couldn't start dictation.", true); }
    };
  }

  /* ---------- events ---------- */
  input.addEventListener("input", autosize);
  input.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (!running) send(input.value); } });
  $("#clearChat", root).onclick = () => { if (running) running.stop && running.stop(); if (ttsAvailable()) stopSpeaking(); streamingMsg = null; clearChat(); paintChat({ forceScroll: true }); };
  $("#aiSet", root).onclick = () => openSettings("settings");
  $$("#sugg button", root).forEach(b => b.onclick = () => send(b.textContent));
  $("#hzBtn", root).onclick = () => { setHumanizeConfig({ enabled: !getHumanizeConfig().enabled }); paintHz(); };
  $("#spiceBtn", root).onclick = () => {
    const order = ["off", "sensual", "explicit"];
    const cur = getHumanizeConfig().spice;
    setHumanizeConfig({ spice: order[(order.indexOf(cur) + 1) % order.length] });
    paintHz();
  };

  const offChat = onChatChange(() => { paintChat(); });
  const offExtra = onExtraContext(() => paintExtra());
  const offSpeech = onSpeechStatus(s => {
    if (!speakingEl) return;
    const loading = s.status === "loading";
    if (loading) speakingEl.dataset.voiceLoading = "1"; else delete speakingEl.dataset.voiceLoading;
    const b = speakingEl.querySelector("[data-speak]");
    if (b) b.title = loading ? `Loading voice…${s.progress ? " " + s.progress + "%" : ""}` : "Stop reading aloud";
    if (s.error) toast(s.error, true);
  });
  const offProgress = onSpeechProgress(p => { if (speakingDec) setActiveWord(speakingDec, p ? p.wordIndex : null); });
  const onScroll = () => { followChat = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 160; };
  window.addEventListener("scroll", onScroll, { passive: true });
  const onSettings = () => { paintSummary(); paintHz(); paintNote(); paintPhoto(); if (!running) paintChat(); };
  const onPrefs = () => paintSummary();
  window.addEventListener("settingschange", onSettings);
  window.addEventListener("prefschange", onPrefs);
  window.addEventListener("aisettingschange", onSettings);
  const obs = new MutationObserver(() => {
    if (!document.body.contains(chatEl)) {
      offChat(); window.removeEventListener("scroll", onScroll);
      offSpeech();
      offProgress();
      offExtra();
      window.removeEventListener("settingschange", onSettings);
      window.removeEventListener("prefschange", onPrefs);
      window.removeEventListener("aisettingschange", onSettings);
      obs.disconnect();
    }
  });
  obs.observe(document.body, { childList: true, subtree: true });

  // deep link ?q=
  const q = new URLSearchParams(location.hash.split("?")[1] || "").get("q");
  if (q) { input.value = q; autosize(); setTimeout(() => send(q), 200); }
  else input.focus();
}
