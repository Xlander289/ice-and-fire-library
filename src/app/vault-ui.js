/* vault-ui.js — the Settings → Vault card: one file that holds everything you made here and can put it
   all back. Snapshots are whole-state captures (kv folders + the settings blob, API keys and passwords
   left out) carrying a SHA-256 over the body, so a backup restored later either matches exactly or says
   it was tampered with. Wired into settings.js (Settings tab → Vault). */
import { esc, $, $$, cfg, toast } from "./core.js";
import { ICON, confirmDialog } from "./ui.js";
import { createVault, vaultSummary } from "./vault.js";
import { downloadText } from "./insights.js";

export const VAULT_PARTS = {
  stories: "icefireBooks", tags: "icefireTags", accounts: "icefireAccounts",
  marks: "icefireMarks", community: "icefireCommunity",
};
const LABELS = { stories: "stories", tags: "tags", accounts: "accounts", marks: "notes & highlights", community: "reviews", settings: "settings" };
const fmtDate = ts => { try { return new Date(ts).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); } catch (e) { return "—"; } };
const kb = n => n >= 1024 * 1024 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";

let vault = null;
function getVault() {
  if (vault) return vault;
  const kv = window.root && window.root.kv;
  let store = null;
  try { store = (kv && kv.icefireVault) || null; } catch (e) { store = null; }
  vault = createVault({ kv, cfg, parts: VAULT_PARTS, store, app: "Ice & Fire Library" });
  return vault;
}

export function vaultHtml() {
  return `<div class="setcard">
    <div class="setrow">
      <div><b>Vault snapshot</b><p class="small">Stories, accounts, notes and settings — no keys or passwords. <span id="vaultInfo"></span></p></div>
      <div class="row tight">
        <button class="btn sm ghost" type="button" id="vaultMake">${ICON.lock} Snapshot</button>
        <button class="btn sm ghost" type="button" id="vaultImport">${ICON.upload} Restore file</button>
      </div>
    </div>
    <input type="file" id="vaultFile" accept="application/json,.json" hidden>
    <div class="setrow vrow-list"><div id="vaultList" class="vlist"><p class="small">No snapshots yet.</p></div></div>
  </div>`;
}

/* rerender(): redraws the whole settings sheet after a restore (state changed underneath it) */
export function bindVault(body, rerender) {
  const listEl = $("#vaultList", body), infoEl = $("#vaultInfo", body), fileIn = $("#vaultFile", body);
  if (!listEl) return;
  const v = getVault();
  const partsLine = s => { const sum = vaultSummary(s); return Object.entries((sum && sum.parts) || {}).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${LABELS[k] || k}`).join(" · ") || "nothing saved yet"; };

  async function paintList() {
    let list = [];
    try { list = await v.list(); } catch (e) { list = []; }
    list = list.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    if (infoEl) infoEl.textContent = list.length ? `${list.length} snapshot${list.length === 1 ? "" : "s"} kept here.` : "";
    if (!list.length) { listEl.innerHTML = `<p class="small">No snapshots yet.</p>`; return; }
    listEl.innerHTML = list.map(s => {
      const sum = vaultSummary(s);
      return `<div class="vrow" data-vs="${esc(s.sha256 || "")}">
        <div class="vinfo"><b>${esc(s.label || "Snapshot")}</b><span class="small">${esc(fmtDate(s.createdAt))} · ${esc(partsLine(s))}${sum ? ` · ${kb(sum.bytes)}` : ""}</span></div>
        <span class="grow"></span>
        <button class="btn sm ghost" type="button" data-vrest title="Restore this snapshot">${ICON.refresh} Restore</button>
        <button class="icobtn sm" type="button" data-vdl title="Download this snapshot" aria-label="Download this snapshot">${ICON.download}</button>
        <button class="icobtn sm" type="button" data-vrm title="Remove from the list" aria-label="Remove from the list">${ICON.trash}</button>
      </div>`;
    }).join("");
  }

  const findSaved = async sha => (await v.list()).find(s => s.sha256 === sha) || null;

  async function doRestore(snap) {
    const sum = vaultSummary(snap);
    return new Promise(resolve => {
      confirmDialog("Restore this vault?", `This replaces what is in this browser now with the snapshot from ${fmtDate(snap.createdAt)} (${sum ? partsLine(snap) : ""}). A snapshot of the current state is kept first, so it can be undone.`, async () => {
        const before = await v.snapshot("Before restore");
        void before;
        const res = await v.restore(snap);
        if (res.ok) {
          try { window.dispatchEvent(new CustomEvent("prefschange")); } catch (e) { /* noop */ }
          toast("Vault restored");
          try { rerender && rerender(); } catch (e) { /* noop */ }
        } else toast(res.reason === "hash-mismatch" ? "That snapshot failed its checksum — not restored." : "That file isn't a valid vault.", true);
        resolve(res);
      }, "Restore");
    });
  }

  const makeBtn = $("#vaultMake", body);
  if (makeBtn) makeBtn.onclick = async () => {
    try {
      makeBtn.disabled = true;
      const snap = await v.snapshot("Manual snapshot");
      const name = `icefire-vault-${new Date(snap.createdAt).toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`;
      const saved = downloadText(name, JSON.stringify(snap, null, 2), "application/json");
      toast(saved ? "Vault snapshot saved and downloaded" : "Vault snapshot saved", !saved);
      await paintList();
    } catch (e) { toast("Couldn't take a snapshot: " + (e && e.message ? e.message : e), true); }
    finally { makeBtn.disabled = false; }
  };

  const impBtn = $("#vaultImport", body);
  if (impBtn) impBtn.onclick = () => fileIn && fileIn.click();
  if (fileIn) fileIn.onchange = async () => {
    const f = fileIn.files && fileIn.files[0];
    if (!f) return;
    try {
      if (f.size > 32 * 1024 * 1024) throw new Error("That file is too big to be a vault.");
      let snap;
      try { snap = JSON.parse(await f.text()); } catch (e) { throw new Error("That file isn't JSON."); }
      const ver = await v.verify(snap);
      if (!ver.ok) { toast(ver.reason === "hash-mismatch" ? "That snapshot failed its checksum — not restored." : "That file isn't a valid vault.", true); return; }
      await doRestore(snap);
    } catch (e) { toast("Couldn't restore: " + (e.message || e), true); }
    fileIn.value = "";
  };

  listEl.onclick = async e => {
    const row = e.target.closest("[data-vs]"); if (!row) return;
    const snap = await findSaved(row.dataset.vs); if (!snap) return;
    if (e.target.closest("[data-vrest]")) return doRestore(snap);
    if (e.target.closest("[data-vdl]")) {
      const ok = downloadText(`icefire-vault-${new Date(snap.createdAt).toISOString().slice(0, 10)}.json`, JSON.stringify(snap, null, 2), "application/json");
      toast(ok ? "Snapshot downloaded" : "Couldn't download here.", !ok); return;
    }
    if (e.target.closest("[data-vrm]")) {
      const list = (await v.list()).filter(s => s.sha256 !== snap.sha256);
      await v.saveList(list); await paintList(); toast("Removed from the list");
    }
  };

  paintList();
}
