import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matchField, FLOOR, isAttestation } from '../src/helper/apply/fields.mjs';
import { KEYS, NEVER_STORED, DERIVED } from '../src/helper/apply/answers.mjs';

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
  for (const l of ['Preferred name', 'Preferred First Name', 'Nickname']) assert.equal(keyOf(node({ label: l })), null, l);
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
    if (m) { assert.ok(KEYS.includes(m.key) || m.key in DERIVED); assert.ok(!NEVER_STORED.includes(m.key)); }
  }
});
test('junk input does not throw', () => {
  assert.equal(matchField(null, {}), null);
  assert.equal(matchField({}, undefined), null);
  assert.ok(FLOOR > 0.5 && FLOOR < 1);
});

test('"Full name" and "Name" match the derived fullName key; Lever and Ashby fixtures exercise it', () => {
  assert.equal(keyOf(node({ label: 'Full name' })), 'fullName');
  assert.equal(keyOf(node({ label: 'Name *' })), 'fullName');
  assert.ok(load('lever').some(n => n.expectKey === 'fullName'));
  assert.ok(load('ashby').some(n => n.expectKey === 'fullName'));
  assert.ok(!load('greenhouse').some(n => n.expectKey === 'fullName'));
});
test('permission/status phrasings are attestations, not a loose country or city guess', () => {
  for (const l of ['Do you have permission to work in this country?', 'Are you a permanent resident?', 'Are you legally able to work in Canada?', 'Employment eligibility', 'Residency status', 'Nationality', 'Country of citizenship', 'What is your work status in this country?']) {
    assert.equal(matchField(node({ label: l }), {}), null, l);
  }
  assert.equal(isAttestation(node({ label: 'Do you have permission to work in this country?' })), true);
  assert.equal(isAttestation(node({ label: 'Phone' })), false);
  assert.equal(isAttestation(null), false);
});
test('name-only and id-only attestations are caught', () => {
  for (const f of ['name', 'id', 'automationId']) for (const v of ['workAuth', 'work_authorization', 'workauthorization', 'requires_sponsorship', 'eeo[gender]', 'criminalRecord']) {
    const n = node({ label: 'Please answer', [f]: v });
    assert.equal(isAttestation(n), true, `${f}=${v}`);
    assert.equal(matchField(n, { map: { [v]: 'phone' } }), null, `${f}=${v}`);
  }
});
test('"Start date" and "Availability" are loose, "Earliest start date" stays anchored', () => {
  for (const l of ['Start date', 'Availability', 'Hours of availability per week']) assert.equal(keyOf(node({ label: l })), null, l);
  assert.equal(keyOf(node({ label: 'Earliest start date' })), 'earliestStart');
  assert.equal(keyOf(node({ label: 'Notice period' })), 'noticePeriod');
});

test('"Available start date" and "Date available" are anchored to the start date', () => {
  assert.equal(keyOf(node({ label: 'Available start date' })), 'earliestStart');
  assert.equal(keyOf(node({ label: 'Date available' })), 'earliestStart');
  assert.equal(keyOf(node({ label: 'Start date' })), null);
});

// ---- the seven questions that had nowhere to store an answer ----
test('the seven questions that had no key now resolve to one', () => {
  const want = [
    ['Have you previously worked for us?', 'workedHereBefore'],
    ['Do you have any relatives employed here?', 'relativesHere'],
    ["Do you have a valid driver's licence?", 'driversLicence'],
    ['Are you willing to travel?', 'willTravel'],
    ['How many days can you work onsite?', 'onsiteDays'],
    ['What is your commute to our office?', 'commute'],
    ['Do you require any accommodations?', 'accommodations'],
  ];
  for (const [label, key] of want) {
    const m = matchField({ label });
    assert.ok(m, `${label} matched nothing`);
    assert.equal(m.key, key, label);
    assert.ok(m.confidence >= FLOOR, `${label} scored ${m?.confidence}, below the floor`);
  }
});

test('a housing sense of accommodation is not the accessibility question', () => {
  for (const label of ['Is accommodation provided?', 'Accommodation allowance'])
    assert.notEqual(matchField({ label })?.key, 'accommodations', label);
});
