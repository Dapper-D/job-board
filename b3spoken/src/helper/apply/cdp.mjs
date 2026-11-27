// The only module that talks to the person's browser, and it is deliberately small in what it CAN say. Every
// call goes through send(), and send() refuses any method not in METHODS. The list has no way to run script in
// the page: a page-script method would let text read off a page become executable and bypass every other control
// in one call. Reading is DOM/Accessibility queries; writing is typing, key and mouse input, and a file chooser.
//
// click() is the one function that dispatches a mouse event, and it runs the no-submit guard first: the guard
// throws on a submit control, so nothing is sent for it. Nothing here logs or returns a value typed into a page.
// Transport is Node 22's global WebSocket; the pipe transport arrives behind this same interface.
import { isSubmit } from './nosubmit.mjs';

export const METHODS = Object.freeze([
  'DOM.getDocument', 'DOM.querySelector', 'DOM.querySelectorAll', 'DOM.describeNode', 'DOM.getBoxModel',
  'DOM.focus', 'DOM.setFileInputFiles', 'DOM.scrollIntoViewIfNeeded',
  'Input.insertText', 'Input.dispatchKeyEvent', 'Input.dispatchMouseEvent',
  'Page.enable', 'Page.navigate', 'Page.getFrameTree',
  'Network.enable',
  'Accessibility.enable', 'Accessibility.getFullAXTree',
  'Target.getTargets', 'Target.attachToTarget',
]);
const ALLOWED = new Set(METHODS);

export async function connect({ port, host = '127.0.0.1', timeoutMs = 10000 } = {}) {
  if (!Number.isInteger(port)) throw new Error('connect needs a numeric debugging port');
  const res = await fetch(`http://${host}:${port}/json/version`, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`browser debugging endpoint answered ${res.status}`);
  const { webSocketDebuggerUrl } = await res.json();
  if (typeof webSocketDebuggerUrl !== 'string') throw new Error('browser debugging endpoint gave no WebSocket address');

  const ws = new WebSocket(webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('could not open the browser debugging socket')), { once: true });
  });

  let nextId = 1, closed = false;
  const pending = new Map();
  const listeners = new Map();
  const failAll = err => { for (const p of pending.values()) p.reject(err); pending.clear(); };

  ws.addEventListener('message', ev => {
    let msg;
    try { msg = JSON.parse(String(ev.data)); } catch { return; }
    if (msg.id !== undefined) {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(String(msg.error.message ?? 'browser reported an error')));
      else p.resolve(msg.result ?? {});
    } else if (typeof msg.method === 'string') {
      for (const fn of listeners.get(msg.method) ?? []) fn(msg.params ?? {});
    }
  });
  ws.addEventListener('close', () => { closed = true; failAll(new Error('browser debugging socket closed')); });

  const conn = {
    send(method, params = {}) {
      // Checked before the socket is touched. Set membership, so 'toString' and '__proto__' are refused too.
      if (typeof method !== 'string' || !ALLOWED.has(method)) return Promise.reject(new Error('method not on the allowlist'));
      if (closed) return Promise.reject(new Error('browser debugging socket closed'));
      const id = nextId++;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });
    },
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return () => listeners.get(event)?.delete(fn);
    },
    async close() {
      if (closed) return;
      await new Promise(resolve => { ws.addEventListener('close', resolve, { once: true }); ws.close(); });
    },
    click: (nodeId, el) => click(conn, nodeId, el),
  };
  return conn;
}

// `el` is the control's own {tag, type (resolved DOM property), label, value, ariaLabel, automationId}; never
// the question text around it. isSubmit throws on a submit control, so the throw lands before any send().
export async function click(conn, nodeId, el) {
  isSubmit(el);
  await conn.send('DOM.scrollIntoViewIfNeeded', { nodeId });
  const { model } = await conn.send('DOM.getBoxModel', { nodeId });
  const q = model?.content;
  if (!Array.isArray(q) || q.length < 8) throw new Error('control has no box to click');
  const x = (q[0] + q[2] + q[4] + q[6]) / 4, y = (q[1] + q[3] + q[5] + q[7]) / 4;
  const base = { x, y, button: 'left', clickCount: 1 };
  await conn.send('Input.dispatchMouseEvent', { ...base, type: 'mousePressed' });
  await conn.send('Input.dispatchMouseEvent', { ...base, type: 'mouseReleased' });
}
