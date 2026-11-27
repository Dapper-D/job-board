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

test('the adapter keeps to the rules: pure, node-only imports, no CDP evaluate', () => {
  const dir = new URL('../src/helper/apply/adapters/', import.meta.url);
  for (const f of readdirSync(dir)) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    for (const m of src.matchAll(/from\s+'([^']+)'/g)) assert.ok(m[1].startsWith('node:') || m[1].startsWith('./') || m[1].startsWith('../'), m[1]);
    assert.ok(!/scan\/http/.test(src) && !/Runtime\.(evaluate|callFunctionOn)/.test(src));
    assert.ok(!/node:(fs|net|http|https|child_process)|Date\.now|new Date|fetch\(/.test(src), f);
  }
});
