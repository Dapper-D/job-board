// The daily scan: read the employer list, ask each employer's hiring system for its jobs,
// keep the ones in a country we build a pool for, drop duplicates, write the job pool.
//   node src/scan/scan.mjs --employers catalog/employers.json --out out [--only greenhouse] [--limit 5]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { SOURCES } from './sources/index.mjs';
import { COUNTRIES, namesOtherCountry, namesNoPlace } from './country.mjs';
import { companyKey, titleKey, urlKey } from './job.mjs';
import { provincesOf } from '../helper/places.mjs';
import { CITIES_GB, AMBIGUOUS_GB } from '../helper/places-gb.mjs';

// Places a country itself knows, whether or not a bare name is evidence for it: the shared names (Halifax, London) and the
// towns the positive lists do not carry (Rimouski, Moose Jaw). A country with no entry has no such places.
const GB_KNOWN = new Set([...CITIES_GB, ...AMBIGUOUS_GB]);
const KNOWN_PLACE = {
  CA: part => provincesOf(part).size > 0,
  GB: part => GB_KNOWN.has(part.trim().toLowerCase()),
};

/**
 * May an employer's home country be given to a job that came back with no country? Only when the location names no place
 * at all, or every place it names is one that country knows, and nothing in it is somewhere else. The same rule for every
 * country: a bare place nobody here knows ("Tampa", "Dubai", "Remote, US") is left with no country, not guessed at.
 */
export function homeFallbackApplies(location, home) {
  const text = String(location || '');
  if (!text.trim()) return true;
  if (namesNoPlace(text)) return !namesOtherCountry(text, home);
  const known = KNOWN_PLACE[home];
  const parts = text.split(/\s+\/\s+|\s*[;|]\s*/).filter(p => p.trim());
  return !!known && parts.every(known) && !namesOtherCountry(text, home);
}

function countByCountry(jobs, want) {
  const by = {};
  for (const j of jobs) for (const c of j.countries) if (want.has(c)) by[c] = (by[c] || 0) + 1;
  return by;
}

export async function scanEmployers(employers, { concurrency = 6, log = () => {}, countries = COUNTRIES } = {}) {
  // fetchJobs(target, { countries: [] }) quietly returns nothing, and `countries: 'GB'` is a string whose Set is 'G'
  // and 'B'. A scan with nothing to scan for is a mistake, not a run: `daily.mjs` would stop the release a step later
  // on its Canadian floor, with nothing saying why. This fails at the top with a sentence that says why.
  if (!Array.isArray(countries) || !countries.length) throw new Error('scanEmployers needs at least one country to scan for');
  const jobs = new Map();
  const report = [];
  const queue = [...employers];
  async function worker() {
    for (let e; (e = queue.shift());) {
      const src = SOURCES[e.source];
      const started = Date.now();
      if (!src) { report.push({ name: e.name, source: e.source, ok: false, error: 'unknown source' }); continue; }
      try {
        const got = await src.fetchJobs({ name: e.name, ...e.target }, { countries });
        // homeCountry: the employer's own country ('CA' for a city, a Crown corporation, a provincial utility, or a
        // Canadian arm of a global firm). A job that came back with no country takes it only when its location names no
        // place at all (blank, "Remote", "3 Locations", a store code) or names a place that country itself knows (a
        // city shared with another country, like "Halifax", or a town the positive lists lack, like "Rimouski"), and
        // names nothing elsewhere. A bare place nobody here knows ("Tampa", "Dubai") is not guessed at.
        // A job is kept when it has positive evidence for a country this scan is building; none means no board shows it.
        // `canada` still counts as Canada's evidence, for a source that sets it without a country list.
        // `faceted`: the countries the source got the hiring system's own filtered answer for (a Workday board's
        // country filter). That answer is complete for its country, so a job it did not return under country X is
        // known not to be in X, whatever its "7 Locations" says, and the fallback below must not claim it. A country
        // whose pass failed (`partial`) is no answer either - nothing is known about it this run - and that is not a
        // licence to guess: a job on the wrong country's board cannot be taken back, while a job on none is picked up
        // the next run, and the report already says that board's count is short. A source that reports neither -
        // every source but Workday today - keeps the fallback exactly as it is.
        const answered = new Set([...(got.faceted ?? []), ...(got.partial ?? []).map(p => p.country).filter(Boolean)]);
        const want = new Set(countries);
        const kept = got.map(j => {
          const cs = new Set([...(j.countries ?? []), ...(j.canada ? ['CA'] : [])]);
          if (!cs.size && e.homeCountry && !answered.has(e.homeCountry) && homeFallbackApplies(j.location, e.homeCountry)) cs.add(e.homeCountry);
          const list = [...cs].sort();
          return { ...j, countries: list, canada: cs.has('CA') };
        }).filter(j => j.countries.some(c => want.has(c)));
        for (const j of kept) if (!jobs.has(j.id)) jobs.set(j.id, j);
        // `partial`: the source got some of the board but not all of it (a Workday country pass that failed while the
        // others answered). The jobs it did get are kept, and the report says the count is short, so a board that
        // quietly halved is not read as a healthy board.
        report.push({ name: e.name, source: e.source, ok: true, found: got.length, kept: kept.length, byCountry: countByCountry(kept, want), ...(got.partial?.length ? { partial: got.partial } : {}), ms: Date.now() - started });
        log(`ok   ${e.source.padEnd(15)} ${e.name}: ${kept.length} kept (${Object.entries(countByCountry(kept, want)).map(([k, v]) => k + ' ' + v).join(', ') || 'none'}) of ${got.length}${got.partial?.length ? ` — PARTIAL, failed: ${got.partial.map(f => f.country || 'unfiltered').join(', ')}` : ''}`);
      } catch (err) {
        report.push({ name: e.name, source: e.source, ok: false, error: String(err.message || err).slice(0, 300), ms: Date.now() - started });
        log(`FAIL ${e.source.padEnd(15)} ${e.name}: ${err.message}`);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  return { jobs: [...jobs.values()], report };
}

// The same job listed more than once (two boards, a job site and the employer, once per city, two links to one
// posting) -> one job. Two listings are the same job when they share a link, or the same company and job title.
// We keep the best copy (on the employer's own system, with a description, newest), add the other cities to its
// location and keep the other links in alsoAt. Country is half of a filter pair (a country AND a work mode), so the
// same role in two different country lists stays two jobs; only a shared link can join them, and then the one posting
// carries every country its copies had. Copies matched by title always share a list, so
// there the union is just that list. Nothing is shown or counted twice.
const rank = j => (j.employerVerified ? 4 : 0) + (j.description ? 2 : 0) + (j.via ? 0 : 1);
export function dedupe(jobs) {
  const groups = [];
  const byKey = new Map();
  for (const j of jobs) {
    const keys = [`u:${urlKey(j.url)}`, `t:${companyKey(j.company)}|${titleKey(j.title)}|${(j.countries ?? []).join('+')}`];
    const hits = [...new Set(keys.map(k => byKey.get(k)).filter(Boolean))];
    let g = hits[0];
    if (!g) { g = { items: [] }; groups.push(g); }
    for (const other of hits.slice(1)) { g.items.push(...other.items); other.items = []; other.merged = g; }
    g.items.push(j);
    for (const k of keys) byKey.set(k, g);
    if (hits.length > 1) for (const [k, v] of byKey) if (v.merged) byKey.set(k, v.merged);
  }
  return groups.filter(g => g.items.length).map(({ items }) => {
    const best = [...items].sort((a, b) => rank(b) - rank(a) || String(b.postedAt || '').localeCompare(String(a.postedAt || '')))[0];
    const places = [...new Set(items.flatMap(i => String(i.location || '').split(' / ')).map(s => s.trim()).filter(Boolean))];
    const links = [...new Set(items.map(i => i.url).filter(u => urlKey(u) !== urlKey(best.url)).map(urlKey))];
    const alsoAt = links.map(k => items.find(i => urlKey(i.url) === k).url);
    const via = items.find(i => i.via)?.via;
    return { ...best, location: places.join(' / '), alsoAt, duplicates: items.length - 1, ...(via && !best.via ? { alsoOn: via } : {}), countries: [...new Set(items.flatMap(i => i.countries ?? []))].sort() };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) (async () => {
  const arg = (n, d) => { const i = process.argv.indexOf(n); return i > -1 ? process.argv[i + 1] : d; };
  const employers = JSON.parse(readFileSync(arg('--employers', 'catalog/employers.json'), 'utf8')).employers
    .filter(e => !arg('--only') || e.source === arg('--only'))
    .slice(0, Number(arg('--limit', 1e9)));
  const out = arg('--out', 'out');
  mkdirSync(out, { recursive: true });
  const { jobs, report } = await scanEmployers(employers, { log: console.log });
  const pool = dedupe(jobs);
  const stamp = new Date().toISOString();
  writeFileSync(join(out, 'pool.json'), JSON.stringify({ generatedAt: stamp, count: pool.length, jobs: pool }));
  writeFileSync(join(out, 'report.json'), JSON.stringify({ generatedAt: stamp, employers: report }, null, 2));
  const failed = report.filter(r => !r.ok).length;
  console.log(`\n${pool.length} unique jobs (${jobs.length - pool.length} duplicates merged) from ${report.length - failed} employers (${failed} failed). Written to ${out}/`);
})();
