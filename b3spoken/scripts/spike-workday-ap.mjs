// THROWAWAY SPIKE 2. Prices approach A' against approach B on the 18 Workday boards that have a UK facet.
//
//   A'  one paged pass with Canada OR United Kingdom, then a detail lookup on every "N Locations" job
//       to recover the country the combined filter destroyed. Cost = those lookups (500ms each, cap 150/board).
//   B   two paged passes, one per country, each keeping its own trustworthy country flag.
//       Cost = the extra pages of the UK pass (1s each).
//
// Delete with its workflow once the answer is recorded.
import { request } from '../src/scan/http.mjs';
import { findCanadaFacet } from '../src/scan/sources/workday.mjs';
import { readFileSync, writeFileSync } from 'node:fs';

const HOSTS = ['*.myworkdayjobs.com'];
const GB = /^(united kingdom|uk|u\.k\.|great britain|gb|england)( \(gb(r)?\))?$/i;
const MULTI = /^\d+\s+locations?$/i;   // the same shape workday.mjs treats as multi-location
const PAGE = 20, MAX_PAGES = 100, DETAIL_CAP = 150;

function findFacet(facets, re, parent = null) {
  for (const f of facets || []) {
    const param = f.facetParameter || parent;
    for (const v of f.values || []) {
      if (re.test(String(v.descriptor || '').trim()) && v.id && param) return { param, id: v.id, label: v.descriptor };
      if (v.values) { const hit = findFacet([v], re, v.facetParameter || param); if (hit) return hit; }
    }
  }
  return null;
}

const employers = JSON.parse(readFileSync(new URL('../catalog/employers.json', import.meta.url), 'utf8'))
  .employers.filter(e => e.source === 'workday');

const rows = [];
const queue = [...employers];
async function worker() {
  for (let e; (e = queue.shift());) {
    const t = e.target;
    const api = `https://${t.host}/wday/cxs/${encodeURIComponent(t.tenant)}/${encodeURIComponent(t.site)}/jobs`;
    const page = (appliedFacets, offset = 0) => request(api, { method: 'POST', allow: HOSTS, parse: 'json', gapMs: 1000,
      json: { appliedFacets, limit: PAGE, offset, searchText: '' } });
    try {
      const first = await page({});
      const ca = findCanadaFacet(first.json?.facets);
      const gb = findFacet(first.json?.facets, GB);
      if (!gb) continue;                      // only the boards a UK pass would ever run on
      const sameParam = !!(ca && gb && ca.param === gb.param);

      // --- B: what the separate UK pass costs ---
      const gbOnly = await page({ [gb.param]: [gb.id] });
      const gbTotal = Number(gbOnly.json?.total) || 0;
      const bExtraPages = Math.max(1, Math.ceil(gbTotal / PAGE));   // the UK pass, on top of today's Canada pass

      // --- A': one combined pass, counting what loses its country ---
      let combinedTotal = 0, multi = 0, pagesRead = 0, caTotal = null;
      if (ca) caTotal = Number((await page({ [ca.param]: [ca.id] })).json?.total) || 0;
      const facets = sameParam ? { [gb.param]: [ca.id, gb.id] } : null;
      if (facets) {
        const r0 = await page(facets);
        combinedTotal = Number(r0.json?.total) || 0;
        pagesRead = 1;
        const scan = (d) => { for (const j of d?.jobPostings || []) if (MULTI.test(String(j.locationsText || '').trim())) multi++; };
        scan(r0.json);
        for (let p = 1; p < MAX_PAGES && p * PAGE < combinedTotal; p++) {
          const r = await page(facets, p * PAGE); pagesRead++; scan(r.json);
        }
      }
      rows.push({ name: e.name, sameParam, caTotal, gbTotal, combinedTotal, multiLocation: multi,
        pagesRead, bExtraPages,
        aDetailLookups: Math.min(multi, DETAIL_CAP), aCapHit: multi > DETAIL_CAP });
      console.log(`ok   ${e.name}: CA ${caTotal ?? '-'}, UK ${gbTotal}, combined ${combinedTotal}, "N Locations" ${multi}${multi > DETAIL_CAP ? ' (OVER CAP)' : ''}`);
    } catch (err) {
      rows.push({ name: e.name, error: String(err.message || err).slice(0, 120) });
      console.log(`FAIL ${e.name}: ${rows.at(-1).error}`);
    }
  }
}
await Promise.all(Array.from({ length: 6 }, worker));

const ok = rows.filter(r => !r.error);
const summary = {
  boardsWithUkFacet: ok.length,
  boardsWhereFacetsShareOneParameter: ok.filter(r => r.sameParam).length,
  // A'
  multiLocationJobsInCombinedPass: ok.reduce((n, r) => n + r.multiLocation, 0),
  detailLookupsNeeded: ok.reduce((n, r) => n + r.aDetailLookups, 0),
  boardsHittingTheDetailCap: ok.filter(r => r.aCapHit).length,
  jobsStrandedByTheCap: ok.reduce((n, r) => n + Math.max(0, r.multiLocation - DETAIL_CAP), 0),
  aSecondsOfLookups: +(ok.reduce((n, r) => n + r.aDetailLookups, 0) * 0.5).toFixed(1),
  // B
  extraPagesForSeparateUkPass: ok.reduce((n, r) => n + r.bExtraPages, 0),
  bSecondsOfPaging: ok.reduce((n, r) => n + r.bExtraPages, 0),
};
console.log('\n=== A-PRIME vs B ===');
console.log(JSON.stringify(summary, null, 2));
console.log('\n=== ROWS ===');
console.log(JSON.stringify(rows.sort((a, b) => (b.multiLocation || 0) - (a.multiLocation || 0)), null, 2));
writeFileSync('spike-workday-ap.json', JSON.stringify({ summary, rows }, null, 2));
