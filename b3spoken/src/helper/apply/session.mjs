// One application, driven from start to the person's own review. This is where the transport, the allowlist, the
// adapter, the answer store and the documents meet, and it is the only module here that holds state.
//
// It goes: attach -> make the documents if they are missing -> open the form -> read the page -> ask the adapter
// what to do -> do exactly that -> read the page again. It stops at `review` and hands the window back. There is
// NO submit path in this file and none may be added: nothing here presses a control, and the three methods that
// could activate one are not sent from here at all (typing goes through conn.type, which inserts text).
//
// Four rules this file exists to keep:
//
//  1. A SELECTOR IS RE-RESOLVED IMMEDIATELY BEFORE IT IS FILLED, AND THE VALUE IS READ BACK AFTER. The snapshot
//     and the fill are two moments; a React form can re-render between them, and a stale handle would put a
//     person's phone number in a stranger's field. The identity compared is the backendNodeId (a nodeId can be
//     re-issued for the same element by a later DOM.getDocument, a backendNodeId cannot) plus the element's own
//     shape. Any difference aborts the whole session - it does not skip the field and carry on.
//  2. THE RESOLVED ADDRESS OF EVERY NAVIGATION IS CHECKED, not just its name. A public name can resolve to
//     loopback (127.0.0.1.nip.io, localtest.me), which no string rule catches, and B3spoken's own page carries
//     the local API token in a meta tag. The main-frame document response carries the address Chrome really
//     reached; it is tested against the same blocked-address predicate allowed.mjs uses, and a private, reserved
//     or unconfirmable address ends the session before anything is typed.
//  3. A BOX THE SESSION DID NOT FILL IS LEFT ALONE. A pause can be resolved by the person typing into Chrome
//     themselves; on resume the page is read again and any box that already holds something is reported, never
//     overwritten - which is also why the read-back can only ever compare what this session typed.
//  4. NOTHING HERE LOGS. Not an answer, not a draft, not a question, not a typed value, not a `why`. Those
//     strings are written for the person reading the panel and they reach it through state(), which is the only
//     way out of this module. No logger is injected and none may be.
import { allowedNavigation, isBlockedIp, challengeFrame } from './allowed.mjs';
import { readAnswers, writeAnswer } from './answers.mjs';

// Everything on a page that can hold or hide an answer: the form controls, plus iframes, because a CAPTCHA and
// some whole forms live in one and the adapter needs to see them.
export const CONTROLS = 'input, textarea, select, iframe';
export const IDLE_MS = 20 * 60 * 1000;
const MAX_PASSES = 16;

const ENDED = new Set(['done', 'failed', 'cancelled']);          // nothing can move it from here
const SETTLED = new Set(['review', 'done', 'failed', 'cancelled']); // the run loop is over

// What the person is asked to do, by the adapter's block kind. Fixed text: a prompt never echoes the page.
const PROMPT = Object.freeze({
  captcha: 'This page has a CAPTCHA on it. Solve it in the Chrome window, then press Continue.',
  account: 'This application wants you to sign in or create an account. Do that in the Chrome window, then press Continue.',
  'verify-email': 'This application wants you to confirm your email address. Do that in the Chrome window, then press Continue.',
  empty: 'There is no form on this page yet. Look at the Chrome window, and press Continue once the form is there.',
  'unknown-answer': 'This one needs an answer only you can give. Fill it in the Chrome window, then press Continue.',
});
const prompt = kind => PROMPT[kind] ?? 'The session needs you to look at the Chrome window, then press Continue.';

// Why a box was left for the person, from the adapter's reason code. Written to be read, not parsed.
const WHY = Object.freeze({
  attestation: 'This one is yours to answer: work authorization, sponsorship, a criminal record and the EEO questions are never filled for you.',
  combobox: 'This is a search-and-pick list, so it needs a real choice from the list. Pick it in the Chrome window.',
  'no-answer': 'There is no saved answer for this one yet. Fill it in the Chrome window, or save the answer in Setup so the next form has it.',
  draftable: 'This is a free-text question, so it is yours to write.',
  parametrized: 'This asks for a figure or a rating about you, so it is yours to fill.',
  factual: 'This asks a fact about you that no saved answer answers, so it is yours to fill.',
  unmatched: 'The session could not work out what this box wants, so it left it alone.',
  'already-filled': 'This box already had something in it, so it was left exactly as it was.',
  'too-long': 'Your saved answer is longer than this box allows, so nothing was typed into it. Fill it in the Chrome window.',
  reformatted: 'The page changed how this was written as it went in (a phone or date mask, for example). Check it in the Chrome window.',
  select: 'This is a drop-down list. Pick the option in the Chrome window.',
  'no-handle': 'There is no reliable way to address this box, so the session left it alone.',
});
const why = code => WHY[code] ?? WHY.unmatched;

// A stop the person can read. Thrown inside the run and turned into state by drive(); it never escapes this
// module, because a message here can name a field read off the page.
const stop = message => Object.assign(new Error(message), { stopped: true });
// Chrome's own start-up failures are written for the person and carry nothing read off a page, so they pass
// through: a profile left open by the last application must say "close that window", not "something unexpected".
const CHROME_CODES = new Set(['chrome-not-installed', 'chrome-did-not-start', 'profile-in-use']);
const readable = e => {
  if (e?.stopped) return e.message;
  if (CHROME_CODES.has(e?.code) && typeof e.message === 'string') return e.message;
  const m = String(e?.message ?? '');
  if (/socket closed|could not write/i.test(m)) return 'The Chrome window closed, so the session stopped.';
  if (/did not answer .* in time|in time$/i.test(m)) return 'Chrome stopped answering, so the session stopped.';
  return 'The session stopped because something unexpected happened while it was working on the form.';
};

const text = (v, max = 120) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const alnum = v => String(v ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const same = (a, b) => String(a ?? '').replace(/\s+/g, ' ').trim() === String(b ?? '').replace(/\s+/g, ' ').trim();
const sleep = ms => new Promise(r => { const t = setTimeout(r, ms); t.unref?.(); });
const base = p => String(p).split(/[\\/]/).pop();
const COVER = /cover\s*letter|lettre/i;

// ---- reading the page ----

const attributesOf = node => {
  const out = {};
  const a = node?.attributes ?? [];
  for (let i = 0; i + 1 < a.length; i += 2) out[String(a[i]).toLowerCase()] = String(a[i + 1]);
  return out;
};
const axProp = (ax, name) => (ax?.properties ?? []).find(p => p?.name === name)?.value?.value;
// aria-haspopup="false" and aria-autocomplete="none" are the ABSENCE of one: they must come back falsy, or the
// adapter's combobox guard would read them as a popup.
const token = v => { const s = String(v ?? '').toLowerCase().trim(); return s && s !== 'false' && s !== 'none' ? s : ''; };

// A selector stable enough to find the same element again. An id first (what these boards give every field),
// then the automation id, the form name, the accessible label. null when the element cannot be addressed at all:
// such a box is reported to the person rather than guessed at by position.
const esc = v => String(v).replace(/["\\]/g, '\\$&');
function selectorFor(attrs) {
  const id = attrs.id ?? '';
  if (id) return /^[A-Za-z_-][\w-]*$/.test(id) ? `#${id}` : `[id="${esc(id)}"]`;
  for (const k of ['data-automation-id', 'data-testid', 'name', 'aria-label']) if (attrs[k]) return `[${k}="${esc(attrs[k])}"]`;
  return null;
}

const describe = async (conn, nodeId) => {
  try { return (await conn.send('DOM.describeNode', { nodeId })).node ?? null; } catch { return null; }
};
const boxOf = async (conn, nodeId) => {
  try { return (await conn.send('DOM.getBoxModel', { nodeId })).model ?? null; } catch { return null; }
};

/**
 * One snapshot of the page, in the shape the adapters read:
 *   {url, nodes: [{selector, tag, type, name, id, automationId, autocomplete, label, options, required,
 *                  maxlength, role, ariaHasPopup, ariaAutocomplete, visible, value, width, height, src,
 *                  nodeId, backendNodeId}]}
 * `role`, `ariaHasPopup` and `ariaAutocomplete` are what stops a combobox being typed into; `src`, `width` and
 * `height` are what makes a CAPTCHA frame visible to the adapter; `visible` is what keeps hidden inputs out.
 * Drop any of them and a guard fails open, so test/apply-session.test.mjs pins all of them.
 * No page script is used to read any of this: the DOM gives the attributes and the box, the accessibility tree
 * gives the name, the role and the LIVE value (an attribute would give the original one).
 */
export async function capture(conn) {
  const { root } = await conn.send('DOM.getDocument', { depth: 0 });
  const rootId = root?.nodeId;
  if (!rootId) throw stop('The page in the Chrome window could not be read, so the session stopped.');
  const { nodeIds = [] } = await conn.send('DOM.querySelectorAll', { nodeId: rootId, selector: CONTROLS });
  await conn.send('Accessibility.enable');
  const { nodes: axNodes = [] } = await conn.send('Accessibility.getFullAXTree');
  const byBackend = new Map(), byAxId = new Map();
  for (const n of axNodes) {
    if (n?.backendDOMNodeId !== undefined) byBackend.set(n.backendDOMNodeId, n);
    if (n?.nodeId !== undefined) byAxId.set(String(n.nodeId), n);
  }
  const options = ax => {
    const out = [], seen = new Set();
    const walk = n => {
      for (const id of n?.childIds ?? []) {
        if (seen.has(id)) continue;
        seen.add(id);
        const c = byAxId.get(String(id));
        if (!c) continue;
        if (/^(?:option|menuitem|menuitemradio|listboxoption)$/i.test(String(c.role?.value ?? ''))) out.push(text(c.name?.value, 80));
        walk(c);
      }
    };
    walk(ax);
    return out;
  };

  const nodes = [];
  for (const nodeId of nodeIds) {
    const node = await describe(conn, nodeId);
    if (!node) continue;
    const attrs = attributesOf(node);
    const tag = String(node.nodeName ?? '').toLowerCase();
    const type = tag === 'input' ? String(attrs.type ?? 'text').toLowerCase() : '';
    const ax = byBackend.get(node.backendNodeId);
    const box = await boxOf(conn, nodeId);
    const hiddenHere = Object.hasOwn(attrs, 'hidden') || /display\s*:\s*none|visibility\s*:\s*hidden/i.test(attrs.style ?? '');
    const hiddenThere = ax?.ignored === true || axProp(ax, 'hidden') === true || axProp(ax, 'hiddenRoot') === true;
    const width = box ? Number(box.width) : Number(attrs.width ?? NaN);
    const height = box ? Number(box.height) : Number(attrs.height ?? NaN);
    nodes.push({
      selector: selectorFor(attrs),
      tag,
      type,
      name: attrs.name ?? '',
      id: attrs.id ?? '',
      automationId: attrs['data-automation-id'] ?? attrs['data-testid'] ?? '',
      autocomplete: attrs.autocomplete ?? '',
      label: text(ax?.name?.value ?? attrs['aria-label'] ?? attrs.placeholder ?? '', 200),
      options: tag === 'select' ? options(ax) : [],
      required: Object.hasOwn(attrs, 'required') || axProp(ax, 'required') === true,
      maxlength: Number.isFinite(Number(attrs.maxlength)) && attrs.maxlength !== undefined ? Number(attrs.maxlength) : null,
      role: String(ax?.role?.value ?? '').toLowerCase(),
      ariaHasPopup: token(axProp(ax, 'hasPopup') ?? attrs['aria-haspopup']),
      ariaAutocomplete: token(axProp(ax, 'autocomplete') ?? attrs['aria-autocomplete']),
      visible: type !== 'hidden' && !hiddenHere && !hiddenThere && !!box && width > 0 && height > 0,
      value: String(ax?.value?.value ?? ''),
      src: attrs.src ?? '',
      width,
      height,
      nodeId: node.nodeId,
      backendNodeId: node.backendNodeId,
    });
  }
  return { url: String(root?.documentURL ?? ''), nodes };
}

/**
 * createSession({dir, job, cdp, adapter, documents, now}) -> {state(), start(), continue(), answer(), cancel()}
 *
 *  cdp()        -> {conn, kill}            the transport, already started (chrome.mjs's startChrome shape)
 *  adapter                                 the pure decision maker (adapters/index.mjs)
 *  documents    {paths(job), make(job)}     the tailored resume and cover letter; make() is the no-AI path. Either may
 *                                           carry `caution`: a sentence to show the person (the letter was held back)
 *  now()        -> ms                       injected clock, for the idle timeout
 *  answers()    -> {fields} (optional)       what to type from; the caller lays the profile's pay and start date
 *                                           under the stored answers. Defaults to the stored answers alone.
 *  draft(question, {maxlength}) (optional)  a free-text answer: {text, source} | {blank, why} (apply/draft.mjs,
 *                                           bound by the caller to the person's library and AI). Without it,
 *                                           every free-text box is left blank and flagged.
 *
 * state() is a copy, and the only way anything leaves this module:
 *   {jobId, state, step, blocked, transport, filled: [{question, key, text, source, maxlength}], flagged: [{label, why}], reason}
 */
export function createSession({
  dir, job, cdp, adapter, documents, now = Date.now, draft, answers,
  loadMs = 30000, settleMs = 1200, idleMs = IDLE_MS, maxPasses = MAX_PASSES,
} = {}) {
  if (typeof dir !== 'string' || !dir) throw new Error('session: dir is required');
  if (!job || typeof job.id !== 'string') throw new Error('session: a job with an id is required');
  if (typeof cdp !== 'function') throw new Error('session: cdp must be a function returning the transport');
  if (!adapter || typeof adapter.next !== 'function') throw new Error('session: an adapter is required');

  const posting = String(job.url ?? '');
  const adapterHosts = Array.isArray(adapter.hosts) ? adapter.hosts : [];
  const S = { state: 'idle', step: 'ready', transport: null, blocked: null, reason: '', filled: [], flagged: [] };

  let conn = null, killer = null, mainFrame = null, docs = null;
  let running = false, reachedFilling = false, detached = false, pendingRelease = null;
  let challengeSeen = false, challengeHandled = false, otherSiteFrame = false;
  let hops = 0, confirmedAddress = false, tripped = null, loadWaiter = null, blockedAt = 0, coverDone = false;
  const filledSelectors = new Set();
  const drafted = new Set();
  const draftWhy = new Map();

  // ---- state ----

  function tick() {
    if (S.state === 'blocked' && now() - blockedAt >= idleMs) {
      const mins = Math.max(1, Math.round(idleMs / 60000));
      end('failed', `Nothing happened for ${mins} minutes, so the session stopped. The Chrome window is still yours.`);
      void release({ kill: false });
    }
  }
  function state() {
    tick();
    return {
      jobId: job.id, state: S.state, step: S.step, reason: S.reason, transport: S.transport,
      blocked: S.blocked ? { ...S.blocked } : null,
      filled: S.filled.map(f => ({ ...f })),
      flagged: S.flagged.map(f => ({ label: f.label, why: f.why })),
    };
  }
  // Nothing may move a session the person ended, and no step may set a state on top of it. Every transition
  // below goes through stage(), and every point the run can be interrupted goes through checkStop(), so a
  // cancel that lands mid-await ends the run at its next step instead of being overwritten by it.
  const halted = () => ENDED.has(S.state);
  function stage(to, label) {
    if (halted()) throw stop(S.reason || 'The session was stopped.');
    S.state = to;
    S.step = label;
  }
  function end(to, reason = '') {
    S.state = to;
    S.blocked = null;
    if (reason) { S.reason = reason; S.step = reason; }
  }
  const flag = (label, code, extra = {}) => S.flagged.push({ label: text(label, 200), why: why(code), code, required: !!extra.required, selector: extra.selector ?? null });

  // Close the channel. At `review` this is the whole point: the window is the person's and they need it to
  // submit. The browser is killed in the one case the design allows - the session started it and never got as
  // far as filling anything, so there is nothing on screen worth keeping.
  // A release asked for before cdp() has handed anything over cannot close or kill a browser that does not
  // exist yet, so it is remembered and attach() honours it the moment one does - otherwise a cancel during
  // start-up would leave a browser running with no session left to close it.
  async function release({ kill }) {
    if (detached) return;
    if (!conn && typeof killer !== 'function') { pendingRelease = { kill: kill || !!pendingRelease?.kill }; return; }
    detached = true;
    pendingRelease = null;
    try {
      if (kill && typeof killer === 'function') killer();
      else await conn?.close();
    } catch { /* the window is the person's now either way */ }
  }
  async function fail(reason) {
    if (SETTLED.has(S.state)) return;
    end('failed', reason);
    await release({ kill: !reachedFilling });
  }

  // ---- the watchers on the browser's own events ----

  // A refusal found by a watcher cannot throw into the run loop, so it is recorded and the loop stops at its
  // next checkpoint. When no loop is running (the session is paused on the person) it ends the session here.
  function trip(reason) {
    if (tripped || SETTLED.has(S.state)) return;
    tripped = reason;
    loadWaiter?.();
    if (!running) void fail(reason);
  }
  const checkStop = () => {
    if (tripped) throw stop(tripped);
    if (halted()) throw stop(S.reason || 'The session was stopped.');
  };

  function watch() {
    // The address Chrome actually reached. A name rule cannot see this, which is the whole reason it is here.
    conn.on('Network.responseReceived', p => {
      if (p?.frameId !== mainFrame || String(p?.type) !== 'Document') return;
      // Chrome reports an IPv6 address in brackets ("[2606:4700::1111]"), and the blocked-address predicate
      // takes a bare address: an unstripped bracket is neither IPv4 nor IPv6 to it, so every IPv6 site - most
      // of them, on a dual-stack machine - would read as blocked and stop a healthy session.
      const raw = String(p?.response?.remoteIPAddress ?? '').trim();
      const ip = /^\[.*\]$/.test(raw) ? raw.slice(1, -1) : raw;
      if (!ip) return trip('The session could not confirm the address the application page came from, so it stopped before filling anything in.');
      if (isBlockedIp(ip)) return trip('The application page came from a private or local address, not the public site it names, so the session stopped before filling anything in.');
      confirmedAddress = true;
    });
    // Each server-side redirect of the main document is one hop, checked as it happens.
    conn.on('Network.requestWillBeSent', p => {
      if (p?.frameId !== mainFrame || String(p?.type) !== 'Document' || !p?.redirectResponse) return;
      hops += 1;
      const verdict = allowedNavigation(String(p?.request?.url ?? p?.documentURL ?? ''), { posting, adapterHosts, hops });
      if (verdict !== true) trip(verdict.why);
    });
    // Where a frame actually ended up, main document or subframe. A subframe gets no redirect hop.
    conn.on('Page.frameNavigated', p => {
      const frame = p?.frame ?? {};
      const url = String(frame.url ?? '');
      if (!url || url === 'about:blank') return;
      const sub = frame.parentId !== undefined && frame.parentId !== null && frame.id !== mainFrame;
      if (sub) {
        // A frame from another site (a CAPTCHA, a tag manager) is ordinary on a real application page, and it does
        // not end the session: the session reads only the main document, so nothing in a third-party frame can
        // put a value into a box it fills. It is noted instead - a challenge host is handed to the person to
        // solve, anything else is mentioned once in the list for review.
        if (allowedNavigation(url, { posting, adapterHosts, hops: 0, frame: true }) === true) return;
        const kind = challengeFrame(url);
        if (kind === 'challenge') challengeSeen = true;
        else if (!kind) otherSiteFrame = true;
        return;
      }
      const verdict = allowedNavigation(url, { posting, adapterHosts, hops, frame: false });
      if (verdict !== true) trip(verdict.why);
    });
  }

  function waitForLoad() {
    return new Promise(resolve => {
      let off = null, timer = null;
      const done = () => { loadWaiter = null; clearTimeout(timer); off?.(); resolve(); };
      off = conn.on('Page.loadEventFired', done);
      timer = setTimeout(done, loadMs);
      timer.unref?.();
      loadWaiter = done;
    });
  }

  // ---- the steps ----

  async function attach() {
    stage('attaching', 'opening Chrome');
    const started = await cdp({ dir, job });
    conn = started?.conn ?? null;
    killer = typeof started?.kill === 'function' ? started.kill : null;
    S.transport = started?.transport === 'pipe' || started?.transport === 'port' ? started.transport : null;
    // The person may have cancelled while Chrome was starting. Now that there is something to close, close it.
    if (pendingRelease || halted()) {
      await release(pendingRelease ?? { kill: !reachedFilling });
      throw stop(S.reason || 'The session was stopped before the form was opened.');
    }
    if (!conn) throw stop('Chrome did not give the session a way to drive it, so nothing was opened.');
    const { targetInfos = [] } = await conn.send('Target.getTargets');
    const page = targetInfos.find(t => t?.type === 'page');
    if (!page?.targetId) throw stop('Chrome opened without a page to drive, so the session stopped.');
    await conn.attach(page.targetId);
    await conn.send('Page.enable');
    await conn.send('Network.enable');
    await conn.send('Accessibility.enable');
    const { frameTree } = await conn.send('Page.getFrameTree');
    mainFrame = frameTree?.frame?.id ?? null;
    watch();
  }

  // The tailored documents, or the rules-only path to make them. Never the AI: a five-minute call before the
  // browser even opens would undo the point of the feature.
  async function makeDocuments() {
    docs = (typeof documents?.paths === 'function' ? documents.paths(job) : null) ?? null;
    if (!docs?.resume) {
      stage('documents', 'making your resume and cover letter for this job');
      docs = (typeof documents?.make === 'function' ? await documents.make(job) : null) ?? null;
    }
    if (docs?.resume && typeof docs.caution === 'string' && docs.caution) {
      S.flagged.push({ label: 'Cover letter', why: text(docs.caution, 400), code: 'document-check', required: false, selector: null });
    }
    if (!docs?.resume) throw stop('There is no tailored resume to attach to this application, so the session stopped before opening the form.');
  }

  async function navigate() {
    stage('navigating', 'opening the application form');
    const target = typeof adapter.startUrl === 'function' ? adapter.startUrl(job) : null;
    if (!target) throw stop('This posting does not give a form address the session can open, so nothing was opened. Use the posting link and apply in your own browser.');
    const verdict = allowedNavigation(target, { posting, adapterHosts, hops: 0 });
    if (verdict !== true) throw stop(verdict.why);   // before Page.navigate, so nothing is opened at all
    const loaded = waitForLoad();
    const r = await conn.send('Page.navigate', { url: target });
    if (r?.errorText) throw stop('Chrome could not open the application form, so the session stopped.');
    await loaded;
    checkStop();
    if (!confirmedAddress) throw stop('The session could not confirm the address the application page came from, so it stopped before filling anything in.');
  }

  // ---- filling ----

  const nodeFor = (snap, selector) => snap.nodes.find(n => n.selector === selector && n.visible !== false)
    ?? snap.nodes.find(n => n.selector === selector);

  // Find the element again, from its selector, right now - and prove it is the one that was read. The identity
  // is the backendNodeId (stable for the life of the element) plus the element's own shape.
  async function resolve(node) {
    const name = node.label || node.selector;
    const { root } = await conn.send('DOM.getDocument', { depth: 0 });
    const { nodeId } = await conn.send('DOM.querySelector', { nodeId: root?.nodeId, selector: node.selector });
    if (!nodeId) throw stop(`The box “${text(name, 60)}” was gone from the page when it was time to fill it, so nothing was typed into it.`);
    const live = await describe(conn, nodeId);
    if (!live) throw stop(`The box “${text(name, 60)}” could not be read again when it was time to fill it, so nothing was typed into it.`);
    const attrs = attributesOf(live);
    const tag = String(live.nodeName ?? '').toLowerCase();
    const matches = live.backendNodeId === node.backendNodeId
      && tag === node.tag
      && (attrs.id ?? '') === node.id
      && (attrs.name ?? '') === node.name
      && (tag === 'input' ? String(attrs.type ?? 'text').toLowerCase() : '') === node.type;
    if (!matches) throw stop(`The page changed while it was being filled: “${text(name, 60)}” was not the box that had been read, so nothing was typed into it and the session stopped.`);
    return { nodeId, backendNodeId: live.backendNodeId };
  }

  // The live value of one element, through the accessibility tree. There is no page script to read a property
  // with, and an attribute would give the value the HTML shipped with.
  async function liveValue(backendNodeId) {
    await conn.send('Accessibility.enable');
    const { nodes = [] } = await conn.send('Accessibility.getFullAXTree');
    return String(nodes.find(n => n?.backendDOMNodeId === backendNodeId)?.value?.value ?? '');
  }

  async function fillOne(node, value, { key, source }) {
    const name = node.label || node.selector;
    // Anything already in the box is the person's, or the board's own autofill. Report it; never append to it.
    if (node.value) { flag(name, 'already-filled', node); filledSelectors.add(node.selector); return; }
    // A box that cannot hold the answer is left for the person: a truncated address or a cut-off sentence is
    // worse than a blank, and typing past a limit is what a page's own mask reacts to.
    if (Number.isFinite(node.maxlength) && node.maxlength > 0 && value.length > node.maxlength) { flag(name, 'too-long', node); filledSelectors.add(node.selector); return; }
    const live = await resolve(node);
    await conn.send('DOM.scrollIntoViewIfNeeded', { nodeId: live.nodeId });
    await conn.send('DOM.focus', { nodeId: live.nodeId });
    // Text goes in through the real input pipeline, which is also what makes a React form register it. If the
    // focus did not land where it was asked to, the text went somewhere else and this box is still empty - the
    // read-back below is what notices, and the session stops rather than keep typing into the wrong place.
    await conn.type(value);
    const back = await liveValue(live.backendNodeId);
    // A phone or date mask rewrites what was typed (spaces, brackets, dashes) without changing it: the box holds
    // the same letters and digits, and that is the person's to glance at, not a reason to abandon the board.
    // Different text is the old failure (the typing went somewhere else) and still ends the session.
    const reformatted = !same(back, value) && !!alnum(back) && alnum(back).includes(alnum(value)) && !!alnum(value);
    if (!same(back, value) && !reformatted) {
      throw stop(`What ended up in the box “${text(name, 60)}” was not what was typed into it, so the session stopped rather than carry on.`);
    }
    if (reformatted) flag(name, 'reformatted', node);
    S.filled.push({ question: text(name, 200), key: key ?? null, text: value, source, maxlength: Number.isFinite(node.maxlength) && node.maxlength > 0 ? node.maxlength : null });
    filledSelectors.add(node.selector);
  }

  async function attachFile(node, path, key) {
    const name = node.label || node.selector;
    const live = await resolve(node);
    await conn.send('DOM.setFileInputFiles', { nodeId: live.nodeId, files: [path] });
    // A file box's accessible value is the chosen file name on some pages and empty on others, so this check
    // only runs one way: a name that is there and is the WRONG one aborts; a blank one proves nothing.
    const back = await liveValue(live.backendNodeId);
    if (back && !back.includes(base(path))) throw stop(`The file box “${text(name, 60)}” did not take the file, so the session stopped.`);
    S.filled.push({ question: text(name, 200), key, text: base(path), source: 'document' });
    filledSelectors.add(node.selector);
  }

  async function draftInto(entry, snap) {
    const node = nodeFor(snap, entry.selector);
    if (!node) return;
    drafted.add(entry.selector);
    let answer;
    try { answer = await draft(node.label, { maxlength: node.maxlength, required: !!entry.required }); }
    catch { answer = { blank: true, why: WHY.draftable }; }
    if (answer && typeof answer.text === 'string' && answer.text.trim()) {
      await fillOne(node, answer.text, { key: null, source: answer.source ?? 'drafted' });
    } else {
      draftWhy.set(entry.selector, text(answer?.why, 400) || WHY.draftable);
    }
  }

  function toReview(step) {
    if (halted()) return;
    S.state = 'review';
    S.step = step;
    S.blocked = null;
  }

  function finish(needsPerson, snap) {
    for (const p of needsPerson ?? []) {
      if (filledSelectors.has(p.selector)) continue;
      const own = draftWhy.get(p.selector);
      if (own) S.flagged.push({ label: text(p.label, 200), why: own, code: 'draftable', required: !!p.required, selector: p.selector });
      else flag(p.label, p.why, p);
    }
    // A document the form takes but the session could not put on: say so, rather than let it go quietly.
    if (snap.nodes.some(n => n.type === 'file')) {
      if (docs?.resume && !S.filled.some(f => f.key === 'resume')) {
        S.flagged.push({ label: 'Resume', why: 'Your tailored resume was not attached: there was no resume box on this form the session could use. Attach it yourself in the Chrome window.', code: 'no-upload', required: true, selector: null });
      }
      if (docs?.letter && !coverDone) {
        S.flagged.push({ label: 'Cover letter', why: 'This form has no cover-letter box, so the cover letter you prepared was not attached. Nothing to do unless they ask for one.', code: 'no-upload', required: false, selector: null });
      }
    }
    if (otherSiteFrame) {
      S.flagged.push({ label: 'Content from another site', why: 'Part of this page is loaded from another site (a tracker or a widget). The session reads only the form itself and took nothing from it.', code: 'other-site', required: false, selector: null });
    }
    // A box with no selector never reaches the adapter, so it would otherwise be silently missing from the list.
    for (const n of snap.nodes) {
      if (n.selector || n.visible === false) continue;
      if (!['input', 'textarea', 'select'].includes(n.tag) || n.type === 'hidden') continue;
      flag(n.label, 'no-handle', n);
    }
    toReview('Read the form in the Chrome window, then submit it yourself.');
  }

  function pause(kind) {
    if (halted()) return;
    S.state = 'blocked';
    S.step = 'waiting for you';
    S.blocked = { kind: String(kind ?? 'unknown-answer'), prompt: prompt(kind), field: null };
    if (kind === 'captcha') challengeHandled = true;
    blockedAt = now();
  }

  async function loop() {
    stage('filling', 'reading the form');
    reachedFilling = true;
    let passes = 0, emptyTries = 0;
    for (;;) {
      checkStop();
      if (SETTLED.has(S.state)) return;
      if (++passes > maxPasses) throw stop('The form kept changing as it was being filled, so the session stopped rather than keep going.');
      S.step = 'reading the form';
      const snap = await capture(conn);
      checkStop();
      if (typeof adapter.isReviewPage === 'function' && adapter.isReviewPage(snap)) {
        return toReview('This page has no form left on it. Read it in the Chrome window.');
      }
      const decision = adapter.next(snap, { answers: typeof answers === 'function' ? answers() : readAnswers(dir), filled: [...filledSelectors] });
      // The adapter asks for the resume and nothing else; the cover letter is the session's own job, taken up
      // once the resume is in so the two go on in the order the person would expect.
      if (docs.letter && !coverDone && decision?.action !== 'upload') {
        // Visibility is deliberately NOT required here: a file input is routinely hidden behind a styled
        // label, and DOM.setFileInputFiles sets one without a click. A box with no selector is skipped, and
        // finish() reports any document that never went on.
        const cover = snap.nodes.find(n => n.selector && n.type === 'file'
          && !filledSelectors.has(n.selector) && COVER.test([n.label, n.name, n.id].join(' ')));
        if (cover) {
          coverDone = true;
          S.step = 'attaching your cover letter';
          await attachFile(cover, docs.letter, 'coverLetter');
          continue;
        }
      }
      switch (decision?.action) {
        case 'upload': {
          const node = nodeFor(snap, decision.selector);
          if (!node) throw stop('The page changed while it was being read, so the session stopped.');
          S.step = 'attaching your resume';
          await attachFile(node, docs.resume, 'resume');
          break;
        }
        case 'fill': {
          const fields = Array.isArray(decision.fields) ? decision.fields : [];
          S.step = `filling ${fields.length} ${fields.length === 1 ? 'box' : 'boxes'}`;
          for (const f of fields) {
            checkStop();
            const node = nodeFor(snap, f.selector);
            if (!node) throw stop('The page changed while it was being read, so the session stopped.');
            await fillOne(node, f.value, { key: f.key, source: 'stored' });
          }
          break;
        }
        case 'blocked': {
          if (decision.kind === 'empty' && emptyTries < 3) { emptyTries += 1; await sleep(settleMs); break; }
          return pause(decision.kind);
        }
        case 'done': {
          const left = Array.isArray(decision.needsPerson) ? decision.needsPerson : [];
          const todo = typeof draft === 'function' ? left.filter(p => p.why === 'draftable' && p.selector && !drafted.has(p.selector)) : [];
          if (todo.length) {
            S.step = 'writing the free-text answers';
            for (const entry of todo) { checkStop(); await draftInto(entry, snap); }
            break;
          }
          // A challenge frame the adapter could not see on the page (hidden or zero-size) is still the person's to
          // solve before they submit: ask once, then carry on to review.
          if (challengeSeen && !challengeHandled) return pause('captcha');
          return finish(left, snap);
        }
        default: throw stop('The session did not understand what to do with this form, so it stopped.');
      }
    }
  }

  // ---- the handle ----

  // Every path through the run ends as state, never as a rejected promise: the caller is an HTTP route, and a
  // rejection carrying one of these messages could be logged by its catch-all.
  async function drive(step) {
    if (running) return state();   // two Continues in a row must not start two loops over one page
    running = true;
    try { await step(); if (S.state === 'review') await release({ kill: false }); }
    catch (e) { await fail(readable(e)); }
    finally { running = false; }
    return state();
  }

  return {
    state,
    // 202-style: the caller may await this in a test, or let it run and poll state().
    start() {
      if (S.state !== 'idle') return Promise.resolve(state());
      S.state = 'attaching';
      S.step = 'opening Chrome';
      return drive(async () => {
        await attach();
        await makeDocuments();
        await navigate();
        await loop();
      });
    },
    // The person has done their part. From a pause: read the page again and carry on, leaving every box they
    // touched exactly as it is. From review: they are finished with the window.
    continue() {
      tick();
      if (S.state === 'review') { end('done', ''); S.step = 'finished'; return Promise.resolve(state()); }
      if (S.state !== 'blocked' || running) return Promise.resolve(state());
      S.blocked = null;
      return drive(loop);
    },
    // A missing answer, supplied by the person. The store refuses a key it is not allowed to hold (work
    // authorization, EEO and the rest), so that refusal happens here too, by construction.
    answer(key, value) {
      tick();
      writeAnswer(dir, key, value);
      if (S.state === 'blocked' && !running && S.blocked?.kind === 'unknown-answer') { S.blocked = null; void drive(loop); }
      return state();
    },
    async cancel() {
      tick();
      if (ENDED.has(S.state)) return state();
      const everFilled = reachedFilling;
      end('cancelled', 'You stopped the session.');
      await release({ kill: !everFilled });
      return state();
    },
  };
}
