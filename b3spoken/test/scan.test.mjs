import test from 'node:test';
import assert from 'node:assert/strict';
import { dedupe } from '../src/scan/scan.mjs';

test('the same role in two countries stays two jobs', () => {
  const out = dedupe([
    { id: 'a', company: 'Acme', title: 'Account Executive (Toronto)', location: 'Toronto, ON', countries: ['CA'], url: 'https://a/1' },
    { id: 'b', company: 'Acme', title: 'Account Executive (London)', location: 'London, UK', countries: ['GB'], url: 'https://a/2' },
  ]);
  assert.equal(out.length, 2);
  assert.deepEqual(out.flatMap(j => j.countries).sort(), ['CA', 'GB']);
  assert.ok(out.every(j => j.duplicates === 0));
});

test('the same role twice in one country still merges', () => {
  const out = dedupe([
    { id: 'a', company: 'Acme', title: 'Account Executive', location: 'Toronto, ON', countries: ['CA'], url: 'https://a/1' },
    { id: 'b', company: 'Acme', title: 'Account Executive', location: 'Ottawa, ON', countries: ['CA'], url: 'https://a/2' },
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].location, 'Toronto, ON / Ottawa, ON');
  assert.equal(out[0].alsoAt.length, 1);
  assert.deepEqual(out[0].countries, ['CA']);
});

test('a job with no country merges only with others that have none', () => {
  const out = dedupe([
    { id: 'a', company: 'Acme', title: 'Engineer', location: 'Somewhere', countries: [], url: 'https://a/1' },
    { id: 'b', company: 'Acme', title: 'Engineer', location: 'Elsewhere', countries: [], url: 'https://a/2' },
    { id: 'c', company: 'Acme', title: 'Engineer', location: 'Toronto, ON', countries: ['CA'], url: 'https://a/3' },
  ]);
  assert.equal(out.length, 2);
  const none = out.find(j => j.countries.length === 0);
  assert.equal(none.duplicates, 1);
  assert.deepEqual(out.find(j => j.countries.length).countries, ['CA']);
});

test('a posting open in both countries stays one job in both', () => {
  const out = dedupe([{ id: 'a', company: 'Acme', title: 'Engineer', location: 'Remote (Canada, UK)', countries: ['CA', 'GB'], url: 'https://a/1' }]);
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].countries, ['CA', 'GB']);
});

test('a two-country posting is a different key from either single country', () => {
  const out = dedupe([
    { id: 'a', company: 'Acme', title: 'Engineer', location: 'Toronto', countries: ['CA'], url: 'https://a/1' },
    { id: 'b', company: 'Acme', title: 'Engineer', location: 'London', countries: ['GB'], url: 'https://a/2' },
    { id: 'c', company: 'Acme', title: 'Engineer', location: 'Remote (Canada, UK)', countries: ['CA', 'GB'], url: 'https://a/3' },
  ]);
  assert.equal(out.length, 3);
});

test('two records sharing one URL collapse to one, whatever countries they carry', () => {
  const out = dedupe([
    { id: 'a', company: 'Acme', title: 'Engineer', location: 'Toronto', countries: ['CA'], url: 'https://a/same' },
    { id: 'b', company: 'Acme', title: 'Engineer', location: 'London', countries: ['GB'], url: 'https://a/same' },
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].duplicates, 1);
  assert.equal(out[0].location, 'Toronto / London');
  assert.deepEqual(out[0].countries, ['CA', 'GB']);
});

// ---- which jobs the scan keeps: those with a country we build for ----
import { scanEmployers } from '../src/scan/scan.mjs';
import { SOURCES } from '../src/scan/sources/index.mjs';
import { makeJob } from '../src/scan/job.mjs';

async function scanFake(jobs, employer = {}, opts = {}) {
  SOURCES.__fake = { fetchJobs: async () => jobs };
  try { return await scanEmployers([{ name: 'X', source: '__fake', target: {}, ...employer }], opts); }
  finally { delete SOURCES.__fake; }
}
const mk = (id, location, extra = {}) => makeJob({ source: 'greenhouse', company: 'Acme', nativeId: id, title: 'Role ' + id, url: 'https://x/' + id, location, description: 'd', ...extra });

test('a UK-only job survives the scan', async () => {
  const gb = mk('1', 'Manchester, M1 4BT');
  assert.deepEqual([gb.countries, gb.canada], [['GB'], false]); // the shape the old filter threw away
  const { jobs } = await scanFake([gb]);
  assert.deepEqual(jobs.map(j => j.id), [gb.id]);
  assert.deepEqual(jobs[0].countries, ['GB']);
});

test('a Canada-only job still survives, and a two-country job survives once', async () => {
  const ca = mk('2', 'Toronto, ON'), both = mk('3', 'Toronto, ON / Manchester, M1 4BT');
  assert.deepEqual(both.countries, ['CA', 'GB']);
  const { jobs, report } = await scanFake([ca, both]);
  assert.deepEqual(jobs.map(j => j.id).sort(), [ca.id, both.id].sort());
  assert.ok(jobs.every(j => j.canada === true));
  assert.deepEqual(report[0].byCountry, { CA: 2, GB: 1 });
  assert.equal(report[0].kept, 2);
});

test('a job with no country is dropped', async () => {
  const none = mk('4', 'Remote', { remote: true });
  assert.deepEqual(none.countries, []);
  assert.deepEqual((await scanFake([none])).jobs, []);
});

test('homeCountry adds CA to a bare-city job, but not to one that names another country', async () => {
  const bare = { id: 'f1', title: 'Clerk', location: 'Head Office', canada: false, countries: [] };
  const abroad = { id: 'f2', title: 'Analyst', location: 'Seattle, WA', canada: false, countries: [] };
  const { jobs } = await scanFake([bare, abroad], { homeCountry: 'CA' });
  assert.deepEqual(jobs.map(j => j.id), ['f1']);
  assert.deepEqual([jobs[0].countries, jobs[0].canada], [['CA'], true]);
  const uk = { id: 'f3', title: 'Dev', location: 'Leeds LS1 4AP', canada: false, countries: ['GB'] }; // positive evidence for GB: not made Canadian
  assert.deepEqual((await scanFake([uk], { homeCountry: 'CA' })).jobs[0].countries, ['GB']);
});

test('the countries option narrows the scan', async () => {
  const gb = mk('5', 'Manchester, M1 4BT'), ca = mk('6', 'Toronto, ON');
  assert.deepEqual((await scanFake([gb, ca], {}, { countries: ['CA'] })).jobs.map(j => j.id), [ca.id]);
  assert.deepEqual((await scanFake([gb, ca], {}, { countries: ['GB'] })).jobs.map(j => j.id), [gb.id]);
});

test('homeCountry: a bare city at a CA employer is CA; at an employer with none it stays empty; a named other county is not CA', async () => {
  const mkj = (id, location) => ({ id, title: 'Analyst', location, canada: false, countries: [] });
  const ca = await scanFake([mkj('h1', 'Halifax')], { homeCountry: 'CA' });
  assert.deepEqual(ca.jobs.map(j => [j.countries, j.canada]), [[['CA'], true]]);
  const none = await scanFake([mkj('h2', 'Halifax')], {});
  assert.deepEqual(none.jobs, []);
  const yorks = await scanFake([mk('h3', 'Halifax, West Yorkshire')], { homeCountry: 'CA' }); // a real job: makeJob read the county
  assert.deepEqual(yorks.jobs.map(j => j.countries), [['GB']]);
});

test('homeCountry never stamps a location that names a US state, a foreign country or another country\'s region', async () => {
  const at = async (home, location) => (await scanFake([mk('r' + location, location)], { homeCountry: home })).jobs.map(j => j.countries);
  // CA
  assert.deepEqual(await at('CA', 'London'), [['CA']]);
  assert.deepEqual(await at('CA', 'Austin, TX'), []);
  assert.deepEqual(await at('CA', 'Austin, Texas'), []);
  assert.deepEqual(await at('CA', 'Berlin, Germany'), []);
  assert.deepEqual(await at('CA', 'Halifax, West Yorkshire'), [['GB']]);
  assert.deepEqual(await at('CA', 'Remote'), [['CA']]);        // bare Remote at a Canadian employer: shipped behaviour kept
  // GB: the same guard, so the next country inherits it
  assert.deepEqual(await at('GB', 'London'), [['GB']]);
  assert.deepEqual(await at('GB', 'Austin, TX'), []);
  assert.deepEqual(await at('GB', 'Austin, Texas'), []);
  assert.deepEqual(await at('GB', 'Berlin, Germany'), []);
  assert.deepEqual(await at('GB', 'Remote'), []);              // a worldwide job is not filed under one country
  assert.deepEqual(await at('GB', 'Toronto, ON'), [['CA']]);
});

// ---- final fix wave: the employer-country fallback only fills a location that names no place ----
test('homeCountry fills a location that names no place, or a place the home country itself knows', async () => {
  const at = async (home, location) => (await scanFake([mk('n' + location, location)], { homeCountry: home })).jobs.map(j => j.countries);
  for (const loc of ['', 'Remote', '3 Locations', 'Multiple Locations', 'Head Office', 'Store 1234', 'Moose Jaw', 'Rimouski', 'Mirabel', 'Halifax', 'London'])
    assert.deepEqual(await at('CA', loc), [['CA']], `CA: ${loc}`);
  for (const loc of ['', '2 Locations', 'London', 'Manchester'])
    assert.deepEqual(await at('GB', loc), [['GB']], `GB: ${loc}`);
});
test('homeCountry does not claim a bare place it has never heard of, or a Remote plus a country code', async () => {
  const at = async (home, location) => (await scanFake([mk('b' + location, location)], { homeCountry: home })).jobs.map(j => j.countries);
  for (const loc of ['Tampa', 'Phoenix', 'Seattle', 'Chicago', 'Boston', 'Denver', 'Dubai', 'Bengaluru', 'Paris', 'Amsterdam', 'Berlin', 'Sydney', 'Tokyo', 'Remote, US', 'Remote - US', 'US - Remote', 'Greenwood'])
    for (const home of ['CA', 'GB']) assert.deepEqual(await at(home, loc), [], `${home}: ${loc}`);
});

// ---- the countries a scan was asked for reach the source ----
test('scanEmployers tells each source which countries to scan', async () => {
  const seen = [];
  SOURCES.__fake = { fetchJobs: async (...args) => { seen.push(args); return []; } };
  try {
    await scanEmployers([{ name: 'X', source: '__fake', target: { board: 'b' } }], { countries: ['GB'] });
    await scanEmployers([{ name: 'X', source: '__fake', target: { board: 'b' } }]);
  } finally { delete SOURCES.__fake; }
  assert.deepEqual(seen[0], [{ name: 'X', board: 'b' }, { countries: ['GB'] }]);
  assert.deepEqual(seen[1][1], { countries: ['CA', 'GB'] }); // the default is every country the scan builds for
});

test('scanEmployers refuses an empty country list, loudly and before any fetch', async () => {
  let called = false;
  SOURCES.__fake = { fetchJobs: async () => { called = true; return []; } };
  try {
    const refuses = list => assert.rejects(scanEmployers([{ name: 'X', source: '__fake', target: {} }], { countries: list }), /scanEmployers needs at least one country to scan for/);
    await refuses([]);
    // Not a list at all: `countries: 'GB'` passes a bare length check and `new Set('GB')` then asks for 'G' and 'B',
    // and `countries: null` would throw something with no answer in it.
    await refuses('GB');
    await refuses(null);
  } finally { delete SOURCES.__fake; }
  assert.equal(called, false);
});

test('a job with no country is not given the employer home country when the source answered for that country', async () => {
  // A board with a Canada filter answers for Canada completely, so a job that did not come back under it is not in
  // Canada - however little its own location text says. Stamping it would put a job on the wrong country's board.
  const vague = () => ({ id: 'w1', title: 'Analyst', location: '7 Locations', canada: false, countries: [] });
  assert.deepEqual((await scanFake(Object.assign([vague()], { faceted: ['CA'] }), { homeCountry: 'CA' })).jobs, []);
  // A board that answered for no country at all keeps the fallback exactly as it is today.
  assert.deepEqual((await scanFake([vague()], { homeCountry: 'CA' })).jobs.map(j => j.countries), [['CA']]);
  // So does a board that answered only for another country.
  assert.deepEqual((await scanFake(Object.assign([vague()], { faceted: ['GB'] }), { homeCountry: 'CA' })).jobs.map(j => j.countries), [['CA']]);
  // A pass that failed is not an answer, but it is not a licence to guess either: nothing is known about Canada on
  // that board this run, and a wrong country cannot be taken back. The report already says the count is short.
  const broke = Object.assign([vague()], { faceted: [], partial: [{ country: 'CA', error: 'HTTP 429' }] });
  assert.deepEqual((await scanFake(broke, { homeCountry: 'CA' })).jobs, []);
});

test('jobs on a board that identifies them in the query stay separate jobs', () => {
  const out = dedupe([
    { id: 'a', company: 'Databricks', title: 'Pre-sales Manager', location: 'Toronto, ON', countries: ['CA'], url: 'https://databricks.com/company/careers/open-positions/job?gh_jid=1' },
    { id: 'b', company: 'Databricks', title: 'Solutions Architect', location: 'Toronto, ON', countries: ['CA'], url: 'https://databricks.com/company/careers/open-positions/job?gh_jid=2' },
    { id: 'c', company: 'Databricks', title: 'Account Executive', location: 'Vancouver, BC', countries: ['CA'], url: 'https://databricks.com/company/careers/open-positions/job?gh_jid=3' },
  ]);
  assert.equal(out.length, 3);
  assert.ok(out.every(j => j.duplicates === 0));
});

test('one posting reached by two tracked links is still one job', () => {
  const out = dedupe([
    { id: 'a', company: 'Acme', title: 'Engineer', location: 'Toronto, ON', countries: ['CA'], url: 'https://boards.greenhouse.io/acme/jobs/5' },
    { id: 'b', company: 'Acme', title: 'Engineer', location: 'Toronto, ON', countries: ['CA'], url: 'https://boards.greenhouse.io/acme/jobs/5?utm_source=indeed' },
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].duplicates, 1);
});
