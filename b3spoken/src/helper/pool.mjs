// Downloads the daily job pool from the public job-pool release and checks it before use:
//   1. pool-meta.json gives the size and SHA-256 of pool.json.gz.
//   2. pool.json.gz must match both exactly, or it is thrown away and the last good copy is kept.
// Only github.com and GitHub's own download hosts are allowed; nothing about the person is sent.
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { request } from '../scan/http.mjs';
import { poolFiles } from '../scan/country.mjs';
import { readJson, writeJson, writeBytes, ensureDir } from './paths.mjs';

export const RELEASE = 'https://github.com/Dapper-D/job-board/releases/download/job-pool';
const HOSTS = ['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com'];
const MAX_POOL_BYTES = 80 * 1024 * 1024;

const sha256 = buf => createHash('sha256').update(buf).digest('hex');

// Checks a downloaded pool against its meta. Returns the parsed pool or throws with a plain reason.
export function checkPool(gz, meta) {
  if (!meta || meta.version !== 1 || !/^[0-9a-f]{64}$/.test(meta.sha256 || '')) throw new Error('the pool description is missing or unreadable');
  if (gz.length !== meta.bytes) throw new Error(`the pool is ${gz.length} bytes but should be ${meta.bytes}`);
  if (sha256(gz) !== meta.sha256) throw new Error('the pool does not match its SHA-256 checksum');
  const pool = JSON.parse(gunzipSync(gz, { maxOutputLength: 400 * 1024 * 1024 }).toString('utf8'));
  if (pool.version !== 1 || !Array.isArray(pool.jobs)) throw new Error('the pool has an unknown format');
  return pool;
}

// One country's pool: exactly the single-country download and check this file has always done.
async function updateOne(dir, country, { release, get, log, onCountry = () => {} }) {
  const { pool, meta: metaName } = poolFiles(country);
  const metaFile = join(dir, metaName), poolFile = join(dir, pool);
  const have = readJson(metaFile, null);
  const meta = (await get(`${release}/${metaName}`, { allow: HOSTS, parse: 'json', gapMs: 0 })).json;
  if (have && meta?.sha256 === have.sha256 && existsSync(poolFile)) {
    log(`job pool ${country} is already up to date`);
    return { updated: false, meta: have };
  }
  if (!meta || !(meta.bytes > 0) || meta.bytes > MAX_POOL_BYTES) throw new Error('the pool description is missing or unreadable');
  onCountry(country); // the small description said a new pool exists: its bytes are about to come down
  const r = await get(`${release}/${pool}`, { allow: HOSTS, parse: 'buffer', gapMs: 0, maxBytes: MAX_POOL_BYTES, timeoutMs: 120_000, accept: 'application/octet-stream' });
  checkPool(r.buffer, meta); // throws before anything is saved
  writeBytes(poolFile, r.buffer);
  writeJson(metaFile, meta);
  log(`job pool ${country} updated: ${meta.count} jobs from ${meta.generatedAt}`);
  return { updated: true, meta };
}

// Fetches one pool per country. One country failing never stops the others: its last good copy stays, and the
// reason comes back in `errors` for the caller to show. Returns { updated, metas, errors }, each keyed by country code.
// get(url, opts) is injectable for tests; by default it is the safe HTTP client.
// onCountry(code) is called just before a country's pool is downloaded, and not at all for one that is already
// current, so a caller can say which download is under way.
export async function updatePool(dir, { countries = ['CA'], release = RELEASE, get = request, log = () => {}, onCountry = () => {} } = {}) {
  ensureDir(dir);
  const updated = {}, metas = {}, errors = {};
  for (const country of countries) {
    try {
      const r = await updateOne(dir, country, { release, get, log, onCountry });
      updated[country] = r.updated; metas[country] = r.meta;
    } catch (e) {
      updated[country] = false; errors[country] = e.message || String(e);
      const have = readJson(join(dir, poolFiles(country).meta), null);
      if (have) metas[country] = have;
    }
  }
  return { updated, metas, errors };
}

// Reads each saved pool, checking it again (the file could have been changed on disk). A country whose pool is
// missing or fails the check is left out; null when none loads. A job listed in two pools appears once.
export function loadPool(dir, countries = ['CA']) {
  const metas = {}, seen = new Set(), jobs = [];
  for (const country of countries) {
    const files = poolFiles(country);
    const meta = readJson(join(dir, files.meta), null), poolFile = join(dir, files.pool);
    if (!meta || !existsSync(poolFile)) continue;
    try {
      const pool = checkPool(readFileSync(poolFile), meta);
      metas[country] = meta;
      for (const j of pool.jobs) if (!seen.has(j.id)) { seen.add(j.id); jobs.push(j); }
    } catch { /* this country only */ }
  }
  return Object.keys(metas).length ? { metas, jobs } : null;
}
