import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as cdp from '../src/helper/apply/cdp.mjs';
import { METHODS, connect } from '../src/helper/apply/cdp.mjs';
import { startFakeCdp } from './helpers/fake-cdp.mjs';

const EXPECTED = ['DOM.getDocument', 'DOM.querySelector', 'DOM.querySelectorAll', 'DOM.describeNode', 'DOM.getBoxModel', 'DOM.focus', 'DOM.setFileInputFiles', 'DOM.scrollIntoViewIfNeeded', 'Input.insertText', 'Input.dispatchKeyEvent', 'Input.dispatchMouseEvent', 'Page.enable', 'Page.navigate', 'Page.getFrameTree', 'Network.enable', 'Accessibility.enable', 'Accessibility.getFullAXTree', 'Target.getTargets', 'Target.attachToTarget'];

const withFake = async (script, fn, opts = {}) => {
  const fake = await startFakeCdp(script);
  try {
    const conn = await connect({ port: fake.port, ...opts });
    try { await fn(fake, conn); } finally { await conn.close().catch(() => {}); }
  } finally { await fake.stop(); }
};

test('connect resolves and send returns the reply result', () => withFake(
  { 'DOM.getDocument': { root: { nodeId: 1 } } },
  async (fake, conn) => {
    assert.deepEqual(await conn.send('DOM.getDocument', { depth: 0 }), { root: { nodeId: 1 } });
    assert.deepEqual(fake.calls, [{ method: 'DOM.getDocument', params: { depth: 0 } }]);
  }));

test('a method off the allowlist throws before anything reaches the socket', () => withFake({}, async (fake, conn) => {
  for (const m of ['Runtime.evaluate', 'Runtime.callFunctionOn', 'Page.addScriptToEvaluateOnNewDocument', 'toString', '__proto__'])
    await assert.rejects(conn.send(m, { expression: '1' }), /method not on the allowlist/);
  assert.deepEqual(fake.calls, []);
}));

test('a reply carrying an error rejects with its message', () => withFake(
  { 'DOM.querySelector': { error: { code: -32000, message: 'Could not find node' } } },
  async (_f, conn) => { await assert.rejects(conn.send('DOM.querySelector', { nodeId: 1, selector: 'x' }), /Could not find node/); }));

test('events surface through on()', () => withFake({}, async (fake, conn) => {
  const got = new Promise(r => conn.on('Page.loadEventFired', r));
  await conn.send('Page.enable');
  fake.emit('Page.loadEventFired', { timestamp: 1 });
  assert.deepEqual(await got, { timestamp: 1 });
}));

test('close() ends the socket and later sends fail', async () => {
  const fake = await startFakeCdp();
  try {
    const conn = await connect({ port: fake.port });
    await conn.close();
    await assert.rejects(conn.send('Page.enable'));
  } finally { await fake.stop(); }
});

test('connect fails cleanly when nothing listens', async () => {
  const fake = await startFakeCdp(); const port = fake.port; await fake.stop();
  await assert.rejects(connect({ port }));
});

test('a request the browser never answers times out and frees its slot', () => withFake({ 'Page.enable': { hang: true } }, async (_f, conn) => {
  await assert.rejects(conn.send('Page.enable'), /in time/);
  assert.deepEqual(await conn.send('Page.getFrameTree'), {});
}, { requestTimeoutMs: 80 }));

test('a WebSocket address pointing off the endpoint is refused', async () => {
  const { createServer } = await import('node:http');
  const srv = createServer((q, r) => r.end(JSON.stringify({ webSocketDebuggerUrl: 'ws://203.0.113.9:1/devtools/browser/x' })));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  try { await assert.rejects(connect({ port: srv.address().port }), /somewhere else/); }
  finally { await new Promise(r => srv.close(r)); }
});

test('a throwing event handler does not break the connection', () => withFake({}, async (fake, conn) => {
  conn.on('Page.loadEventFired', () => { throw new Error('boom'); });
  const got = new Promise(r => conn.on('Page.loadEventFired', r));
  fake.emit('Page.loadEventFired', { n: 1 });
  assert.deepEqual(await got, { n: 1 });
}));

test('attach binds a session carried at the top level, and Target calls stay unbound', () => withFake(
  { 'Target.attachToTarget': { sessionId: 'S1' } },
  async (fake, conn) => {
    await conn.attach('T1');
    await conn.send('Page.enable');
    await conn.send('Target.getTargets');
    assert.deepEqual(fake.calls, [
      { method: 'Target.attachToTarget', params: { targetId: 'T1', flatten: true } },
      { method: 'Page.enable', params: {}, sessionId: 'S1' },
      { method: 'Target.getTargets', params: {} },
    ]);
  }));

test('type() inserts a multi-line answer intact and dispatches no key event', () => withFake({}, async (fake, conn) => {
  const text = 'First line.\nSecond line.';
  await conn.type(text);
  assert.deepEqual(fake.calls, [{ method: 'Input.insertText', params: { text } }]);
  assert.equal(fake.calls.filter(c => c.method === 'Input.dispatchKeyEvent').length, 0);
}));

test('Page.navigate takes only http and https', () => withFake({}, async (fake, conn) => {
  for (const url of ['javascript:alert(1)', 'JaVaScRiPt:1', ' javascript:1', 'data:text/html,x', 'file:///etc/passwd', '/relative', '', undefined])
    await assert.rejects(conn.send('Page.navigate', { url }), /allowlist/);
  assert.deepEqual(fake.calls, []);
  await conn.send('Page.navigate', { url: 'https://example.com/apply' });
  await conn.send('Page.navigate', { url: 'http://example.com/' });
  assert.equal(fake.calls.length, 2);
}));

test('click fails closed when the node has no backend id', () => withFake(
  { ...page({ attrs: ['type', 'button'], name: 'Add' }), 'DOM.describeNode': { node: { nodeName: 'BUTTON', attributes: ['type', 'button'] } },
    'Accessibility.getFullAXTree': { nodes: [{ name: { value: 'Submit' } }] } }, async (fake, conn) => {
    await assert.rejects(conn.click(7), /no-submit guard/);
    assert.equal(fake.calls.filter(c => c.method.startsWith('Input.')).length, 0);
  }));

test('the public send refuses the mouse method, so the guard cannot be skipped', () => withFake({}, async (fake, conn) => {
  await assert.rejects(conn.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 1, y: 1 }), /method not on the allowlist/);
  assert.deepEqual(fake.calls, []);
}));

test('Enter in any spelling is refused by send and key; other keys and text pass', () => withFake({}, async (fake, conn) => {
  const enters = [{ type: 'keyDown', key: 'Enter' }, { type: 'keyDown', code: 'NumpadEnter' }, { type: 'keyDown', key: 'Return' },
    { type: 'rawKeyDown', windowsVirtualKeyCode: 13 }, { type: 'char', text: '\r' }, { type: 'keyDown', key: 'enter' },
    { type: 'rawKeyDown', key: 'a', commands: ['insertNewline'] }, { type: 'keyDown', key: ' ' }, { type: 'keyDown', code: 'Space' },
    { type: 'keyDown', key: 'Spacebar' }, { type: 'char', text: ' ' }, { type: 'rawKeyDown', windowsVirtualKeyCode: 32 }];
  for (const e of enters) {
    await assert.rejects(conn.send('Input.dispatchKeyEvent', e), /allowlist/);
    await assert.rejects(conn.key(e), /allowlist/);
  }
  assert.deepEqual(fake.calls, [], 'nothing was dispatched');
  await conn.key({ type: 'keyDown', key: 'Tab' });
  await conn.type('hello');
  assert.deepEqual(fake.calls.map(c => c.method), ['Input.dispatchKeyEvent', 'Input.insertText']);
}));

// A fake page: node 7 is whatever `ctl` says. describeNode gives tag and attribute list; the AX tree gives the name.
const page = ({ tag = 'button', attrs = [], name = '' }) => ({
  'DOM.describeNode': { node: { nodeName: tag.toUpperCase(), backendNodeId: 70, attributes: attrs } },
  'Accessibility.getFullAXTree': { nodes: [{ backendDOMNodeId: 99, name: { value: 'Other' } }, { backendDOMNodeId: 70, name: { value: name } }] },
  ...BOX,
});
const BOX = { 'DOM.getBoxModel': { model: { content: [10, 20, 110, 20, 110, 60, 10, 60] } } };

test('click on an ordinary control reads it, scrolls, measures and dispatches press and release at its centre', () => withFake(
  page({ attrs: ['type', 'button'], name: 'Add another' }), async (fake, conn) => {
    await conn.click(7);
    assert.deepEqual(fake.calls.map(c => c.method), ['DOM.describeNode', 'Accessibility.enable', 'Accessibility.getFullAXTree', 'DOM.scrollIntoViewIfNeeded', 'DOM.getBoxModel', 'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent']);
    const mice = fake.calls.filter(c => c.method === 'Input.dispatchMouseEvent');
    assert.deepEqual(mice.map(m => m.params.type), ['mousePressed', 'mouseReleased']);
    assert.equal(mice[0].params.x, 60); assert.equal(mice[0].params.y, 40);
  }));

test('click throws on a submit control and dispatches nothing, whatever description the caller offers', async () => {
  const submits = [
    page({ attrs: ['type', 'button'], name: 'Submit application' }),
    page({ attrs: [], name: 'Go' }), // untyped <button>: its DOM type resolves to submit
    page({ attrs: ['type', 'bogus'], name: 'Go' }),
    page({ tag: 'input', attrs: ['type', 'submit', 'value', 'Go'], name: 'Go' }),
    page({ tag: 'input', attrs: ['type', 'image'], name: 'Go' }),
    page({ tag: 'input', attrs: ['type', 'button', 'value', 'Send'], name: '' }),
    page({ attrs: ['type', 'button', 'aria-label', 'Apply now'], name: 'Next' }),
    page({ attrs: ['type', 'button', 'data-automation-id', 'bottom-navigation-next-btn-submit'], name: 'Next' }),
  ];
  const benign = { tag: 'button', type: 'button', label: 'Add another', value: '', ariaLabel: '', automationId: '' };
  for (const script of submits) {
    await withFake(script, async (fake, conn) => {
      await assert.rejects(conn.click(7, benign), /no-submit guard/);
      assert.equal(fake.calls.filter(c => c.method.startsWith('Input.')).length, 0);
      assert.equal(fake.calls.filter(c => c.method === 'DOM.scrollIntoViewIfNeeded').length, 0);
    });
  }
});

test('click refuses a control it cannot read the name of', () => withFake(
  { ...page({ attrs: ['type', 'button'], name: 'Add' }), 'Accessibility.getFullAXTree': { nodes: [] } }, async (fake, conn) => {
    await assert.rejects(conn.click(7), /no-submit guard/);
    assert.equal(fake.calls.filter(c => c.method.startsWith('Input.')).length, 0);
  }));

test('there is no exported click(): conn.click is the whole surface', () => {
  assert.equal(cdp.click, undefined);
});

test('the allowlist is exactly the brief, frozen', () => {
  assert.deepEqual([...METHODS], EXPECTED);
  assert.equal(Object.isFrozen(METHODS), true);
  assert.throws(() => METHODS.push('Runtime.evaluate'));
});

test('static pin: nothing under src/helper/apply/ can run page script or reach scan/http', () => {
  const dir = new URL('../src/helper/apply/', import.meta.url);
  const files = readdirSync(dir, { recursive: true }).filter(f => /\.(mjs|js|cjs|json)$/.test(f));
  assert.ok(files.includes('cdp.mjs') && files.length > 0, 'the directory was actually read');
  for (const f of files) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    assert.ok(!src.includes('Runtime.evaluate'), `${f} names Runtime.evaluate`);
    assert.ok(!src.includes('Runtime.callFunctionOn'), `${f} names Runtime.callFunctionOn`);
    assert.ok(!/scan[\\/]+http(\.mjs)?\b/.test(src), `${f} reaches src/scan/http.mjs`);
  }
});
