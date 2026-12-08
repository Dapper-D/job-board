// The session: attach, navigate, snapshot, decide, fill, pause for the person, hand back. Driven against the
// fake DevTools endpoint in test/helpers/fake-cdp.mjs and an injected clock, so nothing here needs a browser.
//
// The fake page below is a small DOM model: elements with a nodeId and a backendNodeId, an attribute list, an
// accessibility node (name, role, value, properties) and a box. A test bends it through `patch(script, page)`:
// `page.remap(sel)` re-creates an element (new node ids, as a re-render does), `page.write(sel, text)` types
// into it as a person would, and `page.deaf = true` makes Input.insertText not land.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSession, capture, CONTROLS } from '../src/helper/apply/session.mjs';
import { connect } from '../src/helper/apply/cdp.mjs';
import { startFakeCdp } from './helpers/fake-cdp.mjs';
import { fakePage } from './helpers/fake-page.mjs';
import { adapter } from '../src/helper/apply/adapters/onepage.mjs';
import { writeAnswer } from '../src/helper/apply/answers.mjs';

const POSTING = 'https://boards.greenhouse.io/acme/jobs/4242';
const PAGE_URL = 'https://boards.greenhouse.io/acme/jobs/4242#app';
const JOB = Object.freeze({ id: 'j1', url: POSTING, source: 'greenhouse', company: 'Acme', title: 'Software Engineer' });
const PUBLIC_IP = '93.184.216.34';

const ANSWERS = Object.freeze({
  firstName: 'Oladapo', lastName: 'Omoworare', email: 'me@example.com', phone: '604-555-0142',
  linkedin: 'https://www.linkedin.com/in/example', portfolio: 'https://example.dev', heardAbout: 'A friend',
});

// ---- the fake page ----
// ---- the greenhouse fixture, as a fake page ----

const FIXTURE = JSON.parse(readFileSync(new URL('./fixtures/apply/greenhouse-form.json', import.meta.url), 'utf8'));
const fixtureSpec = () => FIXTURE.map(n => ({
  tag: n.tag,
  type: n.tag === 'input' ? n.type : '',
  id: n.id ?? '', name: n.name ?? '', automationId: n.automationId ?? '', label: n.label ?? '',
  autocomplete: n.autocomplete ?? '', required: !!n.required, maxlength: n.maxlength ?? null,
}));

// ---- harness ----

const docsIn = dir => {
  const resume = join(dir, 'Resume.pdf'), letter = join(dir, 'Cover Letter.pdf');
  writeFileSync(resume, 'resume'); writeFileSync(letter, 'letter');
  return { resume, letter };
};

async function withSession(spec, opts, fn) {
  const { api, script } = fakePage(spec, opts.page);
  opts.patch?.(script, api);
  const fake = await startFakeCdp(script);
  api.fake = fake;
  const dir = mkdtempSync(join(tmpdir(), 'b3-session-'));
  for (const [k, v] of Object.entries(opts.answers ?? ANSWERS)) writeAnswer(dir, k, v);
  const made = docsIn(dir);
  const documents = opts.documents ?? { paths: () => made, make: async () => made };
  const clock = { t: 0 };
  let killed = 0, conn = null;
  const cdp = async () => {
    if (opts.hold) await opts.hold();
    conn = await connect({ port: fake.port });
    return { transport: opts.transport ?? 'test', conn, kill() { killed++; try { conn.close(); } catch { /* going */ } } };
  };
  const session = createSession({
    dir, job: opts.job ?? JOB, cdp, adapter: opts.adapter ?? adapter, documents,
    now: () => clock.t, settleMs: 0, loadMs: 300, ...opts.session,
  });
  try {
    await fn({ session, fake, page: api, clock, dir, docs: made, killed: () => killed });
  } finally {
    try { await conn?.close(); } catch { /* closed */ }
    await fake.stop();
  }
}

const methods = fake => fake.calls.map(c => c.method);

// ---- the happy run ----

test('a happy run fills every matched box, attaches both documents, flags the rest and reaches review', () => withSession(fixtureSpec(), {}, async ({ session, page, docs }) => {
  assert.equal(session.state().state, 'idle');
  const s = await session.start();
  assert.equal(s.state, 'review', s.reason || s.step);
  assert.equal(s.jobId, 'j1');
  assert.equal(s.blocked, null);

  const byKey = new Map(s.filled.map(f => [f.key, f]));
  assert.deepEqual([...byKey.keys()].sort(), ['coverLetter', 'email', 'firstName', 'heardAbout', 'lastName', 'linkedin', 'phone', 'portfolio', 'resume']);
  assert.equal(byKey.get('firstName').text, 'Oladapo');
  assert.equal(byKey.get('firstName').question, 'First Name');
  assert.equal(byKey.get('firstName').source, 'stored');
  assert.equal(byKey.get('phone').text, '604-555-0142');
  assert.equal(byKey.get('resume').source, 'document');

  // both documents went in through setFileInputFiles, at the right inputs
  assert.equal(page.files.length, 2);
  assert.deepEqual(page.files.map(f => f.files), [[docs.resume], [docs.letter]]);
  assert.equal(page.find('#resume').nodeId, page.files[0].nodeId);
  assert.equal(page.find('#cover_letter').nodeId, page.files[1].nodeId);

  // every box it could not answer is named for the person, and none of them was filled
  assert.deepEqual(s.flagged.map(f => f.label).sort(), [
    'Are you Hispanic/Latino?', 'Are you legally authorized to work in Canada?', 'Disability Status', 'Gender',
    'Preferred First Name', 'Race', 'Veteran Status',
    'Why do you want to work at this company?',
    'Will you now or in the future require visa sponsorship to work for this company?',
  ]);
  for (const f of s.flagged) {
    assert.ok(f.why.length > 10, `${f.label} has no sentence for the person`);
    assert.ok(!s.filled.some(x => x.question === f.label), `${f.label} was both filled and flagged`);
  }
  // the attestations and the five EEO boxes are never typed into, by any path
  assert.equal(page.find('#job_application_answers_attributes_4_boolean_value').value, '');
  assert.equal(page.find('#job_application_gender').value, '');
  assert.equal(page.typed.length, 7);
}));

test('the happy run types nothing into a hidden box and never dispatches a mouse event or a key', () => withSession(
  [
    { id: 'first_name', label: 'First Name', autocomplete: 'given-name' },
    { id: 'email', label: 'Email', autocomplete: 'email', visible: false },
    { id: 'resume', type: 'file', label: 'Resume/CV' },
  ], {}, async ({ session, fake, page }) => {
    const s = await session.start();
    assert.equal(s.state, 'review', s.reason);
    assert.deepEqual(s.filled.map(f => f.key).sort(), ['firstName', 'resume']);
    assert.equal(page.find('#email').value, '');
    assert.ok(!methods(fake).includes('Input.dispatchMouseEvent'));
    assert.ok(!methods(fake).includes('Input.dispatchKeyEvent'));
  }));

// ---- Review Focus 2: the form re-renders between snapshot and fill ----
// The snapshot reads the page with DOM.querySelectorAll; a fill re-resolves with DOM.querySelector. Bending
// querySelector is therefore exactly "the page changed between the snapshot and the fill".

const rerender = (script, page) => {
  const base = script['DOM.querySelector'];
  script['DOM.querySelector'] = p => { if (page.find(p.selector)) page.remap(p.selector); return base(p); };
};

test('a box that is not the one that was read is not written to: the session fails naming the field', () => withSession(
  [
    { id: 'first_name', label: 'First Name', autocomplete: 'given-name' },
    { id: 'email', label: 'Email', autocomplete: 'email' },
  ], { patch: rerender }, async ({ session, page, killed }) => {
    const s = await session.start();
    assert.equal(s.state, 'failed');
    assert.match(s.reason, /First Name/);
    assert.deepEqual(page.typed, [], 'nothing was typed');
    assert.deepEqual(s.filled, []);
    assert.equal(killed(), 0, 'a half-read form is left on screen');
  }));

test('a selector that resolves to a different kind of control aborts before typing', () => withSession(
  [{ id: 'first_name', label: 'First Name', autocomplete: 'given-name' }],
  {
    patch: (script, page) => {
      const base = script['DOM.querySelector'];
      script['DOM.querySelector'] = p => { page.patch(p.selector, { tag: 'textarea', type: '' }); return base(p); };
    },
  },
  async ({ session, page }) => {
    const s = await session.start();
    assert.equal(s.state, 'failed');
    assert.match(s.reason, /First Name/);
    assert.deepEqual(page.typed, []);
  }));

test('a box that has gone from the page by the time it is filled aborts, naming it', () => withSession(
  [{ id: 'first_name', label: 'First Name', autocomplete: 'given-name' }],
  { patch: script => { script['DOM.querySelector'] = () => ({ nodeId: 0 }); } },
  async ({ session, page }) => {
    const s = await session.start();
    assert.equal(s.state, 'failed');
    assert.match(s.reason, /First Name/);
    assert.deepEqual(page.typed, []);
  }));

// ---- the read-back ----

test('a value that does not land in the box aborts the session', () => withSession(
  [
    { id: 'first_name', label: 'First Name', autocomplete: 'given-name' },
    { id: 'email', label: 'Email', autocomplete: 'email' },
  ], { page: { deaf: true } }, async ({ session, fake, page }) => {
    const s = await session.start();
    assert.equal(s.state, 'failed');
    assert.match(s.reason, /First Name/);
    assert.deepEqual(page.typed, ['Oladapo'], 'it stopped after the first box');
    assert.ok(methods(fake).includes('Accessibility.getFullAXTree'), 'the value was read back through the AX tree');
  }));

const rewrites = to => ({
  patch: (script, page) => {
    const base = script['Input.insertText'];
    script['Input.insertText'] = p => { base(p); page.write('#phone', to); return {}; };
  },
});

test('a box the page rewrites to different text after the fill aborts the session', () => withSession(
  [{ id: 'phone', label: 'Phone', autocomplete: 'tel' }], rewrites('Not a number'),
  async ({ session }) => {
    const s = await session.start();
    assert.equal(s.state, 'failed');
    assert.match(s.reason, /Phone/);
  }));

test('a phone mask that only reformats what was typed is flagged for the person, and the session carries on', () => withSession(
  [{ id: 'phone', label: 'Phone', autocomplete: 'tel' }, { id: 'email', label: 'Email', autocomplete: 'email' }], rewrites('(604) 555-0142'),
  async ({ session, page }) => {
    const s = await session.start();
    assert.equal(s.state, 'review', s.reason);
    assert.ok(page.typed.includes('me@example.com'), 'the next box was still filled');
    const f = s.flagged.find(x => x.label === 'Phone');
    assert.ok(f && /reformat|changed how/i.test(f.why), `flagged: ${JSON.stringify(s.flagged)}`);
  }));

test('a stored answer longer than the box allows is flagged before anything is typed into it', () => withSession(
  [{ id: 'first_name', label: 'First Name', autocomplete: 'given-name', maxlength: 3 }, { id: 'email', label: 'Email', autocomplete: 'email' }], {},
  async ({ session, page }) => {
    const s = await session.start();
    assert.equal(s.state, 'review', s.reason);
    assert.ok(!page.typed.includes('Oladapo'), 'nothing was typed into the short box');
    assert.ok(page.typed.includes('me@example.com'));
    const f = s.flagged.find(x => x.label === 'First Name');
    assert.ok(f && /longer than|allows/i.test(f.why), JSON.stringify(s.flagged));
  }));

test('what the session typed is read back through the AX tree and kept', () => withSession(
  [{ id: 'first_name', label: 'First Name', autocomplete: 'given-name' }], {}, async ({ session, page }) => {
    const s = await session.start();
    assert.equal(s.state, 'review', s.reason);
    assert.equal(page.find('#first_name').value, 'Oladapo');
  }));

// ---- a pause, and a person who fills a box themselves ----

test('a CAPTCHA pauses the session, and continue() resumes from a fresh snapshot', () => withSession(
  [
    { id: 'first_name', label: 'First Name', autocomplete: 'given-name' },
    { id: 'email', label: 'Email', autocomplete: 'email' },
    { tag: 'iframe', id: 'cap', src: 'https://www.google.com/recaptcha/api2/anchor?k=1', w: 302, h: 76 },
  ], {}, async ({ session, page, killed }) => {
    const paused = await session.start();
    assert.equal(paused.state, 'blocked');
    assert.equal(paused.blocked.kind, 'captcha');
    assert.ok(paused.blocked.prompt.length > 20);
    assert.deepEqual(page.typed, [], 'nothing was filled behind a CAPTCHA');
    assert.equal(killed(), 0);

    // the person solves it and types their own email into the form before pressing Continue
    page.els.pop();
    page.write('#email', 'typed@myself.test');
    const s = await session.continue();
    assert.equal(s.state, 'review', s.reason);
    assert.equal(page.find('#email').value, 'typed@myself.test', 'their own value survived untouched');
    assert.deepEqual(page.typed, ['Oladapo'], 'only the empty box was filled');
    assert.deepEqual(s.filled.map(f => f.key), ['firstName']);
    const left = s.flagged.find(f => f.label === 'Email');
    assert.ok(left && /already/i.test(left.why), `the box they filled is reported, not refilled: ${left?.why}`);
  }));

test('a sign-in wall pauses as an account block', () => withSession(
  [
    { id: 'user', label: 'Email', autocomplete: 'email' },
    { id: 'pw', type: 'password', label: 'Password' },
  ], {}, async ({ session, page }) => {
    const s = await session.start();
    assert.equal(s.state, 'blocked');
    assert.equal(s.blocked.kind, 'account');
    assert.deepEqual(page.typed, []);
  }));

// ---- Review Focus 4: the window closes mid-run ----

test('the transport closing mid-run leaves the next state() failed with a readable reason', () => withSession(
  [{ id: 'first_name', label: 'First Name', autocomplete: 'given-name' }],
  { patch: (script, page) => { script['DOM.querySelectorAll'] = () => { setTimeout(() => page.fake.stop(), 0); return { hang: true }; }; } },
  async ({ session }) => {
    await session.start();
    const s = session.state();
    assert.equal(s.state, 'failed');
    assert.match(s.reason, /Chrome/);
    assert.ok(!/socket/i.test(s.reason), `"${s.reason}" is not written for a person`);
  }));

// ---- the idle timeout ----

test('twenty minutes idle in blocked ends the session on the next poll', () => withSession(
  [
    { id: 'first_name', label: 'First Name', autocomplete: 'given-name' },
    { tag: 'iframe', id: 'cap', src: 'https://challenges.cloudflare.com/turnstile/v0/x', w: 300, h: 65 },
  ], {}, async ({ session, clock, killed }) => {
    assert.equal((await session.start()).state, 'blocked');
    clock.t = 19 * 60 * 1000;
    assert.equal(session.state().state, 'blocked');
    clock.t = 20 * 60 * 1000 + 1;
    const s = session.state();
    assert.equal(s.state, 'failed');
    assert.match(s.reason, /20 minutes/);
    assert.equal(killed(), 0, 'the window with the solved CAPTCHA is left alone');
    assert.equal((await session.continue()).state, 'failed', 'continue cannot revive it');
  }));

// ---- review detaches, and never kills ----

test('reaching review closes the channel and never kills the browser', () => withSession(
  [{ id: 'first_name', label: 'First Name', autocomplete: 'given-name' }], {}, async ({ session, fake, killed }) => {
    assert.equal(fake.closes, 0);
    const s = await session.start();
    assert.equal(s.state, 'review');
    assert.equal(fake.closes, 1, 'the fake saw the socket close');
    assert.equal(killed(), 0, 'the person needs that window to submit');
    assert.match(s.step, /Chrome/);
  }));

test('a session that failed before filling anything kills the browser it started', () => withSession(
  [{ id: 'first_name', label: 'First Name', autocomplete: 'given-name' }],
  { documents: { paths: () => null, make: async () => ({}) } },
  async ({ session, killed }) => {
    const s = await session.start();
    assert.equal(s.state, 'failed');
    assert.equal(killed(), 1, 'nothing was on screen worth keeping');
  }));

test('cancel after review only detaches, and the window stays', () => withSession(
  [{ id: 'first_name', label: 'First Name', autocomplete: 'given-name' }], {}, async ({ session, killed }) => {
    assert.equal((await session.start()).state, 'review');
    const s = await session.cancel();
    assert.equal(s.state, 'cancelled');
    assert.equal(killed(), 0);
  }));

// ---- navigation ----

test('cancel while Chrome is still being opened kills that browser and the run does not revive the session', () => {
  let open;
  const gate = new Promise(r => { open = r; });
  return withSession([{ id: 'first_name', label: 'First Name', autocomplete: 'given-name' }],
    { hold: () => gate },
    async ({ session, page, killed }) => {
      const run = session.start();
      assert.equal(session.state().state, 'attaching');
      assert.equal((await session.cancel()).state, 'cancelled');
      assert.equal(killed(), 0, 'there was nothing to kill yet');
      open();
      const s = await run;
      assert.equal(s.state, 'cancelled', 'the run did not set a state on top of the cancel');
      assert.equal(killed(), 1, 'the browser was killed as soon as it existed');
      assert.equal(page.navigations, 0);
      assert.deepEqual(page.typed, []);
    });
});

test('cancel while the documents are being made leaves the session cancelled, not failed', () => {
  let open;
  const gate = new Promise(r => { open = r; });
  return withSession([{ id: 'first_name', label: 'First Name', autocomplete: 'given-name' }],
    { documents: { paths: () => null, make: async () => { await gate; return { resume: '/docs/R.pdf', letter: '/docs/C.pdf' }; } } },
    async ({ session, page, killed }) => {
      const run = session.start();
      await Promise.resolve();
      while (session.state().state === 'attaching') await new Promise(r => setTimeout(r, 1));
      assert.equal(session.state().state, 'documents');
      assert.equal((await session.cancel()).state, 'cancelled');
      assert.equal(killed(), 1, 'the browser it had started was killed');
      open();
      const s = await run;
      assert.equal(s.state, 'cancelled');
      assert.equal(page.navigations, 0, 'it never went on to open the form');
    });
});

test('a navigation the allowlist refuses ends the session with the why, and nothing is navigated', () => withSession(
  [{ id: 'first_name', label: 'First Name', autocomplete: 'given-name' }],
  { adapter: { ...adapter, startUrl: () => 'https://files.attacker.example/apply' } },
  async ({ session, fake, page }) => {
    const s = await session.start();
    assert.equal(s.state, 'failed');
    assert.equal(s.reason, 'outside the allowed sites');
    assert.equal(page.navigations, 0);
    assert.ok(!methods(fake).includes('Page.navigate'));
  }));

test('a posting with no derivable form address stops before opening anything', () => withSession(
  [], { adapter: { ...adapter, startUrl: () => null } }, async ({ session, fake }) => {
    const s = await session.start();
    assert.equal(s.state, 'failed');
    assert.match(s.reason, /address/);
    assert.ok(!methods(fake).includes('Page.navigate'));
  }));

test('one redirect off the posting is allowed; a second one out of the allowlist ends the session', () => withSession(
  [{ id: 'first_name', label: 'First Name', autocomplete: 'given-name' }], {}, async ({ session, page, fake }) => {
    const hop = url => fake.emit('Network.requestWillBeSent', {
      frameId: 'F1', type: 'Document', redirectResponse: { url: PAGE_URL }, documentURL: url, request: { url },
    });
    page.settle = () => setTimeout(() => {
      hop('https://login.example.com/sso');
      hop('https://files.attacker.example/x');
      fake.emit('Page.loadEventFired', { timestamp: 1 });
    }, 0);
    const s = await session.start();
    assert.equal(s.state, 'failed');
    assert.equal(s.reason, 'second redirect leads outside the allowed sites');
    assert.deepEqual(page.typed, []);
  }));

const settleWith = (page, fake, frames, mainUrl = PAGE_URL) => {
  page.settle = () => setTimeout(() => {
    fake.emit('Network.responseReceived', { frameId: 'F1', type: 'Document', response: { url: mainUrl, remoteIPAddress: PUBLIC_IP } });
    fake.emit('Page.frameNavigated', { frame: { id: 'F1', url: mainUrl } });
    for (const f of frames) fake.emit('Page.frameNavigated', { frame: f });
    fake.emit('Page.loadEventFired', { timestamp: 1 });
  }, 0);
};

test('a subframe from another site does not end the session; it is mentioned once and nothing is read from it', () => withSession(
  [{ id: 'first_name', label: 'First Name', autocomplete: 'given-name' }], {}, async ({ session, page, fake }) => {
    settleWith(page, fake, [
      { id: 'F2', parentId: 'F1', url: 'https://www.googletagmanager.com/ns.html?id=GTM-1' },
      { id: 'F3', parentId: 'F1', url: 'https://files.attacker.example/frame' },
    ]);
    const s = await session.start();
    assert.equal(s.state, 'review', s.reason);
    assert.deepEqual(page.typed, ['Oladapo'], 'the form was filled as normal');
    assert.equal(s.flagged.filter(f => /another site/i.test(f.label)).length, 1);
  }));

test('a main frame that ends up outside the allowlist still ends the session', () => withSession(
  [{ id: 'first_name', label: 'First Name', autocomplete: 'given-name' }], {}, async ({ session, page, fake }) => {
    settleWith(page, fake, [], 'https://files.attacker.example/app');
    const s = await session.start();
    assert.equal(s.state, 'failed');
    assert.match(s.reason, /outside the allowed sites/);
    assert.deepEqual(page.typed, []);
  }));

test('a challenge frame the adapter cannot see hands the person a CAPTCHA once, then the session carries on', () => withSession(
  [{ id: 'first_name', label: 'First Name', autocomplete: 'given-name' }], {}, async ({ session, page, fake }) => {
    settleWith(page, fake, [{ id: 'F2', parentId: 'F1', url: 'https://challenges.cloudflare.com/cdn-cgi/challenge-platform/turnstile/if/x' }]);
    const paused = await session.start();
    assert.equal(paused.state, 'blocked', paused.reason);
    assert.equal(paused.blocked.kind, 'captcha');
    const s = await session.continue();
    assert.equal(s.state, 'review', s.reason);
    assert.deepEqual(page.typed, ['Oladapo']);
  }));

test('an invisible reCAPTCHA badge frame is not a challenge: no pause, no flag', () => withSession(
  [{ id: 'first_name', label: 'First Name', autocomplete: 'given-name' }], {}, async ({ session, page, fake }) => {
    settleWith(page, fake, [{ id: 'F2', parentId: 'F1', url: 'https://www.google.com/recaptcha/enterprise/anchor?k=1&size=invisible' }]);
    const s = await session.start();
    assert.equal(s.state, 'review', s.reason);
    assert.ok(!s.flagged.some(f => /another site/i.test(f.label)));
  }));

test('the fake reports an embedded frame as a subframe, so a CAPTCHA in the page spec reaches the session as one', () => withSession(
  [{ id: 'first_name', label: 'First Name', autocomplete: 'given-name' },
   { tag: 'iframe', id: 'gtm', src: 'https://www.googletagmanager.com/ns.html?id=GTM-1', w: 0, h: 0 }], {}, async ({ session }) => {
    const s = await session.start();
    assert.equal(s.state, 'review', s.reason);
  }));

// ---- Chrome would not start: the three messages written for a person get through ----

for (const [code, re] of [['chrome-not-installed', /isn't installed/], ['chrome-did-not-start', /did not start/], ['profile-in-use', /already using B3spoken's Chrome profile/]]) {
  test(`a Chrome start failure (${code}) shows its own message, not the generic one`, async () => {
    const { startChrome } = await import('../src/helper/apply/chrome.mjs');
    const dir = mkdtempSync(join(tmpdir(), 'b3-session-'));
    const e = await startChrome(dir, { platform: 'linux', env: {}, fs: { exists: () => false, lexists: () => false, readFile: () => '', ensureDir: p => p, remove: () => {} } }).catch(x => x);
    const err = code === 'chrome-not-installed' ? e : Object.assign(new Error(code === 'profile-in-use'
      ? "Something is already using B3spoken's Chrome profile (probably a Chrome window B3spoken opened earlier). Close that window and try again."
      : 'Chrome is installed but did not start. Close any Chrome windows that are still opening and try again.'), { code });
    assert.equal(err.code, code);
    const session = createSession({ dir, job: JOB, adapter, documents: { paths: () => null, make: async () => null }, cdp: async () => { throw err; } });
    const s = await session.start();
    assert.equal(s.state, 'failed');
    assert.match(s.reason, re);
    assert.doesNotMatch(s.reason, /something unexpected/);
  });
}

test('the transport Chrome started on is carried in state(), and only pipe or port', async () => {
  for (const [given, want] of [['port', 'port'], ['pipe', 'pipe'], ['test', null]]) {
    await withSession([{ id: 'first_name', label: 'First Name', autocomplete: 'given-name' }], { transport: given }, async ({ session }) => {
      const s = await session.start();
      assert.equal(s.state, 'review', s.reason);
      assert.equal(s.transport, want);
    });
  }
});

// ---- the resolved address, which no string rule can catch ----

test('a public name that resolves to loopback ends the session before anything is filled', () => withSession(
  [{ id: 'first_name', label: 'First Name', autocomplete: 'given-name' }],
  { page: { remoteIP: '127.0.0.1' } },
  async ({ session, page }) => {
    const s = await session.start();
    assert.equal(s.state, 'failed');
    assert.match(s.reason, /private|loopback|local/i);
    assert.deepEqual(page.typed, [], "the board's own origin is never filled in");
    assert.equal(page.files.length, 0);
  }));

test('a document response with no resolved address at all ends the session', () => withSession(
  [{ id: 'first_name', label: 'First Name', autocomplete: 'given-name' }],
  { page: { remoteIP: '' } },
  async ({ session, page }) => {
    const s = await session.start();
    assert.equal(s.state, 'failed');
    assert.match(s.reason, /confirm/i);
    assert.deepEqual(page.typed, []);
  }));

for (const ip of ['10.1.2.3', '192.168.0.9', '169.254.1.1', '::1', 'fd00::1', '::ffff:127.0.0.1']) {
  test(`a document served from ${ip} ends the session`, () => withSession(
    [{ id: 'first_name', label: 'First Name', autocomplete: 'given-name' }],
    { page: { remoteIP: ip } },
    async ({ session, page }) => {
      const s = await session.start();
      assert.equal(s.state, 'failed');
      assert.deepEqual(page.typed, []);
    }));
}

for (const ip of ['[::1]', '[fd00::1]', '[::ffff:10.0.0.1]']) {
  test(`a document served from the bracketed address ${ip} ends the session`, () => withSession(
    [{ id: 'first_name', label: 'First Name', autocomplete: 'given-name' }],
    { page: { remoteIP: ip } },
    async ({ session, page }) => {
      const s = await session.start();
      assert.equal(s.state, 'failed');
      assert.match(s.reason, /private|loopback|local/i);
      assert.deepEqual(page.typed, []);
    }));
}

// Chrome brackets every IPv6 address it reports, so this is the ordinary case on a dual-stack machine.
for (const ip of ['[2606:4700:4700::1111]', '2606:4700:4700::1111']) {
  test(`a document served from the public IPv6 address ${ip} is filled as normal`, () => withSession(
    [{ id: 'first_name', label: 'First Name', autocomplete: 'given-name' }],
    { page: { remoteIP: ip } },
    async ({ session, page }) => {
      assert.equal((await session.start()).state, 'review');
      assert.deepEqual(page.typed, ['Oladapo']);
    }));
}

test('a document from a public address is filled as normal', () => withSession(
  [{ id: 'first_name', label: 'First Name', autocomplete: 'given-name' }],
  { page: { remoteIP: '151.101.1.69' } },
  async ({ session, page }) => {
    assert.equal((await session.start()).state, 'review');
    assert.deepEqual(page.typed, ['Oladapo']);
  }));

test('no main-frame response at all fails closed: the session cannot confirm where the page came from', () => withSession(
  [{ id: 'first_name', label: 'First Name', autocomplete: 'given-name' }],
  { page: { remoteIP: null } },
  async ({ session, page }) => {
    const s = await session.start();
    assert.equal(s.state, 'failed');
    assert.match(s.reason, /confirm/i);
    assert.deepEqual(page.typed, []);
  }));

// ---- the snapshot carries what the adapter needs ----

const withCapture = async (spec, fn) => {
  const { api, script } = fakePage(spec);
  const fake = await startFakeCdp(script);
  api.fake = fake;
  let conn = null;
  try {
    conn = await connect({ port: fake.port });
    await conn.attach('T1');
    await fn(await capture(conn), fake, api);
  } finally {
    try { await conn?.close(); } catch { /* closed */ }
    await fake.stop();
  }
};

test('the capture emits role, aria-haspopup, aria-autocomplete and visibility per node, and src and size for an iframe', () => withCapture([
  { id: 'combo', label: 'City', role: 'combobox', hasPopup: 'listbox', ariaAutocomplete: 'list' },
  { id: 'plain', label: 'First Name', autocomplete: 'given-name', required: true, maxlength: 60 },
  { id: 'gone', label: 'Hidden', visible: false },
  { tag: 'iframe', id: 'cap', src: 'https://www.google.com/recaptcha/api2/anchor?k=1', w: 302, h: 76 },
  { tag: 'iframe', id: 'badge', src: 'https://www.google.com/recaptcha/api2/anchor?size=invisible', w: 0, h: 0 },
], (snap, fake) => {
  assert.equal(snap.url, PAGE_URL);
  const by = new Map(snap.nodes.map(n => [n.selector, n]));
  for (const n of snap.nodes) {
    for (const k of ['selector', 'tag', 'type', 'name', 'id', 'automationId', 'autocomplete', 'label', 'options', 'required', 'maxlength', 'role', 'ariaHasPopup', 'ariaAutocomplete', 'visible', 'value'])
      assert.ok(Object.hasOwn(n, k), `${n.selector} has no ${k}`);
  }
  assert.equal(by.get('#combo').role, 'combobox');
  assert.equal(by.get('#combo').ariaHasPopup, 'listbox');
  assert.equal(by.get('#combo').ariaAutocomplete, 'list');
  assert.equal(by.get('#combo').label, 'City');
  assert.equal(by.get('#plain').role, 'textbox');
  assert.equal(by.get('#plain').ariaHasPopup, '');
  assert.equal(by.get('#plain').ariaAutocomplete, '');
  assert.equal(by.get('#plain').required, true);
  assert.equal(by.get('#plain').maxlength, 60);
  assert.equal(by.get('#plain').visible, true);
  assert.equal(by.get('#gone').visible, false);
  const cap = by.get('#cap');
  assert.equal(cap.tag, 'iframe');
  assert.match(cap.src, /recaptcha/);
  assert.equal(cap.width, 302);
  assert.equal(cap.height, 76);
  assert.equal(by.get('#badge').width, 0);
  assert.equal(fake.calls.filter(c => c.method === 'Accessibility.getFullAXTree').length, 1, 'one tree for the whole page');
}));

test("the adapter's two guards go blind without those fields, so the capture must carry them", () => withCapture([
  { id: 'combo', label: 'City', role: 'combobox', hasPopup: 'listbox', ariaAutocomplete: 'list' },
  { tag: 'iframe', id: 'cap', src: 'https://www.google.com/recaptcha/api2/anchor?k=1', w: 302, h: 76 },
], snap => {
  const answers = { fields: { city: { value: 'Burnaby' } } };
  assert.equal(adapter.isCaptcha(snap), true);
  const blindFrame = { ...snap, nodes: snap.nodes.map(n => ({ ...n, src: undefined, width: undefined, height: undefined })) };
  assert.equal(adapter.isCaptcha(blindFrame), false, 'without src and size a CAPTCHA is invisible to the adapter');

  const combo = snap.nodes.find(n => n.selector === '#combo');
  assert.equal(adapter.next({ url: snap.url, nodes: [combo] }, { answers, filled: [] }).action, 'done');
  const blindCombo = { ...combo, role: '', ariaHasPopup: '', ariaAutocomplete: '' };
  assert.equal(adapter.next({ url: snap.url, nodes: [blindCombo] }, { answers, filled: [] }).action, 'fill', 'without them it would be typed into');
}));

test('the capture asks for inputs, textareas, selects and iframes in one query', () => withCapture(
  [{ id: 'a', label: 'First Name' }], (snap, fake) => {
    const q = fake.calls.find(c => c.method === 'DOM.querySelectorAll');
    for (const tag of ['input', 'textarea', 'select', 'iframe']) assert.match(q.params.selector, new RegExp(`\\b${tag}\\b`));
    assert.equal(CONTROLS, q.params.selector);
    assert.equal(snap.nodes.length, 1);
  }));

// ---- documents ----

test('with no documents yet the session makes them without the AI, then carries on', () => {
  const asked = [];
  let made = null;
  return withSession([{ id: 'resume', type: 'file', label: 'Resume/CV' }], {
    documents: {
      paths: () => made,
      make: async job => { asked.push(job.id); made = { resume: '/docs/Resume.pdf', letter: '/docs/Cover.pdf' }; return made; },
    },
  }, async ({ session, page }) => {
    const s = await session.start();
    assert.equal(s.state, 'review', s.reason);
    assert.deepEqual(asked, ['j1'], 'made once, for this job');
    assert.deepEqual(page.files.map(f => f.files), [['/docs/Resume.pdf']]);
  });
});

test('a file box hidden behind a styled label still takes the document', () => withSession(
  [
    { id: 'resume', type: 'file', label: 'Resume/CV', visible: false },
    { id: 'cover_letter', type: 'file', label: 'Cover Letter', visible: false },
    { id: 'first_name', label: 'First Name', autocomplete: 'given-name' },
  ], {}, async ({ session, page, docs }) => {
    const s = await session.start();
    assert.equal(s.state, 'review', s.reason);
    // the adapter only asks for a resume box it can see; the cover letter is the session's own job either way
    assert.deepEqual(page.files.map(f => f.files), [[docs.letter]]);
    assert.ok(s.flagged.some(f => /resume was not attached/i.test(f.why)), 'a document that did not go on is reported');
    assert.ok(!s.flagged.some(f => /cover letter was not attached/i.test(f.why)));
  }));

test('a form that takes files but has no cover-letter box says the letter did not go on', () => withSession(
  [{ id: 'resume', type: 'file', label: 'Resume/CV' }], {}, async ({ session, docs, page }) => {
    const s = await session.start();
    assert.equal(s.state, 'review', s.reason);
    assert.deepEqual(page.files.map(f => f.files), [[docs.resume]]);
    assert.deepEqual(s.flagged.map(f => f.label), ['Cover letter']);
  }));

test('a form with no file box at all says nothing about the documents', () => withSession(
  [{ id: 'first_name', label: 'First Name', autocomplete: 'given-name' }], {}, async ({ session }) => {
    const s = await session.start();
    assert.equal(s.state, 'review');
    assert.deepEqual(s.flagged, []);
  }));

test('a session that cannot get documents stops and says so', () => withSession(
  [{ id: 'resume', type: 'file', label: 'Resume/CV' }],
  { documents: { paths: () => null, make: async () => ({}) } },
  async ({ session, page }) => {
    const s = await session.start();
    assert.equal(s.state, 'failed');
    assert.match(s.reason, /resume/i);
    assert.equal(page.files.length, 0);
  }));

// ---- free text, through the injected draft seam ----

test('a free-text box is filled from the injected draft, and a blank draft is flagged with its why', () => withSession(
  [
    { tag: 'textarea', id: 'why', label: 'Why do you want to work here?', maxlength: 400 },
    { tag: 'textarea', id: 'other', label: 'Anything else you would like us to know?' },
  ], {
    session: {
      draft: async (question, { maxlength }) => (/^Why/.test(question)
        ? { text: `I read about the work. (${maxlength})`, source: 'drafted' }
        : { blank: true, why: 'Your saved answer is longer than the box allows. Shorten it yourself.' }),
    },
  }, async ({ session, page }) => {
    const s = await session.start();
    assert.equal(s.state, 'review', s.reason);
    assert.deepEqual(s.filled.map(f => [f.question, f.source]), [['Why do you want to work here?', 'drafted']]);
    assert.equal(s.filled[0].text, 'I read about the work. (400)');
    assert.equal(page.find('#why').value, 'I read about the work. (400)');
    const left = s.flagged.find(f => f.label === 'Anything else you would like us to know?');
    assert.match(left.why, /Shorten it yourself/);
    assert.equal(page.find('#other').value, '');
  }));

test('without a draft seam a free-text box is left blank and flagged', () => withSession(
  [{ tag: 'textarea', id: 'why', label: 'Why do you want to work here?' }], {}, async ({ session, page }) => {
    const s = await session.start();
    assert.equal(s.state, 'review');
    assert.deepEqual(s.filled, []);
    assert.equal(s.flagged.length, 1);
    assert.equal(page.find('#why').value, '');
  }));

// ---- answers ----

test('answer() writes a key to the store and refuses one that is never stored', () => withSession(
  [{ id: 'city', label: 'City' }], { answers: {} }, async ({ session, dir }) => {
    session.answer('city', 'Burnaby');
    assert.equal(JSON.parse(readFileSync(join(dir, 'answers.json'), 'utf8')).fields.city.value, 'Burnaby');
    assert.throws(() => session.answer('workAuth', 'yes'), /never stored/);
    assert.throws(() => session.answer('nonsense', 'x'), /unknown key/);
    const s = await session.start();
    assert.equal(s.state, 'review', s.reason);
    assert.deepEqual(s.filled.map(f => f.key), ['city'], 'the answer it was given is used');
  }));

test('answer() past the idle deadline reports the ended session rather than reviving it', () => {
  let asks = 0;
  const waiting = { ...adapter, next: () => { asks += 1; return { action: 'blocked', kind: 'unknown-answer' }; } };
  return withSession([{ id: 'city', label: 'City' }], { adapter: waiting, answers: {} }, async ({ session, clock, page }) => {
    const paused = await session.start();
    assert.equal(paused.state, 'blocked');
    assert.equal(paused.blocked.kind, 'unknown-answer');
    assert.equal(asks, 1);
    clock.t = 20 * 60 * 1000 + 1;
    assert.equal(session.answer('city', 'Burnaby').state, 'failed');
    await new Promise(r => setTimeout(r, 20));
    assert.equal(asks, 1, 'the form was not read again for a session that had already ended');
    assert.equal(session.state().state, 'failed');
    assert.deepEqual(page.typed, []);
  });
});

test('answer() while the session is waiting for that answer picks the form up again', () => {
  let asks = 0;
  const waiting = {
    ...adapter,
    next: (snap, st) => { asks += 1; return asks === 1 ? { action: 'blocked', kind: 'unknown-answer' } : adapter.next(snap, st); },
  };
  return withSession([{ id: 'city', label: 'City' }], { adapter: waiting, answers: {} }, async ({ session, page }) => {
    assert.equal((await session.start()).state, 'blocked');
    session.answer('city', 'Burnaby');
    while (session.state().state === 'filling') await new Promise(r => setTimeout(r, 2));
    assert.equal(session.state().state, 'review');
    assert.deepEqual(page.typed, ['Burnaby']);
  });
});

// ---- the shape of the machine ----

test('start() is ignored once the session has begun, and state() is a copy', () => withSession(
  [{ id: 'first_name', label: 'First Name', autocomplete: 'given-name' }], {}, async ({ session, page }) => {
    const first = session.start();
    const again = await session.start();
    assert.ok(['attaching', 'documents', 'navigating', 'filling'].includes(again.state), again.state);
    await first;
    assert.equal(page.navigations, 1, 'it opened the form once');
    const s = session.state();
    s.filled.push({ question: 'x' });
    s.state = 'tampered';
    assert.equal(session.state().filled.length, 1);
    assert.equal(session.state().state, 'review');
  }));

test('continue() from review finishes the session, and nothing can restart it', () => withSession(
  [{ id: 'first_name', label: 'First Name', autocomplete: 'given-name' }], {}, async ({ session }) => {
    assert.equal((await session.start()).state, 'review');
    assert.equal((await session.continue()).state, 'done');
    assert.equal((await session.start()).state, 'done');
    assert.equal((await session.continue()).state, 'done');
  }));

test('state() gives the panel only the label and the why of a flagged box', () => withSession(
  [{ id: 'preferred_name', label: 'Preferred First Name' }], {}, async ({ session }) => {
    const s = await session.start();
    assert.equal(s.state, 'review');
    assert.equal(s.flagged.length, 1);
    assert.deepEqual(Object.keys(s.flagged[0]).sort(), ['label', 'why']);
  }));

// ---- what this module may not do ----

test('session.mjs cannot submit, cannot click and cannot log', () => {
  const src = readFileSync(new URL('../src/helper/apply/session.mjs', import.meta.url), 'utf8');
  for (const forbidden of ['console.', '.click(', 'dispatchMouseEvent', 'dispatchKeyEvent', 'isSubmit']) {
    assert.ok(!src.includes(forbidden), `session.mjs contains ${forbidden}`);
  }
  assert.ok(!/\blog\s*\(/.test(src), 'session.mjs logs');
});

test('a combined resume-or-cover-letter box gets the resume; the letter is said not to have gone on, plainly', () => withSession(
  [{ id: 'f1', type: 'file', label: 'Resume or cover letter' }], {}, async ({ session, docs, page }) => {
    const s = await session.start();
    assert.equal(s.state, 'review', s.reason);
    assert.deepEqual(page.files.map(f => f.files), [[docs.resume]]);
    const note = s.flagged.find(f => f.label === 'Cover letter');
    assert.ok(note && /no cover-letter box/i.test(note.why) && !/not attached\b.*\bmiss/i.test(note.why), JSON.stringify(note));
  }));

test('a factual box is filled from the answers the caller supplies, not only the stored ones', () => withSession(
  [{ id: 'sal', label: 'Desired salary', type: 'text' }, { id: 'notice', label: 'Notice period', type: 'text' }],
  { session: { answers: () => ({ fields: { payTarget: { value: '100000' }, noticePeriod: { value: '2 weeks' } } }) } },
  async ({ session, page }) => {
    const s = await session.start();
    assert.equal(s.state, 'review', s.reason);
    assert.deepEqual(page.typed.sort(), ['100000', '2 weeks']);
    assert.equal(s.flagged.length, 0, JSON.stringify(s.flagged));
  }));

test('a document the caller held back says why, in the list, and nothing is attached in its place', () => {
  const caution = 'Your cover letter says you alone built Under50, which you built with someone else, so it was not attached.';
  const tmpd = mkdtempSync(join(tmpdir(), 'b3-docs-'));
  const resume = join(tmpd, 'Resume.pdf');
  writeFileSync(resume, 'resume');
  return withSession(
    [{ id: 'resume', type: 'file', label: 'Resume/CV' }, { id: 'cover', type: 'file', label: 'Cover letter' }],
    { documents: { paths: () => ({ resume, letter: null, caution }) } },
    async ({ session, page }) => {
      const s = await session.start();
      assert.equal(s.state, 'review', s.reason);
      assert.deepEqual(page.files.map(f => f.files), [[resume]], 'only the resume went on');
      assert.ok(s.flagged.some(f => f.label === 'Cover letter' && /alone built Under50/.test(f.why)), JSON.stringify(s.flagged));
    });
});

test('each filled box carries the limit the field itself declares, for the panel\'s character count', () => withSession(
  [{ id: 'first_name', label: 'First Name', autocomplete: 'given-name', maxlength: 40 }, { id: 'email', label: 'Email', autocomplete: 'email' }], {},
  async ({ session }) => {
    const s = await session.start();
    assert.equal(s.state, 'review', s.reason);
    assert.equal(s.filled.find(f => f.key === 'firstName').maxlength, 40);
    assert.equal(s.filled.find(f => f.key === 'email').maxlength, null);
  }));
