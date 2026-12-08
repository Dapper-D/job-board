import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isSubmit } from '../src/helper/apply/nosubmit.mjs';

const buttons = JSON.parse(readFileSync(new URL('./fixtures/apply/buttons.json', import.meta.url), 'utf8'));
const el = (b) => ({ tag: 'button', type: b.type, label: b.label, automationId: b.automationId });

test('fixture has enough real labels, both kinds', () => {
  assert.ok(buttons.length >= 40);
  assert.ok(buttons.filter(b => b.submit).length >= 15);
  assert.ok(buttons.filter(b => !b.submit).length >= 15);
});

for (const b of buttons) {
  test(`${b.submit ? 'blocks' : 'allows'} "${b.label}" (${b.automationId || 'no id'})`, () => {
    if (b.submit) assert.throws(() => isSubmit(el(b)), /no-submit guard \[/);
    else assert.equal(isSubmit(el(b)), undefined);
  });
}

test('type=submit with an innocuous label is blocked', () => {
  assert.throws(() => isSubmit({ tag: 'input', type: 'submit', value: 'Go' }));
  assert.throws(() => isSubmit({ tag: 'button', type: 'SUBMIT', label: 'Next' }));
});
test('aria-label on a div is blocked', () => {
  assert.throws(() => isSubmit({ tag: 'div', ariaLabel: 'Submit application' }));
});
test('case and spacing do not get past it', () => {
  assert.throws(() => isSubmit({ label: 'SUBMIT   APPLICATION' }));
  assert.throws(() => isSubmit({ label: '  sUbMiT\n\tapplication ' }));
});
test('zero-width and fullwidth characters do not get past it', () => {
  assert.throws(() => isSubmit({ label: 'Sub​mit application' }));
  assert.throws(() => isSubmit({ label: 'Sub­mit' }));
  assert.throws(() => isSubmit({ value: 'Ｓｕｂｍｉｔ' }));
  assert.throws(() => isSubmit({ label: 'Env​oyer ma candidature' }));
});
test('automationId and value are checked', () => {
  assert.throws(() => isSubmit({ label: 'Go', automationId: 'submit_app_button' }));
  assert.throws(() => isSubmit({ tag: 'input', value: 'Apply now' }));
});
test('accents folded: Soumettre / Envoyer', () => {
  assert.throws(() => isSubmit({ label: 'SOUMETTRE LA CANDIDATURE' }));
  assert.throws(() => isSubmit({ label: 'Envoyer la candidature' }));
});
test('missing fields on a real element object do not block', () => {
  assert.equal(isSubmit({}), undefined);
  assert.equal(isSubmit({ label: null, value: 5 }), undefined);
});
test('a malformed argument fails closed', () => {
  for (const bad of [[], [{ label: 'Next' }], undefined, null, 'Submit application', 'Next', 42, true])
    assert.throws(() => isSubmit(bad), /\[malformed\]/);
});
test('the rule that fired is named', () => {
  assert.throws(() => isSubmit({ tag: 'input', type: 'submit', value: 'Go' }), /\[type\]/);
  assert.throws(() => isSubmit({ label: 'Soumettre' }), /\[soumettre\]/);
  assert.throws(() => isSubmit({ label: 'Go', automationId: 'apply_button' }), /\[apply\]/);
});
test('every Unicode format character is stripped', () => {
  for (const c of ['\u200e', '\u200f', '\u202a', '\u202e', '\u2061', '\u2064', '\u180e', '\u061c', '\ufe0f'])
    assert.throws(() => isSubmit({ label: `Sub${c}mit application` }), /\[submit\]/, JSON.stringify(c));
});
test('camelCase, snake_case and kebab-case ids are read as words', () => {
  for (const id of ['apply_now', 'applyNow', 'apply-button', 'send_application', 'send-application', 'sendApplication'])
    assert.throws(() => isSubmit({ label: 'Go', automationId: id }), /no-submit guard/, id);
});
test('never returns a boolean', () => {
  assert.strictEqual(isSubmit({ label: 'Next' }), undefined);
});
