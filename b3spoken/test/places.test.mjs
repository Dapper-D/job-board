// Board province filter: employers often name only the city.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { provincesOf } from '../src/helper/places.mjs';
import { inRegion, queryJobs } from '../src/helper/jobs.mjs';
import * as jobsMod from '../src/helper/jobs.mjs';
import { stampFirstSeen } from '../src/scan/daily.mjs';

const P = l => [...provincesOf(l)].sort().join(',');

test('cities, codes and province names give the province', () => {
  assert.equal(P('Burnaby, Canada'), 'BC');
  assert.equal(P('Surrey, Canada'), 'BC');
  assert.equal(P('Vancouver / Toronto'), 'BC,ON');
  assert.equal(P('Toronto - 100 Adelaide St W'), 'ON');
  assert.equal(P('SAANICH STORE - 7055'), 'BC');
  assert.equal(P('Chilliwack, CA-BC, Canada'), 'BC');
  assert.equal(P('(CAN) ON LISTOWEL 01160 WAL-MART'), 'ON');
  assert.equal(P('Canada - Montreal QC 630 boul René Lévesque Ouest'), 'QC');
  assert.equal(P('Montréal, Québec, CA, H3A 0A8'), 'QC');
  assert.equal(P('Maple Ridge / Pitt Meadows, Canada'), 'BC');
});

test('look-alike names go to the right place or nowhere', () => {
  assert.equal(P('Richmond Hill, ON'), 'ON'); // not also Richmond, BC
  assert.equal(P('Richmond, Canada'), 'BC');
  assert.equal(P('North Vancouver'), 'BC');
  assert.equal(P('Victoriaville'), 'QC'); // not Victoria, BC
  assert.equal(P('Richmond, VA / Toronto'), 'ON');
  assert.equal(P('Kirkland, WA'), '');
  assert.equal(P('London, England / Vancouver, WA'), '');
  assert.equal(P('Ontario, CA, United States'), ''); // Ontario, California
  assert.equal(P('Abbotsford, Victoria, Australia'), '');
  assert.equal(P('Hybrid - On site'), '');
  assert.equal(P('Canada (Hybrid)'), '');
});

test('the board keeps BC jobs named by city only', () => {
  assert.ok(inRegion({ countries: ['CA'], location: 'Burnaby, Canada' }, 'CA', 'BC'));
  assert.ok(!inRegion({ countries: ['CA'], location: 'Burnaby, Canada' }, 'CA', 'ON'));
  const now = Date.parse('2026-11-10T12:00:00Z');
  const jobs = [
    { id: 'a', title: 'Developer', countries: ['CA'], location: 'Surrey, Canada', postedAt: '2026-11-09T00:00:00Z' },
    { id: 'b', title: 'Developer', countries: ['CA'], location: 'Toronto Office', postedAt: '2026-11-09T00:00:00Z' },
    { id: 'c', title: 'Developer', countries: ['CA'], location: 'Vancouver, Canada', firstSeen: '2026-11-10' }, // no posting date: first seen today
    { id: 'd', title: 'Developer', countries: ['CA'], location: 'Vancouver, Canada', firstSeen: '2026-10-01' }, // first seen long ago
    { id: 'e', title: 'Developer', countries: ['CA'], location: 'Vancouver, Canada' }, // no date at all
  ];
  assert.deepEqual(queryJobs(jobs, { country: 'CA', region: 'BC', now }).jobs.map(j => j.id).sort(), ['a', 'c']);
});

test('undated jobs keep the day the scan first saw them', () => {
  const pool = [{ id: 'x', postedAt: '2026-11-09T00:00:00Z' }, { id: 'y' }, { id: 'z' }];
  const keep = stampFirstSeen(pool, { y: '2026-11-01', gone: '2026-10-01' }, '2026-11-10');
  assert.deepEqual(keep, { y: '2026-11-01', z: '2026-11-10' }); // closed jobs are forgotten
  assert.equal(pool[0].firstSeen, undefined);
  assert.equal(pool[1].firstSeen, '2026-11-01');
});

test('a job open to several regions lists its Canadian places first', () => {
  const canadaFirst = (places, remote) => jobsMod.homeFirst(places, ['CA'], remote);
  assert.deepEqual(canadaFirst('Remote - US / Remote - Canada / United States'.split(' / '), true), ['Remote - Canada', 'Remote - US', 'United States']);
  assert.deepEqual(canadaFirst('Remote (United Kingdom) / Remote (Canada)'.split(' / '), true), ['Remote (Canada)', 'Remote (United Kingdom)']);
  assert.deepEqual(canadaFirst(['Toronto, ON', 'Montreal, QC'], false), ['Toronto, ON', 'Montreal, QC']); // all Canadian: order kept
  assert.deepEqual(canadaFirst(['New York, NY', 'London, UK'], true), ['New York, NY', 'London, UK']); // none Canadian: order kept
  assert.deepEqual(canadaFirst(['Vancouver, BC'], false), ['Vancouver, BC']);
  // The board's own list leads with the Canadian place.
  const j = { id: 'x', title: 'Developer', company: 'Acme', countries: ['CA'], location: 'Remote US / Remote Canada', remote: true, postedAt: new Date().toISOString(), description: 'Build things' };
  assert.equal(jobsMod.queryJobs([j], { sort: 'date' }).jobs[0].location, 'Remote Canada / Remote US');
});

test('a UK location resolves to no province', () => {
  for (const loc of ['Halifax, West Yorkshire', 'Surrey, GB', 'Richmond, Greater London'])
    assert.equal(provincesOf(loc).size, 0, loc);
});

// ---- Region lookup per country (registry) ----
import { regionsOf, regionsFor, regionName } from '../src/helper/places.mjs';
import { CITIES_GB, REGIONS as GB_REGIONS, regionsOf as regionsOfGb } from '../src/helper/places-gb.mjs';

const R = (l, c = 'GB') => [...regionsOf(l, c)].sort().join(',');

test('UK regions come from counties, cities and postcode areas', () => {
  assert.deepEqual([...regionsOf('Manchester, Greater Manchester', 'GB')], ['NW']);
  assert.deepEqual([...regionsOf('Edinburgh, Scotland', 'GB')], ['SCT']);
  assert.deepEqual([...regionsOf('Reading, Berkshire', 'GB')], ['SE']);
  assert.deepEqual([...regionsOf('London, UK', 'GB')], ['LDN']);
});
test('a region lookup never crosses countries', () => {
  assert.equal(regionsOf('Toronto, ON', 'GB').size, 0);
  assert.equal(regionsOf('London, UK', 'CA').size, 0);
  assert.equal(regionsOf('Toronto, ON', 'CA').has('ON'), true);
});
test('an unknown country has no regions and does not throw', () => {
  assert.equal(regionsOf('Berlin, Germany', 'DE').size, 0);
  assert.deepEqual(regionsFor('DE'), []);
  assert.equal(regionsOf('London, UK', 'constructor').size, 0);
});
test('the registry lists each country\'s regions in display order, with names', () => {
  assert.deepEqual(regionsFor('GB'), ['LDN', 'SE', 'SW', 'EE', 'EM', 'WM', 'NW', 'NE', 'YH', 'SCT', 'WLS', 'NIR']);
  assert.equal(regionsFor('CA')[0], 'BC');
  assert.equal(regionsFor('CA').length, 13);
  assert.equal(regionName('CA', 'BC'), 'British Columbia');
  assert.equal(regionName('GB', 'YH'), 'Yorkshire and the Humber');
  assert.equal(regionName('GB', 'ZZ'), 'ZZ');
  assert.equal(regionName('DE', 'BE'), 'BE');
  assert.equal(R('Burnaby, Canada', 'CA'), 'BC');
});
test('UK postcodes and the straddling areas', () => {
  assert.equal(R('SW1A 1AA'), 'LDN');
  assert.equal(R('Leeds LS1 4AP'), 'YH');
  assert.equal(R('Cardiff CF10 1EP'), 'WLS');
  assert.equal(R('Belfast BT1 5GS'), 'NIR');
  assert.equal(R('Croydon CR0 1AA'), 'LDN,SE');
  assert.equal(R('Toronto, M5V 3L9'), '');
  assert.equal(R('Unit A12BC'), '');
});
test('a UK place with a county, postcode or country needs no further evidence', () => {
  assert.equal(R('London, England'), 'LDN');
  assert.equal(R('Guildford, Surrey, UK'), 'SE');
  assert.equal(R('Newcastle, England'), 'NE');
  assert.equal(R('Stoke-on-Trent'), 'WM');
  assert.equal(R('Cardiff, Wales'), 'WLS');
  assert.equal(R('Belfast, Northern Ireland'), 'NIR');
});
// Asked cold - is this place British? - a bare shared name is not evidence. That is the question src/scan/country.mjs
// asks, and the module's own default answers it. The registry below is asked a different question.
test('names shared with Canadian or US places are not British on their own', () => {
  for (const l of ['London', 'Reading', 'Surrey', 'Cambridge', 'Birmingham', 'Manchester', 'Richmond, Surrey', 'Hamilton'])
    assert.equal([...regionsOfGb(l)].sort().join(','), '', l);
});

// regionsOf(location, country) is only ever asked about a job already known to be in that country: inRegion checks the
// country first. So inside a British job "London" is London, not Ontario, and a job that spells the country in a sibling
// part ("London / United Kingdom", which several boards write) is in London too, not in every region at once.
test('inside a job already placed in Britain, a bare shared name is that place', () => {
  assert.equal(R('London'), 'LDN');
  assert.equal(R('Reading'), 'SE');
  assert.equal(R('Manchester'), 'NW');
  assert.equal(R('London / United Kingdom'), 'LDN');
  assert.equal(R('United Kingdom / London'), 'LDN');
  assert.equal(R('Manchester; United Kingdom'), 'NW');
  // The country still has to be Britain, and a part that names somewhere else is still skipped.
  assert.equal(R('London', 'CA'), 'ON');
  assert.equal(R('Reading, PA / United Kingdom'), '');
  assert.equal(R('London, Ontario / United Kingdom'), '');
  // Corroboration from a sibling part is still held to the nation that part names: Bangor is in both Wales and
  // Northern Ireland, and "Bangor / Scotland" is neither.
  assert.equal(R('Bangor, Northern Ireland'), 'NIR');
  assert.equal(R('Bangor / Scotland'), 'SCT');
});
test('a part naming Canada or a US state never yields a UK region', () => {
  for (const l of ['Berkshire County, MA', 'Manchester, NH', 'London, Ontario, Canada', 'Leeds, AL', 'Glasgow, KY',
    'Birmingham, Alabama, United States', 'Reading, PA', 'Cambridge, MA 02139', 'Bristol, CT', 'Vancouver, BC'])
    assert.equal(R(l), '', l);
});
test('an explicit UK country name outranks the veto, and "new" places are not British', () => {
  assert.equal(R('Remote (Canada, United Kingdom)'), '');
  assert.equal(R('Leeds, United Kingdom'), 'YH');
  assert.equal(R('Sydney, New South Wales'), '');
  assert.equal(R('Boston, New England'), '');
});
test('"greater manchester" and "west yorkshire" are used up, and several places give several regions', () => {
  assert.equal(R('Greater London'), 'LDN');
  assert.equal(R('West Yorkshire'), 'YH');
  assert.equal(R('Edinburgh / Leeds / Bristol, UK'), 'SCT,SW,YH');
  // Inside a British job, Bristol is Bristol: a job listed in both towns is in both regions. Asked cold the shared
  // name is still nothing on its own, and Leeds, which no Canadian or US town shares, still stands alone.
  assert.equal(R('Leeds / Bristol'), 'SW,YH');
  assert.equal([...regionsOfGb('Leeds / Bristol')].sort().join(','), 'YH');
});
test('every city on the bare-name list resolves to a region on its own', () => {
  assert.ok(CITIES_GB.length > 40);
  for (const c of CITIES_GB) {
    const got = regionsOf(c, 'GB');
    assert.equal(got.size, 1, `${c} -> ${[...got]}`);
    assert.ok(GB_REGIONS[[...got][0]], c);
  }
  assert.deepEqual([...regionsOf('Edinburgh', 'GB')], ['SCT']);
});
test('the bare-name list holds no name a Canadian or US place of size shares', () => {
  for (const n of ['london', 'surrey', 'cambridge', 'richmond', 'hamilton', 'windsor', 'kingston', 'halifax', 'birmingham', 'newcastle',
    'victoria', 'durham', 'essex', 'kent', 'cornwall', 'hull', 'chatham', 'woodstock', 'stratford', 'perth', 'bedford', 'brantford',
    'lincoln', 'peterborough', 'oxford', 'exeter', 'manchester', 'liverpool', 'bristol', 'brighton', 'aberdeen', 'portsmouth',
    'southampton', 'coventry', 'swansea'])
    assert.ok(!CITIES_GB.includes(n), n);
});

// ---- Fix round 1: written-out US states, nation-specific corroboration, foreign "New ..." names ----
test('a written-out US state vetoes a bare UK city name', () => {
  for (const [l, was] of [['Leeds, Alabama', 'YH'], ['Glasgow, Kentucky', 'SCT'], ['Sheffield, Massachusetts', 'YH'],
    ['Belfast, Maine', 'NIR'], ['Nottingham, Maryland', 'EM'], ['Cardiff, California', 'WLS']])
    assert.equal(R(l), '', `${l} (was ${was})`);
});
test('a written-out state also vetoes a shared name that a county would corroborate', () => {
  assert.equal(R('Reading, Berkshire, Massachusetts'), '');
  assert.equal(R('Reading, Pennsylvania'), '');
  assert.equal(R('Cambridge, Massachusetts'), '');
});
test('UK evidence beside no state name is unaffected by the state veto', () => {
  assert.equal(R('Leeds, West Yorkshire'), 'YH');
  assert.equal(R('Glasgow, Scotland'), 'SCT');
});
test('a shared name counts only in the nation the part names', () => {
  assert.equal(R('Bangor, Northern Ireland'), 'NIR');
  assert.equal(R('Bangor, Wales'), 'WLS');
  assert.equal(R('Bangor, UK'), 'NIR,WLS');
});
test('foreign "New ..." names do not lend a UK region to a part with a UK word', () => {
  assert.equal(R('Remote (UK or New York)'), '');
  assert.equal(R('Remote (UK or New Hampshire)'), '');
  assert.equal(R('UK / New London'), '');
  assert.equal(R('Sydney, New South Wales, UK'), '');
  assert.equal(R('Leeds, UK or New England'), 'YH');
});

// Towns the region map lacked, each one seen in the published UK pool with jobs that landed in no region at all.
// "Isle of Bute" rather than "Rothesay", because New Brunswick has a Rothesay too.
test('UK towns found missing from the region map', () => {
  assert.equal(R('Cannock, GB'), 'WM');
  assert.equal(R('Feltham, United Kingdom'), 'LDN');
  assert.equal(R('Gatwick, United Kingdom'), 'SE');
  assert.equal(R('Burgess Hill, United Kingdom'), 'SE');
  assert.equal(R('Corby - Diperk'), 'EM');
  assert.equal(R('Townhead Rothesay, Isle of Bute'), 'SCT');
  assert.equal(R('Rothesay, NB'), '');
});
