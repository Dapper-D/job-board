import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matchField, FLOOR } from '../src/helper/apply/fields.mjs';
import { KEYS, NEVER_STORED } from '../src/helper/apply/answers.mjs';

const load = n => JSON.parse(readFileSync(new URL(`./fixtures/apply/${n}-form.json`, import.meta.url), 'utf8'));
const node = (o) => ({ tag: 'input', type: 'text', name: '', id: '', automationId: '', autocomplete: '', label: '', options: [], required: false, maxlength: null, ...o });
const keyOf = (n, ctx = {}) => { const m = matchField(n, ctx); return m && m.confidence >= FLOOR ? m.key : null; };

for (const board of ['greenhouse', 'ashby', 'lever']) {
  const nodes = load(board);
  test(`${board} fixture carries both kinds of expectation and the shapes later tasks read`, () => {
    assert.ok(nodes.filter(n => n.expectKey).length >= 3);
    assert.ok(nodes.filter(n => n.expectNone).length >= 5);
    for (const n of nodes) for (const f of ['selector', 'tag', 'type', 'name', 'id', 'automationId', 'autocomplete', 'label', 'options', 'required', 'maxlength']) assert.ok(f in n, `${n.selector} lacks ${f}`);
  });
  for (const n of nodes) {
    if (n.expectKey) test(`${board}: "${n.label}" -> ${n.expectKey}`, () => {
      const m = matchField(n, {});
      assert.ok(m, 'no match');
      assert.equal(m.key, n.expectKey);
      assert.ok(m.confidence >= FLOOR);
    });
    if (n.expectNone) test(`${board}: "${n.label}" stays blank`, () => {
      const m = matchField(n, {});
      assert.ok(m === null || m.confidence < FLOOR, JSON.stringify(m));
    });
  }
}

test('autocomplete="tel" beats a misleading label', () => {
  assert.deepEqual(keyOf(node({ autocomplete: 'tel', label: 'Email' })), 'phone');
  assert.equal(keyOf(node({ autocomplete: 'section-a shipping email', label: 'Phone' })), 'email');
});
test('"Phone (optional)" is phone, and required markers are ignored', () => {
  assert.equal(keyOf(node({ label: 'Phone (optional)' })), 'phone');
  assert.equal(keyOf(node({ label: 'Phone number *' })), 'phone');
  assert.equal(keyOf(node({ label: 'First Name*' })), 'firstName');
});
test('"Preferred name" is not firstName', () => {
  for (const l of ['Preferred name', 'Preferred First Name', 'Nickname', 'Full name', 'Name']) assert.equal(keyOf(node({ label: l })), null, l);
});
test('attestations return null, even with a helpful autocomplete or map', () => {
  for (const l of ['Do you require sponsorship?', 'Are you legally authorized to work in Canada?', 'Have you ever been convicted of a crime?', 'Do you need a visa?', 'Please provide two references', 'Gender', 'Race', 'Veteran status', 'Disability status', 'Social Insurance Number', 'Date of birth', 'What is your current salary?', 'Salary history']) {
    assert.equal(matchField(node({ label: l }), {}), null, l);
  }
  assert.equal(matchField(node({ label: 'Sponsorship', autocomplete: 'tel' }), {}), null);
  assert.equal(matchField(node({ label: 'Visa', id: 'x' }), { map: { x: 'phone' } }), null);
});
test('hidden nodes return null', () => {
  assert.equal(matchField(node({ type: 'hidden', label: 'Email', autocomplete: 'email', id: 'email' }), { map: { email: 'email' } }), null);
});
test('file, checkbox-less and free-text questions never match', () => {
  assert.equal(matchField(node({ type: 'file', label: 'Resume/CV' }), {}), null);
  assert.equal(matchField(node({ tag: 'textarea', type: 'textarea', label: 'Why do you want to work here?' }), {}), null);
});
test('adapter map by automationId then id beats everything else', () => {
  assert.deepEqual(matchField(node({ automationId: 'legalNameSection_firstName', label: 'Given', autocomplete: 'tel' }), { map: { legalNameSection_firstName: 'firstName' } }), { key: 'firstName', confidence: 1 });
  assert.equal(matchField(node({ id: 'f7', label: 'Something odd' }), { map: { f7: 'city' } }).key, 'city');
  assert.equal(matchField(node({ id: 'f7', automationId: 'a', label: 'x' }), { map: { f7: 'city', a: 'province' } }).key, 'province');
});
test('a map entry naming a key outside KEYS is ignored', () => {
  assert.equal(matchField(node({ id: 'q', label: 'Zzz' }), { map: { q: 'workAuth' } }), null);
  assert.equal(matchField(node({ id: 'q', label: 'Zzz' }), { map: { q: 'bogus' } }), null);
});
test('weak guesses sit below FLOOR instead of being filled', () => {
  for (const l of ['Current location', 'Other website', 'Address', 'Location', 'Notice period or earliest start date', 'Where did you work?']) {
    assert.equal(keyOf(node({ label: l })), null, l);
  }
});
test('labels that merely contain a keyword are not matched', () => {
  assert.equal(keyOf(node({ label: 'Email address of your manager' })), null);
  assert.equal(keyOf(node({ label: 'Describe your GitHub contributions in detail' })), null);
});
test('common labels map to the right key', () => {
  const t = {
    'E-mail address': 'email', 'Last name': 'lastName', 'Surname': 'lastName', 'Family name': 'lastName', 'Given name': 'firstName', 'Legal first name': 'firstName',
    'Mobile phone': 'phone', 'City': 'city', 'Province': 'province', 'State/Province': 'province', 'Postal code': 'postalCode', 'ZIP / Postal Code': 'postalCode',
    'Country': 'country', 'Street address': 'addressLine', 'Address line 1': 'addressLine', 'LinkedIn': 'linkedin', 'LinkedIn URL': 'linkedin', 'GitHub': 'github',
    'Portfolio': 'portfolio', 'Personal website': 'portfolio', 'Notice period': 'noticePeriod', 'Earliest start date': 'earliestStart', 'When can you start?': 'earliestStart',
    'Desired salary': 'payTarget', 'Expected salary': 'payTarget', 'Minimum salary': 'payFloor', 'How did you hear about us?': 'heardAbout', 'Willing to relocate?': 'willRelocate',
  };
  for (const [l, k] of Object.entries(t)) assert.equal(keyOf(node({ label: l })), k, l);
});
test('every key returned is in KEYS and never in NEVER_STORED', () => {
  for (const board of ['greenhouse', 'ashby', 'lever']) for (const n of load(board)) {
    const m = matchField(n, {});
    if (m) { assert.ok(KEYS.includes(m.key)); assert.ok(!NEVER_STORED.includes(m.key)); }
  }
});
test('junk input does not throw', () => {
  assert.equal(matchField(null, {}), null);
  assert.equal(matchField({}, undefined), null);
  assert.ok(FLOOR > 0.5 && FLOOR < 1);
});
