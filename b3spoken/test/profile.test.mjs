import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanProfile, countryIn, AUTH_BY_COUNTRY } from '../src/helper/profile.mjs';

test('an old profile becomes a one-country profile with the same filters', () => {
  const out = cleanProfile({ province: 'MB', remote: 'yes', workAuth: 'study-permit',
                             workAuthLine: 'Study permit, eligible to work part-time',
                             payFloor: 22, payFloorUnit: 'hour', payGoal: 61000, payGoalUnit: 'year', done: true });
  assert.equal(out.countries.length, 1);
  const ca = countryIn(out, 'CA');
  assert.deepEqual(ca.regions, ['MB']);
  assert.equal(ca.mode, 'any');            // 'yes' meant remote allowed, not required
  assert.equal(ca.workAuth, 'study-permit');
  assert.equal(ca.workAuthLine, 'Study permit, eligible to work part-time');
  assert.equal(ca.payFloor, 22);
  assert.equal(ca.payFloorUnit, 'hour');
  assert.equal(ca.payGoal, 61000);
  assert.equal(ca.payGoalUnit, 'year');
  assert.equal(ca.currency, 'CAD');
  assert.equal(out.done, true);
});
test("remote 'only' becomes remote mode, remote 'no' becomes onsite", () => {
  assert.equal(countryIn(cleanProfile({ remote: 'only' }), 'CA').mode, 'remote');
  assert.equal(countryIn(cleanProfile({ remote: 'no'   }), 'CA').mode, 'onsite');
});
test('an old profile with no province means the whole country', () => {
  assert.deepEqual(countryIn(cleanProfile({ remote: 'yes' }), 'CA').regions, []);
});
test('the old top-level keys are gone', () => {
  const out = cleanProfile({ province: 'BC', remote: 'only', workAuth: 'citizen', payFloor: 1, payGoal: 2 });
  for (const k of ['province', 'remote', 'workAuth', 'workAuthLine', 'payFloor', 'payGoal']) assert.equal(k in out, false, k);
});
test('two countries each keep their own rules', () => {
  const out = cleanProfile({ countries: [
    { code: 'CA', mode: 'remote', regions: ['MB'], payFloor: 61000, payFloorUnit: 'year', currency: 'CAD', workAuth: 'needs-sponsorship' },
    { code: 'GB', mode: 'hybrid', regions: ['LDN'], payFloor: 55000, payFloorUnit: 'year', currency: 'GBP', workAuth: 'citizen' },
  ]});
  assert.equal(countryIn(out, 'GB').workAuth, 'citizen');
  assert.equal(countryIn(out, 'CA').workAuth, 'needs-sponsorship');
  assert.equal(countryIn(out, 'GB').currency, 'GBP');
  assert.equal(countryIn(out, 'CA').currency, 'CAD');
});
test('junk is dropped, not kept', () => {
  const out = cleanProfile({ countries: [
    { code: 'ZZ' }, { code: 'GB', mode: 'teleport', regions: ['BC', 'LDN'], workAuth: 'study-permit' } ]});
  assert.equal(out.countries.length, 1);
  assert.equal(countryIn(out, 'GB').mode, 'any');
  assert.deepEqual(countryIn(out, 'GB').regions, ['LDN']);
  assert.equal(countryIn(out, 'GB').workAuth, '');
});
test('a UK authority is not valid for Canada either, and "UK" is not a code', () => {
  const out = cleanProfile({ countries: [{ code: 'CA', workAuth: 'settled' }, { code: 'UK' }] });
  assert.equal(out.countries.length, 1);
  assert.equal(countryIn(out, 'CA').workAuth, '');
});
test('a currency belonging to another country falls back to its own', () => {
  const out = cleanProfile({ countries: [{ code: 'GB', currency: 'CAD' }, { code: 'CA', currency: 'GBP' }] });
  assert.equal(countryIn(out, 'GB').currency, 'GBP');
  assert.equal(countryIn(out, 'CA').currency, 'CAD');
});
test('an explicit countries list is not overwritten by old keys, and a duplicate code keeps the first', () => {
  const out = cleanProfile({ province: 'BC', countries: [{ code: 'GB' }, { code: 'GB', mode: 'remote' }] });
  assert.equal(out.countries.length, 1);
  assert.equal(countryIn(out, 'GB').mode, 'any');
  assert.equal(countryIn(out, 'CA'), undefined);
});
test('a blank profile has no countries; a cleaned profile cleans to itself', () => {
  assert.deepEqual(cleanProfile({ countries: [] }).countries, []);
  const once = cleanProfile({ province: 'ON', remote: 'only', workAuth: 'citizen', done: true });
  assert.deepEqual(cleanProfile(once), once);
});
test('the vocabularies', () => {
  assert.deepEqual(AUTH_BY_COUNTRY.CA, ['citizen', 'permanent-resident', 'open-work-permit', 'employer-permit', 'study-permit', 'needs-sponsorship']);
  assert.deepEqual(AUTH_BY_COUNTRY.GB, ['citizen', 'settled', 'pre-settled', 'skilled-worker', 'graduate-visa', 'needs-sponsorship']);
});

test('a profile with no set-aside list reads as an empty one', () => {
  assert.deepEqual(cleanProfile({ countries: [{ code: 'CA' }] }).setAside, []);
});
test('a set-aside country keeps its answers', () => {
  const p = cleanProfile({ countries: [{ code: 'CA' }], setAside: [{ code: 'GB', mode: 'remote', payFloor: 30000, payFloorUnit: 'year', workAuth: 'citizen' }] });
  assert.deepEqual(p.setAside.map(c => c.code), ['GB']);
  assert.equal(p.setAside[0].mode, 'remote');
  assert.equal(p.setAside[0].payFloor, 30000);
  assert.equal(p.setAside[0].workAuth, 'citizen');
});
test('a country in both lists is active, once', () => {
  const p = cleanProfile({ countries: [{ code: 'GB', mode: 'remote' }], setAside: [{ code: 'GB', mode: 'any' }] });
  assert.deepEqual(p.countries.map(c => c.code), ['GB']);
  assert.deepEqual(p.setAside, []);
  assert.equal(p.countries[0].mode, 'remote');
});
test('an unknown code is dropped from the set-aside list too', () => {
  assert.deepEqual(cleanProfile({ countries: [{ code: 'CA' }], setAside: [{ code: 'ZZ' }] }).setAside, []);
});
test('an old profile with no countries key still migrates, with an empty set-aside list', () => {
  const p = cleanProfile({ province: 'BC', remote: 'yes' });
  assert.deepEqual(p.countries.map(c => c.code), ['CA']);
  assert.deepEqual(p.setAside, []);
});
