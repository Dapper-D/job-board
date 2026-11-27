import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { classify, normalise, readBank, saveAnswer, lookup, checkDraft } from '../src/helper/apply/bank.mjs';

const tmp = () => mkdtempSync(join(tmpdir(), 'b3-bank-'));

const library = {
  summary: 'Software developer with a Bachelor of Science in Computer Science.',
  skills: [{ label: 'Languages', items: ['JavaScript', 'Python', 'SQL'] }, { label: 'Tools', items: ['Docker', 'Kubernetes'] }],
  entries: [
    { id: 'e1', kind: 'projects', heading: 'Under50 - budget tracker', details: [], shared: true,
      bullets: [{ id: 'e1b1', text: 'Built a Next.js and PostgreSQL app that tracks spending.', flagged: false }] },
    { id: 'e2', kind: 'projects', heading: 'Automatic Vulnerability Tool', details: [],
      bullets: [{ id: 'e2b1', text: 'Built a scanner that checks 3 years of CVE data for matches.', flagged: false }] },
    { id: 'e3', kind: 'experience', heading: 'IT Support, Urban Academy', details: [],
      bullets: [{ id: 'e3b1', text: 'Supported 80 students with 2 years of help desk work.', flagged: false }] },
  ],
};
const ctx = { library, employer: 'Acme Corp', maxlength: 500 };

test('classify: the three kinds', () => {
  assert.equal(classify('Describe a time you handled conflict'), 'draftable');
  assert.equal(classify('Why do you want to work here?'), 'draftable');
  assert.equal(classify('How many years of Kubernetes do you have?'), 'parametrized');
  assert.equal(classify('Rate your React skill 1-5'), 'parametrized');
  assert.equal(classify('Are you legally authorized to work in Canada?'), 'attestation');
  assert.equal(classify('Will you now or in the future require sponsorship?'), 'attestation');
  assert.equal(classify('Have you ever been convicted of a criminal offence?'), 'attestation');
});

test('classify: an attestation wins over a parametrized shape', () => {
  assert.equal(classify('How many years have you been authorized to work in Canada?'), 'attestation');
});

test('normalise: same question, same key; different question, different key', () => {
  assert.equal(normalise('Why do you want to work here?'), normalise('why do you want to work here'));
  assert.equal(normalise('  Why do you want  to work here? (optional) *'), normalise('why do you want to work here'));
  assert.notEqual(normalise('Why do you want to work here?'), normalise('Why do you want this role?'));
});

test('bank: save, look up by either spelling, count uses, file is 0600', () => {
  const dir = tmp();
  assert.equal(lookup(dir, 'Why us?'), null);
  saveAnswer(dir, 'Why do you want to work here?', 'Because of the product.', { slot: 'Acme' });
  let got = lookup(dir, 'why do you want to work here');
  assert.equal(got.text, 'Because of the product.');
  assert.equal(got.uses, 1);
  assert.equal(got.lastSentTo, 'Acme');
  assert.ok(Number.isFinite(Date.parse(got.writtenAt)));
  saveAnswer(dir, 'Why do you want to work here?', 'Because of the product.', { slot: 'Globex' });
  got = lookup(dir, 'Why do you want to work here?');
  assert.equal(got.uses, 2);
  assert.equal(got.lastSentTo, 'Globex');
  assert.equal(statSync(join(dir, 'answers-bank.json')).mode & 0o777, 0o600);
  assert.deepEqual(Object.keys(readBank(dir)), ['answers']);
});

test('bank: dir is required, attestations and parametrized questions are never banked, no text in errors', () => {
  assert.throws(() => readBank(), /dir is required/);
  assert.throws(() => lookup(undefined, 'x'), /dir is required/);
  const dir = tmp();
  const secret = 'MY-PRIVATE-ANSWER-TEXT';
  for (const q of ['Are you legally authorized to work in Canada?', 'How many years of Kubernetes?']) {
    assert.throws(() => saveAnswer(dir, q, secret), e => !e.message.includes(secret) && !e.message.includes(q));
    assert.equal(lookup(dir, q), null);
  }
  assert.throws(() => saveAnswer(dir, 'Why us?', '   '), /non-empty/);
});

test('bank: a damaged or hand-edited file reads as empty and drops junk entries', () => {
  const dir = tmp();
  writeFileSync(join(dir, 'answers-bank.json'), '{not json');
  assert.deepEqual(readBank(dir), { answers: {} });
  writeFileSync(join(dir, 'answers-bank.json'), JSON.stringify({ answers: { good: { text: 'hi', writtenAt: '2026-01-01T00:00:00Z', uses: 1 }, bad: { text: 5 }, __proto__x: null } }));
  assert.deepEqual(Object.keys(readBank(dir).answers), ['good']);
});

test('checkDraft: a draft built from library sentences passes', () => {
  const draft = 'Built a Next.js and PostgreSQL app that tracks spending. I would bring that to Acme Corp.';
  assert.deepEqual(checkDraft(draft, ctx), { ok: true });
  assert.deepEqual(checkDraft('Supported 80 students with 2 years of help desk work.', ctx), { ok: true });
});

test('checkDraft: placeholder text fails', () => {
  for (const t of ['I can start on [your start date].', 'I can start {{date}}.', 'TODO write this', 'Hello <company name>.']) {
    const r = checkDraft(t, ctx);
    assert.equal(r.ok, false, t);
    assert.match(r.why, /placeholder/i);
  }
});

test('checkDraft: naming another company fails; naming the employer or a library name passes', () => {
  const r = checkDraft('I am excited to join Globex because of the mission.', ctx);
  assert.equal(r.ok, false);
  assert.match(r.why, /company/i);
  assert.equal(checkDraft('At Initech I would learn a lot.', ctx).ok, false);
  assert.equal(checkDraft('I am excited to join Acme Corp because of the mission.', ctx).ok, true);
  assert.equal(checkDraft('I am excited to join Acme because of the mission.', ctx).ok, true);
  assert.equal(checkDraft('I worked at Urban Academy supporting students.', ctx).ok, true);
});

test('checkDraft: a years claim the library does not support fails', () => {
  const r = checkDraft('I have 3 years of Kubernetes experience.', ctx);
  assert.equal(r.ok, false);
  assert.match(r.why, /kubernetes/i);
  assert.equal(checkDraft('I have five years of Python.', ctx).ok, false);
  assert.equal(checkDraft('I have 2 years of help desk experience.', ctx).ok, true);
  assert.equal(checkDraft('I have 5 years of help desk experience.', ctx).ok, false);
});

test('checkDraft: over maxlength fails; no maxlength means no limit', () => {
  const r = checkDraft('a'.repeat(51), { ...ctx, maxlength: 50 });
  assert.equal(r.ok, false);
  assert.match(r.why, /50/);
  assert.equal(checkDraft('a'.repeat(51), { ...ctx, maxlength: 51 }).ok, true);
  assert.equal(checkDraft('a'.repeat(5000), { ...ctx, maxlength: undefined }).ok, true);
});

test('checkDraft: sole ownership of a shared project fails; honest wording passes', () => {
  let r = checkDraft('I built Under50 to track spending.', ctx);
  assert.equal(r.ok, false);
  assert.match(r.why, /Under50/);
  assert.equal(checkDraft('I designed and developed Under50 on my own.', ctx).ok, false);
  assert.equal(checkDraft('I built Under50 with a partner.', ctx).ok, true);
  assert.equal(checkDraft('We built Under50 together.', ctx).ok, true);
  assert.equal(checkDraft('I built the Automatic Vulnerability Tool.', ctx).ok, true);
});

test('checkDraft: empty draft or missing library fails closed', () => {
  assert.equal(checkDraft('', ctx).ok, false);
  assert.equal(checkDraft('   ', ctx).ok, false);
  assert.equal(checkDraft('I have 3 years of Kubernetes.', { employer: 'Acme' }).ok, false);
});

test('checkDraft returns the first failure only', () => {
  const r = checkDraft('[x] I have 9 years of Rust at Globex.', ctx);
  assert.equal(r.ok, false);
  assert.deepEqual(Object.keys(r).sort(), ['ok', 'why']);
});

test('checkDraft: a known other employer is refused wherever it appears; the caller knowledge is the limit', () => {
  const r = checkDraft('Fortinet is great.', { ...ctx, otherEmployers: ['Fortinet', 'Globex'] });
  assert.equal(r.ok, false);
  assert.match(r.why, /Fortinet/);
  assert.equal(checkDraft('I admire fortinet.', { ...ctx, otherEmployers: ['Fortinet'] }).ok, false);
  assert.equal(checkDraft('Fortinet is great.', { ...ctx, otherEmployers: [] }).ok, true);
  assert.equal(checkDraft('I use Python at scale.', { ...ctx, otherEmployers: ['Fortinet'] }).ok, true);
  assert.equal(checkDraft('Fortinetics is great.', { ...ctx, otherEmployers: ['Fortinet'] }).ok, true);
  assert.equal(checkDraft('Acme Corp is great.', { ...ctx, otherEmployers: ['Acme Corp', 'Acme'] }).ok, true);
});
