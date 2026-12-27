/* nav.js — hidden navigation. Nothing of the navigation is ever drawn on screen: no sidebar, no strip under the
   top bar, no bottom bar. The nine sections live in a list that only exists while it is being used:
     - touch screen: a two-finger tap anywhere, or a swipe in from the left fifth of the screen; a swipe in from
       the right fifth goes back (the section list is a slide-in sheet that closes on pick, on the scrim, on
       Escape or on a second two-finger tap);
     - mouse: right-click anywhere on the page opens the same list at the pointer;
     - keyboard: ← outside the reader, or the palette (Ctrl/Cmd+K) / hidden travel keys (g + letter).
   Text fields, selected text, horizontally scrollable rows and open layers never trigger a gesture, so typing,
   copying, chip rows and the reader's own swipes are untouched. */
import { route, href } from "./core.js";
import { ICON, openLayer, closeTopLayer } from "./ui.js";
import { openSettings } from "./settings.js";

export const SECTIONS = [
  ["", "Home", "home"], ["books", "Books", "book"], ["tv", "TV", "tv"], ["characters", "Characters", "users"],
  ["houses", "Houses", "shield"], ["places", "Places", "pin"], ["fanfics", "Fanfictions", "quill"], ["network", "Network", "globe"],
  ["ask", "Ask AI", "spark"], ["sources", "Sources", "info"], ["library", "My library", "bookmark"],
];

let closeSections = null;   // the open list, if there is one

/** Open the hidden section list. With x/y it opens at the pointer (right-click); without, it slides in from the left. */
export function openSections({ x = null, y = null } = {}) {
  if (closeSections) { closeSections(); return false; }
  const at = typeof x === "number" && typeof y === "number";
  const seg = route.segs[0] || "";
  const items = SECTIONS.map(([s, label, icon]) =>
    `<a class="secitem${s === seg ? " on" : ""}" href="${s ? href(s) : "#/"}" data-seg="${s}"${s === seg ? ' aria-current="page"' : ""}>${ICON[icon]}<span>${label}</span></a>`).join("");
  const html = `<div class="secpanel" role="dialog" aria-modal="true" aria-label="Sections">
    <p class="seclabel"><span class="mark">✦</span> Ice &amp; <b>Fire</b></p>
    <nav class="seclist" aria-label="Sections">${items}</nav>
    <div class="secfoot"><a class="secitem" href="#settings" data-settings>${ICON.settings}<span>Settings &amp; preferences</span></a></div>
  </div>`;
  openLayer(html, {
    className: "layer seclayer" + (at ? " atcursor" : ""),
    onMount(layer, close) {
      closeSections = close;
      const panel = layer.querySelector(".secpanel");
      if (at) {
        const w = panel.offsetWidth, h = panel.offsetHeight;
        panel.style.left = Math.round(Math.min(Math.max(8, x), Math.max(8, innerWidth - w - 8))) + "px";
        panel.style.top = Math.round(Math.min(Math.max(8, y), Math.max(8, innerHeight - h - 8))) + "px";
      }
      const links = [...layer.querySelectorAll(".secitem")];
      links.forEach(a => {
        a.onclick = e => {
          e.preventDefault();
          close();
          if (a.hasAttribute("data-settings")) { openSettings(); return; }
          const to = a.getAttribute("href");
          if (to && to !== location.hash) location.hash = to;
        };
      });
      // ↑/↓ walk the list (Tab already works and is trapped by the layer)
      layer.addEventListener("keydown", e => {
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        const i = links.indexOf(document.activeElement);
        const n = e.key === "ArrowDown" ? Math.min(links.length - 1, i + 1) : Math.max(0, i - 1);
        if (links[n] && links[n] !== document.activeElement) { e.preventDefault(); links[n].focus(); }
      });
      const cur = layer.querySelector(".secitem.on") || links[0];
      if (cur) setTimeout(() => { try { cur.focus({ preventScroll: true }); } catch (e) { /* noop */ } }, 30);
    },
    onClose() { closeSections = null; },
  });
  return true;
}

/* ---------- the invisible trigger layer: right-click for a mouse, gestures for fingers ---------- */
export function initHiddenNav({ back } = {}) {
  const layersOpen = () => !!(document.querySelector("#layers > *") || document.querySelector(".tagpop"));
  const onlySections = () => {
    const kids = document.querySelectorAll("#layers > *");
    return kids.length === 1 && kids[0].classList.contains("seclayer");
  };
  const editable = el => !!(el && el.closest && el.closest("input,textarea,select,[contenteditable]"));
  const hasSelection = () => { try { const s = window.getSelection && String(window.getSelection()); return !!(s && s.trim()); } catch (e) { return false; } };
  // a row or strip that can scroll sideways owns the horizontal drag
  const inScroller = el => {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const ox = getComputedStyle(n).overflowX;
      if ((ox === "auto" || ox === "scroll") && n.scrollWidth > n.clientWidth + 4) return true;
    }
    return false;
  };

  /* ---- mouse: right-click anywhere that is not a text field and has no selected text ---- */
  let lastTouch = -1e9;   // a long-press on a phone also fires contextmenu — that one belongs to the page, not to us
  document.addEventListener("contextmenu", e => {
    if (e.shiftKey || layersOpen() || performance.now() - lastTouch < 1500) return;   // Shift keeps the browser's own menu
    if (editable(e.target instanceof Element ? e.target : null) || hasSelection()) return;
    e.preventDefault();
    openSections({ x: e.clientX, y: e.clientY });
  });

  /* ---- touch: two-finger tap (toggle), swipe in from the left fifth (open), from the right fifth (back) ---- */
  const W = () => innerWidth;
  let s = null;       // the single finger we are watching
  let multi = null;   // a two-finger tap in progress

  document.addEventListener("touchstart", e => {
    lastTouch = performance.now();
    const n = e.touches.length;
    if (n === 1) {
      multi = null; s = null;
      if (layersOpen()) return;
      const t = e.target instanceof Element ? e.target : null;
      if (editable(t) || inScroller(t) || hasSelection()) return;
      const p = e.touches[0];
      s = { x: p.clientX, t: performance.now(), done: false };
    } else if (n === 2) {
      s = null;
      if (layersOpen() && !onlySections()) { multi = null; return; }
      const a = e.touches[0], b = e.touches[1];
      multi = {
        t: performance.now(), moved: false,
        x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2,
        d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
      };
    } else { s = null; multi = null; }
  }, { passive: true });

  document.addEventListener("touchmove", e => {
    if (multi) {
      const t = e.touches;
      if (t.length !== 2) { multi.moved = true; return; }
      const cx = (t[0].clientX + t[1].clientX) / 2, cy = (t[0].clientY + t[1].clientY) / 2;
      if (Math.abs(cx - multi.x) > 22 || Math.abs(cy - multi.y) > 22) multi.moved = true;     // dragged
      if (Math.abs(Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) - multi.d) > 24) multi.moved = true;   // pinched
      return;
    }
    if (!s || s.done) return;
    const t = e.touches[0]; if (!t) return;
    const dx = t.clientX - s.x, dy = t.clientY - s.y;
    if (Math.abs(dy) > 48) { s.done = true; return; }           // it is a vertical scroll
    if (performance.now() - s.t > 900) return;
    if (dx >= 64 && s.x <= W() * 0.2) { s.done = true; openSections(); return; }
    if (dx <= -64 && s.x >= W() * 0.8) { s.done = true; if (back) back(); }
  }, { passive: true });

  document.addEventListener("touchend", e => {
    if (multi) {
      if (e.touches.length) return;                             // one finger still down
      const m = multi; multi = null;
      if (!m.moved && performance.now() - m.t < 450) {
        if (onlySections()) closeTopLayer();
        else if (!layersOpen()) openSections();
      }
      return;
    }
    s = null;
  }, { passive: true });
  document.addEventListener("touchcancel", () => { s = null; multi = null; }, { passive: true });
}
