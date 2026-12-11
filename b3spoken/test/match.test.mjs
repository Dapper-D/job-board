import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePay, scoreJob, REGION_WORDS, CITIZEN_ONLY_BY_COUNTRY } from '../src/helper/tailor/match.mjs';
import { readFileSync } from 'node:fs';
import { extractText } from '../src/helper/resume/extract.mjs';
import { buildLibrary } from '../src/helper/resume/library.mjs';
import { marketFor } from '../src/helper/tailor/career.mjs';
import { planResume } from '../src/helper/tailor/tailor.mjs';

test('pounds parse, and stay pounds', () => {
  const p = parsePay('£55,000 - £65,000 per annum', { salaryField: true });
  assert.deepEqual(p, { min: 55000, max: 65000, unit: 'year', currency: 'GBP' });
});
test('a GBP hourly rate parses', () => {
  assert.deepEqual(parsePay('£28 per hour', { salaryField: true }),
                   { min: 58240, max: 58240, unit: 'hour', currency: 'GBP' });
});
test('pounds are never converted', () => {
  assert.equal(parsePay('£100,000 a year', { salaryField: true }).max, 100000);
});
test('Canadian dollars now say so', () => {
  assert.equal(parsePay('$90,000 a year', { salaryField: true }).currency, 'CAD');
});
test('the GBP code reads as pounds, and US dollars still convert and say USD', () => {
  assert.equal(parsePay('GBP 60000 - 80000 yearly').currency, 'GBP');
  assert.deepEqual(parsePay('USD 100000 – 140000 yearly'), { min: 137000, max: 191800, unit: 'year', currency: 'USD' });
});

const ctx = profile => ({ resumeNorm: 'python sql', skills: ['python', 'sql'], years: 3, roles: ['Engineer'], profile });
const lib = buildLibrary(extractText(readFileSync(new URL('./fixtures/resume/sample-resume.docx', import.meta.url)), 'x.docx').text);
const stopsOf = (job, profile) => scoreJob(job, ctx(profile)).stops;

test('a pay floor only meets a figure in its own currency', () => {
  const job = { title: 'Engineer', countries: ['GB'], salary: '£45,000 a year', description: '' };
  const profile = { countries: [{ code: 'GB', payFloor: 55000, payFloorUnit: 'year', currency: 'GBP' }] };
  const stops = stopsOf(job, profile);
  assert.ok(stops.some(s => /below your lowest/.test(s)));
  assert.ok(stops.every(s => !/\$/.test(s)) && stops.some(s => /£45,000/.test(s) && /£55,000/.test(s)), 'pounds are printed as pounds');
});
test('a CAD floor never judges a GBP figure', () => {
  const job = { title: 'Engineer', countries: ['GB'], salary: '£45,000 a year', description: '' };
  const profile = { countries: [{ code: 'GB', payFloor: 90000, payFloorUnit: 'year', currency: 'CAD' }] };
  assert.deepEqual(stopsOf(job, profile).filter(s => /below your lowest/.test(s)), []);
});
test('the legacy single-country field also works, and a pound figure gives no pay score against a CAD floor', () => {
  const profile = { countries: [{ code: 'CA', payFloor: 90000, payFloorUnit: 'year', currency: 'CAD' }] };
  const job = { title: 'Engineer', country: 'CA', salary: '£10,000 a year', description: '' };
  assert.deepEqual(stopsOf(job, profile), []);
  assert.ok(!scoreJob(job, ctx(profile)).reasons.some(r => /Pay (meets|reaches)/.test(r)));
});
test('a remote UK job is not skipped for a UK person', () => {
  const job = { title: 'Engineer (UK, Remote)', countries: ['GB'], remote: true, description: '' };
  assert.deepEqual(stopsOf(job, { countries: [{ code: 'GB', mode: 'remote' }] }), []);
});
test('a remote UK job is still skipped for a Canada-only person', () => {
  const job = { title: 'Engineer (UK, Remote)', countries: ['GB'], remote: true, description: '' };
  assert.ok(stopsOf(job, { countries: [{ code: 'CA', mode: 'remote' }] }).some(s => /another region/.test(s)));
});
test('a UK citizen is not stopped by a job wanting British citizenship; a settled person is', () => {
  const job = { title: 'Engineer', countries: ['GB'], description: 'Must be a British citizen.' };
  assert.deepEqual(stopsOf(job, { countries: [{ code: 'GB', workAuth: 'citizen' }] }), []);
  assert.ok(stopsOf(job, { countries: [{ code: 'GB', workAuth: 'settled' }] }).some(s => /British citizenship/.test(s)));
});
test('Canadian citizenship wording does not stop a person judged under UK rules', () => {
  const job = { title: 'Engineer', countries: ['GB'], description: 'Must be a Canadian citizen.' };
  assert.deepEqual(stopsOf(job, { countries: [{ code: 'GB', workAuth: 'settled' }] }), []);
});
test('a clearance requirement stops a non-citizen in every country, and says clearance, not citizenship', () => {
  for (const code of ['CA', 'GB']) {
    const job = { title: 'Engineer', countries: [code], description: 'Must hold an active secret clearance.' };
    const stops = stopsOf(job, { countries: [{ code, workAuth: code === 'CA' ? 'permanent-resident' : 'settled' }] });
    assert.ok(stops.some(s => /clearance/.test(s) && !/citizenship/.test(s)), code);
  }
});
test('a job in a country the person did not pick scores without country stops', () => {
  const job = { title: 'Engineer', countries: ['GB'], salary: '£10,000 a year', description: '' };
  const profile = { countries: [{ code: 'CA', payFloor: 90000, payFloorUnit: 'year', currency: 'CAD', workAuth: 'needs-sponsorship' }] };
  assert.doesNotThrow(() => scoreJob(job, ctx(profile)));
  assert.deepEqual(stopsOf(job, profile), []);
  assert.doesNotThrow(() => scoreJob({ title: 'Engineer', description: '' }, ctx({})));
});
test('a job in two picked countries is judged by the better of the two', () => {
  const job = { title: 'Engineer', countries: ['CA', 'GB'], salary: '£45,000 a year', description: '' };
  const profile = { countries: [
    { code: 'CA', payFloor: 90000, payFloorUnit: 'year', currency: 'CAD' },
    { code: 'GB', payFloor: 55000, payFloorUnit: 'year', currency: 'GBP' } ] };
  // The CAD floor cannot judge pounds, the GBP floor does: the CA reading has no stop, so the job is not skipped.
  assert.deepEqual(stopsOf(job, profile), []);
  const both = { countries: [{ ...profile.countries[0], currency: 'CAD' }, { ...profile.countries[1], payFloor: 60000 }] };
  assert.deepEqual(stopsOf({ ...job, countries: ['GB'] }, both).length, 1);
});
test('each country has its own region words and citizenship wording', () => {
  assert.ok(REGION_WORDS.CA && REGION_WORDS.GB && CITIZEN_ONLY_BY_COUNTRY.CA && CITIZEN_ONLY_BY_COUNTRY.GB);
  assert.ok(!CITIZEN_ONLY_BY_COUNTRY.GB.test('Canadian citizenship required'));
});

test('a market rate never averages two currencies', () => {
  const jobs = [
    { id: 'a', title: 'Data Analyst', salary: '$70,000 - $80,000 per year' },
    { id: 'b', title: 'Data Analyst', salary: '$80,000 - $90,000 per year' },
    { id: 'c', title: 'Data Analyst', salary: '$90,000 - $100,000 per year' },
    { id: 'd', title: 'Data Analyst', salary: '£40,000 - £50,000 per year' },
    { id: 'e', title: 'Data Analyst', salary: '£50,000 - £60,000 per year' },
    { id: 'f', title: 'Data Analyst', salary: '£60,000 - £70,000 per year' } ];
  const m = marketFor('Data Analyst', jobs);
  assert.equal(m.count, 6);
  const by = Object.fromEntries(m.byCurrency.map(c => [c.currency, c]));
  assert.equal(by.CAD.median, 85000); assert.equal(by.GBP.median, 55000);
  assert.equal(m.median, 85000); assert.equal(m.currency, 'CAD'); assert.equal(m.paid, 3);
});
test('a currency with too few figures reports nothing instead of joining another pool', () => {
  const jobs = [
    { id: 'a', title: 'Data Analyst', salary: '$70,000 - $80,000 per year' },
    { id: 'b', title: 'Data Analyst', salary: '$80,000 - $90,000 per year' },
    { id: 'd', title: 'Data Analyst', salary: '£40,000 - £50,000 per year' } ];
  const m = marketFor('Data Analyst', jobs);
  assert.deepEqual(m.byCurrency.map(c => c.currency), ['CAD']);
  assert.equal(m.median, 85000); // the upper middle of two, as before
});

test('the resume prints the authorisation line of the job’s own country', () => {
  const profile = { countries: [
    { code: 'CA', workAuthLine: 'Open work permit' },
    { code: 'GB', workAuthLine: 'British citizen, no sponsorship needed' } ] };
  const plan = planResume(lib, { countries: ['GB'], title: 'Engineer' }, { profile });
  assert.match(JSON.stringify(plan), /British citizen/);
  assert.doesNotMatch(JSON.stringify(plan), /Open work permit/);
});
test('a job in a country with no authorisation line prints none, and a job with no country prints none', () => {
  const profile = { countries: [{ code: 'CA', workAuthLine: 'Open work permit' }, { code: 'GB', workAuthLine: '' }] };
  assert.doesNotMatch(JSON.stringify(planResume(lib, { countries: ['GB'], title: 'Engineer' }, { profile })), /Open work permit/);
  assert.doesNotMatch(JSON.stringify(planResume(lib, { title: 'Engineer' }, { profile })), /Open work permit/);
  assert.doesNotMatch(JSON.stringify(planResume(lib, { countries: ['FR'], title: 'Engineer' }, { profile })), /Open work permit/);
});
