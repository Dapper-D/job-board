import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { classify, normalise, readBank, lookup, checkDraft } from '../src/helper/apply/bank.mjs';
import { saveAnswer } from './helpers/bank-writer.mjs';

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
  // Windows has no POSIX mode bits and reports 0666; the file is protected by the user profile's ACL there.
  if (process.platform !== 'win32') assert.equal(statSync(join(dir, 'answers-bank.json')).mode & 0o777, 0o600);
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
  let r = checkDraft('I built Under50 single-handedly to track spending.', ctx);
  assert.equal(r.ok, false);
  assert.match(r.why, /Under50/);
  // Plain ownership of a shared project is true and passes: he did build it.
  assert.equal(checkDraft('I built Under50 to track spending.', ctx).ok, true);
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

// ---- review fixes: each of these returned ok:true before ----
const refused = (t, extra = {}) => checkDraft(t, { ...ctx, ...extra }).ok === false;
const passes = (t, extra = {}) => checkDraft(t, { ...ctx, ...extra }).ok === true;

test('shared project: "with <technology>" is not a co-author, so it cannot rescue an exclusive claim', () => {
  assert.ok(refused('I built Under50 by myself with Next.js.'));
  assert.ok(refused('I built Under50 entirely on my own with PostgreSQL and Prisma.'));
  assert.ok(passes('I built Under50 with a friend.'));
  assert.ok(passes('I built Under50 with my teammate.'));
  // No exclusive claim at all: naming the stack is not claiming anything about who else worked on it.
  assert.ok(passes('I built Under50 with Next.js.'));
});

test('shared project: an exclusive claim is refused however it is phrased; plain ownership is not', () => {
  // Refused: the sentence says he was the only one.
  for (const t of ['Under50 was built by me.', 'I delivered Under50 on my own.', 'I built Under50 entirely by myself.',
    'Under50 was mine alone.']) assert.ok(refused(t), t);
  // Not refused: he built it, and so did someone else. Both are true and the first is ordinary resume prose.
  for (const t of ['Built Under50 end to end.', 'I shipped Under50.', 'Under50 is my project.', 'I led Under50.',
    'I owned Under50 from start to finish.', 'I deployed Under50 to production.', 'Delivered Under50.',
    'My Under50 app tracks spending. I built Under50 and Under50 again.']) assert.ok(passes(t), t);
});

test('shared project: plural and co-author wording passes, even when the name appears twice', () => {
  for (const t of ['We shipped Under50.', 'Under50 was built by my partner and me.', 'Jude and I built Under50.', 'Under50 was a team project.',
    'I co-built Under50.', 'Under50 uses PostgreSQL.', 'I built Under50 together with a classmate, and Under50 is hosted on Vercel.']) assert.ok(passes(t), t);
  assert.ok(refused('I built Under50 together with a classmate. I built Under50 again, alone.'));
});

test('company names compare whole-word', () => {
  const metaLib = { ...library, summary: 'Handled metadata for a support team.' };
  assert.ok(refused('I want to join Meta.', { library: metaLib }));
  assert.ok(refused('I admire Meta.', { employer: 'Metaverse Labs', otherEmployers: ['Meta'] }));
  assert.ok(refused('I admire Pineapple.', { employer: 'Apple', otherEmployers: ['Pineapple'] }));
  assert.ok(passes('I admire Apple.', { employer: 'Apple', otherEmployers: ['Pineapple'] }));
});

test('company names ignore legal suffixes on either side', () => {
  assert.ok(refused('I admire Palo Alto Networks.', { otherEmployers: ['Palo Alto Networks, Inc.'] }));
  assert.ok(refused('I admire Palo Alto Networks Inc.', { otherEmployers: ['Palo Alto Networks'] }));
  assert.ok(passes('I am excited about Acme.', { employer: 'Acme Corp.' }));
  assert.ok(passes('Acme Corporation builds things.', { employer: 'Acme Corp', otherEmployers: ['Acme Ltd'] }));
});

test('durations: ordinary shapes are all caught', () => {
  for (const t of ['I have used Python for 3 years.', 'Python for five years.', "I have 3 years' experience in Go.",
    'I have thirteen years of Go.', 'Experienced in Kubernetes since 2021.', 'A 3-year track record with Rust.',
    'I have 4+ years of Rust.', 'I have a decade of Rust.', 'I have several years of Rust.', 'I have 5 years of experience.',
    'I have two decades of Java.']) assert.ok(refused(t), t);
});

test('durations: the same length for the same subject is backed by the resume', () => {
  const lib2 = { ...library, summary: 'Used Python for 3 years. Worked in Go since 2021.' };
  assert.ok(passes('I have used Python for 3 years.', { library: lib2 }));
  assert.ok(passes('I have 3 years of Python.', { library: lib2 }));
  assert.ok(passes('Experienced in Go since 2021.', { library: lib2 }));
  assert.ok(refused('I have 4 years of Python.', { library: lib2 }));
  assert.ok(refused('I have 3 years of Kubernetes.', { library: lib2 }));
});

test('proficiency: expertise the resume does not show is refused', () => {
  assert.ok(refused('I am an expert in Rust.'));
  assert.ok(refused('I am proficient.'));
  assert.ok(passes('I am proficient in Python.'));
});

test('placeholders: underscores, (your name), $NAME', () => {
  for (const t of ['Sincerely, ___', 'Dear (your name),', 'Hello $NAME,', 'Hello ${name},']) assert.ok(refused(t), t);
  assert.ok(passes('I saved $100 a month.'));
});

test('classify: factual questions are never drafted', () => {
  for (const q of ['What are your salary expectations?', 'When can you start?', 'Are you willing to relocate?',
    'What is your notice period?', 'How many days a week are you able to work on-site?', 'Have you previously worked for us?',
    'Do you have any relatives employed here?', 'Do you require any accommodations?', "Do you have a driver's licence?",
    'What is your desired salary?']) assert.equal(classify(q), 'factual', q);
  for (const q of ['Do you have a security clearance?', 'Are you 18 or older?', 'Please confirm the information above is accurate',
    'I certify that the above is true and complete']) assert.equal(classify(q), 'attestation', q);
  for (const q of ['Why do you want to work here?', 'Describe a time you handled conflict', 'Tell us about a project you are proud of']) assert.equal(classify(q), 'draftable', q);
  assert.throws(() => saveAnswer(tmp(), 'When can you start?', 'Monday'), /free-text/);
});

// ---- second review round ----
test('proficiency: a generic role word does not back the claim', () => {
  const dev = { ...library, summary: 'Software developer and engineer.' };
  assert.ok(refused('Expert Rust developer.', { library: dev }));
  assert.ok(refused('I am an expert developer.', { library: dev }));
  assert.ok(refused('I am a proficient software engineer.', { library: dev }));
  assert.ok(refused('I am an expert in Rust.', { library: dev }));
  assert.ok(passes('Expert Python developer.', { library: dev }));
});

test('shared project: "with <Name>" is a co-author, "with <technology>" is not', () => {
  assert.ok(passes('I built Under50 with Jude.'));
  assert.ok(passes('I worked on Under50 with Jude.'));
  assert.ok(passes('Built Under50 with Jude and Next.js.'));
  assert.ok(refused('I built Under50 by myself with Next.js.'));
  assert.ok(refused('I built Under50 on my own with PostgreSQL.'));
  assert.ok(refused('I built Under50 solo, with React and Prisma.'));
});

test('classify: a prose cue beats a soft factual word, not a hard one', () => {
  for (const q of ['Describe a time you improved site availability.', 'Tell us about a hybrid team you worked in.', 'Please explain how you handled an on-site outage.'])
    assert.equal(classify(q), 'draftable', q);
  assert.equal(classify('What is your availability?'), 'factual');
  assert.equal(classify('Describe your salary expectations.'), 'factual');
});

test('classify: pay, joining, travel, vehicle and knowing someone here are factual', () => {
  for (const q of ['What is your hourly rate?', 'Salary?', 'Salary', 'Compensation:', 'How soon can you join?', 'Are you able to travel?',
    'Are you willing to travel up to 25%?', 'Do you have a vehicle?', 'Do you know anyone who works here?', 'What salary are you looking for?'])
    assert.equal(classify(q), 'factual', q);
});

test('placeholders: __NAME__ and %NAME%', () => {
  assert.ok(refused('Dear __NAME__,'));
  assert.ok(refused('Dear %NAME%,'));
  assert.ok(passes('I cut load time by 40% and cost by 20%.'));
});

// ---- third review round ----
test('shared project: a sole-credit phrase is not rescued by a name or technology after "with"', () => {
  for (const t of ['I built Under50 by myself with Svelte.', 'I built Under50 entirely on my own with Bootstrap.',
    'Under50 is my own project, made with Svelte.', 'I built Under50 solo.'])
    assert.ok(refused(t), t);
  // Naming the stack, or how carefully he worked, claims nothing about who else was on it.
  for (const t of ['I built Under50 with Great Care.', 'I built Under50 with Nuxt.', 'I built Under50 with Laravel.',
    'I built Under50 with Next.js and PostgreSQL.', 'I built Under50 with Tailwind CSS.'])
    assert.ok(passes(t), t);
  for (const t of ['I built Under50 with Jude.', "I built Under50 with Jude's help.", 'I built Under50 with Jude Smith.']) assert.ok(passes(t), t);
});

test('classify: "describe your <soft word>" asks for the fact and stays factual', () => {
  for (const q of ['Describe your availability.', 'Describe your availability for interviews.', 'Describe your hybrid work preference.',
    'Tell us about your commute.', 'Please explain your on-site flexibility.']) assert.equal(classify(q), 'factual', q);
  for (const q of ['Describe a time you improved site availability.', 'Describe your experience improving site availability and uptime.'])
    assert.equal(classify(q), 'draftable', q);
});

test('classify: "Do you have a car?" is factual', () => {
  for (const q of ['Do you have a car?', 'Do you drive a car?', 'Do you have access to a car?']) assert.equal(classify(q), 'factual', q);
});

test('shared project: a common word or tech-shaped token after "with" is not a person', () => {
  // None of these claim exclusivity, so none are refused; what the test pins is that the word after "with" is
  // not read as a co-author, which only matters once a sentence DOES claim he was the only one.
  for (const t of ['I built Under50 by myself, with Passion.', 'I built Under50 solo with Zig.js.',
                   'I built Under50 alone with MongoDB2.', 'I built Under50 on my own with ZxCvB.'])
    assert.ok(refused(t), t);
});

// ---- final review ----
test('shared project: "Under 50" and "Under-50" are the same project as "Under50"', () => {
  for (const t of ['I built Under 50 myself.', 'I built Under-50 by myself.', 'I created the Under 50 app on my own.',
    'Under 50 was mine alone.']) assert.ok(refused(t), t);
  assert.ok(passes('I built Under 50 with Jude.'));
});

test('durations: months are a length of time too', () => {
  for (const t of ['I have 18 months of Python.', 'I worked with Python for 18 months.', 'Six months of Python experience.', 'I spent 6-month stretches on Python.']) assert.ok(refused(t), t);
  const lib2 = { ...library, summary: 'Used Python for 18 months.' };
  assert.ok(passes('I have used Python for 18 months.', { library: lib2 }));
});

test('soleClaim names the joint project a text claims alone, and is quiet otherwise', async () => {
  const { soleClaim } = await import('../src/helper/apply/bank.mjs');
  assert.equal(soleClaim('In my Under50 project, I built the whole thing myself.', library), 'Under50');
  assert.equal(soleClaim('In my Under50 project, I built the pricing page.', library), null, 'owning it is not claiming it alone');
  assert.equal(soleClaim('In our Under50 project, I built the pricing page.', library), null);
  assert.equal(soleClaim('I enjoy building tools.', library), null);
  assert.equal(soleClaim('In my Under50 project, I built it.', { entries: [] }), null);
});

// ---- re-review of the final fix wave ----
test('shared project: a sole claim with no ownership verb is still a sole claim', () => {
  // "sole" on its own was missing from the sole-credit words, so a noun-phrase claim read as honest.
  for (const t of ['I am the sole author of Under 50.', 'I was the sole developer on Under 50.', 'Under 50 was a sole effort.'])
    assert.ok(refused(t), t);
  assert.ok(passes('I built Under 50 with Jude.'));
});

// ---- owning work is not claiming it alone ----
test('saying you built a shared project is fine; saying you built it ALONE is not', () => {
  // He built it. That he built it with someone else does not make "I built it" untrue, and refusing that was
  // refusing an ordinary, accurate sentence. Only a claim of EXCLUSIVITY is the thing that is not true.
  for (const t of ['I built Under50.', 'I built Under50 and shipped it to production.',
                   'I designed and developed Under50.', 'In my Under50 project I built the budgeting engine.',
                   'Under 50 is my project.', 'I created the Under 50 app.'])
    assert.ok(passes(t), t);
  for (const t of ['I built Under50 by myself.', 'I am the sole author of Under 50.',
                   'I single-handedly created Under50.', 'I built Under 50 alone.',
                   'I built Under50 entirely on my own.', 'Under50 was a solo project.'])
    assert.ok(refused(t), t);
});
