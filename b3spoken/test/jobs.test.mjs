// The board filters by country first, then by region inside a country.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { boardFilterOf, inRegion, homeFirst, queryJobs, refreshJobBank } from '../src/helper/jobs.mjs';

const now = Date.parse('2026-12-10T12:00:00Z');
const j = (id, countries, location, extra = {}) => ({ id, title: 'Developer', company: 'Acme', countries, location, postedAt: '2026-12-09T00:00:00Z', ...extra });

test('a GB job never passes a CA region filter', () => {
  assert.equal(inRegion({ countries: ['GB'], location: 'London, UK' }, 'CA', 'ON'), false);
  assert.equal(inRegion({ countries: ['GB'], location: 'Canada Off-Site' }, 'CA', 'ON'), false); // even a place that reads Canadian
});
test('a CA job with no province still passes its own CA filter', () => {
  assert.equal(inRegion({ countries: ['CA'], location: 'Canada Off-Site' }, 'CA', 'ON'), true);
  assert.equal(inRegion({ countries: ['CA'], location: 'Toronto, ON' }, 'CA', 'BC'), false);
});
test('a job in both countries passes either country’s filter', () => {
  const both = { countries: ['CA', 'GB'], location: 'Remote (Canada, UK)' };
  assert.equal(inRegion(both, 'CA', 'ON'), true);
  assert.equal(inRegion(both, 'GB', 'LDN'), true);
});
test('a GB job with no region found passes its own GB filter, and one in another region does not', () => {
  assert.equal(inRegion({ countries: ['GB'], location: 'United Kingdom' }, 'GB', 'LDN'), true);
  assert.equal(inRegion({ countries: ['GB'], location: 'Leeds, UK' }, 'GB', 'LDN'), false);
});
test('a job with no country reaches no board', () => {
  assert.equal(queryJobs([j('x', [], 'Toronto, ON')], { country: 'CA', now }).total, 0);
  assert.equal(queryJobs([j('x', [], 'London, UK')], { country: 'GB', now }).total, 0);
});
test('a Canadian user’s Ontario filter lets no UK job through, remote or not', () => {
  const jobs = [j('ca', ['CA'], 'Toronto, ON'), j('gb', ['GB'], 'London, UK'), j('gbr', ['GB'], 'Remote - UK', { remote: true })];
  assert.deepEqual(queryJobs(jobs, { country: 'CA', region: 'ON', now }).jobs.map(x => x.id), ['ca']);
});
test('a person set to both countries sees both, each filtered by its own regions', () => {
  const jobs = [j('on', ['CA'], 'Toronto, ON'), j('bc', ['CA'], 'Burnaby, BC'), j('ldn', ['GB'], 'London, UK'), j('leeds', ['GB'], 'Leeds, UK')];
  const r = queryJobs(jobs, { country: ['CA', 'GB'], region: { CA: ['ON'], GB: ['LDN'] }, now });
  assert.deepEqual(r.jobs.map(x => x.id).sort(), ['ldn', 'on']);
  assert.equal(queryJobs(jobs, { country: ['CA', 'GB'], now }).total, 4);
});
test('homeFirst puts the person’s own countries first, in the order they picked them', () => {
  const places = ['Remote - US', 'London, UK', 'Toronto, ON'];
  assert.deepEqual(homeFirst(places, ['CA'], false), ['Toronto, ON', 'Remote - US', 'London, UK']);
  assert.deepEqual(homeFirst(places, ['GB'], false), ['London, UK', 'Remote - US', 'Toronto, ON']);
  assert.deepEqual(homeFirst(places, ['GB', 'CA'], false), ['London, UK', 'Toronto, ON', 'Remote - US']);
  assert.deepEqual(homeFirst(places, ['CA', 'GB'], false), ['Toronto, ON', 'London, UK', 'Remote - US']);
  assert.deepEqual(homeFirst(['Remote (Canada)', 'Remote (United Kingdom)'], ['GB'], true), ['Remote (United Kingdom)', 'Remote (Canada)']);
});
test('the board card leads with a UK person’s own place', () => {
  const job = j('x', ['CA', 'GB'], 'Toronto, ON / London, UK');
  assert.equal(queryJobs([job], { country: 'GB', now }).jobs[0].location, 'London, UK / Toronto, ON');
  assert.equal(queryJobs([job], { country: 'CA', now }).jobs[0].location, 'Toronto, ON / London, UK');
});
test('Job Bank is not asked for by a helper that is not set to Canada', async () => {
  let asked = 0;
  const fetchJobs = async () => { asked++; return []; };
  const r = await refreshJobBank(mkdtempSync(join(tmpdir(), 'b3-jb-')), { keywords: ['dev'] }, { countries: ['GB'], fetchJobs, force: true });
  assert.equal(asked, 0);
  assert.deepEqual(r.jobs, []);
  await refreshJobBank(mkdtempSync(join(tmpdir(), 'b3-jb-')), { keywords: ['dev'] }, { countries: ['GB', 'CA'], fetchJobs, force: true });
  assert.equal(asked, 1);
});

test('a CA profile with two regions gives a board filter covering both', () => {
  const f = boardFilterOf({ countries: [{ code: 'CA', mode: 'any', regions: ['ON', 'BC'] }] });
  const jobs = [j('on', ['CA'], 'Toronto, ON'), j('bc', ['CA'], 'Burnaby, BC'), j('ab', ['CA'], 'Calgary, AB')];
  assert.deepEqual(queryJobs(jobs, { ...f, now }).jobs.map(x => x.id).sort(), ['bc', 'on']);
});
test('a CA-any plus GB-onsite profile does not apply one mode to both countries', () => {
  const f = boardFilterOf({ countries: [{ code: 'CA', mode: 'any', regions: ['ON'] }, { code: 'GB', mode: 'onsite', regions: ['LDN'] }] });
  assert.deepEqual(f.remote, { CA: 'yes', GB: 'no' });
  const jobs = [j('caR', ['CA'], 'Remote - Halifax, NS', { remote: true }), j('gbR', ['GB'], 'Remote - Leeds, UK', { remote: true }), j('ldn', ['GB'], 'London, UK')];
  // A remote job outside the picked region stays for Canada (any); for GB onsite it does not.
  assert.deepEqual(queryJobs(jobs, { ...f, now }).jobs.map(x => x.id).sort(), ['caR', 'ldn']);
  const remoteOnly = boardFilterOf({ countries: [{ code: 'CA', mode: 'remote', regions: [] }, { code: 'GB', mode: 'any', regions: [] }] });
  assert.deepEqual(queryJobs([j('t', ['CA'], 'Toronto, ON'), j('l', ['GB'], 'London, UK')], { ...remoteOnly, now }).jobs.map(x => x.id), ['l']);
});

test('each country keeps its own region, and the board shows the union', () => {
  const jobs = [j('toronto', ['CA'], 'Toronto, ON'), j('vancouver', ['CA'], 'Vancouver, BC'), j('manchester', ['GB'], 'Manchester, UK'), j('london', ['GB'], 'London, UK')];
  const got = queryJobs(jobs, { country: ['CA', 'GB'], region: { CA: 'ON', GB: '' }, now });
  assert.deepEqual(got.jobs.map(x => x.id).sort(), ['london', 'manchester', 'toronto']);
});
