import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedFromLetters, reviewList, approveAnswer, lettersFromFiles } from '../src/helper/apply/seed.mjs';
import { readBank, lookup, checkDraft, bankFile } from '../src/helper/apply/bank.mjs';
import { markShared, readShared, withShared, projectList } from '../src/helper/apply/shared.mjs';
import { answerFor } from '../src/helper/apply/draft.mjs';

const tmp = () => mkdtempSync(join(tmpdir(), 'b3-seed-'));

const WHY_AFFIRM = 'I want to work at Affirm because honest pricing matters to me, and I have spent my projects building tools that tell people the plain truth about their data.';
const WHY_PLAIN = 'I am drawn to this role because it asks for careful backend work, and I enjoy building small tools that people can trust.';
const PROJ = 'One project I am proud of is a scanner that checks software for known vulnerabilities and reports what it finds in plain language.';
const letter = (greet, ...paras) => [greet, ...paras, 'Thank you for your time.', 'Sincerely,', 'Oladapo Omoworare'].join('\n\n');
const LETTERS = [
  { employer: 'Affirm', text: letter('Dear Affirm Hiring Team,', WHY_AFFIRM, PROJ) },
  { employer: 'Acme', text: letter('Dear Hiring Team,', WHY_PLAIN) },
];
const library = {
  summary: 'Software developer with a Bachelor of Science in Computer Science.',
  skills: [{ label: 'Languages', items: ['JavaScript', 'Python'] }],
  entries: [
    { id: 'e1', kind: 'projects', heading: 'Under50 - budget tracker', details: [], bullets: [{ id: 'e1b1', text: 'Built a Next.js app.', flagged: false }] },
    { id: 'e2', kind: 'projects', heading: 'Automatic Vulnerability Tool', details: [], bullets: [{ id: 'e2b1', text: 'Built a scanner for known vulnerabilities.', flagged: false }] },
  ],
};

test('seed: letters become entries marked source letter and not approved', () => {
  const dir = tmp();
  const r = seedFromLetters(dir, LETTERS);
  assert.ok(r.added >= 2, `added ${r.added}`);
  const entries = Object.values(readBank(dir).answers);
  assert.equal(entries.length, r.added);
  for (const e of entries) { assert.equal(e.source, 'letter'); assert.equal(e.approved, false); assert.ok(e.text.length > 40); }
  // greeting, thanks and sign-off are not answers
  assert.ok(!entries.some(e => /Sincerely|Thank you for your time|Dear /.test(e.text)));
  if (process.platform !== 'win32') assert.equal(statSync(bankFile(dir)).mode & 0o777, 0o600);
});

test('seed: a seeded entry is never used until the person approves it', () => {
  const dir = tmp();
  seedFromLetters(dir, LETTERS);
  const keys = Object.keys(readBank(dir).answers);
  assert.ok(keys.length);
  for (const k of keys) assert.equal(lookup(dir, k), null);
  const list = reviewList(dir);
  assert.equal(list.length, keys.length);
  assert.ok(list.every(x => x.question && x.text && x.approved === false));
  approveAnswer(dir, list[0].key);
  assert.equal(lookup(dir, list[0].key)?.text, list[0].text);
  assert.equal(lookup(dir, list[1].key), null);
  assert.throws(() => approveAnswer(dir, 'no such key'), /no such answer/);
});

test('seed: approving with edited words saves the person\'s words', () => {
  const dir = tmp();
  seedFromLetters(dir, LETTERS);
  const [first] = reviewList(dir);
  approveAnswer(dir, first.key, 'My own, shorter words.');
  assert.equal(lookup(dir, first.key).text, 'My own, shorter words.');
  assert.throws(() => approveAnswer(dir, first.key, '   '), /needs/);
});

test('seed: an entry still naming its original employer is kept but flagged', () => {
  const dir = tmp();
  seedFromLetters(dir, LETTERS);
  const entries = Object.values(readBank(dir).answers);
  const affirm = entries.find(e => /Affirm/.test(e.text));
  const plain = entries.find(e => /careful backend work/.test(e.text));
  assert.ok(affirm && plain);
  assert.equal(affirm.flagged, true);
  assert.equal(affirm.employer, 'Affirm');
  assert.equal(plain.flagged, false);
  // checkDraft elsewhere refuses it once the original employer is known as "another" employer
  assert.equal(checkDraft(affirm.text, { library, employer: 'Acme', otherEmployers: ['Affirm'] }).ok, false);
  assert.equal(checkDraft(plain.text, { library, employer: 'Globex', otherEmployers: ['Acme'] }).ok, true);
});

test('seed: a letter with no known employer is flagged, not trusted', () => {
  const dir = tmp();
  seedFromLetters(dir, [{ employer: '', text: LETTERS[1].text }]);
  assert.ok(Object.values(readBank(dir).answers).every(e => e.flagged === true));
});

test('seed: the same letter twice adds nothing the second time, and never overwrites an approved answer', () => {
  const dir = tmp();
  const a = seedFromLetters(dir, LETTERS);
  const before = readFileSync(bankFile(dir), 'utf8');
  const b = seedFromLetters(dir, LETTERS);
  assert.equal(b.added, 0);
  assert.equal(b.skipped, a.added + a.skipped);
  assert.equal(readFileSync(bankFile(dir), 'utf8'), before);
  const [first] = reviewList(dir);
  approveAnswer(dir, first.key, 'Mine.');
  seedFromLetters(dir, LETTERS);
  assert.equal(lookup(dir, first.key).text, 'Mine.');
});

test('seed: an answer the person wrote by hand is not replaced by a letter', async () => {
  const dir = tmp();
  const { saveAnswer } = await import('./helpers/bank-writer.mjs');
  saveAnswer(dir, 'Why do you want to work here?', 'My own answer.');
  seedFromLetters(dir, LETTERS);
  assert.equal(lookup(dir, 'Why do you want to work here?').text, 'My own answer.');
  assert.equal(readBank(dir).answers['why do you want to work here'].source, 'written');
});

test('seed: bad input is refused or skipped without echoing a letter', () => {
  const dir = tmp();
  assert.throws(() => seedFromLetters('', LETTERS), /dir is required/);
  assert.throws(() => seedFromLetters(dir, 'nope'), /letters/);
  assert.deepEqual(seedFromLetters(dir, [null, { employer: 'X', text: '' }, { text: 5 }]), { added: 0, skipped: 0 });
});

test('seed: nothing is logged', () => {
  const dir = tmp();
  const saved = {};
  for (const m of ['log', 'error', 'warn', 'info', 'debug']) { saved[m] = console[m]; console[m] = () => { throw new Error('logged'); }; }
  try { seedFromLetters(dir, LETTERS); approveAnswer(dir, reviewList(dir)[0].key); } finally { Object.assign(console, saved); }
});

// ---- shared projects: the flag has to reach checkDraft ----
test('shared: marked projects land on the library entries checkDraft reads', () => {
  const dir = tmp();
  assert.deepEqual(readShared(dir), []);
  assert.equal(withShared(dir, library).entries.every(e => e.shared !== true), true);
  markShared(dir, ['Under50']);
  const lib = withShared(dir, library);
  assert.equal(lib.entries[0].shared, true);
  assert.equal(lib.entries[1].shared, undefined);
  assert.equal(library.entries[0].shared, undefined, 'the stored library is not mutated');
  if (process.platform !== 'win32') assert.equal(statSync(join(dir, 'shared-projects.json')).mode & 0o777, 0o600);
  const claim = 'I built Under50 on my own and it tracks spending.';
  assert.equal(checkDraft(claim, { library, employer: 'Acme' }).ok, true, 'control: inert without the flag');
  const v = checkDraft(claim, { library: lib, employer: 'Acme' });
  assert.equal(v.ok, false);
  assert.match(v.why, /Under50/);
});

test('shared: the mark survives a re-read of the resume (headings change a little), and unmarking works', () => {
  const dir = tmp();
  markShared(dir, ['Under50', 'Automatic Vulnerability Tool']);
  const reread = { ...library, entries: library.entries.map(e => ({ ...e, id: 'x' + e.id, heading: e.heading.replace(' - budget tracker', '') })) };
  assert.ok(withShared(dir, reread).entries.every(e => e.shared === true));
  markShared(dir, ['Under50']);
  assert.deepEqual(readShared(dir).sort(), ['under50']);
});

test('shared: the panel lists the projects with their state', () => {
  const dir = tmp();
  markShared(dir, ['Under50']);
  assert.deepEqual(projectList(dir, library), [
    { name: 'Under50', shared: true }, { name: 'Automatic Vulnerability Tool', shared: false },
  ]);
  assert.deepEqual(projectList(dir, null), []);
});

test('shared: only strings are stored, and a flood is capped', () => {
  const dir = tmp();
  markShared(dir, ['Under50', 5, null, {}, '', 'x'.repeat(500)]);
  assert.deepEqual(readShared(dir), ['under50']);
  assert.throws(() => markShared(dir, 'Under50'), /list/);
});

// ---- end to end through answerFor ----
test('answerFor: an approved letter answer is reused; an unapproved one is not; a flagged one is refused for another employer', async () => {
  const dir = tmp();
  seedFromLetters(dir, LETTERS);
  const entries = reviewList(dir);
  const plain = entries.find(e => /careful backend work/.test(e.text));
  const affirm = entries.find(e => /Affirm/.test(e.text));
  const ctx = (q, extra = {}) => ({ dir, library, employer: 'Globex', otherEmployers: ['Acme', 'Affirm'], ask: async () => '', ...extra });
  // not approved: no reuse, falls to the draft (which here says nothing)
  assert.equal((await answerFor(plain.question, ctx())).blank, true);
  approveAnswer(dir, plain.key);
  const got = await answerFor(plain.question, ctx());
  assert.equal(got.text, plain.text);
  // approved, but it names Affirm and the form is Globex's
  approveAnswer(dir, affirm.key);
  const refused = await answerFor(affirm.question, ctx());
  assert.equal(refused.blank, true);
  assert.match(refused.why, /Affirm/);
  assert.ok(!refused.why.includes(affirm.text));
  // the same text on Affirm's own form is fine
  const own = await answerFor(affirm.question, ctx(null, { employer: 'Affirm' }));
  assert.equal(own.text, affirm.text, own.why);
});

test('answerFor: an approved letter answer claiming a jointly built project alone is refused once it is marked shared', async () => {
  const dir = tmp();
  const solo = 'One project I am proud of is Under50, which I built on my own to track spending for students.';
  seedFromLetters(dir, [{ employer: 'Acme', text: letter('Dear Hiring Team,', solo) }]);
  const [e] = reviewList(dir);
  approveAnswer(dir, e.key);
  const ask = async () => '';
  const base = { dir, employer: 'Globex', otherEmployers: ['Acme'], ask };
  assert.equal((await answerFor(e.question, { ...base, library })).text, solo, 'control: inert without the flag');
  markShared(dir, ['Under50']);
  const r = await answerFor(e.question, { ...base, library: withShared(dir, library) });
  assert.equal(r.blank, true);
  assert.match(r.why, /jointly/);
});

// ---- reading letter files ----
test('lettersFromFiles: employer comes from the file name; text from the file', () => {
  const txt = b64 => Buffer.from(b64, 'utf8').toString('base64');
  const got = lettersFromFiles([
    { filename: 'Oladapo Omoworare - Cover Letter - Electronic Arts - Full-Stack Software Engineer.txt', dataBase64: txt(LETTERS[0].text) },
    { filename: 'Oladapo Omoworare - Cover Letter - GitLab.txt', dataBase64: txt(LETTERS[1].text) },
    { filename: 'Oladapo Omoworare - Cover Letter Template.txt', dataBase64: txt(LETTERS[1].text) },
  ]);
  assert.deepEqual(got.map(l => l.employer), ['Electronic Arts', 'GitLab', '']);
  assert.ok(got.every(l => l.text.includes('Dear')));
  assert.throws(() => lettersFromFiles('x'), /files/);
});

test('seed: every usual wording is a question the bank treats as draftable', async () => {
  const { WORDINGS } = await import('../src/helper/apply/seed.mjs');
  const { classify } = await import('../src/helper/apply/bank.mjs');
  const all = Object.values(WORDINGS).flat();
  assert.ok(all.length >= 4);
  for (const q of all) assert.equal(classify(q), 'draftable', q);
  assert.equal(new Set(all.map(q => q.toLowerCase())).size, all.length);
});

// ---- the setup page's routes ----
test('setup routes: contact answers, seeding from files, approval, and the shared tick reach the apply flow', async () => {
  const { createApp } = await import('../src/helper/main.mjs');
  const { createServer } = await import('../src/helper/server.mjs');
  const { readAnswers } = await import('../src/helper/apply/answers.mjs');
  const dir = tmp();
  const app = createApp(dir, { offline: true, log: () => {}, deps: { detect: async () => ({}) } });
  app.uploadResume({ filename: 'r.docx', dataBase64: readFileSync(new URL('./fixtures/resume/sample-resume.docx', import.meta.url)).toString('base64') });
  const srv = createServer(app, { token: 'tok' });
  const port = await srv.listen(0);
  const base = `http://127.0.0.1:${port}`, h = { 'x-b3spoken-token': 'tok' };
  const call = (method, p, body) => fetch(`${base}${p}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  try {
    // contact fields go through writeAnswer; a blank clears; an unknown or never-stored key is not accepted
    let r = await call('PUT', '/api/answers', { firstName: 'Jordan', lastName: 'Lee', phone: '604-555-0100', workAuth: 'yes', sin: '123' });
    assert.equal(r.status, 200);
    const fields = readAnswers(dir).fields;
    assert.equal(fields.firstName.value, 'Jordan');
    assert.equal(fields.firstName.source, 'setup');
    assert.ok(!('workAuth' in fields) && !('sin' in fields));
    assert.equal((await (await call('GET', '/api/answers')).json()).lastName, 'Lee');
    await call('PUT', '/api/answers', { phone: '' });
    assert.equal(readAnswers(dir).fields.phone, undefined);

    // letters: a .txt stands in for a .docx here; the page reads files, the helper extracts and seeds them
    const files = [{ filename: 'Oladapo Omoworare - Cover Letter - Affirm.txt', dataBase64: Buffer.from(LETTERS[0].text).toString('base64') }];
    r = await call('POST', '/api/bank/seed', { files });
    const seeded = await r.json();
    assert.equal(r.status, 200);
    assert.ok(seeded.added >= 2 && seeded.review.length === seeded.added);
    assert.ok(seeded.review.every(x => x.employer === 'Affirm'));
    assert.equal((await (await call('POST', '/api/bank/seed', { files })).json()).added, 0);
    assert.equal((await call('POST', '/api/bank/approve', { key: 'no such' })).status, 400);
    const after = await (await call('POST', '/api/bank/approve', { key: seeded.review[0].key })).json();
    assert.equal(after.review.length, seeded.review.length - 1);
    assert.equal(lookup(dir, seeded.review[0].key)?.text, seeded.review[0].text);

    // projects built with someone else: listed from the library, ticked, and present on what the apply flow reads
    const listed = (await (await call('GET', '/api/shared')).json()).projects;
    assert.ok(Array.isArray(listed));
    const proj = app.library().entries.find(e => e.kind === 'projects');
    if (proj) {
      assert.ok(listed.some(p => p.shared === false));
      assert.equal(app.applyLibrary().entries.some(e => e.shared === true), false);
      await call('PUT', '/api/shared', { shared: [proj.heading.split(/\s+[-–—|:]\s+/)[0]] });
      assert.equal(app.applyLibrary().entries.some(e => e.shared === true), true);
      assert.equal(app.library().entries.some(e => e.shared === true), false, 'the stored library itself is untouched');
    } else assert.fail('the sample resume has no project to tick');
    assert.equal((await call('PUT', '/api/shared', { shared: 'Under50' })).status, 400);
  } finally { await srv.close?.(); }
});

test('startApply hands the draft the library with the shared ticks laid on', () => {
  const src = readFileSync(new URL('../src/helper/main.mjs', import.meta.url), 'utf8');
  assert.match(src, /library: applyLibrary\(\),\s+posting: job\.description/);
  assert.match(src, /const applyLibrary = \(\) => withShared\(dir, ob\.library\(\)\)/);
});

// ---- review round: his real file names, a blank employer, edited answers, the shared panel ----
const FORTINET = 'I am drawn to Fortinet because its security work is practical, and I have built small tools that check software for known weaknesses.';
test('employer: his real file name shapes ("Fortinet SOC") still catch a plain "Fortinet" on another company\'s form', async () => {
  const names = ['Oladapo Omoworare - Cover Letter - Fortinet SOC.txt', 'Oladapo Omoworare - Cover Letter - Fortinet React.txt', 'Oladapo Omoworare - Cover Letter - Fortinet FortiSASE.txt', 'Oladapo Omoworare - Cover Letter - Affirm IAM.txt', 'Oladapo Omoworare - Cover Letter - Delta Controls.txt'];
  const got = lettersFromFiles(names.map(filename => ({ filename, dataBase64: Buffer.from(letter('Dear Hiring Team,', FORTINET)).toString('base64') })));
  assert.deepEqual(got.map(l => l.employer), ['Fortinet SOC', 'Fortinet React', 'Fortinet FortiSASE', 'Affirm IAM', 'Delta Controls']);
  const { namesEmployer } = await import('../src/helper/apply/bank.mjs');
  assert.equal(namesEmployer(FORTINET, 'Fortinet SOC'), true);
  assert.equal(namesEmployer(FORTINET, 'Cohere'), false);
  const dir = tmp();
  seedFromLetters(dir, [{ employer: 'Fortinet SOC', text: letter('Dear Hiring Team,', FORTINET) }]);
  const [e] = reviewList(dir);
  assert.equal(e.flagged, true);
  approveAnswer(dir, e.key);
  const ctx = employer => ({ dir, library, employer, otherEmployers: ['Fortinet SOC', 'Cohere'], ask: async () => '' });
  const cohere = await answerFor(e.question, ctx('Cohere'));
  assert.equal(cohere.blank, true);
  assert.match(cohere.why, /fortinet/i);
  assert.equal((await answerFor(e.question, ctx('Fortinet'))).text, FORTINET);
});

test('employer: an entry with no company on file cannot be approved blank, and is never used', async () => {
  const dir = tmp();
  seedFromLetters(dir, [{ employer: '', text: letter('Dear Hiring Team,', FORTINET) }]);
  const [e] = reviewList(dir);
  assert.throws(() => approveAnswer(dir, e.key), /which company/);
  // a copy approved with no company (a hand-edited file) is still refused at use
  const { writeEntry, readBank } = await import('../src/helper/apply/bank.mjs');
  writeEntry(dir, e.key, { ...readBank(dir).answers[e.key], approved: true });
  const r = await answerFor(e.question, { dir, library, employer: 'Cohere', otherEmployers: [], ask: async () => '' });
  assert.equal(r.blank, true);
  assert.match(r.why, /no company/);
  // with a company supplied at approval it is usable and checked like any other
  writeEntry(dir, e.key, { ...readBank(dir).answers[e.key], approved: false });
  approveAnswer(dir, e.key, undefined, 'Fortinet SOC');
  assert.equal((await answerFor(e.question, { dir, library, employer: 'Cohere', otherEmployers: [], ask: async () => '' })).blank, true);
});

test('seed: reseeding after the person edited an answer adds nothing and uses no extra wording', () => {
  const dir = tmp();
  const a = seedFromLetters(dir, LETTERS);
  for (const x of reviewList(dir)) approveAnswer(dir, x.key, 'Edited: ' + x.text.slice(0, 50));
  const before = readFileSync(bankFile(dir), 'utf8');
  const b = seedFromLetters(dir, LETTERS);
  assert.equal(b.added, 0);
  assert.equal(b.skipped, a.added + a.skipped);
  assert.equal(readFileSync(bankFile(dir), 'utf8'), before);
  assert.equal(reviewList(dir).length, 0);
});

test('shared: status tells first run from an unreadable file, and saving an empty list must be confirmed', async () => {
  const { sharedStatus } = await import('../src/helper/apply/shared.mjs');
  const { writeFileSync } = await import('node:fs');
  const dir = tmp();
  assert.deepEqual(sharedStatus(dir), { reviewed: false, unreadable: false });
  markShared(dir, ['Under50']);
  assert.deepEqual(sharedStatus(dir), { reviewed: true, unreadable: false });
  writeFileSync(join(dir, 'shared-projects.json'), '{ not json');
  assert.equal(sharedStatus(dir).unreadable, true);
  writeFileSync(join(dir, 'shared-projects.json'), '{"projects": 5}');
  assert.equal(sharedStatus(dir).unreadable, true);

  const { createApp } = await import('../src/helper/main.mjs');
  const app = createApp(tmp(), { offline: true, log: () => {}, deps: { detect: async () => ({}) } });
  assert.equal(app.sharedProjects().reviewed, false);
  app.saveSharedProjects({ shared: ['Under50'] });
  assert.throws(() => app.saveSharedProjects({ shared: [] }), { status: 400 });
  assert.equal(app.sharedProjects().reviewed, true);
  assert.equal(app.saveSharedProjects({ shared: [], none: true }).reviewed, true);
});

test('employer: a generic first word is not a name; the full name always is', async () => {
  const { employerNames, namesEmployer } = await import('../src/helper/apply/bank.mjs');
  assert.deepEqual(employerNames('The Home Depot'), ['the home depot']);
  assert.deepEqual(employerNames('Electronic Arts'), ['electronic arts']);
  assert.deepEqual(employerNames('Fortinet SOC'), ['fortinet soc', 'fortinet']);
  assert.equal(namesEmployer('I shop at the store and took a first pass at general review of electronic design.', 'The Home Depot'), false);
  assert.equal(namesEmployer('I want to join the Home Depot because of its scale.', 'The Home Depot'), true);
  assert.equal(namesEmployer('I am drawn to Fortinet because of its work.', 'Fortinet SOC'), true);
  assert.equal(namesEmployer('the american approach to urban design', 'American Express'), false);
});
