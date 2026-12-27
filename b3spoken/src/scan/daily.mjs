// The daily shared scan (step 2). Reads every employer and job site, keeps jobs in Canada,
// cross-checks job-site jobs against the employer's own board (unconfirmed ones are dropped), removes duplicates,
// and writes the job pool that everyone's helper downloads:
//   out/pool.json.gz   Canada's jobs (gzip JSON); the name and the canada:true flag are what every installed copy reads
//   out/pool-meta.json count, time, size and SHA-256 of pool.json.gz, so the helper can check what it downloaded
//   out/pool-<CC>.json.gz, out/pool-meta-<CC>.json   the same for each other country (poolFiles in country.mjs)
//   out/report.json    what worked, what failed, what was dropped and why
//   node src/scan/daily.mjs --employers catalog/employers.json --out out
import { readFileSync, writeFileSync, mkdirSync, appendFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { scanEmployers, dedupe } from './scan.mjs';
import { verifyFeedJobs } from './verify.mjs';
import { SOURCES } from './sources/index.mjs';
import { discover, norm as nameKey } from './discover.mjs';
import { COUNTRIES, poolFiles } from './country.mjs';
import { describeMissing, previousDescriptions } from './describe.mjs';

const DESCRIPTION_MAX = 8000;
export const CANADA_FLOOR = 100;      // Canada publishing fewer jobs than this fails the run, whatever yesterday was
export const THIN_WARNING = 100;      // any country under this gets a warning, never a failure
export const HALF_LOSS_FROM = 100;    // the half-loss test needs a yesterday of at least this many; below it, churn is noise

// One pool and one meta per country, written through poolFiles. A job goes into every country in its countries
// list; one with none goes nowhere. `canada` is set from the list here, never inherited from the record: a deduped
// record can carry canada:false after a shared-URL merge while its list says CA, and that boolean is what every
// installed copy reads. Returns the count per country, for report.json and the guard.
export function writePools(pool, { out, generatedAt, attribution = [], counts = {}, countries = COUNTRIES }) {
  const note = 'Job pool for B3spoken helpers. Job-site listings are shown under their sites\' terms (see SOURCES.md) and may not be passed on to other job boards or aggregators.';
  const countsByCountry = {}, files = {};
  for (const cc of countries) {
    const jobs = pool.filter(j => j.countries?.includes(cc)).map(j => ({ ...j, country: cc, canada: j.countries.includes('CA') }));
    if (!jobs.length) continue;
    countsByCountry[cc] = jobs.length;
    const body = JSON.stringify({ version: 1, generatedAt, country: cc, count: jobs.length, attribution, note, jobs });
    const gz = gzipSync(body, { level: 9 });
    const f = poolFiles(cc);
    // The pool is written before its meta, so a reader never finds a meta whose pool is not there yet.
    writeFileSync(join(out, f.pool), gz);
    const meta = { version: 1, generatedAt, country: cc, count: jobs.length, bytes: gz.length, sha256: createHash('sha256').update(gz).digest('hex'), ...counts, uniqueJobs: jobs.length };
    writeFileSync(join(out, f.meta), JSON.stringify(meta, null, 2));
    files[cc] = { ...f, bytes: gz.length, sha256: meta.sha256 };
  }
  return { countsByCountry, files };
}

// The small-pool guard, per country. Every country with jobs is published. The run fails for:
//   - a country that had at least HALF_LOSS_FROM jobs yesterday and has lost more than half of them (the failure the
//     old guard was built for). A smaller baseline is noise: a thin country wobbling 42 -> 20 must not stop Canada;
//   - Canada being under CANADA_FLOOR, with or without a baseline.
// Everything else thin gets a warning. If yesterday's report could not be read (baselineUnreadable), the half-loss
// test is skipped on purpose and says so; the Canada floor still applies. Canada is always checked, even when it is
// in neither count map: its absence is itself the failure (writePools writes no file for a country with no jobs). The run is never failed by the read itself.
export function checkCountries(today = {}, yesterday = {}, { canadaFloor = CANADA_FLOOR, warnBelow = THIN_WARNING, halfLossFrom = HALF_LOSS_FROM, baselineUnreadable = false } = {}) {
  const failures = [], warnings = [];
  if (baselineUnreadable) warnings.push('yesterday\'s report.json could not be read, so the check for a country losing half its jobs was skipped today; only Canada\'s floor of ' + canadaFloor + ' applies');
  for (const cc of new Set(['CA', ...Object.keys(today), ...Object.keys(yesterday || {})])) {
    const now = today[cc] || 0, before = (yesterday || {})[cc] || 0;
    if (cc === 'CA' && now < canadaFloor) failures.push(`CA has ${now} jobs, under the floor of ${canadaFloor}`);
    else if (!baselineUnreadable && before >= halfLossFrom && now * 2 < before) failures.push(`${cc} has ${now} jobs, down from ${before} yesterday`);
    else if (now < before && now * 2 < before) warnings.push(`${cc} has ${now} jobs, down from ${before} yesterday; too few to stop the run`);
    else if (now > 0 && now < warnBelow) warnings.push(`${cc} has only ${now} jobs; publishing it anyway`);
  }
  return { failures, warnings };
}

export async function buildPool(employers, { log = () => {}, known = {}, countries = COUNTRIES } = {}) {
  const { jobs, report } = await scanEmployers(employers, { log, countries });
  const own = jobs.filter(j => j.employerVerified);
  const fromSites = jobs.filter(j => !j.employerVerified);
  log(`\nChecking ${fromSites.length} job-site jobs against employers' own boards...`);
  const { verified, dropped, newBoards, known: knownBoards } = await verifyFeedJobs(fromSites, own, { log, known });
  const pool = dedupe([...own, ...verified]).map(j => ({ ...j, description: j.description.length > DESCRIPTION_MAX ? j.description.slice(0, DESCRIPTION_MAX) + '…' : j.description }));
  pool.sort((a, b) => String(b.postedAt || '').localeCompare(String(a.postedAt || '')));
  const listings = own.length + verified.length;
  const bySource = pool.reduce((m, j) => (m[j.source] = (m[j.source] || 0) + 1, m), {});
  return { pool, report, dropped, newBoards, knownBoards, counts: { uniqueJobs: pool.length, listingsSeen: listings, duplicatesMerged: listings - pool.length, siteJobs: fromSites.length, siteVerified: verified.length, siteDropped: dropped.length, bySource } };
}

// ---- The degradation check ----------------------------------------------------------------------------------
// Four real failures went unnoticed for weeks each, and all four published a healthy-looking pool: jibe dark across
// all four of its employers; jobvite answering 200 with an empty list for all three of its; City of Edmonton finding
// 53 listings, locating every one of them "Permanent" and keeping none; and deduplication discarding 925 listings a
// day because a link's query string was dropped. Every one was visible in report.json the morning it started. None
// of them is a failure of the run - the pool was fine - so these warn, and the run publishes.
//
// Each rule is calibrated against a real day's report so it does not cry wolf. The tempting rule - an employer that
// answered and kept nothing - fires 78 times a day and is almost always correct behaviour: Adyen's board is
// Amsterdam and San Francisco, so keeping none of its 194 is right. These four do not fire on a healthy day.
// 0.10, not a quarter: the first live run warned about jobvite at 24.7%, which was deduplication working - Dynacare
// posts one title across dozens of towns and they are meant to merge into one job with many locations. The real
// failures this rule exists for sat at 0.8% (taleo) and 1.0% (ultipro), so a tenth separates them with room either
// way: ten times under the honest case, ten times over the broken ones.
export const COLLAPSE_BELOW = 0.10;   // of what a source kept, this little reaching a pool is deduplication eating it
export const COLLAPSE_FROM = 50;      // below this many kept, the ratio is noise
export const CLIFF_FROM = 20;         // a board that kept fewer than this yesterday is churn, not a cliff

export function checkSources({ report = [], pool = [], employers = [], yesterday = [], isFeed = () => false } = {}) {
  const warnings = [];
  const rows = Array.isArray(report) ? report : [];

  // 1. A source where every employer either failed or answered with nothing. One board with no openings is ordinary;
  //    every board of a source at once is the source, not the employers.
  const bySource = new Map();
  for (const r of rows) {
    const g = bySource.get(r.source) || { n: 0, dark: 0, kept: 0, failed: 0 };
    g.n++; g.kept += r.kept || 0;
    if (!r.ok) { g.dark++; g.failed++; } else if (!(r.found > 0)) g.dark++;
    bySource.set(r.source, g);
  }
  for (const [source, g] of bySource) {
    if (g.n >= 2 && g.dark === g.n) {
      warnings.push(`${source}: all ${g.n} of its employers ${g.failed === g.n ? 'failed' : 'returned no listings at all'} - the source, not the employers`);
    }
  }

  // 2. Jobs kept that never reached a pool. Deduplication is meant to merge copies of one posting, so a source
  //    losing most of what it kept means it is merging jobs that are not the same job. Feeds are left out: a feed's
  //    copy loses to the employer's own posting by design, so a feed always collapses.
  const pooled = new Map();
  for (const j of Array.isArray(pool) ? pool : []) pooled.set(j.source, (pooled.get(j.source) || 0) + 1);
  for (const [source, g] of bySource) {
    if (isFeed(source) || g.kept < COLLAPSE_FROM) continue;
    const got = pooled.get(source) || 0;
    if (got < g.kept * COLLAPSE_BELOW) {
      warnings.push(`${source}: ${g.kept} listings kept and only ${got} reached a pool - deduplication is merging jobs that are not the same job`);
    }
  }

  // 3. An employer that declares where it is and keeps nothing. homeCountry exists so a job with no place still
  //    counts for that employer, so the two together are a contradiction: the jobs arrived and something read them
  //    as belonging nowhere.
  const home = new Map(employers.filter(e => e.homeCountry).map(e => [e.name, e.homeCountry]));
  for (const r of rows) {
    if (r.ok && r.found > 0 && !(r.kept > 0) && home.has(r.name)) {
      warnings.push(`${r.name} (${r.source}): found ${r.found} listings and kept none, though it says it is in ${home.get(r.name)} - its locations are being read as nowhere`);
    }
  }

  // 4. A board that produced yesterday and produces nothing today.
  const before = new Map((Array.isArray(yesterday) ? yesterday : []).map(r => [r.name, r.kept || 0]));
  for (const r of rows) {
    const was = before.get(r.name) || 0;
    if (was >= CLIFF_FROM && !(r.kept > 0)) {
      warnings.push(`${r.name} (${r.source}): kept ${was} yesterday and none today`);
    }
  }
  return warnings;
}

// What earlier days learned lives in the last published report.json (job-pool release): boards found through job
// sites (knownBoards) and hiring systems found for listed employers (discovered). A local file can be given instead.
// No earlier report (the release has none yet: a 404) is an empty baseline. A report that could not be read (network
// error, server error, bad JSON) also gives {} so the run goes on, but marks it unreadable: true and logs it, so the
// half-loss guard is skipped on purpose and not by accident.
export async function previousReport(file, repo = process.env.GITHUB_REPOSITORY || 'Dapper-D/job-board', { get = fetch, log = console.warn } = {}) {
  try {
    if (file) return JSON.parse(readFileSync(file, 'utf8'));
    const r = await get(`https://github.com/${repo}/releases/download/job-pool/report.json`, { signal: AbortSignal.timeout(30000) });
    if (r.ok) return await r.json();
    if (r.status === 404) return {};
    throw new Error(`HTTP ${r.status}`);
  } catch (err) {
    log(`WARNING: could not read yesterday's report.json (${err.message || err}). Starting without what earlier days learned, and without the half-loss check.`);
    return { unreadable: true };
  }
}
export async function previousKnownBoards(file, repo) { return (await previousReport(file, repo)).knownBoards || {}; }

// Every listed employer (catalog/seeds.json) without a known hiring system gets looked up, a few each day, so new
// employers are scanned without anyone editing the catalog. Found ones are scanned from then on; ones not found are
// tried again after RETRY_DAYS. Returns { employers to add to today's scan, discovered (to keep for tomorrow) }.
// A discovered board that fails when read (e.g. a 404 from a wrong guess) goes back to "not found", so it's
// looked up again later instead of failing every day.
export function forgetFailed(discovered, report, today = new Date().toISOString().slice(0, 10)) {
  const failed = new Map(report.filter(r => !r.ok).map(r => [nameKey(r.name), r]));
  for (const [k, d] of Object.entries(discovered)) {
    const f = d.source && failed.get(k);
    if (f && f.source === d.source) discovered[k] = { name: d.name, none: today, failedSource: d.source, error: String(f.error || '').slice(0, 120) };
  }
  return discovered;
}

// Some hiring systems don't say when a job was posted (SuccessFactors, Avature, Rippling...). Those jobs carry firstSeen:
// the first day the daily scan saw them, remembered from one day to the next in report.json, so the board can still
// tell a new job from an old one. Returns the map to keep for tomorrow (only jobs still open).
export function stampFirstSeen(pool, previous = {}, today = new Date().toISOString().slice(0, 10)) {
  const keep = {};
  for (const j of pool) {
    if (j.postedAt) continue;
    j.firstSeen = keep[j.id] = previous[j.id] || today;
  }
  return keep;
}

export const DISCOVER_PER_DAY = 200, DISCOVER_RETRY_DAYS = 14;
export async function discoverDaily(seeds, catalog, previous = {}, { log = () => {}, today = new Date().toISOString().slice(0, 10), find = discover, perDay = DISCOVER_PER_DAY } = {}) {
  const inCatalog = new Set(catalog.map(e => nameKey(e.name)));
  const mem = { ...previous };
  const stale = d => !d || (Date.parse(today) - Date.parse(d)) / 864e5 >= DISCOVER_RETRY_DAYS;
  const todo = seeds.filter(s => s?.name && !inCatalog.has(nameKey(s.name)) && !mem[nameKey(s.name)]?.source && stale(mem[nameKey(s.name)]?.none))
    .sort((a, b) => String(mem[nameKey(a.name)]?.none || '').localeCompare(String(mem[nameKey(b.name)]?.none || ''))) // never-tried first
    .slice(0, perDay);
  if (todo.length) {
    log(`Looking up the hiring system for ${todo.length} listed employers...`);
    const { found, missing } = await find(todo, { log });
    for (const f of found) if (SOURCES[f.source] && !SOURCES[f.source].feed) mem[nameKey(f.name)] = { name: f.name, source: f.source, target: f.target, how: f.how, found: today, ...(f.countries ? { countries: f.countries } : {}), ...(f.sector ? { sector: f.sector } : {}) };
    for (const m of missing) mem[nameKey(m.name)] = { name: m.name, none: today, seen: m.seenHosts || [] };
  }
  const employers = Object.values(mem).filter(m => m.source && SOURCES[m.source] && !inCatalog.has(nameKey(m.name)))
    .map(m => ({ name: m.name, source: m.source, target: m.target, found: m.how || 'found by the daily scan' }));
  return { employers, discovered: mem };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const arg = (n, d) => { const i = process.argv.indexOf(n); return i > -1 ? process.argv[i + 1] : d; };
  const employers = JSON.parse(readFileSync(arg('--employers', 'catalog/employers.json'), 'utf8')).employers
    .filter(e => SOURCES[e.source] && SOURCES[e.source].runsOn !== 'helper');
  const out = arg('--out', 'out');
  mkdirSync(out, { recursive: true });
  const prev = await previousReport(arg('--known'));
  const known = prev.knownBoards || {};
  console.log(`Remembered employer boards from earlier days: ${Object.values(known).filter(k => k.source).length} found, ${Object.values(known).filter(k => k.none).length} not found`);
  let seeds = [];
  try { seeds = JSON.parse(readFileSync(arg('--seeds', 'catalog/seeds.json'), 'utf8')).seeds || []; } catch {}
  const { employers: extra, discovered } = await discoverDaily(seeds, employers, prev.discovered || {}, { log: console.log });
  console.log(`Employers found by discovery and scanned today: ${extra.length}`);
  const { pool, report, dropped, newBoards, knownBoards, counts } = await buildPool([...employers, ...extra], { log: console.log, known });
  forgetFailed(discovered, report);
  const firstSeen = stampFirstSeen(pool, prev.firstSeen || {});
  // Read the descriptions the job lists leave out (Workday, SuccessFactors...), keeping those read on earlier days.
  const described = await describeMissing(pool, await previousDescriptions(arg('--previous-pool')), prev.descriptionMisses || {}, { log: console.log, perCountry: true });
  counts.descriptions = { read: described.read, carried: described.carried, missed: described.missed, left: described.left, empty: pool.filter(j => !j.description).length };
  const generatedAt = new Date().toISOString();
  const attribution = Object.values(SOURCES).filter(s => s.feed).map(s => ({ source: s.id, name: s.label }));
  const { countsByCountry, files } = writePools(pool, { out, generatedAt, attribution, counts });
  const degradedNow = checkSources({ report, pool, employers, yesterday: prev.employers, isFeed: s => !!SOURCES[s]?.feed });
  writeFileSync(join(out, 'report.json'), JSON.stringify({ generatedAt, countsByCountry, employers: report, degraded: degradedNow, dropped, newBoards, knownBoards, discovered, firstSeen, descriptionMisses: described.misses }, null, 2));
  const failed = report.filter(r => !r.ok);
  const md = [`## Daily job pool: ${pool.length} unique jobs, ${Object.entries(countsByCountry).map(([k, v]) => k + ' ' + v).join(', ')}`, '',
    `- Unique jobs: ${counts.uniqueJobs} (from ${counts.listingsSeen} listings; ${counts.duplicatesMerged} duplicates merged, so each job is shown and counted once)`,
    `- Job-site jobs: ${counts.siteJobs}; confirmed on the employer's own board: ${counts.siteVerified}; dropped: ${counts.siteDropped} (not checked because of the daily limit: ${dropped.filter(d => /daily lookup limit/.test(d.why)).length})`,
    `- Unique jobs by source: ${Object.entries(counts.bySource).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ' ' + v).join(', ')}`,
    `- Employers that failed today: ${failed.length}${failed.length ? ' (' + failed.slice(0, 10).map(f => f.name).join(', ') + ')' : ''}`,
    `- New employer boards found through job sites: ${newBoards.length}`,
    `- Listed employers found by discovery (scanned today): ${extra.length}; still not found: ${Object.values(discovered).filter(d => d.none).length}`,
    `- Descriptions read from job pages today: ${described.read}; kept from earlier days: ${described.carried}; pages with none: ${described.missed}; left for tomorrow: ${described.left}; jobs still without one: ${counts.descriptions.empty}`,
    ...Object.entries(files).map(([cc, f]) => `- ${f.pool} (${cc}): ${countsByCountry[cc]} jobs, ${(f.bytes / 1e6).toFixed(1)} MB, sha256 ${f.sha256.slice(0, 16)}…`), ''].join('\n');
  console.log('\n' + md);
  console.log('NEWBOARDS ' + JSON.stringify(newBoards));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  const guard = checkCountries(countsByCountry, prev.countsByCountry, { baselineUnreadable: !!prev.unreadable });
  // Degradation: a source or a board that has stopped producing, and jobs kept that never reached a pool. None of
  // these stops the run - the pool is fine - so they are warnings, and they go in report.json as well as the log,
  // where tomorrow's run and anyone reading back can see them.
  const degraded = degradedNow;
  if (degraded.length) {
    const block = ['', '### Sources and boards that have stopped producing', '', ...degraded.map(d => '- ' + d), ''].join('\n');
    console.warn(block);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, block);
  }
  for (const w of guard.warnings) console.warn('Warning: ' + w);
  if (guard.failures.length) { for (const f of guard.failures) console.error('Pool is suspiciously small, not publishing: ' + f); process.exit(1); }
}
