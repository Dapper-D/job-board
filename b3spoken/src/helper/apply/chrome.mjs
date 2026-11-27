// Finds the person's Chrome and starts it with a profile of its own, then hands back a debugging connection.
//
// Why a dedicated profile: Chrome 136 and later refuse a debugging connection on the default profile, and a second
// chrome.exe started with the same profile just hands off to the running one and exits. The profile lives in
// B3spoken's own data folder; the cost is signing in to each employer once inside it.
//
// Two transports, one interface (cdp.mjs connectTransport): the debugging PIPE first (Chrome reads our requests on
// descriptor 3 and writes replies on 4, JSON messages ended by a NUL byte; no network port is opened), and the
// debugging PORT when the pipe gets no answer within handshakeMs. The port fallback is an ordinary path, not an
// error; the result says which one it got in `transport`.
//
// Three different failures are told apart, because they mean different things to the person reading them:
//  chrome-not-installed, chrome-did-not-start, profile-in-use (each is err.code). Messages never carry a path.
// Spawn, filesystem and platform are injectable; nothing here logs.
import { existsSync, lstatSync, readFileSync, rmSync } from 'node:fs';
import { StringDecoder } from 'node:string_decoder';
import { join, win32 } from 'node:path';
import { connect as connectPort, connectTransport } from './cdp.mjs';
import { dataDir, ensureDir } from '../paths.mjs';
import { spawn as nodeSpawn } from 'node:child_process';

const failure = (code, message) => Object.assign(new Error(message), { code });
const NOT_INSTALLED = () => failure('chrome-not-installed', "Chrome isn't installed on this computer (or B3spoken can't find it). Install Google Chrome and try again.");
const DID_NOT_START = () => failure('chrome-did-not-start', 'Chrome is installed but did not start. Close any Chrome windows that are still opening and try again.');
const IN_USE = () => failure('profile-in-use', "Something is already using B3spoken's Chrome profile (probably a Chrome window B3spoken opened earlier). Close that window and try again.");

export function findChrome(env = process.env, platform = process.platform, exists = existsSync) {
  let candidates;
  if (platform === 'win32') {
    const tail = ['Google', 'Chrome', 'Application', 'chrome.exe'];
    candidates = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA && win32.join(env.LOCALAPPDATA)]
      .filter(Boolean).map(base => win32.join(base, ...tail));
  } else if (platform === 'darwin') {
    candidates = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
  } else {
    candidates = ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/opt/google/chrome/chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  }
  for (const c of candidates) if (exists(c)) return c;
  return '';
}

export function chromeArgs(profileDir, { pipe = true } = {}) {
  return [
    `--user-data-dir=${profileDir}`,
    pipe ? '--remote-debugging-pipe' : '--remote-debugging-port=0',
    '--no-first-run', '--no-default-browser-check',
  ];
}

// Chrome's own markers that a running instance holds this profile (Windows: lockfile; Mac and Linux:
// SingletonLock). On Mac and Linux that is a symlink to "host-pid" that usually dangles, so it is probed with
// lexists (lstat), which does not follow it. This is a HEURISTIC: a stale lock left by a crash, followed by a
// quick exit, reads as "in use" rather than "did not start".
const lockHeld = (fs, profile, j) => fs.exists(j(profile, 'lockfile')) || fs.lexists(j(profile, 'SingletonLock'));

// One live Chrome process: resolves a settled outcome for "exited" or "could not be run", and remembers it.
function watch(child) {
  const state = { exited: false, code: undefined, enoent: false, listeners: new Set() };
  const note = () => { for (const f of [...state.listeners]) f(); };
  child.on('exit', code => { state.exited = true; state.code = code; note(); });
  child.on('error', err => { if (err?.code === 'ENOENT') state.enoent = true; state.exited = true; note(); });
  state.whenSettled = ms => new Promise(resolve => {
    if (state.exited) return resolve();
    const done = () => { clearTimeout(timer); state.listeners.delete(done); resolve(); };
    const timer = setTimeout(done, ms);
    state.listeners.add(done);
  });
  return state;
}

function pipeTransport(child) {
  const t = { onmessage: null, onclose: null };
  const [toChrome, fromChrome] = [child.stdio[3], child.stdio[4]];
  let buf = '';
  const decoder = new StringDecoder('utf8'); // a multibyte character can be split across chunks
  fromChrome.on('data', d => {
    buf += typeof d === 'string' ? d : decoder.write(d);
    let i;
    while ((i = buf.search(/[\0\n]/)) >= 0) { const m = buf.slice(0, i); buf = buf.slice(i + 1); if (m.trim()) t.onmessage?.(m); }
  });
  fromChrome.on('end', () => t.onclose?.());
  fromChrome.on('close', () => t.onclose?.());
  for (const s of [toChrome, fromChrome]) s.on('error', () => t.onclose?.());
  t.send = text => { toChrome.write(text + '\0'); };
  t.close = async () => { try { child.kill(); } catch { /* already gone */ } t.onclose?.(); };
  return t;
}

// Ask the browser something harmless and wait for the answer, or for the process to go away, or for the clock.
function handshake(t, st, ms) {
  return new Promise(resolve => {
    const timer = setTimeout(() => finish(false), ms);
    const finish = ok => { clearTimeout(timer); st.listeners.delete(onGone); resolve(ok); };
    const onGone = () => finish(false);
    st.listeners.add(onGone);
    t.onmessage = data => { try { if (JSON.parse(data).id === 0) finish(true); } catch { /* not ours */ } };
    try { t.send(JSON.stringify({ id: 0, method: 'Browser.getVersion' })); } catch { finish(false); }
  });
}

export async function startChrome(dir, {
  spawn = nodeSpawn, env = process.env, platform = process.platform, connect = connectPort,
  fs = { exists: existsSync, lexists: p => { try { lstatSync(p); return true; } catch { return false; } }, readFile: p => readFileSync(p, 'utf8'), ensureDir, remove: p => rmSync(p, { force: true }) },
  handshakeMs = 5000, portWaitMs = 15000,
} = {}) {
  const j = platform === 'win32' ? win32.join : join;
  const exe = findChrome(env, platform, fs.exists);
  if (!exe) throw NOT_INSTALLED();
  const profile = fs.ensureDir(j(dir || dataDir(env, platform), 'chrome-profile'));
  const started = [];
  const stopAll = () => { for (const c of started) { try { c.kill(); } catch { /* already gone */ } } };

  // Start one Chrome. Returns { child, st }, or throws not-installed when the OS says there is no such program.
  const launch = (pipe, stdio) => {
    let child;
    try { child = spawn(exe, chromeArgs(profile, { pipe }), { stdio, windowsHide: true }); }
    catch (err) { if (err?.code === 'ENOENT') throw NOT_INSTALLED(); return null; } // e.g. this platform refused the extra descriptors
    started.push(child);
    return { child, st: watch(child) };
  };
  const checkEarlyExit = st => {
    if (st.enoent) throw NOT_INSTALLED();
    if (st.exited && lockHeld(fs, profile, j)) throw IN_USE(); // handed off to the Chrome already holding the profile
  };

  try {
    // 1. The pipe.
    const p = launch(true, ['ignore', 'ignore', 'ignore', 'pipe', 'pipe']);
    if (p) {
      const t = pipeTransport(p.child);
      const ok = await handshake(t, p.st, handshakeMs);
      if (ok) {
        const conn = connectTransport(t);
        return { transport: 'pipe', conn, kill() { try { conn.close(); } catch { /* closing */ } try { p.child.kill(); } catch { /* gone */ } } };
      }
      await p.st.whenSettled(0);
      checkEarlyExit(p.st);
      try { p.child.kill(); } catch { /* gone */ }
      await p.st.whenSettled(2000);
    }

    // 2. The port: the normal fallback. Chrome writes the port it chose into DevToolsActivePort in the profile.
    const portFile = j(profile, 'DevToolsActivePort');
    fs.remove(portFile);
    const q = launch(false, ['ignore', 'ignore', 'ignore']);
    if (!q) throw DID_NOT_START();
    let port;
    const deadline = Date.now() + portWaitMs;
    while (Date.now() < deadline && !port) {
      checkEarlyExit(q.st);
      if (q.st.exited) break;
      try { const n = Number(String(fs.readFile(portFile)).split('\n')[0]); if (Number.isInteger(n) && n > 0) port = n; } catch { /* not written yet */ }
      if (!port) await q.st.whenSettled(50);
    }
    checkEarlyExit(q.st);
    if (!port) throw DID_NOT_START();
    let conn;
    try { conn = await connect({ port }); } catch { throw DID_NOT_START(); }
    return { transport: 'port', conn, kill() { try { conn.close(); } catch { /* closing */ } try { q.child.kill(); } catch { /* gone */ } } };
  } catch (err) { stopAll(); throw err; }
}
