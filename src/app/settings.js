/* settings.js — the settings sheet: Profile · Preferences · Settings (account, backup, AI, data, about). */
import { $, $$, esc, cfg, toast, href, initials, ACCENTS, THEMES, READER, applyReaderPrefs, setTheme } from "./core.js";
import { ICON, openLayer, confirmDialog } from "./ui.js";
import * as Acc from "./account.js";
import {
  PROVIDERS, PERSONAS, getConfig, setConfig, listModels,
  IMAGE_PROVIDERS, IMAGE_SIZES, getImageConfig, setImageConfig,
  getVoiceConfig, setVoiceConfig, listVoices, ttsAvailable, speakText, stopSpeaking, dictationAvailable,
  clearChat, chatMessages,
} from "./ai.js";
import { getHumanizeConfig, setHumanizeConfig, HSTRENGTH, HSPICE, styleProfile, corpusSummary, scoreProse, deslop } from "./humanize.js";
import { PARADEE_VOICES, SPEECH_ENGINES, onSpeechStatus } from "./speech.js";
import { fileToMediaData, mediaStats, mediaKeys, deleteMedia } from "./media.js";
import { MUSIC, AMBIENCE, SFX_KEYS, SFX_LIBRARY, AUDIO_KEYS, getAudioConfig, setAudioConfig, audition, stopAudition, isAuditioning, sfx, nowPlaying, getAudioError, isUnlocked } from "./audio.js";
import { getPhotoConfig, setPhotoConfig, listPhotoChars } from "./photo.js";
import { LOOKS, LOOK_IDS, DEFAULT_LOOK, getImagingConfig, setImagingConfig } from "./imaging.js";
import { vaultHtml, bindVault } from "./vault-ui.js";
import { resizeImage, uploadAsset, sha256Hex, cacheStats, pruneCaches, LIMITS } from "./cloud.js";
import { NET } from "./net.js";
import { vaultInfo, clearVaultDownloads, flushOutbox } from "./cloud-vault.js";

let activeLayer = null;
let currentTab = "settings";
let closeSheetFn = null;

Acc.onAccount(() => { if (activeLayer) render(activeLayer); });

/* ---------- shell ---------- */
export function openSettings(tab) {
  if (activeLayer) {
    if (tab && tab !== currentTab) { currentTab = tab; render(activeLayer); }
    return;
  }
  currentTab = tab || (Acc.isSignedIn() ? "profile" : "settings");
  const html = `<div class="sheet" role="dialog" aria-modal="true" aria-label="Settings">
    <header class="sheethead">
      <div class="tabs2" role="tablist" aria-label="Settings sections"></div>
      <button class="iconbtn sheetclose" type="button" data-close aria-label="Close settings" title="Close">${ICON.close}</button>
    </header>
    <div class="sheetbody" tabindex="-1"></div>
  </div>`;
  closeSheetFn = openLayer(html, {
    className: "layer sheetlayer",
    onMount(layer, close) {
      activeLayer = layer;
      layer.querySelector("[data-close]").onclick = close;
      render(layer);
    },
    onClose() {
      activeLayer = null; closeSheetFn = null;
      try { stopAudition(); } catch (e) { /* noop */ }   // leaving the sheet brings the normal music back
      try { window.dispatchEvent(new CustomEvent("settingschange")); window.dispatchEvent(new CustomEvent("aisettingschange")); } catch (e) { /* noop */ }
    },
  });
}
export function closeSettings() { if (closeSheetFn) closeSheetFn(); }

function tabList() {
  return Acc.isSignedIn()
    ? [["profile", "Profile", ICON.user], ["preferences", "Preferences", ICON.sliders], ["settings", "Settings", ICON.settings]]
    : [["preferences", "Preferences", ICON.sliders], ["settings", "Settings", ICON.settings]];
}

function render(layer) {
  if (!layer || !document.body.contains(layer)) return;
  const list = tabList();
  if (!list.some(t => t[0] === currentTab)) currentTab = list[list.length - 1][0];
  const bar = layer.querySelector(".tabs2");
  bar.innerHTML = list.map(([k, label, ic]) => `<button type="button" role="tab" aria-selected="${k === currentTab}" data-tab="${k}" class="${k === currentTab ? "on" : ""}"${k === currentTab ? "" : ' tabindex="-1"'}>${ic}<span>${esc(label)}</span></button>`).join("");
  $$("button", bar).forEach(b => b.onclick = () => {
    const byKey = document.activeElement === b;
    currentTab = b.dataset.tab;
    render(layer);
    if (byKey) { const again = layer.querySelector(`.tabs2 [data-tab="${currentTab}"]`); if (again) again.focus(); }
  });
  // arrow keys move between tabs and select them (the tablist is one stop in the Tab order)
  bar.onkeydown = e => {
    if (!/^(ArrowLeft|ArrowRight|Home|End)$/.test(e.key)) return;
    const tabs = $$("button", bar), cur = tabs.indexOf(document.activeElement);
    if (cur < 0) return;
    e.preventDefault();
    const next = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : (cur + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    currentTab = tabs[next].dataset.tab;
    render(layer);
    const again = layer.querySelector(`.tabs2 [data-tab="${currentTab}"]`);
    if (again) again.focus();
  };
  const body = layer.querySelector(".sheetbody");
  body.innerHTML = currentTab === "profile" ? profileHtml() : currentTab === "preferences" ? prefsHtml() : settingsHtml();
  body.scrollTop = 0;
  body.classList.remove("fadein"); void body.offsetWidth; body.classList.add("fadein");
  if (currentTab === "profile") bindProfile(layer, body);
  else if (currentTab === "preferences") bindPrefs(layer, body);
  else bindSettings(layer, body);
}

/* ---------- helpers ---------- */
const on = (root, id, fn) => { const el = $("#" + id, root); if (el) el.onclick = fn; return el; };
function fmtBytes(n) {
  if (n < 1024) return Math.round(n) + " B";
  const u = ["KB", "MB", "GB", "TB"]; let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
  return n.toFixed(n < 10 ? 1 : 0) + " " + u[i];
}
const accBlock = (title, bodyHtml, { extra = "", open = false, extraId = "", icon = "", flush = false } = {}) =>
  `<details class="acc${flush ? " acclive" : ""}"${open ? " open" : ""}><summary>${icon ? `<span class="acci">${icon}</span>` : ""}<span>${esc(title)}</span>${extra !== "" ? `<span class="count"${extraId ? ` id="${extraId}"` : ""}>${esc(extra)}</span>` : ""}</summary><div class="accbody">${bodyHtml}</div></details>`;

function destLabel(conf) {
  return conf.provider === "builtin" ? "Built-in assistant"
    : conf.provider === "local" ? (conf.baseUrl || "your localhost model")
      : (conf.baseUrl || "your API endpoint");
}

/* =====================================================================
   PROFILE
   ===================================================================== */
async function mediaToDataUrl(file, { maxDim = 1200 } = {}) {
  const d = await fileToMediaData(file, { maxDim });
  if (!/^image\//.test(d.type)) throw new Error("Choose an image (PNG, JPEG, WebP, GIF or AVIF).");
  return d.url;
}

function profileHtml() {
  const u = Acc.account();
  if (!u) return `<div class="empty">You're not signed in.</div>`;
  const joined = u.createdAt ? new Date(u.createdAt).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }) : "";
  const name = u.displayName || u.username;
  const ini = esc(initials(name)).replace(/[^A-Z]/g, "") || "?";
  const ava = u.avatar
    ? `<img src="${esc(u.avatar)}" alt="" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'initials',textContent:'${ini}'}))">`
    : `<span class="initials">${ini}</span>`;
  return `
  <section class="ph">
    <div class="ph-banner${u.banner ? " hasimg" : ""}" id="bannerBox"${u.banner ? ` style="background-image:url('${esc(u.banner)}')"` : ""}>
      <button class="editb" type="button" id="bannerBtn" title="Set a banner — image, GIF or WebP, up to 8 MB">${ICON.pencil}<span>Edit banner</span></button>
      ${u.banner ? `<button class="editb ghost" type="button" id="bannerDel" title="Remove banner" aria-label="Remove banner">${ICON.trash}</button>` : ""}
    </div>
    <div class="ph-top">
      <div class="ph-ava">
        <span class="avatar xl" id="avaBox">${ava}</span>
        <button class="avaedit" type="button" id="avaBtn" title="Change profile photo" aria-label="Change profile photo">${ICON.camera}</button>
      </div>
      <div class="ph-meta">
        <h2>${esc(name)}</h2>
        <p class="small">@${esc(u.username)}${joined ? " · joined " + esc(joined) : ""}</p>
        <p class="small">Profile avatars are uploaded to the configured upload host and visible to everyone.</p>
      </div>
    </div>
    <input type="file" id="bannerFile" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" hidden>
    <input type="file" id="avaFile" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" hidden>
  </section>

  ${accBlock("Your details", `<div class="formgrid">
      <label class="field"><span>${ICON.lock} Username</span><input type="text" id="pfUser" value="${esc(u.username)}" readonly aria-readonly="true"><small class="small">Can't be changed.</small></label>
      <label class="field"><span>Display name</span><input type="text" id="pfName" maxlength="40" value="${esc(u.displayName || "")}" placeholder="How your name shows up" autocomplete="nickname"></label>
      <label class="field span2"><span>Bio <i class="small" id="bioCount"></i></span><textarea id="pfBio" maxlength="280" rows="3" placeholder="A few words about you…">${esc(u.bio || "")}</textarea></label>
    </div>
    <div class="row" style="margin-top:6px">
      <button class="btn gold" id="pfSave" type="button">${ICON.check} Save changes</button>
    </div>`, { icon: ICON.user, extra: u.displayName || u.username, extraId: "pfLabel" })}

  <div class="row" style="margin-top:4px"><button class="btn ghost" id="pfOut" type="button">${ICON.logOut} Log out</button></div>`;
}

function bindProfile(layer, body) {
  const u = Acc.account();
  if (!u) return;
  const bannerFile = $("#bannerFile", body), avaFile = $("#avaFile", body);
  const bio = $("#pfBio", body), bioCount = $("#bioCount", body), nameInput = $("#pfName", body);
  const paintCount = () => { bioCount.textContent = `${bio.value.length}/280`; };
  paintCount();
  bio.addEventListener("input", paintCount);

  on(body, "bannerBtn", () => bannerFile.click());
  bannerFile.onchange = async () => {
    const f = bannerFile.files && bannerFile.files[0];
    if (!f) return;
    toast("Preparing banner…");
    try { await Acc.updateProfile({ banner: await mediaToDataUrl(f, { maxDim: 1600 }) }); toast("Banner updated"); }
    catch (e) { toast(e.message || "Couldn't use that image.", true); }
    bannerFile.value = "";
  };
  on(body, "bannerDel", async () => { try { await Acc.updateProfile({ banner: "" }); toast("Banner removed"); } catch (e) { toast(e.message || e, true); } });

  on(body, "avaBtn", () => avaFile.click());
  avaFile.onchange = async () => {
    const f = avaFile.files && avaFile.files[0];
    if (!f) return;
    toast("Preparing photo…");
    try {
      const [a64, a128] = await Promise.all([resizeImage(f, 64, "image/webp"), resizeImage(f, 128, "image/webp")]);
      const hash = await sha256Hex(await a128.arrayBuffer());
      const [u64, u128] = await Promise.all([uploadAsset(a64), uploadAsset(a128)]);
      const local = await mediaToDataUrl(f, { maxDim: 512 });
      await Acc.updateProfile({ avatar: local });
      const vaultKey = await sha256Hex("ifvault:" + u.username.toLowerCase() + ":" + u.passHash);
      await NET.setAvatar({ username: u.username, vaultKey, avatarHash: hash, url64: u64.url, url128: u128.url, bytes: u128.size });
      toast("Profile photo updated");
    }
    catch (e) { toast(e.message || "Couldn't use that image.", true); }
    avaFile.value = "";
  };

  on(body, "pfSave", async () => {
    try { await Acc.updateProfile({ displayName: nameInput.value.trim() || u.username, bio: bio.value.trim() }); toast("Profile saved"); }
    catch (e) { toast(e.message || e, true); }
  });
  nameInput.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); $("#pfSave", body).click(); } });
  on(body, "pfOut", () => { Acc.signOut(); toast("Logged out"); });
}

/* =====================================================================
   PREFERENCES
   ===================================================================== */
function prefsHtml() {
  const theme = cfg.get("theme", "system");
  const accent = cfg.get("accent", "gold");
  const density = cfg.get("density", "comfortable");
  const fs = READER.fs(), lh = READER.lh(), font = READER.font();
  const motion = !!cfg.get("reduceMotion", false);
  const themeLbl = (THEMES.find(t => t[0] === theme) || THEMES[2])[1];
  const accentLbl = (ACCENTS.find(a => a.id === accent) || ACCENTS[0]).label;
  const densityLbl = density === "compact" ? "Compact" : "Comfortable";
  return `
  ${accBlock("Appearance", `<div class="setcard">
    <div class="setrow">
      <div><b>Theme</b></div>
      <div class="seg" id="themeSeg" role="group" aria-label="Theme">${THEMES.map(([k, label, ic]) => `<button type="button" data-v="${k}" class="${theme === k ? "on" : ""}" aria-pressed="${theme === k}">${ICON[ic]}<span>${label}</span></button>`).join("")}</div>
    </div>
    <div class="setrow">
      <div><b>Accent colour</b></div>
      <div class="swatches" id="accentRow" role="group" aria-label="Accent colour">${ACCENTS.map(a => `<button type="button" data-v="${a.id}" class="${accent === a.id ? "on" : ""}" style="--sw:${a.sw}" title="${a.label}" aria-label="${a.label}" aria-pressed="${accent === a.id}"></button>`).join("")}</div>
    </div>
    <div class="setrow">
      <div><b>Density</b></div>
      <div class="seg" id="densitySeg" role="group" aria-label="Density">${[["comfortable", "Comfortable"], ["compact", "Compact"]].map(([k, l]) => `<button type="button" data-v="${k}" class="${density === k ? "on" : ""}" aria-pressed="${density === k}">${l}</button>`).join("")}</div>
    </div>
  </div>`, { icon: ICON.palette, extra: `${themeLbl} · ${accentLbl} · ${densityLbl}`, extraId: "apprLabel", flush: true })}

  ${accBlock("Reading", `<div class="setcard">
    <div class="setrow">
      <div><b>Text size</b><p class="small"><span id="fsVal">${fs}</span> px</p></div>
      <div class="row tight"><button class="btn sm ghost" type="button" id="fsMinus" aria-label="Smaller text" title="Smaller text">${ICON.minus}</button><button class="btn sm ghost" type="button" id="fsPlus" aria-label="Larger text" title="Larger text">${ICON.plus}</button></div>
    </div>
    <div class="setrow">
      <div><b>Line spacing</b></div>
      <div class="seg" id="lhSeg" role="group" aria-label="Line spacing">${[[1.55, "Tight"], [1.75, "Normal"], [2, "Airy"]].map(([v, l]) => `<button type="button" data-v="${v}" class="${Math.abs(lh - v) < 0.06 ? "on" : ""}" aria-pressed="${Math.abs(lh - v) < 0.06}">${l}</button>`).join("")}</div>
    </div>
    <div class="setrow">
      <div><b>Typeface</b></div>
      <div class="seg" id="fontSeg" role="group" aria-label="Typeface">${[["serif", "Serif"], ["sans", "Sans"]].map(([k, l]) => `<button type="button" data-v="${k}" class="${font === k ? "on" : ""}" aria-pressed="${font === k}">${l}</button>`).join("")}</div>
    </div>
    <div class="rpreview"><div class="rtext${font === "sans" ? " sans" : ""}" id="rprev" style="--rfs:${fs}px;--rlh:${lh}">“Winter is coming,” the maester said, and the hall fell quiet. He turned another page and read on while the candles guttered.</div></div>
  </div>`, { icon: ICON.reader, extra: `${fs} px · ${font === "sans" ? "Sans" : "Serif"}`, extraId: "readLabel", flush: true })}

  ${accBlock("Motion & comfort", `<div class="setcard">
    <div class="setrow">
      <div><b>Reduce motion</b></div>
      <label class="tgl" title="Reduce motion"><input type="checkbox" id="motionChk" ${motion ? "checked" : ""} aria-label="Reduce motion"><i></i></label>
    </div>
  </div>`, { icon: ICON.spark, extra: motion ? "reduced" : "full", extraId: "motionLabel", flush: true })}

  ${audioAccordions()}

  <div class="notice">Audio ships with the generator — nothing is streamed.</div>
  <div class="row" style="margin-top:12px"><button class="btn ghost sm" type="button" id="prefReset">${ICON.refresh} Restore default preferences</button></div>`;
}

/* ---------- music & sounds (Preferences tab — one closed accordion per channel) ---------- */
function audioAccordions() {
  const au = getAudioConfig();
  const cur = MUSIC.find(m => m.id === au.track) || MUSIC[0];
  const amb = AMBIENCE.find(a => a.id === au.amb) || AMBIENCE[0];
  const volRow = (id, label) => {
    const key = id === "auMusicVol" ? "musicVol" : id === "auAmbVol" ? "ambVol" : "sfxVol";
    return `<div class="setrow">
      <div><b>${label}</b></div>
      <div class="auvol"><input type="range" id="${id}" min="0" max="1" step="0.01" value="${au[key]}" aria-label="${label}"><span class="val small" id="${id}Val">${Math.round(au[key] * 100)}%</span></div>
    </div>`;
  };

  const music = accBlock("Music", `<div class="setcard">
    <div class="setrow">
      <div><b>${ICON.music} Music</b></div>
      <label class="tgl" title="Music"><input type="checkbox" id="auMusicOn"${au.musicOn ? " checked" : ""} aria-label="Music"><i></i></label>
    </div>
    <div class="setrow" style="padding-bottom:6px;border-bottom:0">
      <div><b>Track</b><p class="small" id="auTrackNow"></p></div>
    </div>
    <div class="aulist" id="auList" role="radiogroup" aria-label="Music track">
      ${MUSIC.map(t => `<div class="aurow${t.id === au.track ? " on" : ""}" data-id="${t.id}">
        <button class="aupick" type="button" role="radio" aria-checked="${t.id === au.track}" data-pick="${t.id}">
          <span class="auico">${ICON.music}</span>
          <span class="autxt"><b>${esc(t.title)}</b><i>${esc(t.sub)}</i></span>
        </button>
        <button class="auplay" type="button" data-play="${t.id}" data-silent title="Preview" aria-label="Preview ${esc(t.title)}">${ICON.play}</button>
      </div>`).join("")}
    </div>
    ${volRow("auMusicVol", "Music volume")}
    <p class="small errline" id="auErr" role="status" hidden></p>
  </div>`, { icon: ICON.music, extra: `${cur.title} · ${au.musicOn ? "on" : "off"}`, extraId: "auMusicLabel", flush: true });

  const ambience = accBlock("Ambience", `<div class="setcard">
    <div class="setrow">
      <div><b>${ICON.wind} Ambience</b></div>
      <label class="tgl" title="Ambience"><input type="checkbox" id="auAmbOn"${au.ambOn ? " checked" : ""} aria-label="Ambience"><i></i></label>
    </div>
    <div class="setrow">
      <div><b>Ambience sound</b></div>
      <div class="seg" id="auAmbSeg" role="group" aria-label="Ambience sound">${AMBIENCE.map(a => `<button type="button" data-v="${a.id}" class="${au.amb === a.id ? "on" : ""}" aria-pressed="${au.amb === a.id}">${a.icon ? ICON[a.icon] : ICON.volumeOff}<span>${esc(a.label)}</span></button>`).join("")}</div>
    </div>
    ${volRow("auAmbVol", "Ambience volume")}
  </div>`, { icon: ICON.wind, extra: au.ambOn && au.amb !== "none" ? amb.label : "off", extraId: "auAmbLabel", flush: true });

  const sounds = accBlock("Interface sounds", `<div class="setcard">
    <div class="setrow">
      <div><b>${ICON.volume} Interface sounds</b></div>
      <label class="tgl" title="Interface sounds"><input type="checkbox" id="auSfxOn"${au.sfxOn ? " checked" : ""} aria-label="Interface sounds"><i></i></label>
    </div>
    ${volRow("auSfxVol", "Sound effect volume")}
    <div class="setrow">
      <div><b>Sound effects</b></div>
      <div class="ausfx" id="auSfxRow">${SFX_KEYS.filter(k => k !== "open" && k !== "close").map(k => `<button class="btn sm ghost" type="button" data-silent data-sfx="${k}">${esc(SFX_LIBRARY[k].label)}</button>`).join("")}</div>
    </div>
  </div>`, { icon: ICON.volume, extra: au.sfxOn ? "on" : "off", extraId: "auSfxLabel", flush: true });

  return music + ambience + sounds;
}

function bindPrefs(layer, body) {
  const rprev = $("#rprev", body);
  const emitPrefs = () => { try { window.dispatchEvent(new CustomEvent("prefschange")); } catch (e) { /* noop */ } };
  // summary labels of the closed accordions keep telling the current state
  const paintLabels = () => {
    const set = (id, txt) => { const el = $("#" + id, body); if (el) el.textContent = txt; };
    const th = THEMES.find(t => t[0] === cfg.get("theme", "system")) || THEMES[2];
    const ac = ACCENTS.find(a => a.id === cfg.get("accent", "gold")) || ACCENTS[0];
    set("apprLabel", `${th[1]} · ${ac.label} · ${cfg.get("density", "comfortable") === "compact" ? "Compact" : "Comfortable"}`);
    set("readLabel", `${READER.fs()} px · ${READER.font() === "sans" ? "Sans" : "Serif"}`);
    set("motionLabel", !!cfg.get("reduceMotion", false) ? "reduced" : "full");
  };
  const paintPreview = () => { applyReaderPrefs(rprev); const v = $("#fsVal", body); if (v) v.textContent = READER.fs(); paintLabels(); };

  const segPick = (id, apply) => {
    const seg = $("#" + id, body);
    if (!seg) return;
    const btns = $$("button", seg);
    btns.forEach(b => b.onclick = () => {
      btns.forEach(x => { const on_ = x === b; x.classList.toggle("on", on_); x.setAttribute("aria-pressed", String(on_)); });
      apply(b.dataset.v);
      paintLabels();
    });
  };
  segPick("themeSeg", v => setTheme(v));
  segPick("densitySeg", v => cfg.set("density", v));
  segPick("lhSeg", v => { cfg.set("reader.lh", Number(v)); paintPreview(); emitPrefs(); });
  segPick("fontSeg", v => { cfg.set("reader.font", v); paintPreview(); emitPrefs(); });

  const accentRow = $("#accentRow", body);
  if (accentRow) {
    const btns = $$("button", accentRow);
    btns.forEach(b => b.onclick = () => {
      btns.forEach(x => { const on_ = x === b; x.classList.toggle("on", on_); x.setAttribute("aria-pressed", String(on_)); });
      cfg.set("accent", b.dataset.v); paintLabels();
    });
  }
  const step = d => { cfg.set("reader.fs", Math.max(15, Math.min(28, READER.fs() + d))); paintPreview(); emitPrefs(); };
  on(body, "fsMinus", () => step(-1));
  on(body, "fsPlus", () => step(1));
  const motionChk = $("#motionChk", body);
  if (motionChk) motionChk.onchange = e => { cfg.set("reduceMotion", e.target.checked); paintLabels(); };

  /* --- music & sounds --- */
  if ($("#auList", body)) {
    const paintAu = () => {
      const c = getAudioConfig();
      $$(".aurow", body).forEach(row => {
        const on = row.dataset.id === c.track;
        row.classList.toggle("on", on);
        const pick = $(".aupick", row); if (pick) pick.setAttribute("aria-checked", String(on));
        const play = $(".auplay", row), playing = isAuditioning(row.dataset.id);
        if (play) {
          play.innerHTML = playing ? ICON.pause : ICON.play;
          play.dataset.playing = playing ? "1" : "0";
          play.title = playing ? "Stop preview" : "Preview";
          play.setAttribute("aria-label", (playing ? "Stop preview of " : "Preview ") + (row.querySelector("b") ? row.querySelector("b").textContent : "track"));
        }
      });
      const now = $("#auTrackNow", body);
      if (now) {
        const np = nowPlaying();
        const t = MUSIC.find(m => m.id === c.track) || MUSIC[0];
        const other = np.auditioning ? (MUSIC.find(m => m.id === np.auditioning) || {}).title : "";
        now.textContent = np.auditioning ? `${t.title} · paused — previewing ${other}`
          : !c.musicOn ? `${t.title} · off`
            : np.playing ? `${t.title} · playing`
              : `${t.title} · ready — click anywhere to start`;
      }
      const mt = MUSIC.find(m => m.id === c.track) || MUSIC[0];
      const ml = $("#auMusicLabel", body); if (ml) ml.textContent = `${mt.title} · ${c.musicOn ? "on" : "off"}`;
      const ab = AMBIENCE.find(x => x.id === c.amb) || AMBIENCE[0];
      const al = $("#auAmbLabel", body); if (al) al.textContent = c.ambOn && c.amb !== "none" ? ab.label : "off";
      const sl = $("#auSfxLabel", body); if (sl) sl.textContent = c.sfxOn ? "on" : "off";
      const errEl = $("#auErr", body);
      if (errEl) {
        const e = getAudioError();
        const blocked = !!e && (e.blocked || !isUnlocked());
        const show = !e ? "" : blocked
          ? "The browser is blocking playback — click anywhere in the page to allow sound, then pick a track again."
          : "A sound file couldn't be loaded. Reload the page to try again.";
        errEl.textContent = show; errEl.hidden = !show;
      }
    };
    $$(".aurow .aupick", body).forEach(btn => btn.onclick = () => { stopAudition(true); setAudioConfig({ track: btn.dataset.pick, musicOn: true }); const cb = $("#auMusicOn", body); if (cb) cb.checked = true; paintAu(); });
    $$(".aurow .auplay", body).forEach(btn => btn.onclick = (e) => { e.stopPropagation(); audition(btn.dataset.play); paintAu(); });
    const bindVol = (id, key) => {
      const el = $("#" + id, body), val = $("#" + id + "Val", body);
      if (!el) return;
      el.oninput = () => { const v = Number(el.value); if (val) val.textContent = Math.round(v * 100) + "%"; setAudioConfig({ [key]: v }); };
    };
    bindVol("auMusicVol", "musicVol"); bindVol("auAmbVol", "ambVol"); bindVol("auSfxVol", "sfxVol");
    const mOn = $("#auMusicOn", body), aOn = $("#auAmbOn", body), sOn = $("#auSfxOn", body);
    if (mOn) mOn.onchange = e => { setAudioConfig({ musicOn: e.target.checked }); paintAu(); };
    if (aOn) aOn.onchange = e => setAudioConfig({ ambOn: e.target.checked });
    if (sOn) sOn.onchange = e => { setAudioConfig({ sfxOn: e.target.checked }); const l = $("#auSfxLabel", body); if (l) l.textContent = e.target.checked ? "on" : "off"; };
    const ambSeg = $("#auAmbSeg", body);
    if (ambSeg) $$("button", ambSeg).forEach(b => b.onclick = () => {
      $$("button", ambSeg).forEach(x => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", String(x === b)); });
      const none = b.dataset.v === "none";
      setAudioConfig(none ? { amb: "none", ambOn: false } : { amb: b.dataset.v, ambOn: true });
      if (aOn) aOn.checked = !none;
    });
    $$("#auSfxRow button", body).forEach(b => b.onclick = () => sfx(b.dataset.sfx));
    const onAu = () => { if (document.body.contains(body)) paintAu(); else window.removeEventListener("audiochange", onAu); };
    window.addEventListener("audiochange", onAu);
    paintAu();
  }
  on(body, "prefReset", () => {
    ["theme", "accent", "density", "reader.fs", "reader.lh", "reader.font", "reduceMotion"].forEach(k => cfg.set(k, undefined));
    AUDIO_KEYS.forEach(k => cfg.set(k, undefined));
    stopAudition(true);
    emitPrefs(); toast("Preferences restored"); render(layer);
  });
}

/* =====================================================================
   SETTINGS — account, backup, AI, data, about
   ===================================================================== */
function settingsHtml() {
  const a = Acc.account(), saved = Acc.savedProfile();
  const conf = getConfig(), img = getImageConfig(), voice = getVoiceConfig();
  const hz = getHumanizeConfig();
  const im = getImagingConfig();
  const rp = getPhotoConfig();
  const rpChars = Object.keys(listPhotoChars()).length;
  const chatN = chatMessages().length;
  const voices = listVoices();

  const accountCard = a ? `
    <div class="setcard">
      <div class="setrow">
        <div class="row" style="flex:1 1 240px">
          <span class="avatar">${a.avatar ? `<img src="${esc(a.avatar)}" alt="">` : `<span class="initials">${esc(initials(a.displayName || a.username))}</span>`}</span>
          <div style="min-width:0"><b>${esc(a.displayName || a.username)}</b><p class="small">@${esc(a.username)}</p></div>
        </div>
        <div class="row tight">
          <button class="btn sm ghost" type="button" id="acctProfile">${ICON.user} Open profile</button>
          <button class="btn sm ghost" type="button" id="acctOut">${ICON.logOut} Log out</button>
        </div>
      </div>
      <div class="setrow">
        <div><b>Delete account</b><p class="small">Removes your profile and chat from this browser.</p></div>
        <button class="btn sm danger" type="button" id="acctDel">${ICON.trash} Delete</button>
      </div>
    </div>` : `
    <div class="setcard">
      <div class="setrow">
        <div><b>${saved ? "Welcome back" : "Create a local account"}</b>
          <p class="small">${saved ? `@${esc(saved.username)} is saved here — sign in.` : "Local profile — kept in this browser."}</p></div>
        <div class="row tight">
          ${saved ? `<button class="btn sm gold" type="button" id="acctIn">${ICON.logIn} Sign in</button><button class="btn sm ghost" type="button" id="acctUp">${ICON.userPlus} New account</button>`
      : `<button class="btn sm gold" type="button" id="acctUp">${ICON.userPlus} Create account</button>`}
        </div>
      </div>
    </div>`;

  const aiText = `
    <div class="seg" id="provSeg" role="group" aria-label="Text provider">${Object.entries(PROVIDERS).map(([k, v]) => `<button type="button" data-v="${k}" class="${conf.provider === k ? "on" : ""}">${esc(v.label)}</button>`).join("")}</div>
    <p class="small" id="provHint" style="margin:8px 0 14px"></p>
    <div id="connFields"${conf.provider === "builtin" ? " hidden" : ""}>
      <label class="field"><span>Endpoint base URL</span><input type="url" id="aiBase" placeholder="http://localhost:11434/v1" value="${esc(conf.baseUrl)}" spellcheck="false"></label>
      <label class="field" id="keyField"${conf.provider === "local" ? " hidden" : ""}><span>API key <i class="small">stored locally</i></span><input type="password" id="aiKey" placeholder="sk-…" value="${esc(conf.apiKey)}" autocomplete="off"></label>
      <label class="field"><span>Model</span><div class="row tight"><input type="text" id="aiModel" class="grow" placeholder="e.g. llama3.2 or gpt-4o-mini" value="${esc(conf.model)}" spellcheck="false"><button class="btn sm ghost" type="button" id="detectBtn">${ICON.refresh} Detect</button></div></label>
      <p class="small" id="detectMsg" style="margin:-4px 0 10px"></p>
    </div>
    <div class="formgrid">
      <label class="field"><span>Persona</span><select id="personaSel">${Object.entries(PERSONAS).map(([k, v]) => `<option value="${k}"${conf.persona === k ? " selected" : ""}>${esc(v.label)}</option>`).join("")}</select></label>
      <div class="field"><span>Library context</span><label class="checkline"><input type="checkbox" id="useLib"${conf.useLibrary ? " checked" : ""}><span>Attach matching library entries</span></label></div>
    </div>
    <div class="notice">Messages go to <b id="destName"></b>.</div>`;

  const aiHumanize = `
    <div class="setrow" style="padding:0 0 12px;border:0">
      <div><b>Humanizer</b><p class="small">Profile: <span id="hzInfo">loading…</span></p></div>
      <label class="tgl" title="Humanizer"><input type="checkbox" id="hzOn"${hz.enabled ? " checked" : ""} aria-label="Humanizer"><i></i></label>
    </div>
    <div class="formgrid">
      <label class="field"><span>Strength</span><select id="hzStrength">${Object.entries(HSTRENGTH).map(([k, v]) => `<option value="${k}"${hz.strength === k ? " selected" : ""}>${esc(v.label)}</option>`).join("")}</select></label>
      <label class="field"><span>Intimate scenes</span><select id="hzSpice">${Object.entries(HSPICE).map(([k, v]) => `<option value="${k}"${hz.spice === k ? " selected" : ""}>${esc(v.label)}</option>`).join("")}</select></label>
    </div>
    <p class="small" id="hzHint" style="margin:-4px 0 12px"></p>
    <label class="checkline" style="margin-bottom:8px"><input type="checkbox" id="hzCadence"${hz.cadence ? " checked" : ""}><span>Match the novels' cadence</span></label>
    <label class="checkline" style="margin-bottom:8px"><input type="checkbox" id="hzDeslop"${hz.deslop ? " checked" : ""}><span>Clean AI clichés (“palpable”, “orbs”…)</span></label>
    <label class="checkline" style="margin-bottom:12px"><input type="checkbox" id="hzBadge"${hz.badge ? " checked" : ""}><span>Show the “human NN” badge</span></label>
    <div class="hztest">
      <label class="field"><span>Check a passage</span><textarea id="hzSample" rows="3" placeholder="Paste a paragraph…"></textarea></label>
      <div class="row tight" style="margin-bottom:8px"><button class="btn sm ghost" type="button" id="hzScore">${ICON.eye} Score it</button><button class="btn sm ghost" type="button" id="hzDeslopBtn">${ICON.spark2} Clean clichés</button></div>
      <p class="small" id="hzResult" role="status"></p>
    </div>
    <div class="notice">Explicit = consensual-adult fiction only.</div>`;

  const aiImage = `
    <div class="seg" id="imgProvSeg" role="group" aria-label="Image provider">${Object.entries(IMAGE_PROVIDERS).map(([k, v]) => `<button type="button" data-v="${k}" class="${img.provider === k ? "on" : ""}">${esc(v.label)}</button>`).join("")}</div>
    <p class="small" id="imgProvHint" style="margin:8px 0 14px"></p>
    <div id="imgFields"${img.provider === "openai" ? "" : " hidden"}>
      <label class="field"><span>Images endpoint</span><input type="url" id="imgBase" value="${esc(img.baseUrl)}" placeholder="https://api.openai.com/v1" spellcheck="false"></label>
      <label class="field"><span>API key <i class="small">blank = text key</i></span><input type="password" id="imgKey" value="${esc(img.apiKey)}" placeholder="sk-…" autocomplete="off"></label>
      <label class="field"><span>Model</span><input type="text" id="imgModel" value="${esc(img.model)}" placeholder="gpt-image-1" spellcheck="false"></label>
    </div>
    <div class="formgrid">
      <label class="field" id="imgSizeField"${img.provider === "off" ? " hidden" : ""}><span>Default size</span><select id="imgSize"></select></label>
      <label class="field"><span>Look</span><select id="imgLook"><option value="">Auto — ${esc(LOOKS[DEFAULT_LOOK].label)} / ${esc(LOOKS.candid.label)}</option>${LOOK_IDS.map(id => `<option value="${id}"${im.look === id ? " selected" : ""}>${esc(LOOKS[id].label)}</option>`).join("")}</select></label>
      <div class="field"><span>Shots per prompt</span><div class="seg sm" id="imgBatchSeg" role="group" aria-label="Shots per prompt">${[1, 2, 4].map(n => `<button type="button" data-n="${n}" class="${im.batch === n ? "on" : ""}" aria-pressed="${im.batch === n}">${n}</button>`).join("")}</div></div>
      <label class="field"><span>Guidance <i class="small" id="imgGuidVal">${im.guidance}</i></span><input type="range" id="imgGuid" min="1" max="12" step="0.5" value="${im.guidance}"></label>
      <label class="field span2"><span>Extra style words</span><input type="text" id="imgStyle" value="${esc(img.style)}" placeholder="e.g. rain-soaked, embers in the air" spellcheck="false"></label>
      <label class="field span2"><span>Extra avoid words <i class="small">negative prompt</i></span><input type="text" id="imgNeg" value="${esc(im.negative)}" placeholder="e.g. modern clothing, sunglasses" spellcheck="false"></label>
    </div>
    <label class="checkline" style="margin-bottom:10px"><input type="checkbox" id="imgEnhance"${im.enhance ? " checked" : ""}><span>AI directs the shot — one prompt per picture</span></label>
    <div class="notice">Pictures go to <b id="imgDest"></b>.</div>`;

  const aiVoice = `
    <div class="setrow" style="padding:0 0 12px;border:0">
      <div><b>Read replies aloud</b></div>
      <label class="tgl" title="Read replies aloud"><input type="checkbox" id="voiceRead"${voice.read ? " checked" : ""} aria-label="Read replies aloud"><i></i></label>
    </div>
    <div class="field"><span>Engine</span><div class="seg sm" id="voiceEngineSeg" role="group" aria-label="Speech engine">${Object.entries(SPEECH_ENGINES).map(([id, label]) => `<button type="button" data-e="${id}" class="${voice.engine === id ? "on" : ""}" aria-pressed="${voice.engine === id}">${esc(label)}</button>`).join("")}</div></div>
    <div class="formgrid">
      <label class="field" id="voiceParadeeField"${voice.engine === "browser" ? " hidden" : ""}><span>Voice</span><select id="voiceParadee">${PARADEE_VOICES.map(v => `<option value="${v.id}"${v.id === voice.voice ? " selected" : ""}>${esc(v.label)} · ${esc(v.meta)}</option>`).join("")}</select></label>
      <label class="field"><span>Voice</span><select id="voiceSel"><option value="">Default voice</option>${voices.map(v => `<option value="${esc(v.name)}"${v.name === voice.name ? " selected" : ""}>${esc(v.name)} (${esc(v.lang)})</option>`).join("")}</select></label>
      <label class="field"><span>Speed <i class="small" id="rateVal">${voice.rate.toFixed(2)}×</i></span><input type="range" id="voiceRate" min="0.5" max="2" step="0.05" value="${voice.rate}"></label>
      <label class="field" id="voicePitchField"${voice.engine === "paradee" ? " hidden" : ""}><span>Pitch <i class="small" id="pitchVal">${voice.pitch.toFixed(2)}</i></span><input type="range" id="voicePitch" min="0" max="2" step="0.05" value="${voice.pitch}"></label>
    </div>
    <label class="checkline" id="voiceDramaField" style="margin-bottom:10px"${voice.engine === "paradee" ? "" : " hidden"}><input type="checkbox" id="voiceDrama"${voice.drama ? " checked" : ""}><span>Drama markup — sound effects and ambience</span></label>
    <div class="row" style="margin-bottom:10px"><button class="btn sm ghost" type="button" id="voiceTest">${ICON.volume} Test voice</button><button class="btn sm ghost" type="button" id="voiceStop">${ICON.volumeOff} Stop</button><span class="small" id="ttsMsg"></span></div>
    <div class="notice" id="voiceNotice">${voice.engine === "paradee" ? "Paradee runs entirely in this browser (~24 MB downloaded once)." : "Browser speech engine — some voices are online."}${dictationAvailable() ? " Dictation audio may go to your browser vendor." : ""}</div>`;

  const aiPhoto = `
    <div class="formgrid">
      <label class="field"><span>Chat window <i class="small">messages per shot</i></span><input type="number" id="rpWindow" min="1" max="12" step="1" value="${rp.window}" inputmode="numeric"></label>
      <div class="field"><span>Saved characters</span><div class="row tight"><span class="chip" id="rpChars">${rpChars ? `${rpChars} in this browser` : "none yet"}</span></div></div>
    </div>
    <div class="notice">Chat → text provider, prompt → image provider.</div>`;

  const dataCard = `
    <div class="setcard">
      <div class="setrow"><div><b>Storage</b><p class="small" id="storeInfo">Checking how much this site stores…</p></div></div>
      <div class="setrow"><div><b>Chat history</b><p class="small">${chatN ? `${chatN} message${chatN === 1 ? "" : "s"} in this browser.` : "None saved."}</p></div>
        <button class="btn sm ghost" type="button" id="clearChatBtn"${chatN ? "" : " disabled"}>${ICON.trash} Clear chat</button></div>
      <div class="setrow"><div><b>Media library</b><p class="small" id="mediaInfo">Images, GIFs and clips you added to chapters, reviews or chat — stored on this device.</p></div>
        <button class="btn sm ghost" type="button" id="clearMedia">${ICON.trash} Clear media</button></div>
      <div class="setrow"><div><b>Cloud caches</b><p class="small" id="cloudCacheInfo">Thumbnails, full covers and avatars — pruned automatically by age and size.</p></div>
        <button class="btn sm ghost" type="button" id="pruneCaches">${ICON.refresh} Prune</button></div>
      <div class="setrow"><div><b>Offline downloads</b><p class="small" id="vaultPinInfo">Pinned bundles and full covers stored for offline reading.</p></div>
        <button class="btn sm ghost" type="button" id="clearPins">${ICON.trash} Clear downloads</button></div>
      <div class="setrow"><div><b>API keys</b></div>
        <button class="btn sm ghost" type="button" id="clearKeys">${ICON.key} Forget keys</button></div>
      <div class="setrow"><div><b>Preferences</b></div>
        <button class="btn sm ghost" type="button" id="resetPrefs">${ICON.refresh} Reset</button></div>
    </div>`;

  const acctExtra = a ? `@${a.username}` : saved ? `@${saved.username} · signed out` : "signed out";
  return `
  ${accBlock("Account", accountCard, { icon: ICON.user, extra: acctExtra, extraId: "acctLabel", flush: true })}
  ${accBlock("Backup & restore", `<div class="setcard">
    <div class="setrow">
      <div><b>Backup file</b><p class="small">Profile, preferences and settings as JSON — includes API keys.</p></div>
      <div class="row tight">
        <button class="btn sm ghost" type="button" id="bkExport">${ICON.download} Export</button>
        <button class="btn sm ghost" type="button" id="bkImport">${ICON.upload} Import</button>
      </div>
    </div>
    <input type="file" id="bkFile" accept="application/json,.json" hidden>
  </div>`, { icon: ICON.download, extra: "JSON", flush: true })}
  ${accBlock("Vault", vaultHtml(), { icon: ICON.lock, extra: "snapshots", extraId: "vaultLabel", flush: true })}

  <h3 class="seth">${ICON.spark} AI</h3>
  ${accBlock("Text assistant", aiText, { icon: ICON.bot, extra: (PROVIDERS[conf.provider] || PROVIDERS.builtin).label, extraId: "provLabel" })}
  ${accBlock("Humanizer", aiHumanize, { icon: ICON.spark2, extra: hz.enabled ? `${(HSTRENGTH[hz.strength] || HSTRENGTH.standard).label}${hz.spice !== "off" ? " · " + (HSPICE[hz.spice] || HSPICE.off).label.toLowerCase() : ""}` : "off", extraId: "hzLabel" })}
  ${accBlock("Image generation", aiImage, { icon: ICON.image, extra: (IMAGE_PROVIDERS[img.provider] || IMAGE_PROVIDERS.builtin).label, extraId: "imgProvLabel" })}
  ${accBlock("Roleplay photo", aiPhoto, { icon: ICON.camera, extra: `${rp.window}-message window`, extraId: "rpLabel" })}
  ${accBlock("Voice & speech", aiVoice, { icon: ICON.volume, extra: `${voice.engine === "paradee" ? "Paradee" : "Browser"}${voice.read ? " · reads replies" : ""}`, extraId: "voiceLabel" })}

  ${accBlock("Data & privacy", dataCard, { icon: ICON.shieldCheck, extra: chatN ? `${chatN} chat message${chatN === 1 ? "" : "s"}` : "nothing saved", flush: true })}
  ${accBlock("About", `<div class="setcard pad">
    <p class="small" style="margin-bottom:10px"><b>Ice &amp; Fire Library</b> — books, reader, episodes, characters, houses, places and an AI assistant for A Song of Ice and Fire and Game of Thrones.</p>
    <div class="row"><a class="btn sm ghost" href="${href("sources")}">${ICON.info} Sources &amp; credits</a></div>
  </div>`, { icon: ICON.info, flush: true })}`;
}

function bindSettings(layer, body) {
  /* --- account --- */
  on(body, "acctUp", () => openAuth("signup"));
  on(body, "acctIn", () => openAuth("signin"));
  on(body, "acctProfile", () => { currentTab = "profile"; render(layer); });
  on(body, "acctOut", () => { Acc.signOut(); toast("Logged out"); });
  on(body, "acctDel", () => confirmDialog("Delete this account?",
    "Your profile — name, photo, banner, bio, password — and your saved chat will be removed from this browser. This can't be undone.",
    async () => { try { await Acc.deleteAccount(); toast("Account deleted"); } catch (e) { toast(e.message || e, true); } }));
  on(body, "bkExport", exportNow);
  const bkFile = $("#bkFile", body);
  on(body, "bkImport", () => bkFile && bkFile.click());
  if (bkFile) bkFile.onchange = async () => {
    const f = bkFile.files && bkFile.files[0];
    if (!f) return;
    try {
      if (f.size > 12 * 1024 * 1024) throw new Error("That file is too big to be a backup.");
      await Acc.importBackup(JSON.parse(await f.text()));
      applyReaderPrefsPreview();
      toast("Backup restored");
      render(layer);
    } catch (e) { toast("Couldn't import: " + (e.message || e), true); }
    bkFile.value = "";
  };
  bindVault(body, () => render(layer));

  /* --- AI: text --- */
  const provSeg = $("#provSeg", body);
  if (provSeg) {
    const paint = () => {
      const conf = getConfig();
      const p = PROVIDERS[conf.provider] || PROVIDERS.builtin;
      $("#provHint", body).textContent = p.hint;
      $("#connFields", body).hidden = conf.provider === "builtin";
      $("#keyField", body).hidden = conf.provider === "local";
      $("#aiBase", body).value = conf.baseUrl;
      $("#aiKey", body).value = conf.apiKey;
      $("#aiModel", body).value = conf.model;
      $("#destName", body).textContent = destLabel(conf);
      const lbl = $("#provLabel", body);
      if (lbl) lbl.textContent = p.label;
    };
    $$("button", provSeg).forEach(b => b.onclick = () => {
      $$("button", provSeg).forEach(x => x.classList.toggle("on", x === b));
      const p = b.dataset.v, cur = getConfig(), patch = { provider: p };
      if (p === "openai" && !cur.baseUrl.includes("api.openai")) patch.baseUrl = "https://api.openai.com/v1";
      if (p === "local" && !/localhost|127\.0\.0\.1/.test(cur.baseUrl)) patch.baseUrl = "http://localhost:11434/v1";
      setConfig(patch); paint();
    });
    $("#aiBase", body).addEventListener("change", e => { setConfig({ baseUrl: e.target.value.trim() }); paint(); });
    $("#aiKey", body).addEventListener("change", e => { setConfig({ apiKey: e.target.value.trim() }); toast("Saved"); });
    $("#aiModel", body).addEventListener("change", e => { setConfig({ model: e.target.value.trim() }); toast("Saved"); });
    $("#personaSel", body).addEventListener("change", e => setConfig({ persona: e.target.value }));
    $("#useLib", body).addEventListener("change", e => setConfig({ useLibrary: e.target.checked }));
    on(body, "detectBtn", async () => {
      const msg = $("#detectMsg", body);
      msg.textContent = "Looking for models…";
      try {
        const models = await listModels();
        if (!models.length) { msg.textContent = "The endpoint answered, but listed no models."; return; }
        msg.textContent = `${models.length} models found — pick one.`;
        const sel = document.createElement("select");
        sel.innerHTML = models.map(m => `<option value="${esc(m)}">${esc(m)}</option>`).join("");
        sel.value = getConfig().model || models[0];
        sel.onchange = () => { setConfig({ model: sel.value }); $("#aiModel", body).value = sel.value; };
        msg.after(sel); sel.onchange();
        sel.focus();
      } catch (e) {
        msg.textContent = "Couldn't reach the endpoint: " + (e.message || e) + ". For Ollama, allow this site with OLLAMA_ORIGINS=* (or OLLAMA_ORIGINS=*) and restart Ollama.";
      }
    });
    paint();
  }

  /* --- AI: humanizer --- */
  const hzOn = $("#hzOn", body);
  if (hzOn) {
    const hint = () => {
      const h = getHumanizeConfig();
      const st = HSTRENGTH[h.strength] || HSTRENGTH.standard, sp = HSPICE[h.spice] || HSPICE.off;
      $("#hzHint", body).textContent = `${st.hint} ${sp.hint}`;
      const lbl = $("#hzLabel", body);
      if (lbl) lbl.textContent = h.enabled ? `${st.label}${h.spice !== "off" ? " · " + sp.label.toLowerCase() : ""}` : "off";
    };
    hzOn.onchange = e => { setHumanizeConfig({ enabled: e.target.checked }); hint(); };
    $("#hzStrength", body).onchange = e => { setHumanizeConfig({ strength: e.target.value }); hint(); };
    $("#hzSpice", body).onchange = e => { setHumanizeConfig({ spice: e.target.value }); hint(); };
    $("#hzCadence", body).onchange = e => setHumanizeConfig({ cadence: e.target.checked });
    $("#hzDeslop", body).onchange = e => setHumanizeConfig({ deslop: e.target.checked });
    $("#hzBadge", body).onchange = e => setHumanizeConfig({ badge: e.target.checked });
    hint();
    styleProfile().then(prof => {
      const el = $("#hzInfo", body);
      if (!el || !document.body.contains(el)) return;
      el.textContent = prof && prof.totals
        ? `${(prof.totals.words / 1e6).toFixed(2)}M words · ${Math.round(prof.rhythm.mean)} words/sentence`
        : "not built";
    });
    on(body, "hzScore", () => {
      const v = $("#hzSample", body).value, res = $("#hzResult", body);
      if (v.trim().length < 40) { res.textContent = "Paste a paragraph or two first."; return; }
      const sc = scoreProse(v), m = sc.metrics;
      res.textContent = `${sc.score}/100 — ${sc.grade}. ${m.sentences} sentences, ${m.avg} words each, ${Math.round(m.dialogueShare * 100)}% dialogue paragraphs, ${m.slopTotal} AI cliché${m.slopTotal === 1 ? "" : "s"}, ${m.archaicPer1k} archaic words per 1,000.${sc.notes.length ? " Watch: " + sc.notes.join(", ") + "." : ""}`;
    });
    on(body, "hzDeslopBtn", () => {
      const ta = $("#hzSample", body), res = $("#hzResult", body);
      if (!ta.value.trim()) { res.textContent = "Paste a paragraph first."; return; }
      const d = deslop(ta.value);
      ta.value = d.text;
      res.textContent = d.changes.length ? `Cleaned: ${d.changes.map(c => c.n + " " + c.what).join(", ")}.` : "No AI clichés found.";
    });
  }

  /* --- AI: image --- */
  const imgSeg = $("#imgProvSeg", body);
  if (imgSeg) {
    const paintImg = () => {
      const c = getImageConfig();
      const p = IMAGE_PROVIDERS[c.provider] || IMAGE_PROVIDERS.builtin;
      $("#imgProvHint", body).textContent = p.hint;
      $("#imgFields", body).hidden = c.provider !== "openai";
      const sizeField = $("#imgSizeField", body);
      if (sizeField) sizeField.hidden = c.provider === "off";
      const sel = $("#imgSize", body);
      const sizes = IMAGE_SIZES[c.provider] || [];
      sel.innerHTML = sizes.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("");
      if (sizes.some(([v]) => v === c.size)) sel.value = c.size;
      $("#imgDest", body).textContent = c.provider === "builtin" ? "Built-in studio" : c.provider === "openai" ? (c.baseUrl || "your image endpoint") : "no service (off)";
      const ilbl = $("#imgProvLabel", body);
      if (ilbl) ilbl.textContent = p.label;
    };
    $$("button", imgSeg).forEach(b => b.onclick = () => {
      $$("button", imgSeg).forEach(x => x.classList.toggle("on", x === b));
      const p = b.dataset.v, c = getImageConfig(), sizes = IMAGE_SIZES[p] || [], patch = { provider: p };
      if (sizes.length && !sizes.some(([v]) => v === c.size)) patch.size = sizes[0][0];
      setImageConfig(patch); paintImg();
    });
    $("#imgSize", body).addEventListener("change", e => setImageConfig({ size: e.target.value }));
    $("#imgBase", body).addEventListener("change", e => { setImageConfig({ baseUrl: e.target.value.trim() }); paintImg(); });
    $("#imgKey", body).addEventListener("change", e => { setImageConfig({ apiKey: e.target.value.trim() }); toast("Saved"); });
    $("#imgModel", body).addEventListener("change", e => setImageConfig({ model: e.target.value.trim() }));
    $("#imgStyle", body).addEventListener("change", e => setImagingConfig({ extra: e.target.value }));
    // photoreal studio controls
    const imgLook = $("#imgLook", body);
    if (imgLook) imgLook.addEventListener("change", e => setImagingConfig({ look: e.target.value }));
    const imgGuida = $("#imgGuid", body);
    if (imgGuida) imgGuida.addEventListener("input", e => { setImagingConfig({ guidance: e.target.value }); const v = $("#imgGuidVal", body); if (v) v.textContent = getImagingConfig().guidance; });
    const imgNeg = $("#imgNeg", body);
    if (imgNeg) imgNeg.addEventListener("change", e => setImagingConfig({ negative: e.target.value }));
    const imgEnh = $("#imgEnhance", body);
    if (imgEnh) imgEnh.addEventListener("change", e => setImagingConfig({ enhance: e.target.checked }));
    const batchSeg = $("#imgBatchSeg", body);
    if (batchSeg) $$("button", batchSeg).forEach(b => b.onclick = () => {
      setImagingConfig({ batch: Number(b.dataset.n) });
      const cur = getImagingConfig().batch;
      $$("button", batchSeg).forEach(x => { const on = Number(x.dataset.n) === cur; x.classList.toggle("on", on); x.setAttribute("aria-pressed", String(on)); });
    });
    paintImg();
  }

  /* --- AI: roleplay photo --- */
  const rpWindow = $("#rpWindow", body);
  if (rpWindow) {
    rpWindow.addEventListener("change", e => {
      setPhotoConfig({ window: e.target.value });
      const c = getPhotoConfig();
      e.target.value = c.window;
      const lbl = $("#rpLabel", body); if (lbl) lbl.textContent = `${c.window}-message window`;
      const ch = $("#rpChars", body);
      if (ch) { const n = Object.keys(listPhotoChars()).length; ch.textContent = n ? `${n} in this browser` : "none yet"; }
    });
  }

  /* --- AI: voice --- */
  const voiceRead = $("#voiceRead", body);
  if (voiceRead) {
    const msg = $("#ttsMsg", body), testBtn = $("#voiceTest", body);
    const paintEngine = () => {
      const c = getVoiceConfig();
      $$("#voiceEngineSeg button", body).forEach(b => { const on = b.dataset.e === c.engine; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
      $("#voiceSel", body).hidden = c.engine !== "browser";
      $("#voiceParadeeField", body).hidden = c.engine !== "paradee";
      $("#voicePitchField", body).hidden = c.engine !== "browser";
      $("#voiceDramaField", body).hidden = c.engine !== "paradee";
      $("#voiceNotice", body).innerHTML = `${c.engine === "paradee" ? "Paradee runs entirely in this browser (~24 MB downloaded once)." : "Browser speech engine — some voices are online."}${dictationAvailable() ? " Dictation audio may go to your browser vendor." : ""}`;
      const vl = $("#voiceLabel", body);
      if (vl) vl.textContent = `${c.engine === "paradee" ? "Paradee" : "Browser"}${c.read ? " · reads replies" : ""}`;
    };
    $$("#voiceEngineSeg button", body).forEach(b => b.onclick = () => { stopSpeaking(); setVoiceConfig({ engine: b.dataset.e }); paintEngine(); });
    voiceRead.onchange = e => { setVoiceConfig({ read: e.target.checked }); paintEngine(); };
    $("#voiceSel", body).onchange = e => setVoiceConfig({ name: e.target.value });
    $("#voiceParadee", body).onchange = e => setVoiceConfig({ paradeeVoice: e.target.value });
    $("#voiceRate", body).oninput = e => { setVoiceConfig({ rate: Number(e.target.value) }); $("#rateVal", body).textContent = Number(e.target.value).toFixed(2) + "×"; };
    $("#voicePitch", body).oninput = e => { setVoiceConfig({ pitch: Number(e.target.value) }); $("#pitchVal", body).textContent = Number(e.target.value).toFixed(2); };
    $("#voiceDrama", body).onchange = e => setVoiceConfig({ drama: e.target.checked });
    on(body, "voiceTest", () => {
      msg.textContent = "";
      const c = getVoiceConfig();
      const demo = c.engine === "paradee" && c.drama
        ? 'MAESTER (calm): Winter is coming.\n"The road is long," he said.'
        : "Winter is coming, said the maester of the Citadel.";
      speakText(demo);
    });
    on(body, "voiceStop", () => { stopSpeaking(); msg.textContent = ""; });
    const offStatus = onSpeechStatus(s => {
      if (!document.body.contains(msg)) { offStatus(); return; }
      msg.textContent = s.error || (s.status === "loading" ? `Loading voice…${s.progress ? " " + s.progress + "%" : ""}` : "");
      if (testBtn) testBtn.disabled = s.status === "loading";
    });
    paintEngine();
    if ("onvoiceschanged" in speechSynthesis) {
      const sel = $("#voiceSel", body);
      const prev = speechSynthesis.onvoiceschanged;
      speechSynthesis.onvoiceschanged = () => {
        try { prev && prev(); } catch (e) { /* noop */ }
        if (!document.body.contains(sel)) return;
        const cur = getVoiceConfig().name;
        sel.innerHTML = `<option value="">Default voice</option>` + listVoices().map(v => `<option value="${esc(v.name)}"${v.name === cur ? " selected" : ""}>${esc(v.name)} (${esc(v.lang)})</option>`).join("");
      };
    }
  }

  /* --- data --- */
  const fmtMB = b => (b / 1048576).toFixed(1) + " MB";
  const cs = cacheStats(), vi = vaultInfo();
  const cc = $("#cloudCacheInfo", body), vp = $("#vaultPinInfo", body);
  if (cc) cc.textContent = `Thumbs ${fmtMB(cs.thumb.bytes)} / 40 MB · full ${fmtMB(cs.full.bytes)} / 80 MB · avatars ${fmtMB(cs.avatar.bytes)} / 15 MB — pruned automatically.`;
  if (vp) vp.textContent = vi.signedIn ? `${Object.keys(vi.pins || {}).length} pinned · ${vi.outbox} queued for sync.` : "Sign in to pin stories for offline reading.";
  on(body, "pruneCaches", () => { const n = pruneCaches(); toast(`Pruned ${n} cached asset${n === 1 ? "" : "s"}.`); render(layer); });
  on(body, "clearPins", () => confirmDialog("Clear offline downloads?", "Pinned chapter bundles and full covers will be removed from this browser.", async () => {
    await clearVaultDownloads(); toast("Offline downloads cleared"); render(layer);
  }, "Clear"));
  on(body, "clearChatBtn", () => { clearChat(); toast("Chat cleared"); render(layer); });
  on(body, "clearMedia", () => {
    confirmDialog("Clear media library?", "Images, GIFs and clips you added to chapters, reviews or chat will be removed from this browser.", async () => {
      for (const id of mediaKeys()) await deleteMedia(id);
      toast("Media cleared"); render(layer);
    }, "Clear");
  });
  on(body, "clearKeys", () => {
    cfg.set("ai.apiKey", undefined); cfg.set("ai.image.apiKey", undefined);
    const a = $("#aiKey", body), b = $("#imgKey", body);
    if (a) a.value = ""; if (b) b.value = "";
    toast("API keys removed");
  });
  on(body, "resetPrefs", () => {
    ["theme", "accent", "density", "reader.fs", "reader.lh", "reader.font", "reduceMotion"].forEach(k => cfg.set(k, undefined));
    AUDIO_KEYS.forEach(k => cfg.set(k, undefined));
    stopAudition(true);
    applyReaderPrefsPreview();
    toast("Preferences reset"); render(layer);
  });
  const mi = $("#mediaInfo", body);
  if (mi) mediaStats().then(s => {
    if (document.body.contains(mi)) mi.textContent = s.count
      ? `${s.count} item${s.count === 1 ? "" : "s"} · ${fmtBytes(s.bytes)} stored on this device.`
      : "No media saved yet — images, GIFs and clips you add to chapters, reviews or chat appear here.";
  }).catch(() => {});
  const si = $("#storeInfo", body);
  if (si) {
    if (navigator.storage && navigator.storage.estimate) {
      navigator.storage.estimate().then(est => {
        if (!document.body.contains(si)) return;
        const usage = est && est.usage, quota = est && est.quota;
        if (!usage || !quota) { si.textContent = "This browser doesn't report storage usage."; return; }
        si.textContent = `About ${fmtBytes(usage)} used of ${fmtBytes(quota)} available.`;
      }).catch(() => { if (document.body.contains(si)) si.textContent = "This browser doesn't report storage usage."; });
    } else si.textContent = "This browser doesn't report storage usage.";
  }
}

function applyReaderPrefsPreview() { try { window.dispatchEvent(new CustomEvent("prefschange")); } catch (e) { /* noop */ } }

function exportNow() {
  try {
    const blob = new Blob([JSON.stringify(Acc.exportBackup(), null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `icefire-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast("Backup downloaded");
  } catch (e) { toast("Couldn't export: " + (e.message || e), true); }
}

/* =====================================================================
   AUTH MODAL (sign up / sign in)
   ===================================================================== */
export function openAuth(mode = "signup") {
  let cur = mode;
  const saved = Acc.savedProfile();
  openLayer(`<div class="modal authmodal" role="dialog" aria-modal="true" aria-label="Account">
    <button class="iconbtn modalclose" type="button" data-close aria-label="Close">${ICON.close}</button>
    <h3>${ICON.user} <span id="auTitle">Account</span></h3>
    <p class="small" id="auSub"></p>
    <div class="seg" id="authSeg" role="group" aria-label="Sign in or sign up" style="margin-bottom:14px">
      <button type="button" data-v="signup">${ICON.userPlus}<span>Create account</span></button>
      <button type="button" data-v="signin"${saved ? "" : " disabled"}>${ICON.logIn}<span>Sign in</span></button>
    </div>
    <form id="authForm" autocomplete="off" novalidate>
      <label class="field"><span>${ICON.user} Username</span><input type="text" id="auUser" maxlength="20" placeholder="e.g. winterfell_guard" spellcheck="false" autocapitalize="none"></label>
      <label class="field" id="auDispF"><span>Display name <i class="small">optional</i></span><input type="text" id="auDisp" maxlength="40" placeholder="How your name shows up"></label>
      <label class="field"><span>${ICON.lock} Password</span><input type="password" id="auPass" placeholder="At least 6 characters"></label>
      <p class="small errline" id="auMsg" role="alert"></p>
      <button class="btn gold full" type="submit" id="auGo">Create account</button>
    </form>
    <p class="notice">Kept in this browser — password stored as a salted hash.</p>
  </div>`, {
    onMount(layer, close) {
      layer.querySelector("[data-close]").onclick = close;
      const title = $("#auTitle", layer), sub = $("#auSub", layer), dispF = $("#auDispF", layer), go = $("#auGo", layer), msg = $("#auMsg", layer);
      const userEl = $("#auUser", layer), passEl = $("#auPass", layer), dispEl = $("#auDisp", layer);
      const seg = $$("#authSeg button", layer);
      function paint() {
        seg.forEach(b => { b.classList.toggle("on", b.dataset.v === cur); b.disabled = b.dataset.v === "signin" && !saved; });
        const signup = cur === "signup";
        title.textContent = signup ? "Create a local account" : "Welcome back";
        sub.textContent = signup
          ? (saved ? `@${saved.username} is already saved here — a new account replaces it.` : "A local profile: name, photo, banner, bio.")
          : `Sign in as @${saved ? saved.username : "…"}.`;
        dispF.hidden = !signup;
        if (!signup && saved) userEl.value = saved.username;
        userEl.readOnly = !signup && !!saved;
        passEl.autocomplete = signup ? "new-password" : "current-password";
        go.textContent = signup ? "Create account" : "Sign in";
        go.disabled = false;
        msg.textContent = "";
      }
      seg.forEach(b => b.onclick = () => { if (b.disabled) return; cur = b.dataset.v; paint(); (cur === "signin" && saved ? passEl : userEl).focus(); });
      paint();
      userEl.focus();
      $("#authForm", layer).onsubmit = async e => {
        e.preventDefault();
        msg.textContent = "";
        const label = go.textContent;
        go.disabled = true;
        go.textContent = cur === "signup" ? "Creating…" : "Signing in…";
        try {
          if (cur === "signup") await Acc.signUp({ username: userEl.value, password: passEl.value, displayName: dispEl.value });
          else await Acc.signIn({ username: userEl.value || (saved ? saved.username : ""), password: passEl.value });
          toast(cur === "signup" ? "Account created" : "Signed in");
          if (cur === "signup" && activeLayer) { currentTab = "profile"; render(activeLayer); }
          close();
        } catch (err) {
          msg.textContent = (err && err.message) || String(err);
          go.disabled = false; go.textContent = label;
        }
      };
    },
  });
}
