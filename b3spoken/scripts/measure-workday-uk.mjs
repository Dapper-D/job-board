// Measures what the per-country Workday pass costs against the live boards. Run it from the Actions tab
// (.github/workflows/b3spoken-measure-workday-uk.yml) - the sandbox this was written in cannot reach
// *.myworkdayjobs.com.
// Each Workday employer in the catalog is fetched three times, one after the other: once for Canada alone (what the
// source did before the per-country pass), once for Canada and the United Kingdom, and once for the filtered passes
// alone, which is what an interactive pasted-link check now costs. The differences are what the change costs.
// It reads public career-site job lists at the source's own pace (one second between requests to a host) and writes
// nothing but a results file.
import { request } from '../src/scan/http.mjs';
import workday, { facetFor } from '../src/scan/sources/workday.mjs';
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';

const PAGE = 20, MAX_PAGES = 100;   // the source's own paging constants; the ceiling is MAX_PAGES * PAGE jobs
const CEILING = MAX_PAGES * PAGE;   // a pass reporting more jobs than this is truncated; one reporting exactly this is not
const WORKERS = 4;                  // boards are on different hosts, so each keeps its own one-second pace

const employers = JSON.parse(readFileSync(new URL('../catalog/employers.json', import.meta.url), 'utf8'))
  .employers.filter(e => e.source === 'workday');

// One fetchJobs call, counted and timed. Page requests are the POSTs; the GETs are per-job detail lookups.
async function run(target, countries, opts = {}) {
  const seen = { pages: 0, details: 0, ceiling: false, facets: null };
  const get = async (url, o = {}) => {
    const r = await request(url, o);
    if (o.method === 'POST') {
      seen.pages++;
      // Truncated, not merely full: a pass reporting more jobs than the ceiling loses the rest. A board of exactly
      // 2,000 is complete, and this number decides whether the ceiling moves, so it is read from the reported total.
      if (Number(r.json?.total) > CEILING) seen.ceiling = true;
      if (o.json?.offset === 0 && !Object.keys(o.json.appliedFacets || {}).length) seen.facets ??= r.json?.facets || [];
    } else seen.details++;
    return r;
  };
  const t0 = Date.now();
  try {
    const jobs = await workday.fetchJobs(target, { countries, get, ...opts });
    return { ok: true, ms: Date.now() - t0, ...seen, jobs: jobs.length,
      gbJobs: jobs.filter(j => j.countries?.includes('GB')).length,
      // Jobs under both filters: these carry ['CA','GB'], which is a different dedupe key from the same role arriving
      // from another source as ['CA'], so this is the population that can show up twice on the Canadian board.
      twoCountryJobs: jobs.filter(j => (j.countries?.length || 0) > 1).length, partial: jobs.partial || null };
  } catch (err) {
    return { ok: false, ms: Date.now() - t0, ...seen, error: String(err.message || err).slice(0, 160) };
  }
}

const rows = [];
const queue = [...employers];
async function worker() {
  for (let e; (e = queue.shift());) {
    // The employer's name, so job ids read `workday:<employer>:<req>` and match the pool's rather than the tenant's.
    const target = { name: e.name, ...e.target };
    const caOnly = await run(target, ['CA']);
    const both = await run(target, ['CA', 'GB']);
    const linkCheck = await run(target, ['CA', 'GB'], { unfiltered: false }); // what a pasted link from this board costs
    const row = { name: e.name, caOnly, both, linkCheck, gbFacet: !!facetFor(both.facets, 'GB'), caFacet: !!facetFor(both.facets, 'CA') };
    delete caOnly.facets; delete both.facets; delete linkCheck.facets;
    rows.push(row);
    console.log(`${e.name}: pages ${caOnly.pages} -> ${both.pages}, ${((both.ms - caOnly.ms) / 1000).toFixed(0)}s added, GB jobs ${both.gbJobs ?? '-'}` +
      `${row.gbFacet ? '' : ' (no GB facet)'}${both.partial ? ' PARTIAL' : ''}${both.ceiling && !caOnly.ceiling ? ' NEWLY AT CEILING' : ''}${both.ok && caOnly.ok ? '' : ' FAILED: ' + (both.error || caOnly.error)}`);
  }
}
await Promise.all(Array.from({ length: WORKERS }, worker));

const sum = (rs, f) => rs.reduce((n, r) => n + (f(r) || 0), 0);
const answered = rows.filter(r => r.caOnly.ok && r.both.ok);
const withGb = answered.filter(r => r.gbFacet);
const withoutGb = answered.filter(r => !r.gbFacet);
const added = r => r.both.ms - r.caOnly.ms;
const summary = {
  boards: rows.length, answered: answered.length,
  // With the error text: a board that failed for a boring reason and one that failed because a filtered pass broke it
  // look identical by name alone.
  failed: rows.filter(r => !r.caOnly.ok || !r.both.ok)
    .map(r => ({ name: r.name, caOnly: r.caOnly.error || null, both: r.both.error || null })),
  ukJobsReachingPool: sum(answered, r => r.both.gbJobs), expectedUkJobs: 636,
  boardsWithGbFacet: withGb.length,
  extraPagesOnBoardsWithGbFacet: sum(withGb, r => r.both.pages - r.caOnly.pages), expectedExtraPages: 40,
  extraPagesOnBoardsWithoutGbFacet: sum(withoutGb, r => r.both.pages - r.caOnly.pages),
  extraDetailLookups: sum(answered, r => r.both.details - r.caOnly.details),
  wallTimeAddedSeconds: { total: Math.round(sum(answered, added) / 1000),
    boardsWithGbFacet: Math.round(sum(withGb, added) / 1000), boardsWithoutGbFacet: Math.round(sum(withoutGb, added) / 1000) },
  // Jobs under both countries' filters, before and after. These stop title-matching their Canada-only twin from
  // another source, so this is the duplicate count the first real scan has to be read against (design estimate: ~400).
  twoCountryJobs: { caOnly: sum(answered, r => r.caOnly.twoCountryJobs), both: sum(answered, r => r.both.twoCountryJobs) },
  // What a pasted link from these boards costs now: the filtered passes alone, which is what the check asks for first.
  pastedLinkCheck: { pages: sum(answered, r => r.linkCheck.pages), details: sum(answered, r => r.linkCheck.details),
    seconds: Math.round(sum(answered, r => r.linkCheck.ms) / 1000),
    wholeBoardSecondsIfItMisses: Math.round(sum(answered, r => r.both.ms) / 1000) },
  newlyAtCeiling: answered.filter(r => r.both.ceiling && !r.caOnly.ceiling).map(r => r.name),
  alreadyAtCeiling: answered.filter(r => r.caOnly.ceiling).map(r => r.name),
  partial: answered.filter(r => r.both.partial).map(r => ({ name: r.name, partial: r.both.partial })),
};
const perBoard = answered.map(r => ({ name: r.name, gbFacet: r.gbFacet, extraPages: r.both.pages - r.caOnly.pages,
  extraDetails: r.both.details - r.caOnly.details, addedSeconds: Math.round(added(r) / 1000), gbJobs: r.both.gbJobs,
  twoCountryJobs: r.both.twoCountryJobs, pastedLinkSeconds: Math.round(r.linkCheck.ms / 1000) }))
  .sort((a, b) => b.addedSeconds - a.addedSeconds);

console.log('\n=== SUMMARY ===\n' + JSON.stringify(summary, null, 2));
console.log('\n=== PER BOARD, SLOWEST ADDED FIRST ===\n' + JSON.stringify(perBoard, null, 2));
writeFileSync('measure-workday-uk.json', JSON.stringify({ summary, perBoard, rows }, null, 2));
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, '## Workday per-country pass\n\n```json\n' + JSON.stringify(summary, null, 2) + '\n```\n');
}
