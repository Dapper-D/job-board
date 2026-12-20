// The helper downloads one pool per country it is set to, and one country failing leaves the others alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { updatePool, loadPool, RELEASE } from '../src/helper/pool.mjs';

const tmp = () => mkdtempSync(join(tmpdir(), 'b3-pool-'));
const make = jobs => {
  const gz = gzipSync(JSON.stringify({ version: 1, jobs }));
  return { gz, meta: { version: 1, count: jobs.length, generatedAt: '2026-12-10T10:00:00Z', bytes: gz.length, sha256: createHash('sha256').update(gz).digest('hex') } };
};
const ca = make([{ id: 'c1', countries: ['CA'], canada: true }, { id: 'both', countries: ['CA', 'GB'], canada: true }]);
const gb = make([{ id: 'g1', countries: ['GB'] }, { id: 'both', countries: ['CA', 'GB'] }]);
const files = { 'pool-meta.json': ca.meta, 'pool.json.gz': ca.gz, 'pool-meta-GB.json': gb.meta, 'pool-GB.json.gz': gb.gz };
// A get() stub that records every URL and answers from `files`; a name in `missing` throws like a 404.
const stub = (missing = []) => {
  const urls = [];
  const get = async url => {
    urls.push(url);
    const name = url.slice(RELEASE.length + 1);
    if (missing.includes(name) || !(name in files)) throw Object.assign(new Error(`HTTP 404 for ${name}`), { code: 'HTTP_404' });
    return name.endsWith('.json') ? { json: files[name] } : { buffer: files[name] };
  };
  return { get, urls };
};

test('a helper set to one country fetches one pool', async () => {
  const { get, urls } = stub(); const dir = tmp();
  const r = await updatePool(dir, { countries: ['CA'], get });
  assert.deepEqual(urls.map(u => u.slice(RELEASE.length + 1)).sort(), ['pool-meta.json', 'pool.json.gz']);
  assert.deepEqual(r.updated, { CA: true });
  assert.deepEqual(Object.keys(r.metas), ['CA']);
});

test('a helper set to two countries fetches both, each saved under its own name', async () => {
  const { get } = stub(); const dir = tmp();
  const r = await updatePool(dir, { countries: ['CA', 'GB'], get });
  assert.deepEqual(r.updated, { CA: true, GB: true });
  const again = await updatePool(dir, { countries: ['CA', 'GB'], get });
  assert.deepEqual(again.updated, { CA: false, GB: false }); // same checksums: no second download
  const loaded = loadPool(dir, ['CA', 'GB']);
  assert.deepEqual(Object.keys(loaded.metas), ['CA', 'GB']);
  assert.deepEqual(loaded.jobs.map(j => j.id).sort(), ['both', 'c1', 'g1']); // a job in both pools is listed once
  assert.deepEqual(loadPool(dir, ['GB']).jobs.map(j => j.id).sort(), ['both', 'g1']);
});

test('one country failing leaves the other intact and does not throw', async () => {
  const dir = tmp();
  const r = await updatePool(dir, { countries: ['CA', 'GB'], get: stub(['pool-meta-GB.json']).get });
  assert.deepEqual(r.updated, { CA: true, GB: false });
  assert.match(r.errors.GB, /404/);
  assert.equal(r.errors.CA, undefined);
  assert.deepEqual(Object.keys(loadPool(dir, ['CA', 'GB']).metas), ['CA']); // GB has nothing yet; Canada is whole
});

test('a failed download keeps that country’s last good copy', async () => {
  const dir = tmp();
  await updatePool(dir, { countries: ['CA', 'GB'], get: stub().get });
  const bad = Buffer.from(gb.gz); bad[bad.length - 5] ^= 1;
  const newer = make([{ id: 'g2', countries: ['GB'] }]);
  const get = async url => {
    const name = url.slice(RELEASE.length + 1);
    if (name === 'pool-meta-GB.json') return { json: newer.meta };
    if (name === 'pool-GB.json.gz') return { buffer: Buffer.alloc(newer.gz.length) }; // right size, wrong bytes
    return stub().get(url);
  };
  const r = await updatePool(dir, { countries: ['CA', 'GB'], get });
  assert.match(r.errors.GB, /SHA-256/);
  assert.equal(r.metas.GB.sha256, gb.meta.sha256); // reported as the old copy
  assert.deepEqual(loadPool(dir, ['GB']).jobs.map(j => j.id).sort(), ['both', 'g1']);
});

test('a tampered pool file is dropped for that country only', () => {
  const dir = tmp();
  writeFileSync(join(dir, 'pool.json.gz'), ca.gz); writeFileSync(join(dir, 'pool-meta.json'), JSON.stringify(ca.meta));
  writeFileSync(join(dir, 'pool-GB.json.gz'), Buffer.from('tampered')); writeFileSync(join(dir, 'pool-meta-GB.json'), JSON.stringify(gb.meta));
  assert.deepEqual(Object.keys(loadPool(dir, ['CA', 'GB']).metas), ['CA']);
  assert.equal(loadPool(dir, ['GB']), null);
});

test('onCountry is called for each country just before its pool downloads, after its description', async () => {
  const events = [];
  const { get } = stub();
  const spy = async url => { events.push(`get ${url.slice(RELEASE.length + 1)}`); return get(url); };
  await updatePool(tmp(), { countries: ['CA', 'GB'], get: spy, onCountry: c => events.push(`on ${c}`) });
  assert.ok(events.indexOf('on CA') > events.indexOf('get pool-meta.json') && events.indexOf('on CA') < events.indexOf('get pool.json.gz'));
  assert.ok(events.indexOf('on GB') > events.indexOf('get pool-meta-GB.json') && events.indexOf('on GB') < events.indexOf('get pool-GB.json.gz'));
});

test('onCountry is not called for a pool that is already current (an ordinary refresh)', async () => {
  const dir = tmp(), { get } = stub();
  await updatePool(dir, { countries: ['CA', 'GB'], get });
  const called = [];
  await updatePool(dir, { countries: ['CA', 'GB'], get, onCountry: c => called.push(c) });
  assert.deepEqual(called, []);
  // one new pool among current ones: only that country is named
  const fresh = make([{ id: 'g2', countries: ['GB'] }]);
  const get2 = async (url, o) => url.endsWith('pool-meta-GB.json') ? { json: fresh.meta } : url.endsWith('pool-GB.json.gz') ? { buffer: fresh.gz } : get(url, o);
  const only = [];
  await updatePool(dir, { countries: ['CA', 'GB'], get: get2, onCountry: c => only.push(c) });
  assert.deepEqual(only, ['GB']);
});
