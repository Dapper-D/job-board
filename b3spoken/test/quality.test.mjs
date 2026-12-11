import { test } from 'node:test';
import assert from 'node:assert/strict';
import { entriesMissingEmployer } from '../src/helper/resume/quality.mjs';

// An entry whose heading names only a place has no employer; PLACEY decides what reads as a place.
const missing = heading => entriesMissingEmployer({ entries: [{ kind: 'experience', heading }] }).length === 1;

test('a Canadian place after the comma is still not an employer', () => {
  assert.ok(missing('Intern, Toronto'));
});
test('a UK address in the header is caught like a Canadian one', () => {
  for (const h of ['Intern, Manchester', 'Intern, Scotland', 'Intern, Greater Manchester', 'Intern, Yorkshire', 'Intern, United Kingdom', 'Intern, Cardiff'])
    assert.ok(missing(h), h);
});
test('a company after the comma is still an employer', () => {
  assert.ok(!missing('Intern, Contoso'));
});
