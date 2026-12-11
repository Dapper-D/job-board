import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanProfile, countryIn, AUTH_BY_COUNTRY } from '../src/helper/profile.mjs';

test('an old profile becomes a one-country profile with the same filters', () => {
  const out = cleanProfile({ province: 'BC', remote: 'yes', workAuth: 'open-work-permit',
                             workAuthLine: 'Open work permit, no sponsorship needed',
                             payFloor: 35, payFloorUnit: 'hour', payGoal: 100000, payGoalUnit: 'year', done: true });
  assert.equal(out.countries.length, 1);
  const ca = countryIn(out, 'CA');
  assert.deepEqual(ca.regions, ['BC']);
  assert.equal(ca.mode, 'any');            // 'yes' meant remote allowed, not required
  assert.equal(ca.workAuth, 'open-work-permit');
  assert.equal(ca.workAuthLine, 'Open work permit, no sponsorship needed');
  assert.equal(ca.payFloor, 35);
  assert.equal(ca.payFloorUnit, 'hour');
  assert.equal(ca.payGoal, 100000);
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
    { code: 'CA', mode: 'remote', regions: ['BC'], payFloor: 100000, payFloorUnit: 'year', currency: 'CAD', workAuth: 'needs-sponsorship' },
    { code: 'GB', mode: 'hybrid', regions: ['LDN'], payFloor: 55000, payFloorUnit: 'year', currency: 'GBP', workAuth: 'citizen' },
  ]});
  assert.equal(countryIn(out, 'GB').workAuth, 'citizen');
  assert.equal(countryIn(out, 'CA').workAuth, 'needs-sponsorship');
  assert.equal(countryIn(out, 'GB').currency, 'GBP');
  assert.equal(countryIn(out, 'CA').currency, 'CAD');
});
test('junk is dropped, not kept', () => {
  const out = cleanProfile({ countries: [
    { code: 'ZZ' }, { code: 'GB', mode: 'teleport', regions: ['BC', 'LDN'], workAuth: 'open-work-permit' } ]});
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
