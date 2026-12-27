#!/usr/bin/env node
/* Ice & Fire Library — zero-dependency static + RPC server.
   Serves the browser app, uploaded assets, and the shared Library Network RPC
   protocol implemented in server/state-rpc.js. Durable state lives in
   data/state.bin (created on first run; 50 MiB fixed layout). */
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const ws = require("./ws");

const ROOT = path.resolve(__dirname, "..");
const DATA = path.join(ROOT, "data");
const UPLOADS = path.join(DATA, "uploads");
const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || "0.0.0.0";
const STATE_FILE = process.env.STATE_FILE || path.join(DATA, "state.bin");
const STATE_BYTES = 50 * 1024 * 1024;
const MAX_UPLOAD = 8 * 1024 * 1024;

fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(UPLOADS, { recursive: true });

let state = new Uint8Array(STATE_BYTES);
if (fs.existsSync(STATE_FILE)) {
  const loaded = fs.readFileSync(STATE_FILE);
  state.set(loaded.subarray(0, Math.min(loaded.length, STATE_BYTES)));
}
let saveTimer = 0;
function saveState() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0; }
  const tmp = STATE_FILE + ".tmp";
  fs.writeFileSync(tmp, Buffer.from(state.buffer, state.byteOffset, state.byteLength));
  fs.renameSync(tmp, STATE_FILE);
}
function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(saveState, 1500);
  saveTimer.unref && saveTimer.unref();
}

const self = { rpc: {}, onopen: null, ontick: null };
const util = { sha256: s => new Uint8Array(crypto.createHash("sha256").update(String(s == null ? "" : s)).digest()) };
const setTickInterval = ms => {
  const t = setInterval(() => { try { if (self.ontick) self.ontick(); } catch (e) { console.error("tick:", e); } }, ms);
  t.unref && t.unref();
  return t;
};
const rpcCode = fs.readFileSync(path.join(__dirname, "state-rpc.js"), "utf8");
new Function("state", "util", "self", "setTickInterval", rpcCode)(state, util, self, setTickInterval);
if (self.onopen) self.onopen();

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".avif": "image/avif",
  ".svg": "image/svg+xml", ".ico": "image/x-icon", ".mp3": "audio/mpeg", ".wav": "audio/wav",
  ".mp4": "video/mp4", ".woff2": "font/woff2", ".bin": "application/octet-stream",
};
const EXT_BY_TYPE = {
  "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif",
  "image/avif": "avif", "audio/mpeg": "mp3", "audio/wav": "wav", "video/mp4": "mp4",
};

function serveFile(res, file) {
  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream", "Cache-Control": "public, max-age=3600" });
  fs.createReadStream(file).pipe(res);
}
function safePath(p) {
  const clean = decodeURIComponent(String(p || "/").split("?")[0]);
  return path.resolve(ROOT, "." + (clean.startsWith("/") ? clean : "/" + clean));
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://localhost");
  if (u.pathname === "/api/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, rpcMethods: Object.keys(self.rpc).length, stateBytes: state.length }));
    return;
  }
  if (u.pathname === "/api/upload" && req.method === "POST") {
    const chunks = []; let size = 0;
    req.on("data", c => {
      size += c.length;
      if (size > MAX_UPLOAD) { req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      const ext = EXT_BY_TYPE[String(req.headers["content-type"] || "").split(";")[0].trim()] || "bin";
      const hash = crypto.createHash("sha256").update(body).digest("hex");
      const name = `${hash}.${ext}`;
      fs.writeFileSync(path.join(UPLOADS, name), body);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ url: "/uploads/" + name, size: body.length }));
    });
    return;
  }
  if (u.pathname.startsWith("/uploads/")) {
    const file = path.resolve(UPLOADS, path.basename(u.pathname));
    if (file.startsWith(UPLOADS + path.sep) && fs.existsSync(file)) { serveFile(res, file); return; }
    res.writeHead(404); res.end("Not found"); return;
  }
  let file = safePath(u.pathname);
  if (!file.startsWith(ROOT + path.sep) && file !== ROOT) { res.writeHead(403); res.end("Forbidden"); return; }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end("Not found"); return; }
  serveFile(res, file);
});

function netKey(ip) {
  const h = crypto.createHash("sha256").update(String(ip || "")).digest();
  return [h[0] | (h[1] << 8) | (h[2] << 16) | (h[3] << 24), String(ip || "")];
}
function connFor(socket) {
  const ip = socket.remoteAddress || "";
  const rootIp = ip.replace(/^::ffff:/, "");
  const isLoopback = rootIp === "127.0.0.1" || rootIp === "::1" || rootIp === "::ffff:127.0.0.1";
  const seg = (str, n) => String(str).split(".").slice(0, n).join(".") || String(str).split(":").slice(0, n).join(":");
  return {
    isDev: isLoopback,
    net: ["", rootIp, seg(rootIp, 2), seg(rootIp, 3)],
  };
}

ws.attach(server, {
  path: "/rpc",
  onConnection: socket => {
    const conn = connFor(socket);
    socket.onMessage = raw => {
      let msg;
      try { msg = JSON.parse(raw); } catch (e) { return; }
      const fn = self.rpc[msg.method];
      if (!fn) { socket.send(JSON.stringify({ id: msg.id, error: "Unknown method: " + msg.method })); return; }
      try {
        const result = fn({ conn }, msg.data);
        socket.send(JSON.stringify({ id: msg.id, result }));
        if (result && result.ok !== false) scheduleSave();
      } catch (e) {
        socket.send(JSON.stringify({ id: msg.id, error: String((e && e.message) || e) }));
      }
    };
  },
});

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => { try { saveState(); } catch (e) {} process.exit(0); });
}
server.listen(PORT, HOST, () => {
  console.log(`Ice & Fire Library running at http://localhost:${PORT}`);
  console.log(`State: ${STATE_FILE} · uploads: ${UPLOADS}`);
});
