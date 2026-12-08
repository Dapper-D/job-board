// The questions box: he pastes what the form asks, and every answer is drawn from his own material.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitQuestions } from '../src/helper/apply/block.mjs';

const qs = t => splitQuestions(t).map(e => e.question);

test('a numbered list is split', () => {
  assert.deepEqual(qs('1. Why do you want to work here?\n2. Tell us about a project.'),
    ['Why do you want to work here?', 'Tell us about a project.']);
  assert.deepEqual(qs('1) First question?\n2) Second question?'), ['First question?', 'Second question?']);
});

test('a bulleted list is split', () => {
  for (const mark of ['-', '*', '•'])
    assert.deepEqual(qs(`${mark} Why this role?\n${mark} What is your notice period?`),
      ['Why this role?', 'What is your notice period?']);
});

test('one question per line is split', () => {
  assert.deepEqual(qs('Why this role?\nWhat is your notice period?\nAre you willing to relocate?').length, 3);
});

test('questions separated by blank lines are split', () => {
  assert.deepEqual(qs('Why do you want to work here?\n\nTell us about a time you handled conflict.').length, 2);
});

test('a label with no question mark is a question', () => {
  assert.deepEqual(qs('Why this role\nCover letter'), ['Why this role', 'Cover letter']);
});

test('a stated limit belongs to its question', () => {
  const out = splitQuestions('Why this role? (max 300 characters)\nTell us about a project. (2000 characters max)');
  assert.deepEqual(out.map(e => e.question), ['Why this role?', 'Tell us about a project.']);
  assert.deepEqual(out.map(e => e.maxlength), [300, 2000]);
});

test('a question with no stated limit has none', () => {
  assert.equal(splitQuestions('Why this role?')[0].maxlength, null);
});

test('the same question twice is answered once', () => {
  assert.equal(splitQuestions('Why this role?\nWhy this role?').length, 1);
  // Differing only by punctuation and case is the same question.
  assert.equal(splitQuestions('Why this role?\nwhy this role').length, 1);
});

test('prose with no questions yields nothing', () => {
  const posting = 'We are a fast-growing team building payments infrastructure. The ideal candidate has five '
    + 'years of experience and thrives in ambiguity. We offer competitive compensation and a hybrid schedule.';
  assert.deepEqual(splitQuestions(posting), []);
});

test('empty or junk input yields nothing', () => {
  for (const t of ['', '   ', '\n\n', null, undefined, 42]) assert.deepEqual(splitQuestions(t), []);
});

// ---- routing: what never reaches the AI ----
import { routeQuestion } from '../src/helper/apply/block.mjs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeAnswer, readAnswers } from '../src/helper/apply/answers.mjs';
import { writeEntry, normalise as norm } from '../src/helper/apply/bank.mjs';

const fresh = () => mkdtempSync(join(tmpdir(), 'block-'));
const route = (q, dir, fields = null) =>
  routeQuestion({ question: q, maxlength: null }, { dir, fields: fields ?? readAnswers(dir).fields });

test('a question whose answer is stored never reaches the AI', () => {
  const dir = fresh();
  writeAnswer(dir, 'linkedin', 'linkedin.com/in/someone');
  writeAnswer(dir, 'heardAbout', 'A friend who works here');
  // Both classify as draftable today, so without store-first they would be sent to the model, which would
  // invent a profile URL that passes every existing check.
  const a = route('Please share your LinkedIn profile', dir);
  assert.equal(a.kind, 'stored');
  assert.equal(a.text, 'linkedin.com/in/someone');
  assert.equal(route('How did you hear about this role?', dir).kind, 'stored');
});

test('an attestation is handed back as his, with no technical excuse', () => {
  const r = route('Are you legally authorised to work in Canada?', fresh());
  assert.equal(r.kind, 'yours');
  assert.ok(r.why && !/error|fail|unable|could not|cannot read/i.test(r.why), r.why);
});

test('a factual question with a key but nothing stored asks him for it', () => {
  const r = route('What is your notice period?', fresh());
  assert.equal(r.kind, 'needs-you');
  assert.equal(r.key, 'noticePeriod');
});

test('a salary question below the floor asks him rather than guessing', () => {
  const dir = fresh();
  writeAnswer(dir, 'payTarget', '100000');
  // "What are your salary expectations?" scores 0.5, below FLOOR. It must not be filled with the stored figure.
  const r = route('What are your salary expectations?', dir);
  assert.notEqual(r.kind, 'stored');
  assert.equal(r.kind, 'needs-you');
});

test('a factual question whose only match is below the floor asks him, and offers no key', () => {
  // "What shift are you available for?" matches earliestStart at 0.5. Saving a shift answer under the start-date
  // key would be worse than not saving it, so needs-you carries no key.
  const r = route('What shift are you available for?', fresh());
  assert.equal(r.kind, 'needs-you');
  assert.equal(r.key, null);
});

test('a saved bank answer is used', () => {
  const dir = fresh();
  const q = 'Tell us about a project you are proud of';
  writeEntry(dir, norm(q), { text: 'I built the scheduling service end to end.', source: 'written' });
  assert.equal(route(q, dir).kind, 'saved');
});

test('an open-ended question is left for the AI', () => {
  assert.equal(route('Why do you want to work here?', fresh()).kind, 'draftable');
});

test('a parametrized question is his, not the AI’s', () => {
  const r = route('How many years of Kubernetes do you have?', fresh());
  assert.equal(r.kind, 'yours');
});
