import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KEYS, NEVER_STORED, cleanAnswers, readAnswers, writeAnswer } from '../src/helper/apply/answers.mjs';

const entry = value => ({ value, updatedAt: '2026-11-26T00:00:00.000Z', source: 'test' });
const tmp = () => mkdtempSync(join(tmpdir(), 'b3-answers-'));

test('KEYS and NEVER_STORED are frozen and never overlap', () => {
  assert.ok(Object.isFrozen(KEYS) && Object.isFrozen(NEVER_STORED));
  assert.equal(KEYS.length, 18);
  assert.equal(NEVER_STORED.length, 14);
  for (const k of NEVER_STORED) assert.ok(!KEYS.includes(k), k);
});

test('cleanAnswers drops a key outside KEYS silently', () => {
  const out = cleanAnswers({ fields: { firstName: entry('Ada'), favouriteColour: entry('green'), __proto__: entry('x') } });
  assert.deepEqual(Object.keys(out.fields), ['firstName']);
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

test('writeAnswer with an empty value clears that answer', () => {
  const dir = tmp();
  try {
    writeAnswer(dir, 'city', 'Burnaby', 'form');
    writeAnswer(dir, 'city', '  ', 'form');
    assert.deepEqual(readAnswers(dir), { fields: {} });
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
