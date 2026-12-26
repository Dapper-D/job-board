// THROWAWAY DIAGNOSTIC. Answers four open questions in one run and nothing else. No tests, not wired into anything,
// delete the script and its workflow once the answers are in. Reads public job boards at the sources' own pace; it
// never tries to get past a bot check and it drives no browser.
//
//   A  jibe      - all four employers fail. Where do their careers hosts actually go?
//   B  jobvite   - all three return no jobs and no error. What does the feed send?
//   C  taleo     - City of Edmonton: 53 listings found, 0 kept. What do its locations say?
//   D  homeCountry - 302 Canadian employers have no homeCountry. How many jobs does that cost?
//
// Run by hand from .github/workflows/probe-dead-sources.yml.
import { readFileSync, writeFileSync } from 'node:fs';
import { SOURCES } from '../src/scan/sources/index.mjs';
import { homeFallbackApplies } from '../src/scan/scan.mjs';
import { jobCountries } from '../src/helper/jobs.mjs';
import { robotsAllows } from '../src/scan/robots.mjs';

const employers = JSON.parse(readFileSync('catalog/employers.json', 'utf8')).employers;
const only = (process.argv.find(a => a.startsWith('--only=')) || '').slice(7); // A, B, C, D or empty for all
const want = s => !only || only.toUpperCase().includes(s);
const head = s => console.log(`\n=== ${s} ===`);
const out = {};

// ---- A: where the jibe hosts go ----------------------------------------------------------------
// Redirects are followed by hand and every hop printed, because the scan's own client refuses a hop to a host the
// source did not declare - which is the thing to explain, not to work around.
async function hops(url, max = 6) {
  const trail = [];
  for (let i = 0; i < max; i++) {
    let r;
    // A redirect can land on a host the catalogue never declared, so each hop's host is asked first, the same way
    // discover-render.mjs asks. A host that says no is reported, not fetched.
    const host = new URL(url).hostname;
    let allowed;
    try { allowed = await robotsAllows(url, [host, `*.${host}`]); }
    catch (e) { trail.push({ url, skipped: 'could not read robots.txt', why: String(e.message || e).slice(0, 80) }); return trail; }
    if (!allowed) { trail.push({ url, skipped: 'robots.txt says no' }); return trail; }
    try {
      r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(30000), headers: { accept: 'application/json,text/html' } });
    } catch (e) { trail.push({ url, error: String(e.message || e).slice(0, 120) }); return trail; }
    const loc = r.headers.get('location');
    const type = r.headers.get('content-type') || '';
    trail.push({ url, status: r.status, type: type.split(';')[0], ...(loc ? { location: loc } : {}) });
    if (!loc) {
      const body = await r.text().catch(() => '');
      trail[trail.length - 1].bytes = body.length;
      trail[trail.length - 1].starts = body.slice(0, 160).replace(/\s+/g, ' ');
      return trail;
    }
    url = new URL(loc, url).href;
  }
  return trail;
}
if (want('A')) {
  head('A  jibe: where each careers host goes');
  out.jibe = {};
  for (const e of employers.filter(x => x.source === 'jibe')) {
    const trail = await hops(`https://${e.target.host}/api/jobs?page=1`);
    out.jibe[e.name] = trail;
    console.log(`\n${e.name} (${e.target.host})`);
    for (const h of trail) console.log('   ' + JSON.stringify(h));
  }
}

// ---- B: what the jobvite feeds send -------------------------------------------------------------
if (want('B')) {
  head('B  jobvite: the board page and the XML feed');
  out.jobvite = {};
  const slugWanted = (process.argv.find(a => a.startsWith('--slug=')) || '').slice(7);
  for (const e of employers.filter(x => x.source === 'jobvite' && (!slugWanted || x.target.slug === slugWanted))) {
    const row = { slug: e.target.slug };
    try {
      const page = await fetch(`https://jobs.jobvite.com/${encodeURIComponent(e.target.slug)}/jobs`, { signal: AbortSignal.timeout(30000) });
      const html = await page.text();
      row.boardPage = { status: page.status, bytes: html.length };
      const eid = (html.match(/companyEId\s*[:=]\s*['"]([A-Za-z0-9_-]{4,40})['"]/) || [])[1];
      row.companyEId = eid || null;
      // What else on the page looks like an id, if the pattern the source uses is no longer there.
      if (!eid) row.idLikeStrings = [...new Set([...html.matchAll(/([A-Za-z]*[Ee]Id|companyId|cid)["']?\s*[:=]\s*["']([A-Za-z0-9_-]{4,40})/g)].map(m => m[1] + '=' + m[2]))].slice(0, 8);
      if (eid) {
        const feed = await fetch(`https://app.jobvite.com/CompanyJobs/Xml.aspx?c=${encodeURIComponent(eid)}`, { signal: AbortSignal.timeout(30000) });
        const xml = await feed.text();
        const block = (xml.match(/<job>[\s\S]*?<\/job>/i) || [])[0] || '';
        row.feed = { status: feed.status, type: (feed.headers.get('content-type') || '').split(';')[0], bytes: xml.length,
          jobBlocks: (xml.match(/<job>/gi) || []).length };
        // The feed sends 206 jobs and the scan keeps none, so the question is which tags a job block still carries:
        // makeJob drops a job with no usable https link, and the source reads that link from <detail-url>.
        row.tags = [...new Set([...block.matchAll(/<([a-z0-9-]+)>/gi)].map(m => m[1]))];
        row.hasDetailUrl = /<detail-url>/i.test(block);
        const src = (await import('../src/scan/sources/jobvite.mjs')).default;
        row.parsed = src.parse(xml, { name: e.name, slug: e.target.slug }).length;
        // <detail-url> is there and our parse still keeps nothing, so print what the source actually reads out of one
        // block. makeJob returns null on a missing title or a URL that is not https, and says nothing about which.
        const grab = n => { const m = block.match(new RegExp(`<${n}>([\\s\\S]*?)</${n}>`, 'i')); return m ? JSON.stringify(m[1].slice(0, 120)) : '(tag absent)'; };
        row.fields = Object.fromEntries(['id', 'title', 'detail-url', 'apply-url', 'location', 'date'].map(n => [n, grab(n)]));
      }
    } catch (err) { row.error = String(err.message || err).slice(0, 140); }
    out.jobvite[e.name] = row;
    console.log(`\n${e.name}`);
    console.log('   ' + JSON.stringify(row));
  }
}

// ---- C: why City of Edmonton keeps nothing -------------------------------------------------------
if (want('C')) {
  head('C  taleo: what City of Edmonton sends as a location');
  out.edmonton = {};
  const e = employers.find(x => x.name === 'City of Edmonton');
  try {
    const jobs = await SOURCES.taleo.fetchJobs({ name: e.name, ...e.target }, { countries: ['CA', 'GB'] });
    const by = new Map();
    for (const j of jobs) {
      const k = j.location || '';
      const row = by.get(k) || { count: 0, countries: jobCountries(j), homeFallback: homeFallbackApplies(k, 'CA'), title: j.title };
      row.count++; by.set(k, row);
    }
    out.edmonton = { found: jobs.length, locations: [...by].map(([loc, r]) => ({ loc, ...r })) };
    console.log(`found ${jobs.length} listings; distinct locations:`);
    for (const [loc, r] of [...by].sort((a, b) => b[1].count - a[1].count))
      console.log(`   ${String(r.count).padStart(3)}  countries=[${r.countries}] homeFallback=${r.homeFallback}  ${JSON.stringify(loc)}   e.g. ${r.title}`);
    console.log('\nthe employer record:', JSON.stringify({ ...e, found: undefined }));
  } catch (err) { out.edmonton = { error: String(err.message || err) }; console.log('FAILED', err.message); }
}

// ---- D: what no homeCountry costs the Canadian employers -----------------------------------------
// For every Canadian employer without one: how many of its jobs came back with no country at all, and how many of
// those would be Canadian if the employer said so - the location naming no place, or only places Canada knows.
if (want('D')) {
  head('D  homeCountry: the jobs 302 Canadian employers drop for want of one');
  const list = employers.filter(e => e.country === 'CA' && !e.homeCountry && SOURCES[e.source] && !SOURCES[e.source].feed);
  console.log(`${list.length} Canadian employers with no homeCountry\n`);
  const rows = [];
  const queue = [...list];
  async function worker() {
    for (let e; (e = queue.shift());) {
      try {
        const jobs = await SOURCES[e.source].fetchJobs({ name: e.name, ...e.target }, { countries: ['CA', 'GB'] });
        let none = 0, recoverable = 0; const examples = new Set();
        for (const j of jobs) {
          if (jobCountries(j).length) continue;
          none++;
          if (homeFallbackApplies(j.location, 'CA')) { recoverable++; if (examples.size < 4) examples.add(j.location || '(blank)'); }
        }
        rows.push({ name: e.name, source: e.source, jobs: jobs.length, noCountry: none, recoverable, examples: [...examples] });
        if (recoverable) console.log(`  ${String(recoverable).padStart(4)} recoverable of ${String(none).padStart(4)} uncategorised  ${e.source.padEnd(15)} ${e.name}  e.g. ${[...examples].slice(0, 2).map(s => JSON.stringify(s)).join(', ')}`);
      } catch (err) {
        rows.push({ name: e.name, source: e.source, error: String(err.message || err).slice(0, 120) });
      }
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  const ok = rows.filter(r => !r.error);
  const total = ok.reduce((n, r) => n + r.recoverable, 0);
  out.homeCountry = { employers: list.length, scanned: ok.length, failed: rows.length - ok.length,
    recoverableTotal: total, uncategorisedTotal: ok.reduce((n, r) => n + r.noCountry, 0),
    rows: rows.sort((a, b) => (b.recoverable || 0) - (a.recoverable || 0)) };
  console.log(`\nRECOVERABLE ${total} jobs across ${ok.filter(r => r.recoverable).length} employers (${rows.length - ok.length} boards failed)`);
}

writeFileSync('probe-dead-sources.json', JSON.stringify(out, null, 2));
if (process.env.GITHUB_STEP_SUMMARY) {
  const l = ['## Dead-source probe', ''];
  if (out.jibe) l.push(`**jibe** — ${Object.entries(out.jibe).map(([n, t]) => `${n}: ${t[t.length - 1]?.error || t[t.length - 1]?.status || '?'}`).join('; ')}`, '');
  if (out.jobvite) l.push(`**jobvite** — ${Object.entries(out.jobvite).map(([n, r]) => `${n}: eid=${r.companyEId || 'NOT FOUND'}${r.feed ? `, ${r.feed.jobBlocks} job blocks in ${r.feed.bytes} bytes` : ''}`).join('; ')}`, '');
  if (out.edmonton?.found !== undefined) l.push(`**City of Edmonton** — ${out.edmonton.found} listings, ${out.edmonton.locations.filter(x => x.homeFallback).length} of ${out.edmonton.locations.length} distinct locations would take the home country`, '');
  if (out.homeCountry) l.push(`**homeCountry** — ${out.homeCountry.recoverableTotal} jobs recoverable across ${out.homeCountry.employers} Canadian employers that have none`, '');
  writeFileSync(process.env.GITHUB_STEP_SUMMARY, l.join('\n') + '\n', { flag: 'a' });
}
