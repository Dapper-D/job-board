import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isCanada, htmlToText, makeJob, decodeEntities, salaryText, salaryFromText, urlKey } from '../src/scan/job.mjs';
import { SOURCES } from '../src/scan/sources/index.mjs';

test('isCanada: provinces, codes, cities, remote', () => {
  for (const l of ['Vancouver, BC', 'Toronto, Ontario', 'Remote - Canada', 'Montréal (QC)', 'Calgary', 'Ottawa, ON, CAN', 'Halifax, Nova Scotia', 'Remote, North America'])
    assert.equal(isCanada(l, /remote/i.test(l)), true, l);
  for (const l of ['London, England', 'Vancouver, WA', 'Amsterdam, NL', 'Bratislava, SK', 'Lima, PE', 'Victoria, Australia', 'Remote', 'New York, NY', '', 'Remote, North America'])
    assert.equal(isCanada(l, false), false, l);
});

test('htmlToText keeps structure and decodes entities', () => {
  assert.equal(htmlToText('<p>One &amp; two</p><ul><li>A</li><li>B</li></ul><script>x()</script>'), 'One & two\n• A\n• B');
  assert.equal(decodeEntities('&#233;t&#xE9; &lt;3'), 'été <3');
});

test('makeJob refuses jobs without a title or an https link', () => {
  assert.equal(makeJob({ source: 's', title: '', url: 'https://x.example' }), null);
  assert.equal(makeJob({ source: 's', title: 'T', url: 'http://x.example' }), null);
  assert.equal(makeJob({ source: 's', title: 'T', url: 'javascript:alert(1)' }), null);
  const j = makeJob({ source: 's', company: 'C', nativeId: 1, title: '  Dev  ', url: 'https://x.example/j', location: 'Remote', postedAt: 1762300000 });
  assert.equal(j.title, 'Dev');
  assert.equal(j.remote, true);
  assert.equal(j.postedAt, new Date(1762300000 * 1000).toISOString());
});

const base = { source: 'greenhouse', company: 'Acme', title: 'Developer', url: 'https://job-boards.greenhouse.io/acme/jobs/1', location: 'Vancouver, BC' };

test('a posting date far in the future is dropped (closing date or misread format)', () => {
  const later = new Date(Date.now() + 90 * 24 * 3600 * 1000).toISOString();
  assert.equal(makeJob({ ...base, postedAt: later }).postedAt, null);
  const past = '2026-11-03T10:00:00.000Z';
  assert.equal(makeJob({ ...base, postedAt: past }).postedAt, past);
  const soon = new Date(Date.now() + 3600 * 1000).toISOString(); // time-zone slack is kept
  assert.equal(makeJob({ ...base, postedAt: soon }).postedAt, soon);
});

test('salary objects become readable text, never "[object Object]"', () => {
  assert.equal(salaryText({ min_value: '67700.0', max_value: '94700.0', unit: 'CAD' }), 'CAD 67,700 – 94,700');
  assert.equal(salaryText({ value: '$90k' }), '$90k');
  assert.equal(salaryText({ foo: 1 }), '');
  assert.equal(salaryText('[object Object]'), '');
  assert.equal(makeJob({ ...base, salary: { min_value: 100000, max_value: 120000, unit: 'USD' } }).salary, 'USD 100,000 – 120,000');
});

test('Greenhouse currency_range metadata is read as a pay range', () => {
  const jobs = SOURCES.greenhouse.parse({ jobs: [{ id: 5, title: 'Junior Software Developer', absolute_url: 'https://job-boards.greenhouse.io/acme/jobs/5', location: { name: 'Vancouver, British Columbia, Canada' }, content: '<p>Build things</p>',
    metadata: [{ name: 'Salary Range', value: { min_value: '67700.0', max_value: '94700.0', unit: 'CAD' }, value_type: 'currency_range' }] }] }, { board: 'acme', name: 'Acme' });
  assert.equal(jobs[0].salary, 'CAD 67,700 – 94,700');
});

test('with no salary field, a pay range stated in the description is used', () => {
  assert.equal(salaryFromText('Canada Pay Range For This Role\n$67,700 — $94,700 CAD\nUse of AI'), '$67,700 — $94,700 CAD');
  assert.equal(salaryFromText('CAN base pay range per year: $133,000 - $183,000 CAD'), '$133,000 - $183,000 CAD');
  assert.equal(salaryFromText('We pay well and offer $500 for your home office.'), '');
  assert.equal(salaryFromText('Salary: £55,000 - £65,000 per annum'), '£55,000 - £65,000 per annum');
  assert.equal(makeJob({ ...base, description: 'The salary range is $80,000 to $95,000 per year.' }).salary, '$80,000 to $95,000 per year');
});

test('"Copy of" left over from an employer\'s hiring system is dropped from the title', async () => {
  const { makeJob } = await import('../src/scan/job.mjs');
  assert.equal(makeJob({ source: 'lever', company: 'Acme', title: 'Copy of Software Developer', url: 'https://jobs.lever.co/acme/1' }).title, 'Software Developer');
});

test('UK places outside England are not Canada', () => {
  for (const loc of ['Halifax, West Yorkshire', 'Glasgow, Scotland', 'Cardiff, Wales',
                     'Belfast, Northern Ireland', 'London, GB', 'Bristol, Great Britain'])
    assert.equal(isCanada(loc, false), false, loc);
});
test('Canadian places with UK-shared names still are Canada', () => {
  for (const loc of ['Halifax, NS', 'Halifax, Nova Scotia', 'London, ON', 'Toronto, Canada', 'Toronto, Canada — 16GB RAM role'])
    assert.equal(isCanada(loc, false), true, loc);
});

test('a country reported by the hiring system is added to what the location says', () => {
  const j = makeJob({ source: 'workday', company: 'Acme', nativeId: 'R1', title: 'Engineer',
    url: 'https://x.wd3.myworkdayjobs.com/s/job/R1', location: 'Toronto, ON', country: 'GB' });
  assert.deepEqual(j.countries, ['CA', 'GB']);
});
test('country and canada:true agree', () => {
  const base = { source: 'workday', company: 'Acme', nativeId: 'R2', title: 'Engineer',
    url: 'https://x.wd3.myworkdayjobs.com/s/job/R2', location: '3 Locations' };
  assert.deepEqual(makeJob({ ...base, country: 'CA' }).countries, makeJob({ ...base, canada: true }).countries);
  assert.equal(makeJob({ ...base, country: 'CA' }).canada, true);
});
test('a reported country survives a location that names nowhere', () => {
  const j = makeJob({ source: 'workday', company: 'Acme', nativeId: 'R3', title: 'Engineer',
    url: 'https://x.wd3.myworkdayjobs.com/s/job/R3', location: '3 Locations', country: 'GB' });
  assert.deepEqual(j.countries, ['GB']);
  assert.equal(j.canada, false);
});

// A job whose link identifies it only in the query string ("…/job?gh_jid=123", Taleo's "…jobdetail.ftl?job=X",
// UltiPro's "…OpportunityDetail?opportunityId=…"). urlKey used to keep only host and path, so every job on such a
// board shared one key and dedupe kept one of them: 925 real listings a day, across 23 employers, were discarded
// with no trace (the merged links are not even kept in alsoAt). Tracking parameters still have to come off, which
// is what dropping the query was for.
test('urlKey keeps what identifies the job and drops what only tracks it', () => {
  const k = urlKey;
  // Identifying: two different jobs must not share a key.
  assert.notEqual(k('https://databricks.com/company/careers/open-positions/job?gh_jid=1'),
    k('https://databricks.com/company/careers/open-positions/job?gh_jid=2'));
  assert.notEqual(k('https://x.taleo.net/careersection/2/jobdetail.ftl?job=HEA00397&lang=en'),
    k('https://x.taleo.net/careersection/2/jobdetail.ftl?job=HEA00398&lang=en'));
  assert.notEqual(k('https://recruiting.ultipro.ca/B/JobBoard/G/OpportunityDetail?opportunityId=aaa'),
    k('https://recruiting.ultipro.ca/B/JobBoard/G/OpportunityDetail?opportunityId=bbb'));
  // Tracking: the same posting reached by two links is still one key.
  assert.equal(k('https://boards.greenhouse.io/acme/jobs/5?utm_source=newsletter&utm_medium=email'),
    k('https://boards.greenhouse.io/acme/jobs/5'));
  assert.equal(k('https://jobs.lever.co/acme/abc?lever-source=Indeed'), k('https://jobs.lever.co/acme/abc'));
  assert.equal(k('https://jobs.apple.com/en-ca/details/200-1/specialist?team=SFTWR'),
    k('https://jobs.apple.com/en-ca/details/200-1/specialist'));
  // Parameter order and a repeated pair are the same link (Elastic sends "?gh_jid=8509511&gh_jid=8509511").
  assert.equal(k('https://jobs.elastic.co/jobs?gh_jid=8509511&gh_jid=8509511'), k('https://jobs.elastic.co/jobs?gh_jid=8509511'));
  assert.equal(k('https://x.com/j?a=1&b=2'), k('https://x.com/j?b=2&a=1'));
  // What it always did: host, trailing slash and case.
  assert.equal(k('https://WWW.Okta.com/company/careers/job-listing/?gh_jid=8498492'), k('https://okta.com/company/careers/job-listing?gh_jid=8498492'));
});
