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
