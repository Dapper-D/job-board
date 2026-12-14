// Measures what the per-country Workday pass costs against the live boards. Run it from the Actions tab
// (.github/workflows/measure-workday-uk.yml) - the sandbox this was written in cannot reach *.myworkdayjobs.com.
// Each Workday employer in the catalog is fetched twice, one after the other: once for Canada alone (what the source
// did before the per-country pass) and once for Canada and the United Kingdom. The difference is what the change costs.
// It reads public career-site job lists at the source's own pace (one second between requests to a host) and writes
// nothing but a results file.
import { request } from '../src/scan/http.mjs';
import workday, { facetFor } from '../src/scan/sources/workday.mjs';
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';

const PAGE = 20, MAX_PAGES = 100;            // the source's own paging constants; the ceiling is MAX_PAGES * PAGE jobs
const CEILING_OFFSET = (MAX_PAGES - 1) * PAGE; // a request at this offset means a pass ran into the ceiling
const WORKERS = 4;                            // boards are on different hosts, so each keeps its own one-second pace

const employers = JSON.parse(readFileSync(new URL('../catalog/employers.json', import.meta.url), 'utf8'))
  .employers.filter(e => e.source === 'workday');

// One fetchJobs call, counted and timed. Page requests are the POSTs; the GETs are per-job detail lookups.
async function run(target, countries) {
  const seen = { pages: 0, details: 0, ceiling: false, facets: null };
  const get = async (url, o = {}) => {
    const r = await request(url, o);
    if (o.method === 'POST') {
      seen.pages++;
      if (o.json?.offset >= CEILING_OFFSET) seen.ceiling = true;
      if (o.json?.offset === 0 && !Object.keys(o.json.appliedFacets || {}).length) seen.facets ??= r.json?.facets || [];
    } else seen.details++;
    return r;
  };
  const t0 = Date.now();
  try {
    const jobs = await workday.fetchJobs(target, { countries, get });
    return { ok: true, ms: Date.now() - t0, ...seen, jobs: jobs.length,
      gbJobs: jobs.filter(j => j.countries?.includes('GB')).length, partial: jobs.partial || null };
  } catch (err) {
    return { ok: false, ms: Date.now() - t0, ...seen, error: String(err.message || err).slice(0, 160) };
  }
}

const rows = [];
const queue = [...employers];
async function worker() {
  for (let e; (e = queue.shift());) {
    const caOnly = await run(e.target, ['CA']);
    const both = await run(e.target, ['CA', 'GB']);
    const row = { name: e.name, caOnly, both, gbFacet: !!facetFor(both.facets, 'GB'), caFacet: !!facetFor(both.facets, 'CA') };
    delete caOnly.facets; delete both.facets;
    rows.push(row);
    console.log(`${e.name}: pages ${caOnly.pages} -> ${both.pages}, ${((both.ms - caOnly.ms) / 1000).toFixed(0)}s added, GB jobs ${both.gbJobs ?? '-'}` +
      `${row.gbFacet ? '' : ' (no GB facet)'}${both.partial ? ' PARTIAL' : ''}${both.ceiling && !caOnly.ceiling ? ' NEWLY AT CEILING' : ''}${both.ok ? '' : ' FAILED'}`);
  }
}
await Promise.all(Array.from({ length: WORKERS }, worker));

const sum = (rs, f) => rs.reduce((n, r) => n + (f(r) || 0), 0);
const answered = rows.filter(r => r.caOnly.ok && r.both.ok);
const withGb = answered.filter(r => r.gbFacet);
const withoutGb = answered.filter(r => !r.gbFacet);
const added = r => r.both.ms - r.caOnly.ms;
const summary = {
  boards: rows.length, answered: answered.length, failed: rows.filter(r => !r.caOnly.ok || !r.both.ok).map(r => r.name),
  ukJobsReachingPool: sum(answered, r => r.both.gbJobs), expectedUkJobs: 636,
  boardsWithGbFacet: withGb.length,
  extraPagesOnBoardsWithGbFacet: sum(withGb, r => r.both.pages - r.caOnly.pages), expectedExtraPages: 40,
  extraPagesOnBoardsWithoutGbFacet: sum(withoutGb, r => r.both.pages - r.caOnly.pages),
  extraDetailLookups: sum(answered, r => r.both.details - r.caOnly.details),
  wallTimeAddedSeconds: { total: Math.round(sum(answered, added) / 1000),
    boardsWithGbFacet: Math.round(sum(withGb, added) / 1000), boardsWithoutGbFacet: Math.round(sum(withoutGb, added) / 1000) },
  newlyAtCeiling: answered.filter(r => r.both.ceiling && !r.caOnly.ceiling).map(r => r.name),
  alreadyAtCeiling: answered.filter(r => r.caOnly.ceiling).map(r => r.name),
  partial: answered.filter(r => r.both.partial).map(r => ({ name: r.name, partial: r.both.partial })),
};
const perBoard = answered.map(r => ({ name: r.name, gbFacet: r.gbFacet, extraPages: r.both.pages - r.caOnly.pages,
  extraDetails: r.both.details - r.caOnly.details, addedSeconds: Math.round(added(r) / 1000), gbJobs: r.both.gbJobs }))
  .sort((a, b) => b.addedSeconds - a.addedSeconds);

console.log('\n=== SUMMARY ===\n' + JSON.stringify(summary, null, 2));
console.log('\n=== PER BOARD, SLOWEST ADDED FIRST ===\n' + JSON.stringify(perBoard, null, 2));
writeFileSync('measure-workday-uk.json', JSON.stringify({ summary, perBoard, rows }, null, 2));
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, '## Workday per-country pass\n\n```json\n' + JSON.stringify(summary, null, 2) + '\n```\n');
}
