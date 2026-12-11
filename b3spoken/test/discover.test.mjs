import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discover } from '../src/scan/discover.mjs';
import { SOURCES } from '../src/scan/sources/index.mjs';

const refuse = async () => { throw new Error('no network in tests'); };
async function run(jobs, opts = {}) {
  const real = SOURCES.ashby.fetchJobs;
  SOURCES.ashby.fetchJobs = async () => jobs;
  try { return await discover([{ name: 'Fakeco Systems', sector: 'tech' }], { get: refuse, ...opts }); }
  finally { SOURCES.ashby.fetchJobs = real; }
}
const job = (location, countries) => ({ id: location, title: 'Dev', location, countries, canada: countries.includes('CA') });

test('a UK-only employer board is kept, and the country is recorded', async () => {
  const { found, missing } = await run([job('London, UK', ['GB'])]);
  assert.equal(missing.length, 0);
  assert.equal(found[0].source, 'ashby');
  assert.deepEqual(found[0].countries, ['GB']);
});
test('a board with no jobs in any picked country is rejected', async () => {
  const { found, missing } = await run([job('Austin, TX', [])]);
  assert.equal(found.length, 0);
  assert.equal(missing.length, 1);
});
test('the picked countries narrow the gate', async () => {
  const { found } = await run([job('London, UK', ['GB'])], { countries: ['CA'] });
  assert.equal(found.length, 0);
  const both = await run([job('Toronto, ON', ['CA']), job('London, UK', ['GB'])]);
  assert.deepEqual(both.found[0].countries, ['CA', 'GB']);
});

test('every seed and every catalog employer carries a country the build knows', async () => {
  const { readFileSync } = await import('node:fs');
  const { COUNTRIES } = await import('../src/scan/country.mjs');
  const read = f => JSON.parse(readFileSync(new URL(`../catalog/${f}.json`, import.meta.url), 'utf8'));
  for (const s of read('seeds').seeds) assert.ok(COUNTRIES.includes(s.country), `seed ${s.name}`);
  for (const e of read('employers').employers) assert.ok(COUNTRIES.includes(e.country), `employer ${e.name}`);
  assert.ok(read('seeds').seeds.some(s => s.country === 'GB'));
  const emp = read('employers').employers;
  assert.deepEqual(emp.filter(e => ['CAE', 'PwC Canada'].includes(e.name)).map(e => e.homeCountry), ['CA', 'CA']);
  assert.equal(emp.filter(e => e.homeCountry).length, 22);
});
