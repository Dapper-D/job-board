import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KEYS, NEVER_STORED, cleanAnswers, readAnswers, writeAnswer, clearAnswer, DERIVED, valueFor } from '../src/helper/apply/answers.mjs';

const entry = value => ({ value, updatedAt: '2026-11-26T00:00:00.000Z', source: 'test' });
const tmp = () => mkdtempSync(join(tmpdir(), 'b3-answers-'));

test('KEYS and NEVER_STORED are frozen and never overlap', () => {
  assert.ok(Object.isFrozen(KEYS) && Object.isFrozen(NEVER_STORED));
  assert.equal(KEYS.length, 25); // 18, plus the seven added for the questions box
  assert.equal(NEVER_STORED.length, 14);
  for (const k of NEVER_STORED) assert.ok(!KEYS.includes(k), k);
});

test('cleanAnswers drops a key outside KEYS silently', () => {
  const out = cleanAnswers({ fields: { firstName: entry('Ada'), favouriteColour: entry('green') } });
  assert.deepEqual(Object.keys(out.fields), ['firstName']);
  const own = cleanAnswers(JSON.parse('{"fields":{"__proto__":{"value":"x"},"city":{"value":"Burnaby"}}}'));
  assert.deepEqual(Object.keys(own.fields), ['city']);
});

test('cleanAnswers drops every NEVER_STORED key even when passed explicitly', () => {
  const fields = Object.fromEntries(NEVER_STORED.map(k => [k, entry('anything')]));
  fields.email = entry('a@b.co');
  const out = cleanAnswers({ fields });
  assert.deepEqual(Object.keys(out.fields), ['email']);
});

test('cleanAnswers trims, caps at 2000 chars, and drops empty values', () => {
  const out = cleanAnswers({ fields: { city: entry('  Vancouver  '), heardAbout: entry('x'.repeat(5000)), phone: entry('   '), github: entry(null) } });
  assert.equal(out.fields.city.value, 'Vancouver');
  assert.equal(out.fields.heardAbout.value.length, 2000);
  assert.ok(!('phone' in out.fields) && !('github' in out.fields));
});

test('cleanAnswers survives junk input', () => {
  for (const bad of [undefined, null, 'x', 5, [], { fields: 'x' }, { fields: [1] }]) assert.deepEqual(cleanAnswers(bad), { fields: {} });
});

test('readAnswers on a missing file returns empty fields', () => {
  const dir = tmp();
  try { assert.deepEqual(readAnswers(dir), { fields: {} }); } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('round trip keeps value, sets updatedAt and source, file is 0600', () => {
  const dir = tmp();
  try {
    const before = Date.now();
    writeAnswer(dir, 'phone', ' 604-555-0100 ', 'form');
    const got = readAnswers(dir).fields.phone;
    assert.equal(got.value, '604-555-0100');
    assert.equal(got.source, 'form');
    assert.ok(Date.parse(got.updatedAt) >= before);
    writeAnswer(dir, 'city', 'Burnaby', 'form');
    assert.deepEqual(Object.keys(readAnswers(dir).fields).sort(), ['city', 'phone']);
    if (process.platform !== 'win32') assert.equal(statSync(join(dir, 'answers.json')).mode & 0o777, 0o600);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('writeAnswer refuses a blank or non-string value and keeps the stored answer', () => {
  const dir = tmp();
  try {
    writeAnswer(dir, 'addressLine', '1 Main St', 'form');
    for (const bad of ['', '   ', undefined, null, 5, {}]) assert.throws(() => writeAnswer(dir, 'addressLine', bad, 'form'), /non-empty/);
    assert.equal(readAnswers(dir).fields.addressLine.value, '1 Main St');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('clearAnswer removes one answer deliberately, and refuses never-stored and unknown keys', () => {
  const dir = tmp();
  try {
    writeAnswer(dir, 'city', 'Burnaby', 'form');
    writeAnswer(dir, 'phone', '604', 'form');
    clearAnswer(dir, 'city');
    clearAnswer(dir, 'github'); // nothing stored: a no-op
    assert.deepEqual(Object.keys(readAnswers(dir).fields), ['phone']);
    assert.throws(() => clearAnswer(dir, 'sin'));
    assert.throws(() => clearAnswer(dir, 'nope'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('dir is required by read, write and clear: no silent default to the real data folder', () => {
  for (const d of [undefined, null, '']) {
    assert.throws(() => readAnswers(d), /dir is required/);
    assert.throws(() => writeAnswer(d, 'city', 'x'), /dir is required/);
    assert.throws(() => clearAnswer(d, 'city'), /dir is required/);
  }
});

test('source defaults to user and is capped at 40 characters', () => {
  const dir = tmp();
  try {
    writeAnswer(dir, 'city', 'Burnaby');
    assert.equal(readAnswers(dir).fields.city.source, 'user');
    writeAnswer(dir, 'phone', '604', 's'.repeat(100));
    assert.equal(readAnswers(dir).fields.phone.source.length, 40);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('writeAnswer throws on every NEVER_STORED key, stores nothing, and the error holds no value', () => {
  const dir = tmp();
  try {
    for (const k of NEVER_STORED) {
      assert.throws(() => writeAnswer(dir, k, 'SECRET-VALUE-123', 'form'), e => !e.message.includes('SECRET-VALUE-123') && e.message.includes(k));
    }
    assert.ok(!existsSync(join(dir, 'answers.json')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('writeAnswer throws on an unknown key without leaking the value', () => {
  const dir = tmp();
  try {
    assert.throws(() => writeAnswer(dir, 'nope', 'SECRET-VALUE-123', 'form'), e => !e.message.includes('SECRET-VALUE-123'));
    assert.throws(() => writeAnswer(dir, '__proto__', 'x', 'form'));
    assert.ok(!existsSync(join(dir, 'answers.json')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a hand-edited file holding a never-stored key is cleaned on read', () => {
  const dir = tmp();
  try {
    writeAnswer(dir, 'email', 'a@b.co', 'form');
    const f = join(dir, 'answers.json');
    const j = JSON.parse(readFileSync(f, 'utf8'));
    j.fields.sin = entry('123 456 789');
    writeFileSync(f, JSON.stringify(j));
    assert.deepEqual(Object.keys(readAnswers(dir).fields), ['email']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('fullName is derived: matchable, composed by valueFor, never storable', () => {
  assert.ok(!KEYS.includes('fullName'));
  assert.ok(Object.isFrozen(DERIVED));
  const dir = mkdtempSync(join(tmpdir(), 'ans-'));
  try {
    assert.throws(() => writeAnswer(dir, 'fullName', 'Ada Lovelace', 'form'), /unknown key/);
    assert.throws(() => clearAnswer(dir, 'fullName'), /unknown key/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const f = { firstName: { value: ' Ada ' }, lastName: { value: 'Lovelace' }, city: { value: 'Burnaby' } };
  assert.equal(valueFor(f, 'fullName'), 'Ada Lovelace');
  assert.equal(valueFor(f, 'city'), 'Burnaby');
  assert.equal(valueFor({ firstName: { value: 'Ada' } }, 'fullName'), null);
  assert.equal(valueFor({ lastName: { value: 'Lovelace' } }, 'fullName'), null);
  assert.equal(valueFor({}, 'phone'), null);
  assert.equal(valueFor(f, 'workAuth'), null);
});

test('the seven new keys round-trip like any other', () => {
  const dir = mkdtempSync(join(tmpdir(), 'answers-seven-'));
  const vals = {
    workedHereBefore: 'No', relativesHere: 'No', driversLicence: 'Yes, full class 5',
    willTravel: 'Yes, up to 25%', onsiteDays: '3', commute: 'About 40 minutes by transit',
    accommodations: 'None needed',
  };
  for (const [k, v] of Object.entries(vals)) writeAnswer(dir, k, v);
  const fields = readAnswers(dir).fields;
  for (const [k, v] of Object.entries(vals)) assert.equal(valueFor(fields, k), v, k);
});
