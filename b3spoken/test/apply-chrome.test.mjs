import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { join } from 'node:path';
import { findChrome, chromeArgs, startChrome } from '../src/helper/apply/chrome.mjs';

const WIN = { ProgramFiles: 'C:\\PF', 'ProgramFiles(x86)': 'C:\\PF86', LOCALAPPDATA: 'C:\\Users\\x\\AppData\\Local' };

test('findChrome returns "" when nothing exists and the first hit otherwise', () => {
  assert.equal(findChrome(WIN, 'win32', () => false), '');
  const hits = [];
  findChrome(WIN, 'win32', p => { hits.push(p); return false; });
  assert.match(hits[0], /^C:\\PF\\Google/);
  const got = findChrome(WIN, 'win32', p => p.startsWith('C:\\PF86'));
  assert.match(got, /^C:\\PF86.*chrome\.exe$/i);
  assert.ok(hits.some(h => h.startsWith('C:\\Users\\x\\AppData\\Local\\Google\\Chrome\\Application')));
  assert.equal(findChrome({}, 'darwin', p => p === '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  assert.equal(findChrome({}, 'linux', p => p === '/usr/bin/google-chrome'), '/usr/bin/google-chrome');
  assert.equal(findChrome({}, 'linux', () => false), '');
});

test('chromeArgs: own profile, pipe or port, never headless or weakened security', () => {
  const pipe = chromeArgs('/p/chrome-profile', { pipe: true });
  assert.ok(pipe.includes('--user-data-dir=/p/chrome-profile'));
  assert.ok(pipe.includes('--remote-debugging-pipe'));
  assert.ok(!pipe.some(a => a.startsWith('--remote-debugging-port')));
  const port = chromeArgs('/p/chrome-profile', { pipe: false });
  assert.ok(port.includes('--remote-debugging-port=0'));
  assert.ok(!port.includes('--remote-debugging-pipe'));
  for (const a of [...pipe, ...port]) assert.ok(!/headless|disable-web-security/.test(a), a);
});

// A fake Chrome process. `script(child)` runs after spawn and decides how it behaves.
function fakeSpawner(script) {
  const calls = [];
  const spawn = (file, args, opts) => {
    const child = new EventEmitter();
    child.stdio = [null, null, null, new PassThrough(), new PassThrough()]; // 3: we write, 4: we read
    child.killed = false;
    child.kill = () => { child.killed = true; setImmediate(() => child.emit('exit', null, 'SIGTERM')); return true; };
    calls.push({ file, args, opts, child });
    script(child, calls.length, { file, args, opts });
    return child;
  };
  spawn.calls = calls;
  return spawn;
}
// Answers pipe messages like Chrome: NUL-terminated JSON in and out.
const answerOnPipe = child => child.stdio[3].on('data', d => {
  for (const m of String(d).split('\0').filter(Boolean)) {
    const { id, method } = JSON.parse(m);
    child.stdio[4].write(JSON.stringify({ id, result: method === 'Browser.getVersion' ? { product: 'Chrome/136' } : {} }) + '\0');
  }
});

const fsFake = (files = {}, dangling = {}) => ({
  exists: p => p in files, lexists: p => p in files || p in dangling, readFile: p => { if (!(p in files)) throw new Error('nope'); return files[p]; },
  ensureDir: d => d, remove: () => {},
});
const base = (o = {}) => ({ env: { B3SPOKEN_HOME: '/data' }, platform: 'linux', fs: fsFake({ '/usr/bin/google-chrome': '' }), handshakeMs: 80, portWaitMs: 150, ...o });
const PROFILE = join('/data', 'chrome-profile');

test('Review Focus 1: spawn throwing ENOENT rejects naming Chrome, no unhandled error', async () => {
  const spawn = () => { const e = new Error('spawn chrome ENOENT'); e.code = 'ENOENT'; throw e; };
  await assert.rejects(startChrome('/data', base({ spawn })), e => /Chrome/.test(e.message) && e.code === 'chrome-not-installed');
});

test('an async ENOENT error event also rejects, as not installed', async () => {
  const spawn = fakeSpawner(c => setImmediate(() => c.emit('error', Object.assign(new Error('x'), { code: 'ENOENT' }))));
  await assert.rejects(startChrome('/data', base({ spawn })), e => e.code === 'chrome-not-installed' && /Chrome/.test(e.message));
});

test('no Chrome found: not installed, and nothing is spawned', async () => {
  const spawn = fakeSpawner(() => {});
  await assert.rejects(startChrome('/data', base({ spawn, fs: fsFake() })), e => e.code === 'chrome-not-installed');
  assert.equal(spawn.calls.length, 0);
});

test('pipe first: answered handshake gives transport "pipe" on fds 3 and 4, own profile, a working connection', async () => {
  const spawn = fakeSpawner(answerOnPipe);
  const chrome = await startChrome('/data', base({ spawn }));
  try {
    assert.equal(chrome.transport, 'pipe');
    assert.equal(spawn.calls.length, 1);
    const { file, args, opts } = spawn.calls[0];
    assert.equal(file, '/usr/bin/google-chrome');
    assert.ok(args.includes(`--user-data-dir=${PROFILE}`));
    assert.ok(args.includes('--remote-debugging-pipe'));
    assert.deepEqual(opts.stdio, ['ignore', 'ignore', 'ignore', 'pipe', 'pipe']);
    assert.equal(opts.windowsHide, true);
    assert.deepEqual(await chrome.conn.send('Target.getTargets'), {});
    await assert.rejects(chrome.conn.send('Runtime.' + 'evaluate', {}), /allowlist/); // the guards apply over the pipe too
  } finally { chrome.kill(); }
  assert.ok(spawn.calls[0].child.killed);
});

test('silent pipe falls back to the port: normal path, transport "port", first process killed', async () => {
  const connected = [];
  const spawn = fakeSpawner(() => {});
  const files = { '/usr/bin/google-chrome': '', [join(PROFILE, 'DevToolsActivePort')]: '45123\n/devtools/browser/abc' };
  const fakeConn = { send() {}, close: async () => {} };
  const chrome = await startChrome('/data', base({ spawn, fs: fsFake(files), connect: async o => { connected.push(o); return fakeConn; } }));
  assert.equal(chrome.transport, 'port');
  assert.equal(chrome.conn, fakeConn);
  assert.equal(connected[0].port, 45123);
  assert.equal(spawn.calls.length, 2);
  assert.ok(spawn.calls[0].child.killed);
  assert.ok(spawn.calls[1].args.includes('--remote-debugging-port=0'));
  assert.ok(!spawn.calls[1].args.includes('--remote-debugging-pipe'));
  assert.ok(spawn.calls[1].args.includes(`--user-data-dir=${PROFILE}`));
  chrome.kill();
  assert.ok(spawn.calls[1].child.killed);
});

test('a spawn that rejects extra descriptors falls back to the port too', async () => {
  let n = 0;
  const inner = fakeSpawner(() => {});
  const spawn = (f, a, o) => { if (++n === 1) throw Object.assign(new Error('bad stdio'), { code: 'EINVAL' }); return inner(f, a, o); };
  const files = { '/usr/bin/google-chrome': '', [join(PROFILE, 'DevToolsActivePort')]: '9222\n/x' };
  const chrome = await startChrome('/data', base({ spawn, fs: fsFake(files), connect: async () => ({ close: async () => {} }) }));
  assert.equal(chrome.transport, 'port');
  chrome.kill();
});

test('installed but did not start: exits at once, no lock held by anyone', async () => {
  const spawn = fakeSpawner(c => setImmediate(() => c.emit('exit', 1, null)));
  await assert.rejects(startChrome('/data', base({ spawn })), e => e.code === 'chrome-did-not-start' && /Chrome/.test(e.message) && /installed|start/.test(e.message));
});

test('never answers on either transport: did not start', async () => {
  const spawn = fakeSpawner(() => {});
  await assert.rejects(startChrome('/data', base({ spawn })), e => e.code === 'chrome-did-not-start');
  assert.ok(spawn.calls.every(c => c.child.killed));
});

test('profile already in use: Chrome hands off and exits while the profile is locked', async () => {
  const spawn = fakeSpawner(c => setImmediate(() => c.emit('exit', 0, null)));
  // A dangling symlink: exists() (follows links) says no, lexists() (lstat) says yes.
  const dangling = { [join(PROFILE, 'SingletonLock')]: true };
  await assert.rejects(startChrome('/data', base({ spawn, fs: fsFake({ '/usr/bin/google-chrome': '' }, dangling) })), e => e.code === 'profile-in-use' && /already/.test(e.message));
  assert.equal(spawn.calls.length, 1, 'does not retry on the port when the profile is in use');
});

test('messages never carry the profile path or a person name', async () => {
  const spawn = fakeSpawner(c => setImmediate(() => c.emit('exit', 1, null)));
  await assert.rejects(startChrome('/data/Jane Doe', base({ spawn, env: { B3SPOKEN_HOME: '/data/Jane Doe' } })), e => !/Jane|chrome-profile|\/data/.test(e.message));
});

// A fake Chrome on the pipe that answers each method from a script, so the shared guards can be driven over it.
const scriptedPipe = (script, calls) => child => child.stdio[3].on('data', d => {
  for (const m of String(d).split('\0').filter(Boolean)) {
    const msg = JSON.parse(m); calls.push(msg.method);
    const r = msg.method === 'Browser.getVersion' ? {} : (typeof script[msg.method] === 'function' ? script[msg.method](msg.params) : script[msg.method] ?? {});
    child.stdio[4].write(JSON.stringify({ id: msg.id, result: r }) + '\0');
  }
});
const withPipe = async (script, fn) => {
  const calls = [];
  const chrome = await startChrome('/data', base({ spawn: fakeSpawner(scriptedPipe(script, calls)) }));
  try { assert.equal(chrome.transport, 'pipe'); await fn(chrome.conn, calls); } finally { chrome.kill(); }
};
const submitNode = {
  'DOM.describeNode': { node: { nodeName: 'BUTTON', backendNodeId: 5, attributes: ['type', 'submit'] } },
  'Accessibility.getFullAXTree': { nodes: [{ backendDOMNodeId: 5, name: { value: 'Submit application' } }] },
  'DOM.getBoxModel': { model: { content: [0, 0, 10, 0, 10, 10, 0, 10] } },
};

test('pipe: the guards hold on this transport too', async () => withPipe(submitNode, async (conn, calls) => {
  await assert.rejects(conn.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 1, y: 1 }), /allowlist/);
  await assert.rejects(conn.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter' }), /allowlist/);
  await assert.rejects(conn.key({ type: 'keyDown', key: ' ' }), /allowlist/);
  for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,x']) await assert.rejects(conn.send('Page.navigate', { url }), /allowlist/);
  await assert.rejects(conn.click(7), /no-submit guard/);
  assert.ok(!calls.includes('Input.dispatchMouseEvent'), 'nothing reached the browser');
  assert.ok(!calls.includes('Page.navigate'));
}));

test('pipe: a multibyte character split across two chunks arrives intact', async () => {
  const name = 'Envoyer la candidature \u00e9\u4e2d\ud83d\ude00';
  const script = { 'Accessibility.getFullAXTree': { nodes: [{ backendDOMNodeId: 1, name: { value: name } }] } };
  const spawn = fakeSpawner(child => child.stdio[3].on('data', d => {
    for (const m of String(d).split('\0').filter(Boolean)) {
      const { id, method } = JSON.parse(m);
      const out = Buffer.from(JSON.stringify({ id, result: script[method] ?? {} }) + '\0');
      if (method !== 'Accessibility.getFullAXTree') { child.stdio[4].write(out); continue; }
      const at = out.indexOf(Buffer.from('\u4e2d')) + 1; // inside the 3-byte character
      child.stdio[4].write(out.subarray(0, at));
      setImmediate(() => child.stdio[4].write(out.subarray(at)));
    }
  }));
  const chrome = await startChrome('/data', base({ spawn }));
  try { assert.deepEqual((await chrome.conn.send('Accessibility.getFullAXTree')).nodes[0].name.value, name); } finally { chrome.kill(); }
});
