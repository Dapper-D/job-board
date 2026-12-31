// Dev-only browser check for the job board. Run by hand: node scripts/board-ui-check.mjs. Starts the real helper on a
// temporary data folder with a seeded job pool and drives / in Playwright. Never imported by shipped code.
// Needs Playwright (PLAYWRIGHT_PATH or global).
import { makeJob } from '../src/scan/job.mjs';
import { startHarness } from './lib/ui-harness.mjs';

const daysAgo = n => new Date(Date.now() - n * 864e5).toISOString();
const job = (id, company, title, location, extra = {}) => makeJob({
  source: 'greenhouse', company, nativeId: id, title, location, postedAt: daysAgo(1),
  url: `https://boards.greenhouse.io/${company.toLowerCase()}/jobs/${id}`,
  description: 'Build and test software with JavaScript and SQL. Work with a small team.', ...extra,
});
const jobs = [
  job(1, 'Acme', 'Software Developer', 'Vancouver, BC'),
  job(2, 'Borealis', 'Security Analyst', 'Toronto, ON'),
  job(3, 'Cedar', 'Data Analyst', 'Calgary, AB'),
  job(4, 'Delta', 'Support Engineer', 'Winnipeg, MB'),
  job(5, 'Elm', 'Web Developer', 'Halifax, NS'),
  job(6, 'Fjord', 'Cloud Engineer', 'Montreal, QC'),
  job(7, 'Granite', 'QA Engineer', 'London, United Kingdom'),
  job(8, 'Harbour', 'Systems Administrator', 'Manchester, United Kingdom'),
  job(9, 'Iris', 'Backend Developer', 'Edinburgh, United Kingdom'),
  job(10, 'Juniper', 'Network Technician', 'Bristol, United Kingdom'),
  job(11, 'Kestrel', 'Platform Developer', 'Remote - Canada'),
  // No posting date: the pool's first-seen date is what keeps it on the board.
  { ...job(12, 'Larch', 'IT Specialist', 'Ottawa, ON', { postedAt: null }), firstSeen: daysAgo(1) },
];

const { app, base, page, ok, done } = await startHarness({ jobs });

// Waits for something in the page; a timeout is a failed assertion, not a crashed check.
const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 8000 }).then(() => true, () => false);
const rowsAre = n => until(want => document.querySelectorAll('#list li.job').length === want, n);
const countIs = text => until(want => document.getElementById('count').textContent === want, text);
const tab = view => page.click(`.tabs button[data-view="${view}"]`);
const titles = () => page.locator('#list li.job h2').allTextContents();
const BOARD_FILTERS = ['#countries', '#regions', '#remote', '#minLabel', '#age'];
const visible = async ids => Promise.all(ids.map(id => page.locator(id).isVisible()));

try {
  app.saveProfile({ ...app.profile(), countries: [{ code: 'CA', mode: 'any' }, { code: 'GB', mode: 'any' }] });
  await page.goto(`${base}/`);

  // every seeded job, before anything is tracked
  ok(await rowsAre(12), 'the list renders twelve rows');
  ok(await countIs('12 jobs'), '#count reports twelve');
  ok(new URL(page.url()).pathname === '/', 'a finished profile stays on the board');
  ok((await titles()).includes('IT Specialist'), 'the job with no posting date is listed');

  await page.fill('#q', 'analyst');
  ok(await rowsAre(2) && await countIs('2 jobs'), 'typing in the search narrows the list');
  ok((await titles()).sort().join('|') === 'Data Analyst|Security Analyst', 'to the jobs that match');
  await page.fill('#q', '');
  ok(await rowsAre(12), 'clearing the search brings them back');

  // the first card's buttons, by accessible name
  const first = page.locator('#list li.job').first();
  for (const name of ['Make my resume and cover letter', 'Interview prep', 'Recruiter contacts', 'Get an AI review now', 'Writing help', 'Answer their questions', 'Track this'])
    ok(await first.getByRole('button', { name, exact: true }).isVisible(), `first card has the button "${name}"`);

  // two tracked: one applied with its follow-up still to come, one applied with it overdue
  app.track(jobs[0].id, { status: 'applied' });
  app.track(jobs[1].id, { status: 'applied', followUp: daysAgo(3).slice(0, 10) });
  await page.goto(`${base}/`);
  ok(await rowsAre(10) && await countIs('10 jobs'), 'tracked jobs leave To apply: ten rows are left');
  ok((await visible(BOARD_FILTERS)).every(Boolean), 'the board shows its own filters');

  await tab('applied');
  ok(await rowsAre(2) && await countIs('2 jobs'), 'the Applied tab shows the two applied jobs');
  ok((await titles()).sort().join('|') === 'Security Analyst|Software Developer', 'and they are the ones that were tracked');
  ok((await visible(BOARD_FILTERS)).every(v => !v), 'the board filters are hidden on a tracked tab');
  ok((await visible(['#q', '#sort'])).every(Boolean), 'search and sort stay visible there');

  await tab('due');
  ok(await rowsAre(1) && await countIs('1 job'), 'the Follow-ups tab loads the one that is due');
  ok((await titles()).join() === 'Security Analyst', 'and it is the overdue one');

  await tab('');
  ok(await rowsAre(10) && (await visible(BOARD_FILTERS)).every(Boolean), 'back on To apply the rows and filters return');

  await page.setViewportSize({ width: 400, height: 900 });
  await page.goto(`${base}/`);
  ok(await rowsAre(10), 'the board loads at 400px');
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok(over <= 0, `no horizontal page scroll at 400px (${over}px over)`);
} catch (e) { ok(false, `the check stopped early: ${e.stack}`); } finally { await done(); }
