import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discover } from '../src/scan/discover.mjs';
import { SOURCES } from '../src/scan/sources/index.mjs';

const refuse = async () => { throw new Error('no network in tests'); };
// Every board the name guesses can reach is stubbed: nothing here may touch the network, and a real company that
// happens to answer to "Fakeco Systems" must not change the result.
const GUESSED = ['ashby', 'lever', 'smartrecruiters'];
async function run(jobs, opts = {}) {
  const real = Object.fromEntries(GUESSED.map(k => [k, SOURCES[k].fetchJobs]));
  SOURCES.ashby.fetchJobs = async () => jobs;
  SOURCES.lever.fetchJobs = SOURCES.smartrecruiters.fetchJobs = async () => { throw new Error('no network in tests'); };
  try { return await discover([{ name: 'Fakeco Systems', sector: 'tech' }], { get: refuse, ...opts }); }
  finally { for (const k of GUESSED) SOURCES[k].fetchJobs = real[k]; }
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
  // homeCountry hands an employer's own country to a job that came back with no country at all, so it is set on
  // purpose and counted here: a board that quietly gains one starts claiming jobs it has no evidence for.
  assert.deepEqual(emp.filter(e => e.homeCountry === 'GB').map(e => e.name).sort(),
    ['Beauhurst', 'Deliveroo', 'Form3', 'GoCardless', 'Graphcore', 'Isomorphic Labs', 'Man Group', 'Monzo', 'Ocado Group', 'Winton']);
  assert.equal(emp.filter(e => e.homeCountry === 'CA').length, 22);
  assert.equal(emp.filter(e => e.homeCountry).length, 32);
});

test('the careers-page path reads pages through the injected get, never the network', async () => {
  const seen = [];
  const get = async url => { seen.push(url); return { text: url.endsWith('/robots.txt') ? '' : '<a href="https://boards.greenhouse.io/fakeco">Open roles</a>' }; };
  const { found } = await discover([{ name: 'Fakeco', domain: 'fakeco.invalid', careers: 'https://fakeco.invalid/careers' }], { get });
  assert.equal(found.length, 1);
  assert.deepEqual([found[0].source, found[0].target], ['greenhouse', { board: 'fakeco' }]);
  assert.match(found[0].how, /link on https:\/\/fakeco\.invalid\/careers/);
  assert.ok(seen.some(u => u.endsWith('/robots.txt')) && seen.every(u => u.startsWith('https://fakeco.invalid/')), 'robots.txt and the page both went through get');
});
