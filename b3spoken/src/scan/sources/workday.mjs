// Workday public career sites (no key needed). Each employer has its own host and site name:
//   https://<tenant>.wd<N>.myworkdayjobs.com/<site>  ->  POST /wday/cxs/<tenant>/<site>/jobs
// When the site offers a location filter for a country, we page through that country's jobs under it: one pass per
// country the board offers, each pass's results flagged with its country.
import { request as realRequest } from '../http.mjs';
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

// The only country a recovery lookup can ever add. The loop opens a multi-location job, resolves its real locations
// and asks `isCanada` about them, so Canada is all it learns; where Workday answered for Canada under its own filter,
// there is nothing left for it to find. If the loop ever learns another country, that country belongs in this list.
const DETAIL_COUNTRIES = ['CA'];

// A country asked for that FACET_LABELS has no entry for is said once per process, not once per board.
const warnedCountries = new Set();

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

// One requisition can come back from two passes (same id), and that is one job in both countries, not two jobs.
// The first copy keeps every other field; `canada` can only be gained from the union, never lost to it.
function mergePasses(jobs) {
  const byId = new Map();
  for (const j of jobs) {
    const first = byId.get(j.id);
    if (!first) { byId.set(j.id, j); continue; }
    first.countries = [...new Set([...first.countries, ...j.countries])].sort();
    first.canada = first.countries.includes('CA') || first.canada;
  }
  return [...byId.values()];
}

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
  // country: the list was already filtered to that country by Workday itself, so even its "3 Locations" jobs are in it.
  // `canada: true` is the old name for `country: 'CA'`, kept working for one release for callers not yet updated.
  parse(data, target, now = Date.now(), { canada, country } = {}) {
    const reported = country || (canada ? 'CA' : null);
    return (data?.jobPostings || []).filter(j => j.externalPath).map(j => makeJob({
      source: 'workday', company: target.name || target.tenant, nativeId: (j.bulletFields || [])[0] || j.externalPath,
      title: j.title, url: `https://${target.host}/${target.site}${j.externalPath}`,
      location: j.locationsText, remote: /remote/i.test(j.remoteType || ''),
      postedAt: workdayPosted(j.postedOn, now), ...(reported ? { country: reported } : {}),
    })).filter(Boolean);
  },
  // One job's own page: every location it is posted in.
  detailLocations(info) {
    const i = info?.jobPostingInfo || {};
    return [i.location, ...(i.additionalLocations || []), i.country?.descriptor].filter(Boolean);
  },
  // One paged pass per country this board offers a facet for, plus today's unfiltered pass whenever a country it was
  // asked for has none. `get` replaces the HTTP request and `warn` the console, for tests. `unfiltered: false` asks
  // for the faceted passes alone: the interactive link check uses it, the scan never does.
  async fetchJobs(target, { countries = Object.keys(FACET_LABELS), get = realRequest, warn = console.warn, unfiltered = true } = {}) {
    const api = `https://${target.host}/wday/cxs/${encodeURIComponent(target.tenant)}/${encodeURIComponent(target.site)}/jobs`;
    const page = (offset, appliedFacets) => get(api, { method: 'POST', allow: HOSTS, parse: 'json', gapMs: 1000, json: { appliedFacets, limit: PAGE, offset, searchText: '' } });
    // Only a country FACET_LABELS knows can ever match a facet, so counting one it does not know would put every board
    // on the unfiltered path - a whole-board paged pass plus up to MAX_DETAILS lookups, on all 55 boards, out of a
    // one-line edit in country.mjs. It is skipped and said once instead. Codes are read in any case, and once each.
    const wanted = [];
    for (const code of new Set((countries || []).map(c => String(c).toUpperCase()))) {
      if (FACET_LABELS[code]) { wanted.push(code); continue; }
      if (warnedCountries.has(code)) continue;
      warnedCountries.add(code);
      warn(`B3spoken: Workday has no location-filter labels for country ${code}; add it to FACET_LABELS in src/scan/sources/workday.mjs. Workday boards are not being scanned for it.`);
    }
    const first = await page(0, {}); // page 0 carries the whole facet list, so reading what the board offers is free
    // In order: the first country found fixes the facet parameter, and the rest look there first (17 of the 18 boards
    // with a UK facet carry it on the same parameter as Canada's).
    const offered = [];
    let preferParam = null;
    for (const country of wanted) {
      const facet = facetFor(first.json?.facets, country, { preferParam });
      if (!facet) continue;
      offered.push({ country, ...facet });
      preferParam ??= facet.param;
    }
    // Every page of one pass. A faceted pass pages on its own total, so it is unaffected by an unfiltered board
    // sitting at the 2,000-job ceiling.
    const pass = async (facet, country) => {
      const applied = facet ? { [facet.param]: [facet.id] } : {};
      const opts = country ? { country } : {};
      const head = facet ? await page(0, applied) : first;
      const total = Number(head.json?.total) || 0;
      const out = this.parse(head.json, target, Date.now(), opts);
      for (let p = 1; p < MAX_PAGES && p * PAGE < total; p++) {
        const r = await page(p * PAGE, applied);
        const got = this.parse(r.json, target, Date.now(), opts);
        if (!got.length) break;
        out.push(...got);
      }
      return out;
    };
    // One pass failing must not take the other passes' jobs with it: a board that answers for Canada and times out
    // on the UK keeps its Canadian jobs. It does not go quiet about it either — the countries that failed come back
    // on the job list as `partial`, so the scan's report says the board's count is short and why. A board where
    // every pass failed throws, exactly as it does today, so the scan records the whole board as failed.
    const out = [], failed = [];
    let firstError = null, passes = 0;
    const collect = async (facet, country) => {
      passes++;
      try { return await pass(facet, country); } catch (e) {
        failed.push({ country: country || null, error: String(e.message || e).slice(0, 300) });
        firstError ||= e;
        return [];
      }
    };
    // `faceted`: the countries Workday itself answered for, under its own filter. A pass that failed is not an answer -
    // its country's jobs are missing, so nothing may be read into their absence.
    const faceted = [];
    for (const f of offered) {
      const before = failed.length;
      out.push(...await collect(f, f.country));
      if (failed.length === before) faceted.push(f.country);
    }
    // A country this site has no filter for: a job listed as "3 Locations" may be in it, so open the job to see where.
    if (unfiltered && offered.length < wanted.length) {
      const plain = await collect(null, null);
      // Two narrowings, each of which can only skip a lookup that could gain nothing. A job a filtered pass already
      // returned keeps that pass's copy through the merge, so opening it again changes nothing that survives; and the
      // lookups only ever learn Canada, which a Canadian pass has already answered for completely.
      const placed = new Set(out.map(j => j.id));
      const worth = DETAIL_COUNTRIES.some(c => !faceted.includes(c));
      const many = worth ? plain.filter(j => !j.canada && !placed.has(j.id) && MULTI.test(j.location)).slice(0, MAX_DETAILS) : [];
      for (const j of many) {
        try {
          const path = new URL(j.url).pathname.replace(`/${target.site}`, '');
          const r = await get(`https://${target.host}/wday/cxs/${encodeURIComponent(target.tenant)}/${encodeURIComponent(target.site)}${path}`, { allow: HOSTS, parse: 'json', gapMs: 500 });
          const where = this.detailLocations(r.json);
          if (where.length) { j.location = where.join(' / '); j.canada = isCanada(j.location, j.remote); }
        } catch {}
      }
      out.push(...plain);
    }
    if (firstError && failed.length === passes) throw firstError;
    const jobs = mergePasses(out);
    if (failed.length) jobs.partial = failed;
    // Which countries the board answered for, for a caller that must not guess at a job the board did not return under
    // one of those filters (`scanEmployers`' home-country fallback). Not an enumerable property: the Canada-only
    // board's whole output is pinned by a literal-valued test, and an own enumerable key would change its shape.
    Object.defineProperty(jobs, 'faceted', { value: faceted, enumerable: false, configurable: true });
    return jobs;
  },
};
