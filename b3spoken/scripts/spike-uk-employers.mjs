// THROWAWAY SPIKE. Sizes one question and nothing else: if the 54 UK seeds became scanned employers, how many
// jobs would the UK board actually gain? Discovery is run against those seeds alone, then every board it finds is
// fetched once and its jobs counted by country. No tests, not wired into anything, delete when the number is known.
//
// Run by hand or from .github/workflows/spike-uk-employers.yml. Reads public job lists at the sources' own pace.
import { readFileSync, writeFileSync } from 'node:fs';
import { discover } from '../src/scan/discover.mjs';
import { SOURCES } from '../src/scan/sources/index.mjs';
import { jobCountries } from '../src/helper/jobs.mjs';

const seeds = JSON.parse(readFileSync('catalog/seeds.json', 'utf8')).seeds.filter(s => s.country === 'GB');
const known = new Set(JSON.parse(readFileSync('catalog/employers.json', 'utf8')).employers.map(e => e.name));
console.log(`${seeds.length} UK seeds, ${seeds.filter(s => known.has(s.name)).length} of them already scanned employers`);

const { found, missing } = await discover(seeds, { log: m => console.log('  ' + m) });
console.log(`\nboards found: ${found.length} of ${seeds.length}; none for ${missing.length}`);

const rows = [];
for (const f of found) {
  const src = SOURCES[f.source];
  if (!src) { rows.push({ name: f.name, source: f.source, error: 'unknown source' }); continue; }
  const started = Date.now();
  try {
    const jobs = await src.fetchJobs({ name: f.name, ...f.target }, { countries: ['CA', 'GB'] });
    const by = { GB: 0, CA: 0, none: 0 };
    for (const j of jobs) {
      const cs = jobCountries(j);
      if (cs.includes('GB')) by.GB++; else if (cs.includes('CA')) by.CA++; else by.none++;
    }
    rows.push({ name: f.name, source: f.source, jobs: jobs.length, ...by, seconds: Math.round((Date.now() - started) / 1000) });
    console.log(`  ${f.name} (${f.source}): ${jobs.length} jobs, GB ${by.GB}, no country ${by.none}`);
  } catch (e) {
    rows.push({ name: f.name, source: f.source, error: e.message });
    console.log(`  ${f.name} (${f.source}): FAILED ${e.message}`);
  }
}

const ok = rows.filter(r => !r.error);
const sum = k => ok.reduce((n, r) => n + (r[k] || 0), 0);
const summary = {
  seeds: seeds.length,
  boardsFound: found.length,
  boardsFetched: ok.length,
  boardsFailed: rows.length - ok.length,
  jobsTotal: sum('jobs'),
  jobsGB: sum('GB'),
  jobsCA: sum('CA'),
  jobsNoCountry: sum('none'),
  secondsTotal: sum('seconds'),
  gbPoolToday: 2516,
  bySource: Object.fromEntries(Object.entries(ok.reduce((m, r) => { (m[r.source] ||= []).push(r); return m; }, {}))
    .map(([s, rs]) => [s, { boards: rs.length, jobs: rs.reduce((n, r) => n + r.jobs, 0), gb: rs.reduce((n, r) => n + r.GB, 0) }])),
  missing: missing.map(m => m.name),
};
console.log('\n=== SUMMARY ===');
console.log(JSON.stringify(summary, null, 2));
console.log('\n=== PER BOARD, MOST UK JOBS FIRST ===');
console.log(JSON.stringify(rows.sort((a, b) => (b.GB || 0) - (a.GB || 0)), null, 2));
writeFileSync('spike-uk-employers.json', JSON.stringify({ summary, rows }, null, 2));
if (process.env.GITHUB_STEP_SUMMARY) {
  const s = summary;
  writeFileSync(process.env.GITHUB_STEP_SUMMARY,
    `## UK employer spike\n\n${s.boardsFound} of ${s.seeds} UK seeds have a findable board. Fetching them gave **${s.jobsGB} UK jobs** `
    + `(${s.jobsCA} Canadian, ${s.jobsNoCountry} with no country) from ${s.boardsFetched} boards in ${s.secondsTotal}s.\n\n`
    + `The UK pool holds ${s.gbPoolToday} today, all of it from Canadian employers' overseas offices.\n`, { flag: 'a' });
}
