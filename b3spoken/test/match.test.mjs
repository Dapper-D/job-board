import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePay, scoreJob, REGION_WORDS, CITIZEN_ONLY_BY_COUNTRY } from '../src/helper/tailor/match.mjs';
import { readFileSync } from 'node:fs';
import { extractText } from '../src/helper/resume/extract.mjs';
import { buildLibrary } from '../src/helper/resume/library.mjs';
import { draftPrompt } from '../src/helper/tailor/drafts.mjs';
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
const both = { countries: [
  { code: 'CA', currency: 'CAD', payFloor: 90000, payFloorUnit: 'year', payGoal: 120000, payGoalUnit: 'year', workAuth: 'needs-sponsorship', workAuthLine: 'Study permit (Canada)' },
  { code: 'GB', currency: 'GBP', payFloor: 55000, payFloorUnit: 'year', payGoal: 70000, payGoalUnit: 'year', workAuth: 'citizen', workAuthLine: 'British citizen' } ] };
test('work-authorisation stops on a two-country job use the better reading', () => {
  const job = { title: 'Engineer', countries: ['CA', 'GB'], description: 'We cannot provide visa sponsorship.' };
  assert.deepEqual(stopsOf(job, both), []); // the GB citizen needs none
});
test('a pay floor still stops a two-country job when the figure is in a currency one of the countries judges', () => {
  const ca = { title: 'Engineer', countries: ['CA', 'GB'], salary: 'CA$50,000 a year', description: '' };
  assert.ok(stopsOf(ca, both).some(s => /\$50,000/.test(s) && /\$90,000/.test(s)));
  assert.ok(stopsOf({ ...ca, countries: ['CA'] }, both).some(s => /below your lowest/.test(s)));
  const gb = { title: 'Engineer', countries: ['CA', 'GB'], salary: '£45,000 a year', description: '' };
  assert.ok(stopsOf(gb, both).some(s => /£45,000/.test(s) && /£55,000/.test(s)));
});
test('a pound figure on a two-country job keeps the UK goal reason and the same score as a UK-only job', () => {
  const j = { title: 'Engineer', countries: ['CA', 'GB'], salary: '£80,000 a year', description: '' };
  const two = scoreJob(j, ctx(both)), one = scoreJob({ ...j, countries: ['GB'] }, ctx(both));
  assert.ok(two.reasons.some(r => /Pay reaches your goal \(up to £80,000/.test(r)));
  assert.equal(two.score, one.score);
  assert.deepEqual(two.stops, []);
});
test('a bare "citizens only" is not worded as British citizenship', () => {
  const job = { title: 'Engineer', countries: ['GB'], description: 'Canadian citizens only.' };
  const stops = stopsOf(job, { countries: [{ code: 'GB', workAuth: 'settled' }] });
  assert.ok(stops.length === 1 && !/British/.test(stops[0]));
});
test('the resume line and negotiation figures of a two-country job are never one country’s by alphabet', () => {
  const j = { countries: ['CA', 'GB'], title: 'Engineer' };
  assert.doesNotMatch(JSON.stringify(planResume(lib, j, { profile: both })), /Study permit|British citizen/);
  const p = draftPrompt('negotiate', { offer: '50,000' }, { job: { ...j, company: 'A', description: 'x' }, resume: 'r', profile: both });
  assert.doesNotMatch(p, /\$120,000|\$90,000|£/);
  // One country of record: its own line and its own currency.
  assert.match(JSON.stringify(planResume(lib, { ...j, countries: ['GB'] }, { profile: both })), /British citizen/);
  assert.match(draftPrompt('negotiate', { offer: '50,000' }, { job: { ...j, countries: ['GB'], company: 'A', description: 'x' }, resume: 'r', profile: both }), /goal is £70,000/);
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
    { code: 'CA', workAuthLine: 'Study permit' },
    { code: 'GB', workAuthLine: 'British citizen, no sponsorship needed' } ] };
  const plan = planResume(lib, { countries: ['GB'], title: 'Engineer' }, { profile });
  assert.match(JSON.stringify(plan), /British citizen/);
  assert.doesNotMatch(JSON.stringify(plan), /Study permit/);
});
test('a job in a country with no authorisation line prints none, and a job with no country prints none', () => {
  const profile = { countries: [{ code: 'CA', workAuthLine: 'Study permit' }, { code: 'GB', workAuthLine: '' }] };
  assert.doesNotMatch(JSON.stringify(planResume(lib, { countries: ['GB'], title: 'Engineer' }, { profile })), /Study permit/);
  assert.doesNotMatch(JSON.stringify(planResume(lib, { title: 'Engineer' }, { profile })), /Study permit/);
  assert.doesNotMatch(JSON.stringify(planResume(lib, { countries: ['FR'], title: 'Engineer' }, { profile })), /Study permit/);
});

// A Job Bank posting located "Remote" or "Various locations" has an empty country list and canada:true. It is a
// Canadian job, so the Canadian pay and work-authorisation stops must judge it, the same as the board and the prefill.
test('a Job Bank-shaped job (empty countries, canada: true) gets Canada\'s pay stop and citizenship stop', () => {
  const ca = (extra = {}) => ({ countries: [{ code: 'CA', payFloor: 90000, payFloorUnit: 'year', currency: 'CAD', workAuth: 'permanent-resident', ...extra }] });
  const bank = { title: 'Engineer', countries: [], canada: true, salary: '$50,000 a year', description: '' };
  assert.ok(stopsOf(bank, ca()).some(s => /below your lowest/.test(s) && /\$50,000/.test(s) && /\$90,000/.test(s)), 'pay below the CA floor stops it');
  const cit = { title: 'Engineer', countries: [], canada: true, description: 'Must be a Canadian citizen.' };
  assert.ok(stopsOf(cit, ca()).some(s => /Canadian citizenship/.test(s)), 'the CA work-authorisation stop fires');
  assert.deepEqual(stopsOf(cit, ca({ workAuth: 'citizen' })), [], 'and not for a citizen');
});

// A pasted or tracked job reaches scoreJob with no country on record: only the pool is filtered upstream. It is judged
// under every picked country, so a one-country profile behaves as it did before countries existed.
test('a pasted job with no country is judged under every picked country: pay and "won\'t sponsor" still stop it', () => {
  const profile = { countries: [{ code: 'CA', payFloor: 100000, payFloorUnit: 'year', currency: 'CAD', workAuth: 'needs-sponsorship' }] };
  const pasted = { title: 'Engineer', countries: [], canada: false, salary: '$40,000 a year', description: 'We cannot provide visa sponsorship for this role.' };
  const stops = stopsOf(pasted, profile);
  assert.ok(stops.some(s => /Pay tops out at \$40,000/.test(s) && /\$100,000/.test(s)), 'pay stop fires');
  assert.ok(stops.includes('Says it won’t sponsor a work permit'), 'sponsorship stop fires');
  assert.deepEqual(stopsOf({ ...pasted, countries: ['CA'] }, profile), stops, 'the same as when the country is known');
});
test('a country-less job under a two-country profile does not throw and keeps the reading with fewer stops', () => {
  const profile = { countries: [
    { code: 'CA', payFloor: 100000, payFloorUnit: 'year', currency: 'CAD', workAuth: 'needs-sponsorship' },
    { code: 'GB', payFloor: 30000, payFloorUnit: 'year', currency: 'GBP', workAuth: 'citizen' } ] };
  const pasted = { title: 'Engineer', countries: [], salary: '£40,000 a year', description: 'We cannot provide visa sponsorship for this role.' };
  const stops = stopsOf(pasted, profile);
  assert.deepEqual(stops, [], 'GB reading has no stops (the figure is pounds, above its floor; he is a citizen) and wins');
});
test('a pool job with a country is unchanged by the country-less fallback', () => {
  const profile = { countries: [
    { code: 'CA', payFloor: 100000, payFloorUnit: 'year', currency: 'CAD', workAuth: 'needs-sponsorship' },
    { code: 'GB', payFloor: 30000, payFloorUnit: 'year', currency: 'GBP', workAuth: 'citizen' } ] };
  const job = { title: 'Engineer', countries: ['GB'], salary: '£40,000 a year', description: 'We cannot provide visa sponsorship for this role.' };
  assert.deepEqual(stopsOf(job, profile), []);
  assert.ok(stopsOf({ ...job, countries: ['CA'], salary: '$40,000 a year' }, profile).length >= 1);
});
