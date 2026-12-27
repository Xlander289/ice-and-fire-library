/* speech-highlight.js — word/line decoration for synchronized read-aloud highlighting.
 * Wraps visible word pieces in <span class="tts-w" data-w="N"> without changing the
 * text content, so links, markdown, highlights and X-Ray marks all stay intact. */
const byWordOf = (el, base) => {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      if (!n.nodeValue || !n.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      if (n.parentElement && n.parentElement.closest("[data-nospeech], .tts-w")) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes = [];
  let n;
  while ((n = walker.nextNode())) nodes.push(n);
  let all = "";
  const pieces = [];
  let lastBlock = null;
  for (const node of nodes) {
    const blk = node.parentElement && node.parentElement.closest("p, li, h1, h2, h3, h4, blockquote, div");
    if (blk && blk !== lastBlock) { all += " "; lastBlock = blk; }
    const s = node.nodeValue;
    pieces.push({ node, start: all.length, end: all.length + s.length });
    all += s;
  }
  const tokens = [];
  const re = /\S+/g;
  let m;
  while ((m = re.exec(all))) tokens.push({ start: m.index, end: re.lastIndex, w: base + tokens.length });
  return { all, pieces, tokens };
};

export function decorateWords(el, base = 0) {
  if (!el) return null;
  const { pieces, tokens } = byWordOf(el, base);
  const byWord = new Map();
  for (const { node, start, end } of pieces) {
    const cuts = [start];
    for (const t of tokens) {
      if (t.start > start && t.start < end) cuts.push(t.start);
      if (t.end > start && t.end < end) cuts.push(t.end);
    }
    cuts.push(end);
    const frag = document.createDocumentFragment();
    for (let k = 0; k < cuts.length - 1; k++) {
      const a = cuts[k], b = cuts[k + 1];
      if (b <= a) continue;
      const piece = node.nodeValue.slice(a - start, b - start);
      let tok = null;
      for (const t of tokens) { if (a >= t.start && b <= t.end) { tok = t; break; } }
      if (tok) {
        const sp = document.createElement("span");
        sp.className = "tts-w";
        sp.dataset.w = String(tok.w);
        sp.textContent = piece;
        frag.appendChild(sp);
        if (!byWord.has(tok.w)) byWord.set(tok.w, []);
        byWord.get(tok.w).push(sp);
      } else {
        frag.appendChild(document.createTextNode(piece));
      }
    }
    node.parentNode.replaceChild(frag, node);
  }
  return { el, base, byWord, count: tokens.length, active: null, activeBlock: null };
}

export function setActiveWord(dec, wordIndex) {
  if (!dec) return;
  if (dec.active !== null) {
    for (const s of dec.byWord.get(dec.active) || []) s.classList.remove("tts-w-on");
    if (dec.activeBlock) { dec.activeBlock.classList.remove("tts-line-on"); dec.activeBlock = null; }
    dec.active = null;
  }
  if (wordIndex === null || wordIndex === undefined) return;
  const list = dec.byWord.get(wordIndex);
  if (!list || !list.length) return;
  dec.active = wordIndex;
  for (const s of list) s.classList.add("tts-w-on");
  const block = list[0].closest("p, li, h1, h2, h3, h4, blockquote, figcaption");
  if (block) { block.classList.add("tts-line-on"); dec.activeBlock = block; }
}

export const clearActiveWord = dec => setActiveWord(dec, null);

export function undecorateWords(dec) {
  if (!dec) return;
  clearActiveWord(dec);
  for (const s of dec.el.querySelectorAll(".tts-w")) s.replaceWith(document.createTextNode(s.textContent));
  dec.el.normalize();
}
