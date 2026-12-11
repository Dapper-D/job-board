// The daily scan writes one pool per country. pool.json.gz stays Canada, with canada:true, for every installed copy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { writePools, checkCountries, previousReport } from '../src/scan/daily.mjs';
import { checkPool } from '../src/helper/pool.mjs';

const job = (id, countries, extra = {}) => ({ id, title: 't' + id, company: 'c', source: 'greenhouse', url: 'https://x/' + id, description: 'd', countries, canada: countries.includes('CA'), ...extra });
const many = (n, countries, prefix) => Array.from({ length: n }, (_, i) => job(prefix + i, countries));
const write = pool => {
  const out = mkdtempSync(join(tmpdir(), 'daily-'));
  const r = writePools(pool, { out, generatedAt: '2026-12-10T00:00:00.000Z', attribution: [], counts: { uniqueJobs: pool.length } });
  return { out, ...r };
};
const read = (out, gzName, metaName) => checkPool(readFileSync(join(out, gzName)), JSON.parse(readFileSync(join(out, metaName), 'utf8')));

test('a written CA pool still satisfies an 0.1.22 helper', () => {
  const { out } = write([job('a', ['CA'])]);
  const pool = read(out, 'pool.json.gz', 'pool-meta.json');
  assert.equal(pool.jobs[0].canada, true);
  assert.equal(pool.jobs[0].country, 'CA');
  assert.equal(pool.canada, undefined);
  const meta = JSON.parse(readFileSync(join(out, 'pool-meta.json'), 'utf8'));
  assert.equal(meta.version, 1);
  assert.equal(meta.country, 'CA');
  assert.equal(meta.count, 1);
});

test('canada is set from countries at write time, not inherited from the record', () => {
  const { out } = write([job('a', ['CA'], { canada: false })]);
  assert.equal(read(out, 'pool.json.gz', 'pool-meta.json').jobs[0].canada, true);
});

test('a job with no country is in no pool', () => {
  const { out, countsByCountry } = write([job('a', ['CA']), job('b', [])]);
  assert.deepEqual(countsByCountry, { CA: 1 });
  assert.deepEqual(readdirSync(out).sort(), ['pool-meta.json', 'pool.json.gz']);
});

test('a job in two countries is in both pools', () => {
  const { out, countsByCountry } = write([job('a', ['CA', 'GB']), job('b', ['GB'])]);
  assert.deepEqual(countsByCountry, { CA: 1, GB: 2 });
  const gb = read(out, 'pool-GB.json.gz', 'pool-meta-GB.json');
  assert.deepEqual(gb.jobs.map(j => j.id).sort(), ['a', 'b']);
  assert.ok(gb.jobs.every(j => j.country === 'GB'));
  assert.equal(JSON.parse(readFileSync(join(out, 'pool-meta-GB.json'), 'utf8')).country, 'GB');
  assert.deepEqual(read(out, 'pool.json.gz', 'pool-meta.json').jobs.map(j => j.id), ['a']);
});

test('a thin country does not stop the others publishing', () => {
  const { out, countsByCountry } = write([...many(5000, ['CA'], 'c'), ...many(3, ['GB'], 'g')]);
  assert.deepEqual(countsByCountry, { CA: 5000, GB: 3 });
  assert.ok(existsSync(join(out, 'pool-GB.json.gz')));
  const r = checkCountries(countsByCountry, {});
  assert.deepEqual(r.failures, []);
});

test('a country that loses most of yesterday’s jobs fails the run', () => {
  const r = checkCountries({ CA: 40 }, { CA: 5000 });
  assert.equal(r.failures.length, 1);
  assert.match(r.failures[0], /CA/);
  assert.deepEqual(checkCountries({ CA: 2400 }, { CA: 5000 }).failures.length, 1); // lost more than half
  assert.deepEqual(checkCountries({ CA: 2600 }, { CA: 5000 }).failures, []);
});

test('a country that goes missing entirely fails when it had a real baseline yesterday', () => {
  assert.equal(checkCountries({ CA: 5000 }, { CA: 5000, GB: 400 }).failures.length, 1);
});

test('a country under the baseline floor halving warns and does not fail, so a thin country cannot block Canada', () => {
  for (const [today, yesterday] of [[{ CA: 5000, GB: 20 }, { CA: 5000, GB: 42 }], [{ CA: 5000 }, { CA: 5000, GB: 1 }], [{ CA: 5000 }, { CA: 5000, GB: 40 }]]) {
    const r = checkCountries(today, yesterday);
    assert.deepEqual(r.failures, []);
    assert.match(r.warnings.join('|'), /GB/);
  }
});

test('an above-floor country halving still fails, at exactly the floor', () => {
  assert.equal(checkCountries({ CA: 5000, GB: 40 }, { CA: 5000, GB: 100 }).failures.length, 1);
  assert.deepEqual(checkCountries({ CA: 5000, GB: 50 }, { CA: 5000, GB: 100 }).failures, []); // exactly half is not more than half
});

test('Canada\'s floor fires whatever the baseline, and its own warning threshold is separate', () => {
  assert.equal(checkCountries({ CA: 99 }, { CA: 5000 }).failures.length, 1);
  assert.equal(checkCountries({ CA: 99 }, { CA: 150 }).failures.length, 1);
  assert.equal(checkCountries({ CA: 5000, GB: 99 }, {}, { warnBelow: 500 }).failures.length, 0);
  assert.equal(checkCountries({ CA: 90 }, {}, { canadaFloor: 50 }).failures.length, 0);
});

test('an unreadable baseline skips the half-loss check loudly, keeps Canada\'s floor, and does not fail by itself', () => {
  const r = checkCountries({ CA: 150, GB: 10 }, { CA: 11381, GB: 5000 }, { baselineUnreadable: true });
  assert.deepEqual(r.failures, []);
  assert.match(r.warnings[0], /could not be read/);
  assert.equal(checkCountries({ CA: 50 }, {}, { baselineUnreadable: true }).failures.length, 1);
});

test('previousReport: a missing report is an empty baseline, a failed read is marked and logged', async () => {
  const logs = [], log = m => logs.push(m);
  assert.deepEqual(await previousReport(undefined, 'o/r', { get: async () => ({ ok: false, status: 404 }), log }), {});
  assert.deepEqual(await previousReport(undefined, 'o/r', { get: async () => ({ ok: true, json: async () => ({ countsByCountry: { CA: 5 } }) }), log }), { countsByCountry: { CA: 5 } });
  assert.deepEqual(logs, []);
  assert.deepEqual(await previousReport(undefined, 'o/r', { get: async () => { throw new Error('ECONNRESET'); }, log }), { unreadable: true });
  assert.deepEqual(await previousReport(undefined, 'o/r', { get: async () => ({ ok: false, status: 503 }), log }), { unreadable: true });
  assert.equal(logs.length, 2);
  assert.match(logs[0], /could not read yesterday's report.json \(ECONNRESET\)/);
});

test('a country seen for the first time has no baseline and does not fail the run', () => {
  assert.deepEqual(checkCountries({ CA: 5000, GB: 3 }, { CA: 5000 }).failures, []);
});

test('Canada keeps the absolute floor of 100 even with no baseline', () => {
  assert.equal(checkCountries({ CA: 50 }, {}).failures.length, 1);
  assert.equal(checkCountries({ CA: 50 }, undefined).failures.length, 1);
});

test('Canada is always checked: absent from both maps is a failure, with or without a readable baseline', () => {
  assert.match(checkCountries({ GB: 300 }, {}).failures[0], /CA has 0 jobs/);
  assert.equal(checkCountries({ GB: 300 }, undefined).failures.length, 1);
  assert.match(checkCountries({}, {}, { baselineUnreadable: true }).failures[0], /CA has 0 jobs/);
  assert.equal(checkCountries({ GB: 300 }, { CA: 5000, GB: 300 }).failures.length, 1);
});

test('a country other than Canada that is in neither map produces nothing', () => {
  assert.deepEqual(checkCountries({ CA: 5000 }, { CA: 5000 }), { failures: [], warnings: [] });
  assert.deepEqual(checkCountries({ CA: 5000, GB: 300 }, { CA: 5000 }).failures, []);
});
