import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { METHODS, connect, click } from '../src/helper/apply/cdp.mjs';
import { startFakeCdp } from './helpers/fake-cdp.mjs';

const EXPECTED = ['DOM.getDocument', 'DOM.querySelector', 'DOM.querySelectorAll', 'DOM.describeNode', 'DOM.getBoxModel', 'DOM.focus', 'DOM.setFileInputFiles', 'DOM.scrollIntoViewIfNeeded', 'Input.insertText', 'Input.dispatchKeyEvent', 'Input.dispatchMouseEvent', 'Page.enable', 'Page.navigate', 'Page.getFrameTree', 'Network.enable', 'Accessibility.enable', 'Accessibility.getFullAXTree', 'Target.getTargets', 'Target.attachToTarget'];

const withFake = async (script, fn) => {
  const fake = await startFakeCdp(script);
  const conn = await connect({ port: fake.port });
  try { await fn(fake, conn); } finally { await conn.close(); await fake.stop(); }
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
  const conn = await connect({ port: fake.port });
  await conn.close();
  await assert.rejects(conn.send('Page.enable'));
  await fake.stop();
});

test('connect fails cleanly when nothing listens', async () => {
  const fake = await startFakeCdp(); const port = fake.port; await fake.stop();
  await assert.rejects(connect({ port }));
});

const BOX = { 'DOM.getBoxModel': { model: { content: [10, 20, 110, 20, 110, 60, 10, 60] } } };

test('click on an ordinary control scrolls, measures and dispatches press and release at its centre', () => withFake(BOX, async (fake, conn) => {
  await click(conn, 7, { tag: 'button', type: 'button', label: 'Add another', value: '', ariaLabel: '', automationId: '' });
  const methods = fake.calls.map(c => c.method);
  assert.deepEqual(methods, ['DOM.scrollIntoViewIfNeeded', 'DOM.getBoxModel', 'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent']);
  assert.equal(fake.calls[2].params.type, 'mousePressed');
  assert.equal(fake.calls[3].params.type, 'mouseReleased');
  assert.equal(fake.calls[2].params.x, 60); assert.equal(fake.calls[2].params.y, 40);
}));

test('click on a submit control throws and dispatches nothing at all', () => withFake(BOX, async (fake, conn) => {
  const submits = [
    { tag: 'button', type: 'button', label: 'Submit application' },
    { tag: 'button', type: 'submit', label: 'Go' }, // resolved type alone is enough
    { tag: 'input', type: 'button', value: 'Send' },
    { tag: 'button', type: 'button', ariaLabel: 'Apply now' },
    { tag: 'button', type: 'button', automationId: 'bottom-navigation-next-btn-submit' },
  ];
  for (const el of submits) {
    await assert.rejects(click(conn, 7, el), /no-submit guard/);
    await assert.rejects(conn.click(7, el), /no-submit guard/);
  }
  assert.deepEqual(fake.calls, [], 'not even a scroll or a box query went out');
  assert.equal(fake.calls.filter(c => c.method.startsWith('Input.')).length, 0);
}));

test('click refuses a malformed element rather than clicking blind', () => withFake(BOX, async (fake, conn) => {
  await assert.rejects(click(conn, 7, undefined), /no-submit guard/);
  await assert.rejects(click(conn, 7, 'Next'), /no-submit guard/);
  assert.deepEqual(fake.calls, []);
}));

test('the allowlist is exactly the brief, frozen', () => {
  assert.deepEqual([...METHODS], EXPECTED);
  assert.equal(Object.isFrozen(METHODS), true);
  assert.throws(() => METHODS.push('Runtime.evaluate'));
});

test('static pin: nothing under src/helper/apply/ can run page script or reach scan/http', () => {
  const dir = new URL('../src/helper/apply/', import.meta.url);
  const files = readdirSync(dir, { recursive: true }).filter(f => /\.(mjs|js|cjs|json)$/.test(f));
  assert.ok(files.includes('cdp.mjs') && files.length >= 6, 'the directory was actually read');
  for (const f of files) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    assert.ok(!src.includes('Runtime.evaluate'), `${f} names Runtime.evaluate`);
    assert.ok(!src.includes('Runtime.callFunctionOn'), `${f} names Runtime.callFunctionOn`);
    assert.ok(!/scan[\\/]+http(\.mjs)?\b/.test(src), `${f} reaches src/scan/http.mjs`);
  }
});
