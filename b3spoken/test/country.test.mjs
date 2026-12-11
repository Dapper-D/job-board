import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COUNTRIES, countriesOf, poolFiles } from '../src/scan/country.mjs';
import { isCanada, makeJob } from '../src/scan/job.mjs';

test('a country is listed only on positive evidence', () => {
  assert.deepEqual(countriesOf('Toronto, Canada'), ['CA']);
  assert.deepEqual(countriesOf('Vancouver, BC'), ['CA']);
  assert.deepEqual(countriesOf('London, United Kingdom'), ['GB']);
  assert.deepEqual(countriesOf('Edinburgh, Scotland'), ['GB']);
  assert.deepEqual(countriesOf('Reading, Berkshire'), ['GB']);   // county: one country only
  assert.deepEqual(countriesOf('Manchester, M1 4BT'), ['GB']);   // postcode shape
  assert.deepEqual(countriesOf('Toronto, M5V 2T6'), ['CA']);     // postcode shape
  assert.deepEqual(countriesOf('Austin, TX'), []);
  assert.deepEqual(countriesOf('Remote'), []);
  assert.deepEqual(countriesOf(''), []);
  assert.deepEqual(COUNTRIES, ['CA', 'GB']);
});
test('a bare ambiguous city belongs to nobody', () => {
  for (const loc of ['London', 'Surrey', 'Cambridge', 'Richmond', 'Hamilton', 'Windsor', 'Kingston', 'Halifax'])
    assert.deepEqual(countriesOf(loc), [], loc);
});
test('Walmart writes the country as (CAN)', () => {
  assert.deepEqual(countriesOf('(CAN) NS HALIFAX 03636 WM SUPERCENTER'), ['CA']);
});
test('a part that names another country is not read for Canadian city names', () => {
  assert.deepEqual(countriesOf('Halifax, West Yorkshire'), ['GB']);
  assert.deepEqual(countriesOf('Ontario, CA, United States'), []);
  assert.deepEqual(countriesOf('Vancouver, WA'), []);
});
test('a posting open in two countries is in both — this is ruling R1', () => {
  assert.deepEqual(countriesOf('London, UK / Toronto, ON'), ['CA', 'GB']);
  assert.deepEqual(countriesOf('Remote (Canada, United Kingdom, United States)', true), ['CA', 'GB']);
  assert.deepEqual(countriesOf('Remote / Vancouver, BC'), ['CA']);
});
test('remote-anywhere belongs to nobody until a person picks it', () => {
  assert.deepEqual(countriesOf('Remote - Anywhere', true), []);
  // Live defect: both were isCanada === true on the strength of "Worldwide" while naming nothing Canadian.
  assert.deepEqual(countriesOf('Greece / Finland / Sweden / United Kingdom / Ireland / Remote - Europe / Remote / Remote, Worldwide', true), ['GB']);
  assert.deepEqual(countriesOf('Wales / Remote, Worldwide / Remote - Europe / Remote / Remote (Anywhere)', true), ['GB']);
});
test('isCanada keeps its remote-anywhere branch; countriesOf does not have one', () => {
  assert.equal(isCanada('Remote - Anywhere', true), true);
  assert.equal(isCanada('Remote - Anywhere', false), false);
  assert.equal(isCanada('Remote - Anywhere, United States', true), false);
  assert.equal(isCanada('Toronto, ON'), true);
  assert.equal(isCanada('London, United Kingdom'), false);
});
test('makeJob records countries, and canada stays true for a Canadian job', () => {
  const base = { source: 't', company: 'Acme', title: 'Dev', url: 'https://example.com/1' };
  const ca = makeJob({ ...base, location: 'Toronto, ON' });
  assert.deepEqual(ca.countries, ['CA']);
  assert.equal(ca.canada, true);
  const gb = makeJob({ ...base, location: 'Leeds, West Yorkshire' });
  assert.deepEqual(gb.countries, ['GB']);
  assert.equal(gb.canada, false);
  const both = makeJob({ ...base, location: 'London, UK / Toronto, ON' });
  assert.deepEqual(both.countries, ['CA', 'GB']);
  assert.equal(both.canada, true);
  assert.deepEqual(makeJob({ ...base, location: 'Austin, TX' }).countries, []);
  assert.deepEqual(makeJob({ ...base, location: 'Austin, TX', countries: ['GB'] }).countries, ['GB']);
});
test('the Canadian pool filenames do not change', () => {
  assert.deepEqual(poolFiles('CA'), { pool: 'pool.json.gz', meta: 'pool-meta.json' });
  assert.deepEqual(poolFiles('GB'), { pool: 'pool-GB.json.gz', meta: 'pool-meta-GB.json' });
});
