/* keys.js — desktop keyboard control, with nothing printed on screen.
   Arrow keys behave like the page, not like a menu: ↑/↓ scroll the page up and down everywhere (the reader scrolls
   its own page), ← opens the hidden section list outside the reader (inside the reader ←/→ turn chapters), and ←/→
   also move segmented switches and the settings tab strip. Escape closes an open tag cloud; hidden travel shortcuts
   exist for power users. Modals (ui.js openLayer), the palette, the tag editor popover and token fields own their keys. */
const TYPING = /^(INPUT|TEXTAREA|SELECT)$/;
const anyLayer = () => !!(document.querySelector("#layers > *") || document.querySelector(".tagpop"));
let lastKind = "pointer";
export const keyboardMode = () => lastKind === "keyboard";

export function initKeys(opts = {}) {
  document.addEventListener("pointerdown", () => { lastKind = "pointer"; }, true);
  document.addEventListener("keydown", e => { if (!e.metaKey && !e.ctrlKey && !e.altKey) lastKind = "keyboard"; }, true);

  let gUntil = 0;
  const goMap = { h: "", b: "books", t: "tv", c: "characters", s: "houses", p: "places", f: "fanfics", n: "network", a: "ask", g: "tags", o: "sources" };
  const destination = seg => seg ? (opts.href ? opts.href(seg) : "#/" + seg) : "#/";
  const reading = () => /^#\/read\/./.test(location.hash || "");

  document.addEventListener("keydown", e => {
    if (e.defaultPrevented) return;
    const t = e.target instanceof Element ? e.target : null;
    const typing = !!t && (TYPING.test(t.tagName) || t.isContentEditable);
    const modal = anyLayer();
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;

    /* ---- Escape: close the open tag cloud and hand focus back to its button ---- */
    if (e.key === "Escape" && !modal) {
      const open = [...document.querySelectorAll(".tagdrawer:not([hidden])")];
      if (open.length) {
        const dr = open[open.length - 1];
        dr.hidden = true;
        const btn = dr.parentElement && dr.parentElement.querySelector(".tagtoggle");
        if (btn) { btn.setAttribute("aria-expanded", "false"); btn.classList.remove("on"); btn.focus(); }
        e.preventDefault();
        return;
      }
    }

    /* ---- hidden travel keys: g + letter, / for the filter, t for tags ---- */
    if (plain && !typing && !modal) {
      if (e.key === "g") { gUntil = performance.now() + 1600; e.preventDefault(); return; }
      if (gUntil && performance.now() < gUntil) {
        const k = e.key.toLowerCase();
        gUntil = 0;
        if (k in goMap) { e.preventDefault(); opts.go && opts.go(destination(goMap[k])); return; }
      }
      if (e.key === "/") {
        e.preventDefault();
        const done = opts.filter && opts.filter();
        if (!done && opts.palette) opts.palette();
        return;
      }
      if (e.key === "t" && opts.go) { e.preventDefault(); opts.go(destination("tags")); return; }
    }

    if (typing || !plain) return;

    /* ---- segmented switches and tab strips: ←/→ (Home/End) move and select ---- */
    if (/^(ArrowLeft|ArrowRight|Home|End)$/.test(e.key) && t && t.closest) {
      const seg = t.closest("button");
      const group = seg && seg.closest(".seg, .tabs2");
      if (group) {
        const items = [...group.querySelectorAll("button:not([disabled])")].filter(b => b.getClientRects().length);
        const i = items.indexOf(seg);
        if (i >= 0) {
          const n = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + items.length) % items.length;
          const nb = items[n];
          if (nb && nb !== seg) { e.preventDefault(); nb.focus(); nb.click(); return; }
        }
      }
    }

    /* ---- ← outside the reader opens the hidden section list; ↑/↓ stay with the browser so pages scroll ---- */
    if (e.key === "ArrowLeft" && !modal && !reading() && opts.nav) {
      e.preventDefault();
      opts.nav();
    }
  });
}
