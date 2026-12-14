// THROWAWAY SPIKE. Does each Workday employer expose a "United Kingdom" location facet, and how many jobs sit
// behind it? Answers one question before we design a GB pass: which of these boards a UK filter is wasted on.
// Delete this file and its workflow once the answer is recorded.
import { request } from '../src/scan/http.mjs';
import { findCanadaFacet } from '../src/scan/sources/workday.mjs';
import { readFileSync, writeFileSync } from 'node:fs';

const HOSTS = ['*.myworkdayjobs.com'];
const GB = /^(united kingdom|uk|u\.k\.|great britain|gb|england)( \(gb(r)?\))?$/i;

// Same walk as findCanadaFacet, any country.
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
    const page = (appliedFacets) => request(api, { method: 'POST', allow: HOSTS, parse: 'json', gapMs: 1000,
      json: { appliedFacets, limit: 20, offset: 0, searchText: '' } });
    try {
      const first = await page({});
      const facets = first.json?.facets;
      const ca = findCanadaFacet(facets);
      const gb = findFacet(facets, GB);
      let caTotal = null, gbTotal = null;
      if (ca) { const r = await page({ [ca.param]: [ca.id] }); caTotal = Number(r.json?.total) || 0; }
      if (gb) { const r = await page({ [gb.param]: [gb.id] }); gbTotal = Number(r.json?.total) || 0; }
      rows.push({ name: e.name, ok: true, boardTotal: Number(first.json?.total) || 0,
        caFacet: !!ca, caTotal, gbFacet: !!gb, gbLabel: gb?.label ?? null, gbTotal,
        sameParam: !!(ca && gb && ca.param === gb.param) });
      console.log(`ok   ${e.name}: board ${rows.at(-1).boardTotal}, CA ${caTotal ?? '-'}, UK ${gbTotal ?? 'no facet'}`);
    } catch (err) {
      rows.push({ name: e.name, ok: false, error: String(err.message || err).slice(0, 120) });
      console.log(`FAIL ${e.name}: ${rows.at(-1).error}`);
    }
  }
}
await Promise.all(Array.from({ length: 6 }, worker));

const ok = rows.filter(r => r.ok), bad = rows.filter(r => !r.ok);
const withGb = ok.filter(r => r.gbFacet);
const summary = {
  probed: rows.length, answered: ok.length, failed: bad.length,
  withCaFacet: ok.filter(r => r.caFacet).length,
  withGbFacet: withGb.length,
  ukJobs: withGb.reduce((n, r) => n + (r.gbTotal || 0), 0),
  caJobsOnSameBoards: withGb.reduce((n, r) => n + (r.caTotal || 0), 0),
  bothFacetsShareOneParameter: withGb.filter(r => r.sameParam).length,
};
console.log('\n=== SPIKE SUMMARY ===');
console.log(JSON.stringify(summary, null, 2));
console.log('\n=== ROWS ===');
console.log(JSON.stringify(rows.sort((a, b) => (b.gbTotal || -1) - (a.gbTotal || -1)), null, 2));
writeFileSync('spike-workday-gb.json', JSON.stringify({ summary, rows }, null, 2));
