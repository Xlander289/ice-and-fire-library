/* export-on-demand.js — PDF, EPUB and MD built from an in-memory bundle on click,
   never stored as extra cloud files. */
import { esc } from "./core.js";

const enc = new TextEncoder();
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c ^= bytes[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}
function zip(entries) {
  const parts = [], central = [];
  let off = 0;
  for (const [name, data] of entries) {
    const nb = enc.encode(name), db = typeof data === "string" ? enc.encode(data) : data;
    const crc = crc32(db), flag = name === "mimetype" ? 0 : 0x0800;
    const h = new Uint8Array(30 + nb.length);
    const dv = new DataView(h.buffer);
    dv.setUint32(0, 0x04034b50, true); dv.setUint16(4, 20, true); dv.setUint16(6, flag, true);
    dv.setUint16(8, 0, true); dv.setUint16(10, 0, true); dv.setUint16(12, 0, true);
    dv.setUint32(14, crc, true); dv.setUint32(18, db.length, true); dv.setUint32(22, db.length, true);
    dv.setUint16(26, nb.length, true); dv.setUint16(28, 0, true);
    h.set(nb, 30);
    parts.push(h, db);
    const c = new Uint8Array(46 + nb.length), cv = new DataView(c.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
    cv.setUint16(8, flag, true); cv.setUint16(10, 0, true); cv.setUint16(12, 0, true); cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true); cv.setUint32(20, db.length, true); cv.setUint32(24, db.length, true);
    cv.setUint16(28, nb.length, true); cv.setUint32(42, off, true);
    c.set(nb, 46);
    central.push(c);
    off += h.length + db.length;
  }
  const cs = central.reduce((a, b) => a + b.length, 0);
  const end = new Uint8Array(22), ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cs, true); ev.setUint32(16, off, true);
  return new Blob([...parts, ...central, end], { type: "application/epub+zip" });
}
const xesc = s => esc(String(s || "")).replace(/&/g, "&amp;");

export function buildMarkdown(chapters, meta = {}) {
  const head = `# ${meta.title || "Untitled"}\n\n${meta.author ? `By ${meta.author}\n\n` : ""}`;
  return head + (chapters || []).map((c, i) => `## ${(meta.chapters && meta.chapters[i] && meta.chapters[i].t) || ("Chapter " + (i + 1))}\n\n${c}`).join("\n\n");
}
export function buildEpub(chapters, meta = {}) {
  const title = String(meta.title || "Untitled"), author = String(meta.author || "Anonymous");
  const uid = "urn:uuid:" + String(meta.ref || "icefire").replace(/[^a-z0-9]/gi, "");
  const files = [["mimetype", "application/epub+zip"]];
  files.push(["META-INF/container.xml", `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`]);
  const items = [], refs = [], nav = [];
  (chapters || []).forEach((ch, i) => {
    const name = `ch${i + 1}.xhtml`, t = (meta.chapters && meta.chapters[i] && meta.chapters[i].t) || ("Chapter " + (i + 1));
    const body = String(ch).split(/\n\s*\n/).filter(Boolean).map(p => `<p>${xesc(p).replace(/\n/g, "<br/>")}</p>`).join("\n");
    files.push(["OEBPS/" + name, `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>${xesc(t)}</title></head><body><h2>${xesc(t)}</h2>${body}</body></html>`]);
    items.push(`<item id="c${i + 1}" href="${name}" media-type="application/xhtml+xml"/>`);
    refs.push(`<itemref idref="c${i + 1}"/>`);
    nav.push(`<navPoint id="n${i + 1}" playOrder="${i + 1}"><navLabel><text>${xesc(t)}</text></navLabel><content src="${name}"/></navPoint>`);
  });
  files.push(["OEBPS/content.opf", `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="uid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xesc(title)}</dc:title><dc:creator>${xesc(author)}</dc:creator><dc:identifier id="uid">${xesc(uid)}</dc:identifier><dc:language>en</dc:language></metadata><manifest>${items.join("")}</manifest><spine>${refs.join("")}</spine></package>`]);
  files.push(["OEBPS/toc.ncx", `<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${xesc(uid)}"/></head><docTitle><text>${xesc(title)}</text></docTitle><navMap>${nav.join("")}</navMap></ncx>`]);
  return zip(files);
}
function pdfText(s) {
  return String(s || "").replace(/[^\x20-\x7e]/g, " ").replace(/\\/g, "\\\\").replace(/[()]/g, "\\$&");
}
export function buildPdf(chapters, meta = {}) {
  const lines = [pdfText(meta.title || "Untitled")];
  if (meta.author) lines.push("By " + pdfText(meta.author), "");
  (chapters || []).forEach((ch, i) => {
    lines.push("", (meta.chapters && meta.chapters[i] && meta.chapters[i].t) ? pdfText(meta.chapters[i].t) : "Chapter " + (i + 1), "");
    for (const para of String(ch).split(/\n\s*\n/)) {
      const words = para.replace(/\s+/g, " ").split(" ");
      let line = "";
      for (const w of words) {
        if ((line + " " + w).trim().length > 88) { lines.push(line.trim()); line = w; }
        else line = (line + " " + w).trim();
      }
      if (line) lines.push(line);
      lines.push("");
    }
  });
  const perPage = 46, pages = [];
  for (let i = 0; i < lines.length; i += perPage) pages.push(lines.slice(i, i + perPage));
  if (!pages.length) pages.push([""]);
  const objs = [];
  const add = s => { objs.push(s); return objs.length; };
  const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding /WinAnsiEncoding >>");
  const pageIds = [];
  for (const p of pages) {
    const stream = "BT /F1 11 Tf 54 770 Td 14 TL " + p.map(l => `(${l}) Tj T*`).join(" ") + " ET";
    const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    pageIds.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`));
  }
  const pagesId = add(`<< /Type /Pages /Kids [${pageIds.map(id => id + " 0 R").join(" ")}] /Count ${pageIds.length} >>`);
  const catalog = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  let out = "%PDF-1.4\n";
  const offs = [0];
  objs.forEach((s, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${s}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) out += String(offs[i]).padStart(10, "0") + " 00000 n \n";
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Blob([out], { type: "application/pdf" });
}
export function buildExport(fmt, chapters, meta = {}) {
  if (fmt === "epub") return { blob: buildEpub(chapters, meta), name: (meta.title || "story") + ".epub", type: "application/epub+zip" };
  if (fmt === "pdf") return { blob: buildPdf(chapters, meta), name: (meta.title || "story") + ".pdf", type: "application/pdf" };
  return { blob: new Blob([buildMarkdown(chapters, meta)], { type: "text/markdown;charset=utf-8" }), name: (meta.title || "story") + ".md", type: "text/markdown" };
}
export function downloadExport(fmt, chapters, meta = {}) {
  const { blob, name } = buildExport(fmt, chapters, meta);
  const u = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = u; a.download = name.replace(/[^\w.\- ()]/g, "_");
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 3000);
  return name;
}
