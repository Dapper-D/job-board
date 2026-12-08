// The only module that talks to the person's browser, and it is deliberately small in what it CAN say. Every
// call goes through an allowlist (METHODS). The list has no way to run script in the page: a page-script method
// would let text read off a page become executable and bypass every other control in one call.
//
// Two routes could still submit an application, so they are closed in code, not by convention:
//  - a mouse event: the public send() REFUSES Input.dispatchMouseEvent. Only click() reaches it, through a sender
//    private to the connect() closure, and click() runs the no-submit guard first on an element description it
//    derives from the node itself (never one the caller hands it).
//  - an Enter, Space or editing-command key event into a focused control can submit its form: the public send()
//    refuses any such key event and so does key() (which uses the private sender). type() inserts text only; line
//    breaks in it are text, not keystrokes.
//  - Page.navigate takes only http: and https: URLs, checked in send().
// METHODS stays the plain allowlist; the refusals live in send(). Nothing here logs or returns a value typed into
// a page. Transport is Node 22's global WebSocket (connect) or any {send, close, onmessage, onclose} object (connectTransport, used for the debugging pipe).
//
// WARNING for whoever edits this next: this file can never spell the forbidden page-script method names, not even
// in a comment, because the static pin in test/apply-cdp.test.mjs scans every file in this directory for them.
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
const NOT_ALLOWED = () => new Error('method not on the allowlist');

// A keystroke that activates or submits: Enter/Return in any spelling (key, code, either virtual-key field, CR/LF
// text), Space (a focused submit button is activated by it), or any editing command (a `commands` list such as
// insertNewline reaches the same place without naming a key). Nothing in this feature needs any of them as a
// key event; text goes through Input.insertText.
function isActivationKey(p = {}) {
  const name = v => String(v ?? '').toLowerCase();
  const names = ['enter', 'return', 'numpadenter', ' ', 'space', 'spacebar'];
  return names.includes(name(p.key)) || names.includes(name(p.code))
    || [13, 32].includes(p.windowsVirtualKeyCode) || [13, 32].includes(p.nativeVirtualKeyCode)
    || /[\r\n ]/.test(String(p.text ?? '') + String(p.unmodifiedText ?? ''))
    || (p.commands !== undefined && p.commands !== null && !(Array.isArray(p.commands) && p.commands.length === 0));
}

// Only plain web pages may be navigated to: a script, data or file URL is a way to run text as code.
function isWebUrl(u) {
  try { const p = new URL(String(u)).protocol; return p === 'http:' || p === 'https:'; } catch { return false; }
}

export async function connect({ port, host = '127.0.0.1', timeoutMs = 10000, requestTimeoutMs = 15000 } = {}) {
  if (!Number.isInteger(port)) throw new Error('connect needs a numeric debugging port');
  const res = await fetch(`http://${host}:${port}/json/version`, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`browser debugging endpoint answered ${res.status}`);
  const { webSocketDebuggerUrl } = await res.json();
  let wsUrl;
  try { wsUrl = new URL(webSocketDebuggerUrl); } catch { throw new Error('browser debugging endpoint gave no WebSocket address'); }
  if (wsUrl.protocol !== 'ws:' || wsUrl.hostname !== host || wsUrl.port !== String(port)) {
    throw new Error('browser debugging endpoint pointed the WebSocket somewhere else');
  }

  const ws = new WebSocket(wsUrl.href);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { try { ws.close(); } catch { /* already gone */ } reject(new Error('timed out opening the browser debugging socket')); }, timeoutMs);
    ws.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
    ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('could not open the browser debugging socket')); }, { once: true });
  });

  // The WebSocket is one transport; the browser's debugging pipe (chrome.mjs) is the other. Both feed the same
  // connection below, so the allowlist and the refusals cannot differ between them.
  const t = {
    onmessage: null, onclose: null,
    send: text => ws.send(text),
    close: () => new Promise(resolve => {
      const timer = setTimeout(resolve, 2000);
      ws.addEventListener('close', () => { clearTimeout(timer); resolve(); }, { once: true });
      ws.close();
    }),
  };
  ws.addEventListener('message', ev => t.onmessage?.(String(ev.data)));
  ws.addEventListener('close', () => t.onclose?.());
  return connectTransport(t, { requestTimeoutMs });
}

// A transport is { send(text), close() -> Promise, onmessage, onclose }: the owner assigns the two handlers
// (this function does), and calls them with one whole JSON message and with no argument.
// TRUST BOUNDARY: the transport is trusted. What it delivers is taken as the browser's own word, including the
// element description and accessible name the no-submit guard judges, so a forged reply would defeat the guard.
// Only connect() above and chrome.mjs (the browser's own debugging pipe) may supply one.
export function connectTransport(t, { requestTimeoutMs = 15000 } = {}) {
  let nextId = 1, closed = false, sessionId;
  const pending = new Map();
  const listeners = new Map();
  const failAll = err => { for (const p of pending.values()) { clearTimeout(p.timer); p.reject(err); } pending.clear(); };

  t.onmessage = data => {
    let msg;
    try { msg = JSON.parse(String(data)); } catch { return; }
    if (msg.id !== undefined) {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new Error(String(msg.error.message ?? 'browser reported an error')));
      else p.resolve(msg.result ?? {});
    } else if (typeof msg.method === 'string') {
      if (msg.sessionId !== undefined && msg.sessionId !== sessionId) return; // another target's event
      for (const fn of [...(listeners.get(msg.method) ?? [])]) { try { fn(msg.params ?? {}); } catch { /* a handler's bug must not take the process down */ } }
    }
  };
  t.onclose = () => { closed = true; failAll(new Error('browser debugging socket closed')); };

  // PRIVATE sender: allowlist only. Not reachable from outside this closure, so the refusals in send() cannot be
  // skipped by calling it, and click()/type()/key() are the only paths to the inputs send() refuses.
  const raw = (method, params = {}) => {
    if (typeof method !== 'string' || !ALLOWED.has(method)) return Promise.reject(NOT_ALLOWED());
    if (closed) return Promise.reject(new Error('browser debugging socket closed'));
    const id = nextId++;
    const msg = { id, method, params };
    // DOM/Input/Page/... belong to a target session, carried at the TOP LEVEL (inside params it is ignored).
    if (sessionId !== undefined && !method.startsWith('Target.')) msg.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`browser did not answer ${method} in time`)); }, requestTimeoutMs);
      timer.unref?.();
      pending.set(id, { resolve, reject, timer });
      try { t.send(JSON.stringify(msg)); } catch { pending.delete(id); clearTimeout(timer); reject(new Error('could not write to the browser debugging socket')); }
    });
  };

  const readControl = async nodeId => {
    const { node } = await raw('DOM.describeNode', { nodeId });
    const attrs = {};
    for (let i = 0; i + 1 < (node?.attributes?.length ?? 0); i += 2) attrs[String(node.attributes[i]).toLowerCase()] = String(node.attributes[i + 1]);
    const tag = String(node?.nodeName ?? '').toLowerCase();
    // Resolved DOM `type`, from the attribute by the HTML rules (no page script is available to read the property):
    // a <button> with a missing or unknown type submits; an <input type=image> submits.
    let type;
    if (tag === 'button') type = ['submit', 'reset', 'button'].includes((attrs.type ?? '').toLowerCase()) ? attrs.type.toLowerCase() : 'submit';
    else if (tag === 'input') type = (attrs.type ?? 'text').toLowerCase() === 'image' ? 'submit' : (attrs.type ?? 'text').toLowerCase();
    // The control's OWN accessible name (never the question around it), read from the accessibility tree.
    await raw('Accessibility.enable');
    const { nodes } = await raw('Accessibility.getFullAXTree');
    const ax = node?.backendNodeId === undefined ? undefined : (nodes ?? []).find(n => n.backendDOMNodeId === node.backendNodeId);
    if (!ax) throw new Error('no-submit guard [unreadable]: could not read the control\'s name, so it was not clicked');
    return {
      tag, type, label: String(ax.name?.value ?? ''), value: attrs.value ?? '', ariaLabel: attrs['aria-label'] ?? '',
      automationId: attrs['data-automation-id'] ?? attrs['data-testid'] ?? attrs.id ?? '',
    };
  };

  const conn = {
    send(method, params = {}) {
      if (typeof method !== 'string' || !ALLOWED.has(method) || method === 'Input.dispatchMouseEvent') return Promise.reject(NOT_ALLOWED());
      if (method === 'Input.dispatchKeyEvent' && isActivationKey(params)) return Promise.reject(NOT_ALLOWED());
      if (method === 'Page.navigate' && !isWebUrl(params?.url)) return Promise.reject(NOT_ALLOWED());
      return raw(method, params);
    },
    // Bind to a target: attach with flatten, then every later non-Target call carries the sessionId.
    async attach(targetId) {
      const r = await raw('Target.attachToTarget', { targetId, flatten: true });
      if (typeof r.sessionId !== 'string') throw new Error('browser gave no session for the target');
      sessionId = r.sessionId;
    },
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return () => listeners.get(event)?.delete(fn);
    },
    async close() {
      if (closed) return;
      await t.close();
    },
    // The one mouse path. The element is derived HERE from the node; a caller cannot vouch for a different one.
    async click(nodeId) {
      isSubmit(await readControl(nodeId));
      await raw('DOM.scrollIntoViewIfNeeded', { nodeId });
      const { model } = await raw('DOM.getBoxModel', { nodeId });
      const q = model?.content;
      if (!Array.isArray(q) || q.length < 8) throw new Error('control has no box to click');
      const x = (q[0] + q[2] + q[4] + q[6]) / 4, y = (q[1] + q[3] + q[5] + q[7]) / 4;
      const base = { x, y, button: 'left', clickCount: 1 };
      await raw('Input.dispatchMouseEvent', { ...base, type: 'mousePressed' });
      await raw('Input.dispatchMouseEvent', { ...base, type: 'mouseReleased' });
    },
    // Text into the focused control, line breaks included. Input.insertText inserts text; it synthesises no key
    // event, so a newline in a textarea is not a Return keypress and cannot submit a form. The Enter refusal
    // belongs to the key-event route only (send and key).
    async type(text) {
      if (typeof text !== 'string') throw new TypeError('type() needs a string');
      await raw('Input.insertText', { text });
    },
    // A non-activation key (Tab, Backspace...). Enter, Space and editing commands are refused here as in send().
    async key(params) {
      if (isActivationKey(params)) throw NOT_ALLOWED();
      await raw('Input.dispatchKeyEvent', params);
    },
  };
  return conn;
}
