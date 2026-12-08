// A DevTools endpoint for tests: node:http serves /json/version and takes the WebSocket upgrade itself (no ws
// package, no library), reads masked client frames, answers each method call from a script, and records every
// call so a test can assert what did and did not reach the wire.
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function frame(opcode, payload) {
  const len = payload.length;
  const head = len < 126 ? Buffer.from([0x80 | opcode, len])
    : len < 65536 ? Buffer.from([0x80 | opcode, 126, len >> 8, len & 255])
    : (() => { const h = Buffer.alloc(10); h[0] = 0x80 | opcode; h[1] = 127; h.writeBigUInt64BE(BigInt(len), 2); return h; })();
  return Buffer.concat([head, payload]);
}

// Pulls whole client frames off `buf`; returns [frames, rest]. Client frames are always masked.
function parse(buf) {
  const out = [];
  for (;;) {
    if (buf.length < 2) break;
    const opcode = buf[0] & 15;
    let len = buf[1] & 127, off = 2;
    if (len === 126) { if (buf.length < 4) break; len = buf.readUInt16BE(2); off = 4; }
    else if (len === 127) { if (buf.length < 10) break; len = Number(buf.readBigUInt64BE(2)); off = 10; }
    if (buf.length < off + 4 + len) break;
    const mask = buf.subarray(off, off + 4);
    const data = Buffer.from(buf.subarray(off + 4, off + 4 + len));
    for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
    out.push({ opcode, data });
    buf = buf.subarray(off + 4 + len);
  }
  return [out, buf];
}

// script: { 'DOM.getDocument': result | (params) => result | { error: { message } } }
export async function startFakeCdp(script = {}) {
  const calls = [];
  const sockets = new Set();
  let live = null, closes = 0;
  const server = createServer((req, res) => {
    if (req.url === '/json/version') {
      const { port } = server.address();
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ Browser: 'Fake/1', webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/browser/fake` }));
    } else { res.statusCode = 404; res.end(); }
  });
  server.on('upgrade', (req, socket) => {
    const accept = createHash('sha1').update(req.headers['sec-websocket-key'] + GUID).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    sockets.add(socket); live = socket;
    let gone = false;
    const markClosed = () => { if (!gone) { gone = true; closes++; } };
    socket.on('close', () => { markClosed(); sockets.delete(socket); if (live === socket) live = null; });
    socket.on('error', () => {});
    let buf = Buffer.alloc(0);
    socket.on('data', chunk => {
      let frames; [frames, buf] = parse(Buffer.concat([buf, chunk]));
      for (const f of frames) {
        if (f.opcode === 8) { markClosed(); socket.end(frame(8, f.data.subarray(0, 2))); continue; }
        if (f.opcode === 9) { socket.write(frame(10, f.data)); continue; }
        if (f.opcode !== 1) continue;
        const msg = JSON.parse(f.data.toString());
        calls.push(msg.sessionId === undefined ? { method: msg.method, params: msg.params } : { method: msg.method, params: msg.params, sessionId: msg.sessionId });
        const entry = script[msg.method];
        const r = typeof entry === 'function' ? entry(msg.params) : entry;
        if (r && r.hang) continue; // never answers: for timeout tests
        const reply = r && r.error ? { id: msg.id, error: r.error } : { id: msg.id, result: r ?? {} };
        socket.write(frame(1, Buffer.from(JSON.stringify(reply))));
      }
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return {
    port: server.address().port,
    calls,
    get closes() { return closes; },
    emit(method, params) { live?.write(frame(1, Buffer.from(JSON.stringify({ method, params })))); },
    async stop() {
      for (const s of sockets) s.destroy();
      await new Promise(r => server.close(r));
    },
  };
}
