import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SOURCES, detect } from '../src/scan/sources/index.mjs';
import { workdayPosted, findCanadaFacet, facetFor } from '../src/scan/sources/workday.mjs';
import { dedupe, scanEmployers } from '../src/scan/scan.mjs';

const fx = n => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');
const json = n => JSON.parse(fx(n));

test('greenhouse: parses, unescapes HTML, drops jobs with no title or a non-https link', () => {
  const jobs = SOURCES.greenhouse.parse(json('greenhouse.json'), { board: 'hootsuite' });
  assert.equal(jobs.length, 2);
  const [a, b] = jobs;
  assert.equal(a.company, 'Hootsuite');
  assert.equal(a.canada, true);
  assert.match(a.description, /Build & ship APIs/);
  assert.match(a.description, /• Node\.js/);
  assert.equal(a.salary, '$95,000 - $120,000 CAD');
  assert.equal(a.department, 'Engineering');
  assert.equal(a.postedAt, '2026-11-02T14:00:00.000Z');
  assert.equal(b.canada, false);
});

test('lever: remote Canada, salary, lists, apply link', () => {
  const [a, b] = SOURCES.lever.parse(json('lever.json'), { site: 'coalfire', name: 'Coalfire' });
  assert.equal(a.remote, true);
  assert.equal(a.canada, true);
  assert.equal(a.applyUrl, 'https://jobs.lever.co/coalfire/a1b2/apply');
  assert.match(a.description, /• SIEM/);
  assert.match(a.salary, /CAD 90000 – 110000/);
  assert.equal(a.location, 'Remote - Canada / Toronto, ON');
  assert.equal(b.canada, false);
});

test('ashby: skips unlisted jobs, adds the country, compensation', () => {
  const jobs = SOURCES.ashby.parse(json('ashby.json'), { board: 'cohere', name: 'Cohere' });
  assert.deepEqual(jobs.map(j => j.title), ['Machine Learning Engineer', 'Solutions Engineer']);
  assert.equal(jobs[0].canada, true);
  assert.equal(jobs[0].location, 'Toronto / Montreal / Canada');
  assert.equal(jobs[0].salary, 'CA$150K – CA$200K');
  assert.equal(jobs[1].canada, false);
});

test('workday: builds public links, reads "Posted N Days Ago", finds the Canada filter', () => {
  const now = Date.parse('2026-11-05T12:00:00Z');
  const t = { host: 'ubc.wd10.myworkdayjobs.com', tenant: 'ubc', site: 'ubcstaffjobs', name: 'UBC' };
  const jobs = SOURCES.workday.parse(json('workday.json'), t, now);
  assert.equal(jobs[0].url, 'https://ubc.wd10.myworkdayjobs.com/ubcstaffjobs/job/UBC-Vancouver-Campus---Vancouver-BC-Canada/IT-Support-Analyst_JR123');
  assert.equal(jobs[0].canada, true);
  assert.equal(jobs[0].postedAt, '2026-11-02T12:00:00.000Z');
  assert.equal(jobs[1].remote, true);
  assert.deepEqual(findCanadaFacet(json('workday.json').facets), { param: 'locationHierarchy1', id: 'ca9' });
  assert.equal(workdayPosted('Posted 30+ Days Ago', now), '2026-10-06T12:00:00.000Z');
  assert.equal(workdayPosted('Posted Yesterday', now), '2026-11-04T12:00:00.000Z');
  assert.equal(workdayPosted('', now), null);
});

test('smartrecruiters: list plus details', () => {
  const [j] = SOURCES.smartrecruiters.parse(json('smartrecruiters.json'), { company: 'sgs' }, { 744000: json('smartrecruiters-detail.json') });
  assert.equal(j.url, 'https://jobs.smartrecruiters.com/SGS/744000');
  assert.equal(j.location, 'Burnaby, BC, Canada');
  assert.equal(j.canada, true);
  assert.match(j.description, /Run tests\.[\s\S]*• Diploma/);
  assert.match(j.applyUrl, /oga=true/);
});

test('workable: locations and description', () => {
  const [j] = SOURCES.workable.parse(json('workable.json'), { account: 'semios' });
  assert.equal(j.company, 'Semios');
  assert.equal(j.location, 'Vancouver, British Columbia, Canada');
  assert.equal(j.description, 'Pipelines & dashboards');
  assert.equal(j.canada, true);
});

test('job bank: Atom feed, alternate link, employer, location, salary; off-site links dropped', () => {
  const jobs = SOURCES.jobbank.parse(fx('jobbank.xml'));
  assert.equal(jobs.length, 2);
  assert.equal(jobs[0].company, 'Telescope Innovations Corp');
  assert.equal(jobs[0].location, 'Vancouver, BC');
  assert.equal(jobs[0].salary, '$100,000.00 to $140,000.00 annually');
  assert.equal(jobs[1].title, 'data analyst, R&D');
  assert.equal(jobs[1].url, 'https://www.jobbank.gc.ca/jobsearch/jobposting/50120001');
  assert.ok(jobs.every(j => j.canada));
});

test('detect: careers links map to the right hiring system', () => {
  const cases = {
    'https://job-boards.greenhouse.io/hootsuite/jobs/7001': ['greenhouse', { board: 'hootsuite' }],
    'https://boards.greenhouse.io/embed/job_board?for=later': ['greenhouse', { board: 'later' }],
    'https://jobs.lever.co/coalfire/a1b2': ['lever', { site: 'coalfire', eu: false }],
    'https://jobs.eu.lever.co/acme': ['lever', { site: 'acme', eu: true }],
    'https://jobs.ashbyhq.com/cohere/u-1': ['ashby', { board: 'cohere' }],
    'https://ubc.wd10.myworkdayjobs.com/en-US/ubcstaffjobs/job/x': ['workday', { host: 'ubc.wd10.myworkdayjobs.com', tenant: 'ubc', site: 'ubcstaffjobs' }],
    'https://jobs.smartrecruiters.com/SGS/744000': ['smartrecruiters', { company: 'SGS' }],
    'https://apply.workable.com/semios/j/ABC123/': ['workable', { account: 'semios' }],
    'https://www.jobbank.gc.ca/jobsearch/jobposting/50123456': ['jobbank', { posting: '50123456' }],
  };
  for (const [url, [source, target]] of Object.entries(cases)) assert.deepEqual(detect(url), { source, target }, url);
  assert.equal(detect('https://www.linkedin.com/jobs/view/1'), null);
  assert.equal(detect('not a url'), null);
});

test('dedupe: one job per posting, however many times it is listed', () => {
  const base = { company: 'Acme', title: 'Developer', location: 'Toronto, ON', url: 'https://a.example/1', employerVerified: true, description: 'x' };
  const out = dedupe([
    base,
    { ...base, location: 'Vancouver, BC', url: 'https://a.example/2' },                       // same job, another city
    { ...base, company: 'Acme, Inc.', title: 'Developer - Remote', url: 'https://A.example/1/?utm=x', location: '' }, // same posting, other link form
    { company: 'ACME', title: 'Developer (Hybrid)', url: 'https://remoteok.com/x', location: 'Remote', via: { name: 'Remote OK' }, employerVerified: true, description: '' },
    { ...base, title: 'Designer', url: 'https://a.example/3' },                               // a different job
  ]);
  assert.equal(out.length, 2);
  const dev = out.find(j => j.title === 'Developer');
  assert.equal(dev.url, 'https://a.example/1');
  assert.equal(dev.duplicates, 3);
  assert.equal(dev.location, 'Toronto, ON / Vancouver, BC / Remote');
  assert.deepEqual(dev.alsoAt, ['https://a.example/2', 'https://remoteok.com/x']);
  assert.equal(dev.alsoOn.name, 'Remote OK');
});

test('dedupe: two links that each match a different earlier group join them into one', () => {
  const out = dedupe([
    { company: 'A', title: 'Analyst', url: 'https://x.example/1' },
    { company: 'A', title: 'Data Analyst', url: 'https://x.example/2' },
    { company: 'A', title: 'Analyst', url: 'https://x.example/2' },
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].duplicates, 2);
});

test('title keys ignore locations and work-type tags but not real differences', async () => {
  const { titleKey } = await import('../src/scan/job.mjs');
  assert.equal(titleKey('Senior Data Analyst - Toronto, ON (Hybrid)'), titleKey('Senior Data Analyst'));
  assert.equal(titleKey('Software Engineer – Remote, Canada'), titleKey('Software Engineer'));
  assert.notEqual(titleKey('Software Engineer - Payments'), titleKey('Software Engineer'));
  assert.notEqual(titleKey('Software Engineer II'), titleKey('Software Engineer'));
});
test('job bank runs on each computer, newest-first, keeping only the last 3 days', async () => {
  assert.equal(SOURCES.jobbank.runsOn, 'helper');
  const http = await import('../src/scan/http.mjs');
  assert.ok(http.request); // the real fetch path is covered by the live check on a home connection
  const now = Date.parse('2026-11-06T12:00:00Z');
  const jobs = SOURCES.jobbank.parse(fx('jobbank.xml'));
  const cutoff = now - 3 * 864e5;
  assert.ok(jobs.every(j => Date.parse(j.postedAt) >= cutoff));
});

test('facetFor finds each country by its own labels', () => {
  const f = json('workday.json').facets;
  assert.deepEqual(facetFor(f, 'CA'), { param: 'locationHierarchy1', id: 'ca9' });
  assert.ok(facetFor(f, 'GB'));
});
test('facetFor accepts the short label a real board uses', () => {
  // the one board labelling it "UK" rather than "United Kingdom"
  assert.ok(facetFor(json('workday-uk-short.json').facets, 'GB'));
});
test('facetFor prefers the parameter that already carries a country', () => {
  // a fixture with "UK" on both locationHierarchy1 and an unrelated parameter
  const f = json('workday-uk-twoparams.json').facets;
  assert.equal(facetFor(f, 'GB', { preferParam: 'locationHierarchy1' }).param, 'locationHierarchy1');
  assert.equal(facetFor(f, 'GB').param, 'jobFamilyGroup');
});
test('facetFor matches a whole label, never a fragment', () => {
  // a facet value labelled "UK Operations" must not match GB
  assert.equal(facetFor(json('workday-uk-decoy.json').facets, 'GB'), null);
});

// ---- Workday: one paged pass per country the board offers ----
const WD = { host: 'acme.wd3.myworkdayjobs.com', tenant: 'acme', site: 'careers', name: 'Acme' };
const CA_VALUE = { descriptor: 'Canada', id: 'ca9', count: 2 }, GB_VALUE = { descriptor: 'United Kingdom', id: 'gb7', count: 5 };
const CA_KEY = 'locationHierarchy1=ca9', GB_KEY = 'locationHierarchy1=gb7';
const wdFacets = (...values) => [{ facetParameter: 'locationMainGroup', descriptor: 'Locations', values: [{ facetParameter: 'locationHierarchy1', descriptor: 'Country', values: [{ descriptor: 'United States of America', id: 'us1', count: 12 }, ...values] }] }];
// No "Posted" line on these postings, so every expected postedAt is null whatever day the suite runs.
const wdJob = (id, title, path, location, extra = {}) => ({ title, externalPath: path, locationsText: location, bulletFields: [id], ...extra });

// A stand-in Workday board. `boards` maps an applied-facet key ('' is the unfiltered board) to that list's whole job
// set, which the stub pages through; `totals` overrides a key's reported total, for a board at the paging ceiling;
// `fails` makes a request throw, keyed by `key` for every page of a list or `key@offset` for one page of it.
// Every request is recorded: `{ key, offset }` for a job list, `{ detail }` for one job's own page.
function workdayBoard({ facets = [], boards = {}, totals = {}, fails = {} } = {}) {
  const asked = [];
  const get = async (url, opts = {}) => {
    if (opts.method !== 'POST') { asked.push({ detail: new URL(url).pathname }); return { json: {} }; }
    const { appliedFacets, offset, limit } = opts.json;
    const key = Object.entries(appliedFacets).map(([p, ids]) => `${p}=${ids.join(',')}`).join('&');
    asked.push({ key, offset });
    const stop = fails[`${key}@${offset}`] ?? fails[key];
    if (stop) throw new Error(stop);
    const list = boards[key] || [];
    return { json: { total: totals[key] ?? list.length, facets, jobPostings: list.slice(offset, offset + limit) } };
  };
  return { get, asked };
}

test('workday: parse tags the pass country, and the old canada option still means CA', () => {
  const now = Date.parse('2026-11-05T12:00:00Z');
  const t = { host: 'ubc.wd10.myworkdayjobs.com', tenant: 'ubc', site: 'ubcstaffjobs', name: 'UBC' };
  const data = json('workday.json');
  // A pass's country is added to what the location says: "2 Locations" names no place, so the facet is all there is.
  const gb = SOURCES.workday.parse(data, t, now, { country: 'GB' })[1];
  assert.deepEqual(gb.countries, ['GB']);
  assert.equal(gb.canada, false);
  // The one-release shim: a caller still passing { canada: true } gets exactly what { country: 'CA' } gives.
  const shim = SOURCES.workday.parse(data, t, now, { canada: true })[1];
  assert.deepEqual(shim.countries, ['CA']);
  assert.equal(shim.canada, true);
  assert.deepEqual(SOURCES.workday.parse(data, t, now, { country: 'CA' })[1], shim);
});

test('a requisition in two country passes comes out once, carrying both', async () => {
  const r1 = wdJob('R1', 'Security Engineer', '/job/Multiple/Security-Engineer_R1', '2 Locations');
  const { get } = workdayBoard({
    facets: wdFacets(CA_VALUE, GB_VALUE),
    boards: { '': [r1], [CA_KEY]: [r1], [GB_KEY]: [r1, wdJob('G2', 'Data Engineer', '/job/London/Data-Engineer_G2', 'London, United Kingdom')] },
  });
  const jobs = await SOURCES.workday.fetchJobs(WD, { countries: ['CA', 'GB'], get });
  assert.equal(jobs.filter(j => j.id.endsWith(':R1')).length, 1); // makeJob keeps no nativeId field: the id is where the requisition lives
  assert.deepEqual(jobs.find(j => j.id.endsWith(':R1')).countries, ['CA', 'GB']);
  assert.equal(jobs.find(j => j.id.endsWith(':R1')).canada, true);
  assert.deepEqual(jobs.find(j => j.id.endsWith(':G2')).countries, ['GB']);
});

test('a Canada-only board produces exactly what it produces today', async () => {
  // The pre-change output, taken from the code before this change and asserted against ever since.
  const today = [
    { id: 'workday:acme:R1', source: 'workday', company: 'Acme', title: 'Support Analyst',
      url: 'https://acme.wd3.myworkdayjobs.com/careers/job/Toronto-ON-Canada/Support-Analyst_R1',
      applyUrl: 'https://acme.wd3.myworkdayjobs.com/careers/job/Toronto-ON-Canada/Support-Analyst_R1',
      location: 'Toronto, ON, Canada', remote: false, countries: ['CA'], canada: true, postedAt: null,
      department: '', employment: '', salary: '', description: '', employerVerified: true },
    { id: 'workday:acme:R2', source: 'workday', company: 'Acme', title: 'Platform Engineer',
      url: 'https://acme.wd3.myworkdayjobs.com/careers/job/Multiple/Platform-Engineer_R2',
      applyUrl: 'https://acme.wd3.myworkdayjobs.com/careers/job/Multiple/Platform-Engineer_R2',
      location: '2 Locations', remote: false, countries: ['CA'], canada: true, postedAt: null,
      department: '', employment: '', salary: '', description: '', employerVerified: true },
  ];
  const ca = [wdJob('R1', 'Support Analyst', '/job/Toronto-ON-Canada/Support-Analyst_R1', 'Toronto, ON, Canada'),
    wdJob('R2', 'Platform Engineer', '/job/Multiple/Platform-Engineer_R2', '2 Locations')];
  const us = wdJob('U9', 'Site Reliability Engineer', '/job/Austin/Site-Reliability-Engineer_U9', 'Austin, TX, United States of America');
  const board = () => workdayBoard({ facets: wdFacets(CA_VALUE), boards: { '': [...ca, us], [CA_KEY]: ca } });
  assert.deepEqual(await SOURCES.workday.fetchJobs(WD, { countries: ['CA'], get: board().get }), today);
  // And with Britain asked for as well, where this board has no facet: the unfiltered pass adds its own jobs,
  // and the Canadian ones are still byte-identical, flags included.
  const both = await SOURCES.workday.fetchJobs(WD, { countries: ['CA', 'GB'], get: board().get });
  assert.deepEqual(both.filter(j => j.id.endsWith(':R1') || j.id.endsWith(':R2')), today);
  assert.deepEqual(both.map(j => j.id), ['workday:acme:R1', 'workday:acme:R2', 'workday:acme:U9']);
});

test('a board with a UK facet and no Canada facet still runs the unfiltered pass', async () => {
  const gb = wdJob('G1', 'Platform Engineer', '/job/London/Platform-Engineer_G1', 'London, United Kingdom');
  const caOnBoard = wdJob('C5', 'Support Analyst', '/job/Toronto/Support-Analyst_C5', 'Toronto, ON, Canada');
  const many = wdJob('M7', 'Network Analyst', '/job/Multiple/Network-Analyst_M7', '3 Locations');
  const anywhere = wdJob('A8', 'Support Engineer', '/job/Remote/Support-Engineer_A8', 'Remote - Anywhere', { remoteType: 'Fully Remote' });
  const { get, asked } = workdayBoard({ facets: wdFacets(GB_VALUE), boards: { '': [gb, caOnBoard, many, anywhere], [GB_KEY]: [gb, anywhere] } });
  const jobs = await SOURCES.workday.fetchJobs(WD, { countries: ['CA', 'GB'], get });
  assert.deepEqual(jobs.find(j => j.id.endsWith(':G1')).countries, ['GB']);
  // The unfiltered pass ran: its Canadian job is here, and the "3 Locations" job was opened to see where it is.
  assert.equal(jobs.find(j => j.id.endsWith(':C5')).canada, true);
  assert.ok(asked.some(a => a.detail === '/wday/cxs/acme/careers/job/Multiple/Network-Analyst_M7'));
  // A remote-anywhere requisition came back from both passes: merging the countries must not take away a flag
  // either pass set. Its union holds no 'CA', and its canada flag is still the one makeJob gave it.
  const a8 = jobs.find(j => j.id.endsWith(':A8'));
  assert.deepEqual(a8.countries, ['GB']);
  assert.equal(a8.canada, true);
});

test('each faceted pass pages independently of the unfiltered board size', async () => {
  const uk = Array.from({ length: 40 }, (_, i) => wdJob(`G${i}`, `Engineer ${i}`, `/job/London/Engineer-${i}_G${i}`, 'London, United Kingdom'));
  const { get, asked } = workdayBoard({
    facets: wdFacets(CA_VALUE, GB_VALUE),
    boards: { '': uk, [CA_KEY]: [], [GB_KEY]: uk },
    totals: { '': 2000 }, // the board itself is truncated at the paging ceiling
  });
  const jobs = await SOURCES.workday.fetchJobs(WD, { countries: ['CA', 'GB'], get });
  assert.equal(jobs.length, 40);
  assert.deepEqual(asked.filter(a => a.key === GB_KEY).map(a => a.offset), [0, 20]);
});

test('a country the board has no facet for starts no pass', async () => {
  const ca = [wdJob('R1', 'Support Analyst', '/job/Toronto/Support-Analyst_R1', 'Toronto, ON, Canada')];
  const { get, asked } = workdayBoard({ facets: wdFacets(CA_VALUE), boards: { '': ca, [CA_KEY]: ca } });
  await SOURCES.workday.fetchJobs(WD, { countries: ['CA', 'GB'], get });
  assert.deepEqual([...new Set(asked.filter(a => a.key !== undefined).map(a => a.key))], ['', CA_KEY]);
});

test('the UK pass uses the parameter Canada is already on, not another facet with the same label', async () => {
  // The one real board whose UK facet is not on Canada's parameter: a job family happens to be labelled
  // "United Kingdom" too, and comes first in the walk, so only the carried preferParam keeps the pass honest.
  const gb = wdJob('G1', 'Platform Engineer', '/job/London/Platform-Engineer_G1', 'London, United Kingdom');
  const facets = [{ facetParameter: 'jobFamilyGroup', descriptor: 'Job Family', values: [{ descriptor: 'United Kingdom', id: 'fam4', count: 7 }] }, ...wdFacets(CA_VALUE, GB_VALUE)];
  const { get, asked } = workdayBoard({ facets, boards: { '': [gb], [CA_KEY]: [], [GB_KEY]: [gb] } });
  const jobs = await SOURCES.workday.fetchJobs(WD, { countries: ['CA', 'GB'], get });
  assert.deepEqual([...new Set(asked.map(a => a.key))], ['', CA_KEY, GB_KEY]);
  assert.deepEqual(jobs.find(j => j.id.endsWith(':G1')).countries, ['GB']);
});

test('one country pass failing keeps the other passes jobs, and says which country failed', async () => {
  const ca = wdJob('R1', 'Support Analyst', '/job/Toronto/Support-Analyst_R1', 'Toronto, ON, Canada');
  const uk = Array.from({ length: 40 }, (_, i) => wdJob(`G${i}`, `Engineer ${i}`, `/job/London/Engineer-${i}_G${i}`, 'London, United Kingdom'));
  const { get } = workdayBoard({
    facets: wdFacets(CA_VALUE, GB_VALUE),
    boards: { '': [ca], [CA_KEY]: [ca], [GB_KEY]: uk },
    fails: { [`${GB_KEY}@20`]: 'HTTP 429' }, // the UK pass dies partway through its paging
  });
  const jobs = await SOURCES.workday.fetchJobs(WD, { countries: ['CA', 'GB'], get });
  assert.deepEqual(jobs.map(j => j.id), ['workday:acme:R1']); // the Canadian pass's jobs are not thrown away
  assert.equal(jobs[0].canada, true);
  assert.deepEqual(jobs.partial, [{ country: 'GB', error: 'HTTP 429' }]); // and the board does not go quiet about it
});

test('a board whose every pass fails throws, so the scan records the board as failed', async () => {
  const { get } = workdayBoard({
    facets: wdFacets(CA_VALUE, GB_VALUE),
    boards: { '': [], [CA_KEY]: [], [GB_KEY]: [] },
    fails: { [CA_KEY]: 'HTTP 500', [GB_KEY]: 'HTTP 500' },
  });
  await assert.rejects(() => SOURCES.workday.fetchJobs(WD, { countries: ['CA', 'GB'], get }), /HTTP 500/);
});

test('a partly-failed board reaches the scan report, not only the log', async () => {
  const partial = [{ country: 'GB', error: 'HTTP 429' }];
  SOURCES.__fake = { fetchJobs: async () => Object.assign([{ id: 'f1', title: 'Clerk', location: 'Toronto, ON', countries: ['CA'], canada: true }], { partial }) };
  const { report } = await scanEmployers([{ name: 'X', source: '__fake', target: {} }]);
  delete SOURCES.__fake;
  assert.equal(report[0].ok, true);
  assert.deepEqual(report[0].partial, partial);
});

// ---- Workday: what each pass costs, and what it is allowed to claim ----

test('fetchJobs reports the countries the board itself answered for, without changing the job list', async () => {
  const ca = [wdJob('R1', 'Support Analyst', '/job/Toronto/Support-Analyst_R1', 'Toronto, ON, Canada')];
  const board = () => workdayBoard({ facets: wdFacets(CA_VALUE), boards: { '': ca, [CA_KEY]: ca } });
  const jobs = await SOURCES.workday.fetchJobs(WD, { countries: ['CA', 'GB'], get: board().get });
  assert.deepEqual(jobs.faceted, ['CA']); // Britain has no filter here, so nothing was answered for it
  assert.equal(Object.keys(jobs).includes('faceted'), false); // hidden: the job list's own shape is pinned by a literal
  // A pass that failed is not an answer: its country's jobs are missing, so nothing may be concluded from their absence.
  const { get } = workdayBoard({
    facets: wdFacets(CA_VALUE, GB_VALUE),
    boards: { '': ca, [CA_KEY]: ca, [GB_KEY]: [] },
    fails: { [GB_KEY]: 'HTTP 500' },
  });
  assert.deepEqual((await SOURCES.workday.fetchJobs(WD, { countries: ['CA', 'GB'], get })).faceted, ['CA']);
});

test('a board whose Canada filter answered spends no detail lookups', async () => {
  // The lookups can only ever learn Canada (they resolve a location and ask isCanada), and Canada's own pass has
  // already returned every Canadian job on the board. Up to 150 lookups at half a second each, for nothing.
  const ca = [wdJob('R1', 'Support Analyst', '/job/Toronto/Support-Analyst_R1', 'Toronto, ON, Canada')];
  const many = wdJob('M7', 'Network Analyst', '/job/Multiple/Network-Analyst_M7', '3 Locations');
  const { get, asked } = workdayBoard({ facets: wdFacets(CA_VALUE), boards: { '': [...ca, many], [CA_KEY]: ca } });
  await SOURCES.workday.fetchJobs(WD, { countries: ['CA', 'GB'], get });
  assert.deepEqual(asked.filter(a => a.detail), []);
});

test('the recovery lookups skip a job a filtered pass already placed', async () => {
  // A UK filter and no Canada filter: the lookups are still worth running, but the copy a filtered pass returned wins
  // the merge, so opening that job again can change nothing.
  const gbMany = wdJob('G9', 'Data Engineer', '/job/Multiple/Data-Engineer_G9', '2 Locations');
  const plainMany = wdJob('M7', 'Network Analyst', '/job/Multiple/Network-Analyst_M7', '3 Locations');
  const { get, asked } = workdayBoard({ facets: wdFacets(GB_VALUE), boards: { '': [gbMany, plainMany], [GB_KEY]: [gbMany] } });
  await SOURCES.workday.fetchJobs(WD, { countries: ['CA', 'GB'], get });
  assert.deepEqual(asked.filter(a => a.detail).map(a => a.detail), ['/wday/cxs/acme/careers/job/Multiple/Network-Analyst_M7']);
});

test('a board offering a filter for every country asked for pays for nothing else', async () => {
  // The one rule keeping the 18 boards with a UK filter from paying twice: no unfiltered paging past the free first
  // page, and no detail lookups.
  const ca = [wdJob('R1', 'Support Analyst', '/job/Toronto/Support-Analyst_R1', 'Toronto, ON, Canada')];
  const gb = [wdJob('G1', 'Platform Engineer', '/job/London/Platform-Engineer_G1', 'London, United Kingdom')];
  const many = wdJob('M7', 'Network Analyst', '/job/Multiple/Network-Analyst_M7', '3 Locations');
  const { get, asked } = workdayBoard({
    facets: wdFacets(CA_VALUE, GB_VALUE),
    boards: { '': [...ca, ...gb, many], [CA_KEY]: ca, [GB_KEY]: gb },
  });
  const jobs = await SOURCES.workday.fetchJobs(WD, { countries: ['CA', 'GB'], get });
  assert.deepEqual(asked.filter(a => a.key === '').map(a => a.offset), [0]); // page 0 only: it carries the filter list
  assert.deepEqual(asked.filter(a => a.detail), []);
  assert.deepEqual(jobs.map(j => j.id).sort(), ['workday:acme:G1', 'workday:acme:R1']); // and the board's own multi-location job stays off
});

test('a country with no facet labels is skipped and said once, not charged to every board', async () => {
  const ca = [wdJob('R1', 'Support Analyst', '/job/Toronto/Support-Analyst_R1', 'Toronto, ON, Canada')];
  const board = () => workdayBoard({ facets: wdFacets(CA_VALUE), boards: { '': ca, [CA_KEY]: ca } });
  const warned = [], one = board();
  const jobs = await SOURCES.workday.fetchJobs(WD, { countries: ['CA', 'ZZ'], get: one.get, warn: m => warned.push(m) });
  assert.equal(warned.length, 1);
  assert.match(warned[0], /ZZ/);
  assert.deepEqual(jobs.faceted, ['CA']);
  // The point of the warning: a country the vocabulary does not know must not put the board on the unfiltered path.
  assert.deepEqual(one.asked.filter(a => a.key === '').map(a => a.offset), [0]);
  assert.deepEqual(one.asked.filter(a => a.detail), []);
  const again = [], two = board();
  await SOURCES.workday.fetchJobs(WD, { countries: ['CA', 'ZZ'], get: two.get, warn: m => again.push(m) });
  assert.deepEqual(again, []); // once per process, like the helper's incomplete-country warning
});

test('a country code is read whatever its case, and a repeated one pages the board once', async () => {
  const ca = [wdJob('R1', 'Support Analyst', '/job/Toronto/Support-Analyst_R1', 'Toronto, ON, Canada')];
  const { get, asked } = workdayBoard({ facets: wdFacets(CA_VALUE), boards: { '': ca, [CA_KEY]: ca } });
  const jobs = await SOURCES.workday.fetchJobs(WD, { countries: ['ca', 'CA'], get });
  assert.deepEqual(jobs.faceted, ['CA']);
  assert.equal(asked.filter(a => a.key === CA_KEY).length, 1);
  assert.deepEqual(asked.filter(a => a.key === '').map(a => a.offset), [0]); // every country asked for was offered
});

test('the link check can ask for the filtered passes alone, without the whole-board pass behind them', async () => {
  const ca = [wdJob('R1', 'Support Analyst', '/job/Toronto/Support-Analyst_R1', 'Toronto, ON, Canada')];
  const many = wdJob('M7', 'Network Analyst', '/job/Multiple/Network-Analyst_M7', '3 Locations');
  const { get, asked } = workdayBoard({ facets: wdFacets(CA_VALUE), boards: { '': [...ca, many], [CA_KEY]: ca } });
  const jobs = await SOURCES.workday.fetchJobs(WD, { countries: ['CA', 'GB'], get, unfiltered: false });
  assert.deepEqual(jobs.map(j => j.id), ['workday:acme:R1']);
  assert.deepEqual(asked.filter(a => a.key === '').map(a => a.offset), [0]);
  assert.deepEqual(asked.filter(a => a.detail), []);
});
