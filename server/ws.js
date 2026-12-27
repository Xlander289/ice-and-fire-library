/* Minimal RFC 6455 WebSocket server (Node built-ins only). */
const crypto = require("crypto");

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

function sendFrame(socket, opcode, payload) {
  const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload));
  const len = buf.length;
  let header;
  if (len < 126) { header = Buffer.from([0x80 | opcode, len]); }
  else if (len < 65536) { header = Buffer.alloc(4); header[0] = 0x80 | opcode; header[1] = 126; header.writeUInt16BE(len, 2); }
  else { header = Buffer.alloc(10); header[0] = 0x80 | opcode; header[1] = 127; header.writeBigUInt64BE(BigInt(len), 2); }
  try { socket.write(Buffer.concat([header, buf])); } catch (e) { /* socket gone */ }
}

function attach(server, { path = "/rpc", onConnection } = {}) {
  server.on("upgrade", (req, socket) => {
    let u;
    try { u = new URL(req.url, "http://localhost"); } catch (e) { socket.destroy(); return; }
    if (u.pathname !== path) { socket.write("HTTP/1.1 404 Not Found\r\n\r\n"); socket.destroy(); return; }
    const key = req.headers["sec-websocket-key"];
    if (!key || (req.headers["upgrade"] || "").toLowerCase() !== "websocket") { socket.destroy(); return; }
    const accept = crypto.createHash("sha1").update(key + GUID).digest("base64");
    socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n");

    let buf = Buffer.alloc(0);
    const conn = {
      remoteAddress: req.socket.remoteAddress || "",
      send: text => sendFrame(socket, 1, text),
      close: (code = 1000, reason = "") => {
        const b = Buffer.from(String(reason));
        const p = Buffer.alloc(2 + b.length); p.writeUInt16BE(code, 0); b.copy(p, 2);
        sendFrame(socket, 8, p);
        try { socket.end(); } catch (e) {}
      },
    };
    if (onConnection) onConnection(conn);

    socket.on("data", chunk => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 2) {
        const fin = (buf[0] & 0x80) !== 0;
        const opcode = buf[0] & 0x0f;
        const masked = (buf[1] & 0x80) !== 0;
        let len = buf[1] & 0x7f, off = 2;
        if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
        else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
        if (len > 16 * 1024 * 1024) { socket.destroy(); return; }
        const maskOff = masked ? off : 0;
        const start = off + (masked ? 4 : 0);
        if (buf.length < start + len) return;
        let payload = buf.subarray(start, start + len);
        if (masked) {
          const mask = buf.subarray(maskOff, maskOff + 4);
          payload = Buffer.from(payload);
          for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
        }
        buf = buf.subarray(start + len);
        if (opcode === 8) { sendFrame(socket, 8, payload.subarray(0, 2)); socket.end(); return; }
        if (opcode === 9) { sendFrame(socket, 10, payload); continue; }
        if (opcode === 10) continue;
        if (opcode === 1 || opcode === 2 || opcode === 0) {
          if (!fin) { /* single-frame JSON messages in this protocol */ continue; }
          try { conn.onMessage && conn.onMessage(payload.toString("utf8")); } catch (e) {}
        }
      }
    });
    socket.on("close", () => { conn.onClose && conn.onClose(); });
    socket.on("error", () => { conn.onClose && conn.onClose(); });
  });
}

module.exports = { attach, sendFrame };
