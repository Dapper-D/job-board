import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COUNTRIES, countriesOf, poolFiles } from '../src/scan/country.mjs';
import { isCanada, makeJob } from '../src/scan/job.mjs';

test('a country is listed only on positive evidence', () => {
  assert.deepEqual(countriesOf('Toronto, Canada'), ['CA']);
  assert.deepEqual(countriesOf('Vancouver, BC'), ['CA']);
  assert.deepEqual(countriesOf('London, United Kingdom'), ['GB']);
  assert.deepEqual(countriesOf('Edinburgh, Scotland'), ['GB']);
  assert.deepEqual(countriesOf('Reading, Berkshire'), ['GB']);   // county: one country only
  assert.deepEqual(countriesOf('Manchester, M1 4BT'), ['GB']);   // postcode shape
  assert.deepEqual(countriesOf('Toronto, M5V 2T6'), ['CA']);     // postcode shape
  assert.deepEqual(countriesOf('Austin, TX'), []);
  assert.deepEqual(countriesOf('Remote'), []);
  assert.deepEqual(countriesOf(''), []);
  assert.deepEqual(COUNTRIES, ['CA', 'GB']);
});
test('a bare ambiguous city belongs to nobody', () => {
  for (const loc of ['London', 'Surrey', 'Cambridge', 'Richmond', 'Hamilton', 'Windsor', 'Kingston', 'Halifax'])
    assert.deepEqual(countriesOf(loc), [], loc);
});
test('Walmart writes the country as (CAN)', () => {
  assert.deepEqual(countriesOf('(CAN) NS HALIFAX 03636 WM SUPERCENTER'), ['CA']);
});
test('a part that names another country is not read for Canadian city names', () => {
  assert.deepEqual(countriesOf('Halifax, West Yorkshire'), ['GB']);
  assert.deepEqual(countriesOf('Ontario, CA, United States'), []);
  assert.deepEqual(countriesOf('Vancouver, WA'), []);
});
test('a posting open in two countries is in both — this is ruling R1', () => {
  assert.deepEqual(countriesOf('London, UK / Toronto, ON'), ['CA', 'GB']);
  assert.deepEqual(countriesOf('Remote (Canada, United Kingdom, United States)', true), ['CA', 'GB']);
  assert.deepEqual(countriesOf('Remote / Vancouver, BC'), ['CA']);
});
test('remote-anywhere belongs to nobody until a person picks it', () => {
  assert.deepEqual(countriesOf('Remote - Anywhere', true), []);
  // Live defect: both were isCanada === true on the strength of "Worldwide" while naming nothing Canadian.
  assert.deepEqual(countriesOf('Greece / Finland / Sweden / United Kingdom / Ireland / Remote - Europe / Remote / Remote, Worldwide', true), ['GB']);
  assert.deepEqual(countriesOf('Wales / Remote, Worldwide / Remote - Europe / Remote / Remote (Anywhere)', true), ['GB']);
});
test('isCanada keeps its remote-anywhere branch; countriesOf does not have one', () => {
  assert.equal(isCanada('Remote - Anywhere', true), true);
  assert.equal(isCanada('Remote - Anywhere', false), false);
  assert.equal(isCanada('Remote - Anywhere, United States', true), false);
  assert.equal(isCanada('Toronto, ON'), true);
  assert.equal(isCanada('London, United Kingdom'), false);
});
test('makeJob records countries, and canada stays true for a Canadian job', () => {
  const base = { source: 't', company: 'Acme', title: 'Dev', url: 'https://example.com/1' };
  const ca = makeJob({ ...base, location: 'Toronto, ON' });
  assert.deepEqual(ca.countries, ['CA']);
  assert.equal(ca.canada, true);
  const gb = makeJob({ ...base, location: 'Leeds, West Yorkshire' });
  assert.deepEqual(gb.countries, ['GB']);
  assert.equal(gb.canada, false);
  const both = makeJob({ ...base, location: 'London, UK / Toronto, ON' });
  assert.deepEqual(both.countries, ['CA', 'GB']);
  assert.equal(both.canada, true);
  assert.deepEqual(makeJob({ ...base, location: 'Austin, TX' }).countries, []);
  assert.deepEqual(makeJob({ ...base, location: 'Austin, TX', countries: ['GB'] }).countries, ['GB']);
});
test('the Canadian pool filenames do not change', () => {
  assert.deepEqual(poolFiles('CA'), { pool: 'pool.json.gz', meta: 'pool-meta.json' });
  assert.deepEqual(poolFiles('GB'), { pool: 'pool-GB.json.gz', meta: 'pool-meta-GB.json' });
});

// ---- fix round 1 ----
test('a province code inside a bracketed list still counts', () => {
  assert.deepEqual(countriesOf('Remote (Victoria, BC)'), ['CA']);
  assert.deepEqual(countriesOf('Remote (Burlington, ON)'), ['CA']);
  assert.deepEqual(countriesOf('Hybrid (Richmond, BC)'), ['CA']);
  assert.equal(isCanada('Remote (Victoria, BC)', true), true);
});
test('a bracketed place keeps the country or state that disambiguates it', () => {
  assert.deepEqual(countriesOf('Remote (Vancouver, WA)'), []);
  assert.deepEqual(countriesOf('Remote (Ontario, CA, United States)'), []);
  assert.deepEqual(countriesOf('Ontario, CA, United States'), []);
  assert.equal(isCanada('Remote (Vancouver, WA)', true), false);
});
test('a UK county or postcode shape beside a foreign place is not Britain', () => {
  assert.deepEqual(countriesOf('Berkshire County, MA'), []);
  assert.deepEqual(countriesOf('Pittsfield, Berkshire, MA'), []);
  assert.deepEqual(countriesOf('Suite A12BC Dallas TX'), []);
  assert.deepEqual(countriesOf('Sydney, New South Wales'), []);
  assert.deepEqual(countriesOf('Reading, Berkshire'), ['GB']);
  assert.deepEqual(countriesOf('London SW1A 1AA'), ['GB']);
});
test('a Canadian-sounding city beside a foreign country or US state is not Canada', () => {
  assert.deepEqual(countriesOf('Laval, France'), []);
  assert.deepEqual(countriesOf('Abbotsford, Victoria, Australia'), []);
  assert.deepEqual(countriesOf('Toronto, OH'), []);
  assert.deepEqual(countriesOf('Toronto, OH 44101'), []);
  assert.deepEqual(countriesOf('SEA, SF, NY, Toronto'), ['CA']); // a list of cities, not a state
  assert.deepEqual(countriesOf('Toronto, ON'), ['CA']);
});
test('a source that asserts Canada is the hiring system\'s own country field', () => {
  const base = { source: 't', company: 'Acme', title: 'Dev', url: 'https://example.com/1' };
  assert.deepEqual(makeJob({ ...base, location: '3 Locations', canada: true }).countries, ['CA']);
  assert.deepEqual(makeJob({ ...base, location: 'London, UK', canada: true }).countries, ['CA', 'GB']);
  assert.deepEqual(makeJob({ ...base, location: '3 Locations' }).countries, []);
  // the isCanada fallback is not a source assertion: a remote-anywhere job keeps no country
  const any = makeJob({ ...base, location: 'Remote - Anywhere', remote: true });
  assert.deepEqual(any.countries, []);
  assert.equal(any.canada, true);
});

test('the registered UK city list makes a bare unambiguous UK city GB, and still loses to a foreign place', async () => {
  const { CITIES_GB } = await import('../src/helper/places-gb.mjs');
  assert.ok(CITIES_GB.includes('edinburgh'));
  assert.deepEqual(makeJob({ source: 's', company: 'C', nativeId: '1', title: 'Dev', url: 'https://x.example/1', location: 'Edinburgh' }).countries, ['GB']);
  assert.deepEqual(countriesOf('Leeds'), ['GB']);
  assert.deepEqual(countriesOf('Leeds, AL'), []);
  assert.deepEqual(countriesOf('Glasgow, Montana, United States'), []);
  assert.deepEqual(countriesOf('London'), []);
  assert.deepEqual(countriesOf('New Glasgow, NS'), ['CA']);   // a Canadian place that contains a UK city name
  assert.deepEqual(countriesOf('New Glasgow, Nova Scotia'), ['CA']);
  assert.deepEqual(countriesOf('Leeds, ON'), ['CA']);
  assert.deepEqual(countriesOf('Toronto, ON / Edinburgh'), ['CA', 'GB']);
});
test('country.mjs still imports nothing', async () => {
  const { readFileSync } = await import('node:fs');
  assert.doesNotMatch(readFileSync(new URL('../src/scan/country.mjs', import.meta.url), 'utf8'), /^\s*import\s/m);
});

// ---- final fix wave ----
test('a Canadian province name does not outrank a US state beside it', () => {
  assert.deepEqual(countriesOf('Ontario, CA'), []);          // Ontario, California
  assert.deepEqual(countriesOf('Ontario, OR'), []);
  assert.deepEqual(countriesOf('Ontario, California'), []);
  assert.deepEqual(countriesOf('Quebec, MO'), []);
  assert.deepEqual(countriesOf('Ontario, CA, USA'), []);
  assert.deepEqual(countriesOf('Ontario, Canada'), ['CA']);  // the country name still wins
  assert.deepEqual(countriesOf('Vancouver, WA'), []);
  assert.deepEqual(countriesOf('London, ON'), ['CA']);
  assert.deepEqual(countriesOf('Toronto, Canada'), ['CA']);
  assert.deepEqual(countriesOf('Toronto, Ontario, CA'), ['CA']);   // CA as the ISO code after a real city
  assert.deepEqual(countriesOf('Ontario'), ['CA']);
});

test('a country listed in COUNTRIES with no rule yet reads as "no evidence", not a crash', () => {
  COUNTRIES.push('IE');
  try {
    assert.deepEqual(countriesOf('Toronto, ON'), ['CA']);
    assert.deepEqual(countriesOf('Dublin'), []);
  } finally { COUNTRIES.pop(); }
  assert.deepEqual(COUNTRIES, ['CA', 'GB']);
});
test('country.mjs on its own refuses to answer: the place lists are registered by job.mjs', async () => {
  const { execFileSync } = await import('node:child_process');
  const url = new URL('../src/scan/country.mjs', import.meta.url).href;
  const run = body => execFileSync(process.execPath, ['--input-type=module', '-e', `import * as c from ${JSON.stringify(url)}; ${body}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.throws(() => run("console.log(c.countriesOf('Edinburgh'))"), /job\.mjs/);
  assert.throws(() => run("console.log(c.namesOtherCountry('Tampa', 'CA'))"), /job\.mjs/);
  assert.equal(run("console.log(c.COUNTRIES.join())").trim(), 'CA,GB', 'the constants and poolFiles need no registration');
});
test('every file that reads a job\'s country through country.mjs also imports job.mjs', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const { join, relative } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  // fileURLToPath, not .pathname: on Windows .pathname is "/D:/a/..." and readdirSync then looks for "D:\\D:\\a\\...".
  const root = fileURLToPath(new URL('../src/', import.meta.url));
  const walk = d => readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith('.mjs') ? [join(d, e.name)] : []);
  const offenders = [];
  for (const f of walk(root)) {
    const src = readFileSync(f, 'utf8');
    const m = src.match(/import\s*\{([^}]*)\}\s*from\s*['"][^'"]*country\.mjs['"]/);
    if (!m || !/\b(countriesOf|namesOtherCountry)\b/.test(m[1])) continue;
    // join() gives backslashes on Windows, so compare on a slash-normalised copy of the path.
    if (f.replace(/\\/g, '/').endsWith('/scan/job.mjs') || /import[^;]*from\s*['"][^'"]*\/job\.mjs['"]/.test(src)) continue;
    offenders.push(relative(root, f).replace(/\\/g, '/'));
  }
  assert.deepEqual(offenders, []);
});
