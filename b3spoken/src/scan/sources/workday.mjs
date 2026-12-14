// Workday public career sites (no key needed). Each employer has its own host and site name:
//   https://<tenant>.wd<N>.myworkdayjobs.com/<site>  ->  POST /wday/cxs/<tenant>/<site>/jobs
// When the site offers a "Canada" location filter we use it, so we only page through Canadian jobs.
import { request } from '../http.mjs';
import { makeJob, isCanada } from '../job.mjs';

const HOSTS = ['*.myworkdayjobs.com'];
const PAGE = 20, MAX_PAGES = 100, MAX_DETAILS = 150;
const MULTI = /^\d+\s+locations?$/i;
const LANG = /^[a-z]{2}(-[A-Z]{2})?$/;

// "Posted Today" / "Posted Yesterday" / "Posted 3 Days Ago" / "Posted 30+ Days Ago" -> a date
export function workdayPosted(text, now = Date.now()) {
  const t = String(text || '').toLowerCase();
  if (t.includes('today')) return new Date(now).toISOString();
  if (t.includes('yesterday')) return new Date(now - 864e5).toISOString();
  const m = t.match(/(\d+)\+?\s*days?/);
  return m ? new Date(now - Number(m[1]) * 864e5).toISOString() : null;
}

// The labels Workday boards put on a country's location facet, matched against the whole label (never a fragment).
export const FACET_LABELS = {
  CA: /^(canada|can)( \(ca(n)?\))?$/i,
  GB: /^(united kingdom|uk|u\.k\.|great britain|gb|england)( \((gb|gbr)\))?$/i,
};

// Every facet value whose whole label names the country, anywhere in Workday's nested facet list.
function facetMatches(facets, label, parent = null, out = []) {
  for (const f of facets || []) {
    const param = f.facetParameter || parent;
    for (const v of f.values || []) {
      if (label.test(String(v.descriptor || '').trim()) && v.id && param) out.push({ param, id: v.id });
      if (v.values) facetMatches([v], label, v.facetParameter || param, out);
    }
  }
  return out;
}

// Find the facet value for a country (ISO alpha-2). A match on preferParam wins over a match on another parameter.
export function facetFor(facets, country, { preferParam = null } = {}) {
  const label = FACET_LABELS[country];
  if (!label) return null;
  const hits = facetMatches(facets, label);
  return (preferParam && hits.find(h => h.param === preferParam)) || hits[0] || null;
}

export const findCanadaFacet = facets => facetFor(facets, 'CA');

export default {
  id: 'workday',
  label: 'Workday',
  hosts: HOSTS,
  fromUrl(url) {
    let u; try { u = new URL(url); } catch { return null; }
    const h = u.hostname.toLowerCase().match(/^([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com$/);
    if (!h) return null;
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts[0] === 'wday' && parts[1] === 'cxs' && parts[3]) return { host: u.hostname.toLowerCase(), tenant: parts[2], site: parts[3] };
    const site = parts.find(p => !LANG.test(p));
    return site ? { host: u.hostname.toLowerCase(), tenant: h[1], site } : null;
  },
  // canada: true when the list was already filtered to Canada by Workday itself (then "3 Locations" jobs are Canadian too).
  parse(data, target, now = Date.now(), { canada } = {}) {
    return (data?.jobPostings || []).filter(j => j.externalPath).map(j => makeJob({
      source: 'workday', company: target.name || target.tenant, nativeId: (j.bulletFields || [])[0] || j.externalPath,
      title: j.title, url: `https://${target.host}/${target.site}${j.externalPath}`,
      location: j.locationsText, remote: /remote/i.test(j.remoteType || ''),
      postedAt: workdayPosted(j.postedOn, now), ...(canada ? { canada: true } : {}),
    })).filter(Boolean);
  },
  // One job's own page: every location it is posted in.
  detailLocations(info) {
    const i = info?.jobPostingInfo || {};
    return [i.location, ...(i.additionalLocations || []), i.country?.descriptor].filter(Boolean);
  },
  async fetchJobs(target) {
    const api = `https://${target.host}/wday/cxs/${encodeURIComponent(target.tenant)}/${encodeURIComponent(target.site)}/jobs`;
    const page = (offset, appliedFacets) => request(api, { method: 'POST', allow: HOSTS, parse: 'json', gapMs: 1000, json: { appliedFacets, limit: PAGE, offset, searchText: '' } });
    let first = await page(0, {});
    let facets = {};
    const ca = findCanadaFacet(first.json?.facets);
    if (ca) { facets = { [ca.param]: [ca.id] }; first = await page(0, facets); }
    const opts = { canada: !!ca };
    const total = Number(first.json?.total) || 0;
    const out = this.parse(first.json, target, Date.now(), opts);
    for (let p = 1; p < MAX_PAGES && p * PAGE < total; p++) {
      const r = await page(p * PAGE, facets);
      const got = this.parse(r.json, target, Date.now(), opts);
      if (!got.length) break;
      out.push(...got);
    }
    // No Canada filter on this site: a job listed as "3 Locations" may include Canada, so open it to see where.
    if (!ca) {
      const many = out.filter(j => !j.canada && MULTI.test(j.location)).slice(0, MAX_DETAILS);
      for (const j of many) {
        try {
          const path = new URL(j.url).pathname.replace(`/${target.site}`, '');
          const r = await request(`https://${target.host}/wday/cxs/${encodeURIComponent(target.tenant)}/${encodeURIComponent(target.site)}${path}`, { allow: HOSTS, parse: 'json', gapMs: 500 });
          const where = this.detailLocations(r.json);
          if (where.length) { j.location = where.join(' / '); j.canada = isCanada(j.location, j.remote); }
        } catch {}
      }
    }
    return out;
  },
};
