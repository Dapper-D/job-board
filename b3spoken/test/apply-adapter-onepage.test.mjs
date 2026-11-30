import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { adapterFor } from '../src/helper/apply/adapters/index.mjs';
import { matchField, FLOOR } from '../src/helper/apply/fields.mjs';
import { valueFor } from '../src/helper/apply/answers.mjs';

const load = n => JSON.parse(readFileSync(new URL(`./fixtures/apply/${n}-form.json`, import.meta.url), 'utf8'));
const answers = { fields: Object.fromEntries(Object.entries({
  firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com', phone: '555-0100', linkedin: 'https://linkedin.com/in/ada',
  github: 'https://github.com/ada', portfolio: 'https://ada.example', heardAbout: 'Job board',
}).map(([k, value]) => [k, { value }])) };
const A = adapterFor({ source: 'greenhouse' });
const snap = (nodes, url = 'https://boards.greenhouse.io/acme/jobs/1') => ({ url, nodes });
const node = o => ({ tag: 'input', type: 'text', name: '', id: '', automationId: '', autocomplete: '', label: '', options: [], required: false, maxlength: null, ...o });

test('adapterFor: source, then host; unsupported or unknown is null', () => {
  for (const s of ['greenhouse', 'ashby', 'lever', 'smartrecruiters', 'workable']) assert.equal(adapterFor({ source: s }), A);
  assert.equal(adapterFor({ source: 'Greenhouse' }), A);
  assert.equal(adapterFor({ source: 'workday' }), null);
  assert.equal(adapterFor({ source: 'workday', url: 'https://acme.wd1.myworkdayjobs.com/en/x' }), null);
  assert.equal(adapterFor({ source: 'linkedin', url: 'https://jobs.lever.co/acme/123' }), A);
  assert.equal(adapterFor({ url: 'https://apply.workable.com/acme/j/ABC/' }), A);
  assert.equal(adapterFor({ url: 'https://evilgreenhouse.io/x' }), null);
  assert.equal(adapterFor({ url: 'https://greenhouse.io.evil.com/x' }), null);
  assert.equal(adapterFor({ url: 'http://boards.greenhouse.io/x' }), null);
  assert.equal(adapterFor({}), null);
  assert.equal(adapterFor(null), null);
});

test('adapter shape and hosts', () => {
  assert.deepEqual([...A.hosts].sort(), ['ashbyhq.com', 'greenhouse.io', 'lever.co', 'smartrecruiters.com', 'workable.com']);
  for (const f of ['startUrl', 'isAccountWall', 'isCaptcha', 'isReviewPage', 'next']) assert.equal(typeof A[f], 'function');
  assert.equal(typeof A.map, 'object');
});

for (const board of ['greenhouse', 'ashby', 'lever']) {
  test(`${board}: upload, then fill every matched field, then done`, () => {
    const nodes = load(board);
    const s = snap(nodes);
    const resume = nodes.find(n => n.type === 'file' && /resume/i.test(n.label));
    const first = A.next(s, { answers, filled: [] });
    assert.deepEqual(first, { action: 'upload', selector: resume.selector });
    const second = A.next(s, { answers, filled: [resume.selector] });
    assert.equal(second.action, 'fill');
    const want = nodes.filter(n => n.expectKey).map(n => n.selector).sort();
    assert.deepEqual(second.fields.map(f => f.selector).sort(), want);
    for (const f of second.fields) {
      const n = nodes.find(x => x.selector === f.selector);
      assert.equal(f.key, n.expectKey);
      assert.equal(f.value, valueFor(answers.fields, n.expectKey));
    }
    const done = A.next(s, { answers, filled: [resume.selector, ...want] });
    assert.equal(done.action, 'done');
  });
  test(`${board}: nothing in an attestation or EEO question is ever filled`, () => {
    const nodes = load(board);
    const filled = nodes.filter(n => n.type === 'file' || n.expectKey).map(n => n.selector);
    const done = A.next(snap(nodes), { answers, filled });
    assert.equal(done.action, 'done');
    for (const n of nodes.filter(n => /sponsor|authori|gender|race|veteran|disab|hispanic/i.test(n.label))) {
      const e = done.needsPerson.find(x => x.selector === n.selector);
      assert.ok(e, n.label);
      assert.equal(e.why, 'attestation', n.label);
    }
  });
}

test('next() never returns a fill for an attestation, even when a map entry or autocomplete points at one', () => {
  const trap = node({ selector: '#a', id: 'email', label: 'Are you legally authorized to work in Canada?', autocomplete: 'email' });
  const r = A.next(snap([trap]), { answers, filled: [] });
  assert.equal(r.action, 'done');
  assert.equal(r.needsPerson[0].why, 'attestation');
});

test('a fillable field with no stored answer is reported, not guessed', () => {
  const r = A.next(snap([node({ selector: '#e', id: 'email', label: 'Email' })]), { answers: { fields: {} }, filled: [] });
  assert.deepEqual(r, { action: 'done', needsPerson: [{ selector: '#e', label: 'Email', why: 'no-answer', required: false }] });
});

test('free text is classified for the person, never filled; combobox is not typed into', () => {
  const r = A.next(snap([
    node({ selector: '#t', tag: 'textarea', type: 'textarea', label: 'Why do you want to work here?' }),
    node({ selector: '#f', tag: 'textarea', type: 'textarea', label: 'What is your expected salary?' }),
    node({ selector: '#c', id: 'question_1', role: 'combobox', label: 'Country' }),
  ]), { answers, filled: [] });
  assert.equal(r.action, 'done');
  assert.deepEqual(r.needsPerson.map(e => e.why), ['draftable', 'factual', 'combobox']);
});

test('hidden nodes are ignored; a cover-letter file is not the resume', () => {
  const r = A.next(snap([
    node({ selector: '#cl', type: 'file', label: 'Cover Letter' }),
    node({ selector: '#h', id: 'email', label: 'Email', visible: false }),
  ]), { answers, filled: [] });
  assert.deepEqual(r, { action: 'done', needsPerson: [] });
});

test('captcha: visible challenge blocks, invisible badge does not', () => {
  const f = src => node({ selector: 'iframe', tag: 'iframe', type: '', src });
  const form = [node({ selector: '#e', id: 'email', label: 'Email' })];
  assert.deepEqual(A.next(snap([...form, f('https://www.google.com/recaptcha/api2/bframe?k=1')]), { answers, filled: [] }), { action: 'blocked', kind: 'captcha' });
  assert.deepEqual(A.next(snap([...form, f('https://newassets.hcaptcha.com/captcha/v1/x/static/hcaptcha.html')]), {}), { action: 'blocked', kind: 'captcha' });
  assert.equal(A.isCaptcha(snap([...form, f('https://www.google.com/recaptcha/api2/anchor?size=invisible')])), false);
  assert.equal(A.isCaptcha(snap([...form, { ...f('https://www.google.com/recaptcha/api2/bframe'), visible: false }])), false);
  assert.equal(A.isCaptcha(snap(form)), false);
});

test('account wall: password box or sign-in url without a resume input', () => {
  const pw = [node({ selector: '#u', type: 'email', label: 'Email' }), node({ selector: '#p', type: 'password', label: 'Password' })];
  assert.deepEqual(A.next(snap(pw), { answers, filled: [] }), { action: 'blocked', kind: 'account' });
  assert.equal(A.isAccountWall(snap([], 'https://jobs.smartrecruiters.com/sign-in')), true);
  assert.equal(A.isAccountWall(snap(load('lever'), 'https://jobs.lever.co/acme/1/apply')), false);
  assert.equal(A.isAccountWall(snap(load('greenhouse'))), false);
});

test('isReviewPage: only the confirmation page with no form left', () => {
  assert.equal(A.isReviewPage(snap([], 'https://jobs.lever.co/acme/1/thanks')), true);
  assert.equal(A.isReviewPage(snap(load('lever'), 'https://jobs.lever.co/acme/1/apply')), false);
});

test('startUrl reaches the form by URL, never by a click', () => {
  const u = url => A.startUrl({ url });
  assert.equal(u('https://jobs.lever.co/acme/123'), 'https://jobs.lever.co/acme/123/apply');
  assert.equal(u('https://jobs.lever.co/acme/123/apply'), 'https://jobs.lever.co/acme/123/apply');
  assert.equal(u('https://jobs.ashbyhq.com/acme/abc'), 'https://jobs.ashbyhq.com/acme/abc/application');
  assert.equal(u('https://jobs.ashbyhq.com/acme/abc/application'), 'https://jobs.ashbyhq.com/acme/abc/application');
  assert.equal(u('https://apply.workable.com/acme/j/ABC/'), 'https://apply.workable.com/acme/j/ABC/apply');
  assert.equal(u('https://boards.greenhouse.io/acme/jobs/1'), 'https://boards.greenhouse.io/acme/jobs/1#app');
  assert.equal(u('https://job-boards.greenhouse.io/acme/jobs/1#x'), 'https://job-boards.greenhouse.io/acme/jobs/1#app');
  assert.equal(u('https://jobs.smartrecruiters.com/Acme/123-dev'), 'https://jobs.smartrecruiters.com/Acme/123-dev');
  assert.equal(u('https://acme.com/careers?gh_jid=1'), null);
  assert.equal(u('http://jobs.lever.co/acme/1'), null);
  assert.equal(A.startUrl({}), null);
});

test('factual: fills only from the key that answers it', () => {
  const ans = { fields: { ...answers.fields, payTarget: { value: '100000' }, noticePeriod: { value: '2 weeks' }, willRelocate: { value: 'No' } } };
  const r = A.next(snap([
    node({ selector: '#a', label: 'Expected salary' }),
    node({ selector: '#b', label: 'Notice period' }),
    node({ selector: '#c', label: 'Are you willing to relocate?' }),
  ]), { answers: ans, filled: [] });
  assert.equal(r.action, 'fill');
  assert.deepEqual(r.fields.map(f => [f.selector, f.key]), [['#a', 'payTarget'], ['#b', 'noticePeriod'], ['#c', 'willRelocate']]);
});

test('factual question matched to an unrelated key by id, autocomplete or map is left for the person', () => {
  for (const o of [{ id: 'email' }, { autocomplete: 'email' }, { automationId: 'phone' }, { id: 'first_name' }]) {
    const r = A.next(snap([node({ selector: '#x', label: 'Do you know anyone who works here?', ...o })]), { answers, filled: [] });
    assert.equal(r.action, 'done', JSON.stringify(o));
    assert.deepEqual(r.needsPerson.map(e => e.why), ['factual'], JSON.stringify(o));
  }
});

test('attestation is needsPerson on every path (map id, autocomplete, label)', () => {
  for (const o of [{ id: 'email' }, { autocomplete: 'tel' }, {}]) {
    const r = A.next(snap([node({ selector: '#x', label: 'Will you require visa sponsorship?', ...o })]), { answers, filled: [] });
    assert.deepEqual(r.needsPerson.map(e => e.why), ['attestation']);
  }
});

test('draftable and parametrized labels keep matching by id as before', () => {
  const r = A.next(snap([
    node({ selector: '#a', id: 'email', label: 'Email' }),
    node({ selector: '#b', id: 'phone', label: 'How many ways can we reach you?' }),
  ]), { answers, filled: [] });
  assert.deepEqual(r.fields.map(f => f.selector), ['#a', '#b']);
});

test('an empty or missing snapshot is blocked:empty, never done', () => {
  for (const s of [{ nodes: [] }, { url: 'https://jobs.lever.co/a/1/apply', nodes: [] }, [], undefined, null, {}]) {
    assert.deepEqual(A.next(s, { answers, filled: [] }), { action: 'blocked', kind: 'empty' });
  }
  const onlyHidden = snap([node({ selector: '#h', id: 'email', label: 'Email', visible: false })]);
  assert.deepEqual(A.next(onlyHidden, {}), { action: 'blocked', kind: 'empty' });
});

test('react-select inputs are never typed into, even with no role captured', () => {
  for (const id of ['react-select-3-input', 'react-select-question_12-input']) {
    const r = A.next(snap([node({ selector: '#r', id, label: 'Email' })]), { answers, filled: [] });
    assert.deepEqual(r.needsPerson.map(e => e.why), ['combobox'], id);
  }
});

test('startUrl strips credentials; marketing subdomains are not boards', () => {
  assert.equal(A.startUrl({ url: 'https://user:pw@jobs.lever.co/acme/1' }), 'https://jobs.lever.co/acme/1/apply');
  assert.equal(A.startUrl({ url: 'https://www.lever.co/pricing' }), null);
  assert.equal(A.startUrl({ url: 'https://www.greenhouse.io/blog' }), null);
  assert.equal(adapterFor({ url: 'https://www.lever.co/pricing' }), null);
  assert.equal(adapterFor({ url: 'https://boards.eu.greenhouse.io/acme/jobs/1' }), A);
});

// Purity by construction: nothing reachable from the registry may import a node module that does I/O,
// and nothing may reach src/helper/paths.mjs (which does).
test('the adapter is pure by construction: transitive imports carry no I/O', () => {
  const seen = new Set(), bad = [];
  const walk = url => {
    if (seen.has(url.href)) return;
    seen.add(url.href);
    const src = readFileSync(url, 'utf8');
    assert.ok(!/scan\/http/.test(src) && !/Runtime\.(evaluate|callFunctionOn)/.test(src), url.href);
    assert.ok(!/Date\.now|new Date|fetch\(|process\./.test(src), url.href);
    for (const m of src.matchAll(/from\s+'([^']+)'/g)) {
      if (m[1].startsWith('node:')) { if (/^node:(fs|net|http|https|child_process|os|dns|tls|worker_threads)/.test(m[1])) bad.push(`${url.pathname} ${m[1]}`); }
      else if (m[1].startsWith('.')) walk(new URL(m[1], url));
      else bad.push(`${url.pathname} ${m[1]}`);
    }
  };
  walk(new URL('../src/helper/apply/adapters/index.mjs', import.meta.url));
  assert.deepEqual(bad, []);
  assert.ok([...seen].every(h => !h.endsWith('/paths.mjs')));
});

test('a drop-down is the person\'s to pick, with its own reason; a labelless textarea is unmatched, not draftable', () => {
  const sel = { ...node({ tag: 'select', type: '', id: 'country', label: 'Country', selector: '#country' }) };
  const ta = { ...node({ tag: 'textarea', type: '', id: 'q1', label: '', selector: '#q1' }) };
  const ta2 = { ...node({ tag: 'textarea', type: '', id: 'q2', label: 'Why do you want to work here?', selector: '#q2' }) };
  const r = A.next(snap([sel, ta, ta2]), { answers: { fields: {} }, filled: [] });
  assert.equal(r.action, 'done');
  const why = id => r.needsPerson.find(p => p.selector === id)?.why;
  assert.equal(why('#country'), 'select');
  assert.equal(why('#q1'), 'unmatched');
  assert.equal(why('#q2'), 'draftable');
});

test('a combined "Resume or cover letter" box is the resume box, and a cover-letter-only box is not', () => {
  const both = node({ type: 'file', id: 'f1', label: 'Resume or cover letter', selector: '#f1' });
  const cover = node({ type: 'file', id: 'f2', label: 'Cover letter', selector: '#f2' });
  assert.deepEqual(A.next(snap([cover, both]), { answers: { fields: {} }, filled: [] }), { action: 'upload', selector: '#f1' });
  assert.notEqual(A.next(snap([cover]), { answers: { fields: {} }, filled: [] }).action, 'upload');
});
