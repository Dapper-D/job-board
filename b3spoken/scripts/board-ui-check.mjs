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
// The router: which containers are on screen, and a move to another one.
const shownViews = () => page.evaluate(() => [...document.querySelectorAll('.view')].filter(v => v.checkVisibility()).map(v => v.id).join());
const go = async (hash, id = hash.slice(1)) => {
  await page.evaluate(h => { location.hash = h; }, hash);
  return until(want => [...document.querySelectorAll('.view')].filter(v => !v.hidden).map(v => v.id).join() === want, id);
};
// The dashboard is on screen and has something on it. What that is belongs to the dashboard, not to the router.
const dashboardFilled = () => page.evaluate(() => {
  const d = document.getElementById('dashboard');
  return d.checkVisibility() && d.innerText.trim() !== '';
});
// A direct load is settled once the router has run and the first load has written the count.
const loaded = () => until(() => document.getElementById('count').textContent !== '');
const hiddenAbove = () => page.evaluate(() => ['skel', 'count'].filter(id => {
  const parent = document.getElementById(id).parentElement;
  return parent.closest('[hidden]') || parent.closest('.view');
}).join());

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

  // the first card: its way to apply, and every button and what it opens
  const first = page.locator('#list li.job').first();
  const shows = target => target.waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false);
  const firstId = await first.getAttribute('data-job');
  const own = jobs.find(j => j.id === firstId);
  ok(await first.locator('h2').textContent() === own.title, 'first card shows its title');
  const facts = await first.locator('.meta span').allTextContents();
  ok(facts.includes(own.company) && facts.includes(own.location), 'and its employer and location');
  const apply = first.locator('a.apply');
  ok(await apply.isVisible() && await apply.textContent() === 'Apply on their site' && await apply.getAttribute('href') === own.applyUrl, 'first card links to its own job to apply');

  // Made-up answers for the four buttons that would need an AI or the network: only enough to draw the panel.
  const stubs = {
    documents: { files: { resume: 'fake-resume.pdf', letter: 'fake-letter.pdf' } },
    prep: { items: [], ask: ['FAKE question'] },
    contacts: { contacts: [], domain: '', hunter: false, draft: { subject: 'FAKE', body: 'FAKE' } },
    review: { call: 'Apply', techScore: 1, fitScore: 1, summary: 'FAKE', requirements: [], gaps: [], leadWith: [], eligibility: '', at: daysAgo(0) },
  };
  for (const [path, json] of Object.entries(stubs)) await page.route(`**/api/jobs/*/${path}`, r => r.fulfill({ json }));

  const heading = name => first.getByRole('heading', { name });
  for (const [name, opens] of [
    ['Make my resume and cover letter', ['Download both', 'Resume PDF', 'Cover letter PDF'].map(n => first.getByRole('button', { name: n, exact: true }))],
    ['Interview prep', [heading('Questions to ask them')]],
    ['Recruiter contacts', [heading('Who to contact')]],
    ['Get an AI review now', [heading(/Your AI.s read/)]],
    ['Writing help', [heading('Writing help (uses your AI)'), first.getByRole('button', { name: 'LinkedIn note', exact: true })]],
    ['Answer their questions', [first.getByRole('textbox', { name: 'The questions this application asks' }), first.getByRole('button', { name: 'Answer these', exact: true })]],
    ['Track this', [first.getByRole('combobox', { name: 'Status' }), first.getByLabel('Follow up on'), first.locator('details.notes > summary')]],
  ]) {
    const button = first.getByRole('button', { name, exact: true });
    const there = await button.isVisible();
    ok(there, `first card has the button "${name}"`);
    if (!there) continue;
    await button.click();
    let opened = true;
    for (const target of opens) opened = await shows(target) && opened;
    ok(opened, `"${name}" opens what it should`);
  }
  // The two panels whose fetches are shared: each button settles back to its own label, and the panel can ask again.
  for (const name of ['Interview prep', 'Recruiter contacts']) {
    const button = first.getByRole('button', { name, exact: true });
    ok(await button.isVisible() && await button.isEnabled(), `"${name}" returns to its resting label`);
  }
  const asked = page.waitForRequest('**/api/jobs/*/contacts', { timeout: 5000 }).then(r => r.postDataJSON(), () => null);
  await first.getByRole('button', { name: 'Look again', exact: true }).click();
  ok((await asked)?.refresh === true, '"Look again" asks for the contacts afresh');
  for (const path of Object.keys(stubs)) await page.unroute(`**/api/jobs/*/${path}`);

  // two tracked: one applied with its follow-up still to come, one applied with it overdue
  app.track(jobs[0].id, { status: 'applied' });
  app.track(jobs[1].id, { status: 'applied', followUp: daysAgo(3).slice(0, 10) });
  await page.goto(`${base}/`);
  ok(await rowsAre(10) && await countIs('10 jobs'), 'tracked jobs leave To apply: ten rows are left');
  ok((await visible(BOARD_FILTERS)).every(Boolean), 'the board shows its own filters');

  await go('#tracked');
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

  // the router
  await page.goto(`${base}/`);
  ok(await loaded() && await shownViews() === 'dashboard' && await dashboardFilled(), 'the default route shows exactly one view, the dashboard');
  ok(await hiddenAbove() === '', '#skel and #count are in no view and under nothing hidden');

  ok(await go('#matches') && await shownViews() === 'matches', '#matches shows Job Matches alone');
  await page.fill('#q', 'developer');
  ok(await rowsAre(3), 'a search on Job Matches narrows the list');
  ok(await go('#tracked') && await shownViews() === 'tracked', '#tracked shows Tracked and hides Job Matches');
  ok(await go('#matches') && await shownViews() === 'matches' && await page.inputValue('#q') === 'developer' && await rowsAre(3), 'back on Job Matches the search text is still there');
  await page.fill('#q', '');
  ok(await rowsAre(10), 'and clearing it brings the rows back');

  ok(await go('#followups') && await rowsAre(1) && (await titles()).join() === 'Security Analyst', '#followups lists what is due');
  ok((await visible(BOARD_FILTERS)).every(v => !v) && (await visible(['#q', '#sort', '#list', '#count'])).every(Boolean), 'with search, sort and the list, without the board filters');
  ok(await go('#matches') && await rowsAre(10) && (await visible(BOARD_FILTERS)).every(Boolean), 'Job Matches goes back to the untracked list');

  await go('#tracked');
  await tab('applied');
  ok(await rowsAre(2), 'Tracked shows the tab picked there');
  await go('#matches');
  ok(await rowsAre(10), 'leaving it, Job Matches is not stuck on that tab');
  await go('#tracked');
  ok(await rowsAre(2) && await page.locator('.tabs button.on').getAttribute('data-view') === 'applied', 'and Tracked comes back on it');

  for (const id of ['docs', 'prep', 'contacts', 'settings']) {
    ok(await go(`#${id}`) && await shownViews() === id && (await visible(['#list', '#q', '#count'])).every(v => !v), `#${id} shows its own view without the job list`);
    ok(await hiddenAbove() === '', `#skel and #count stay outside hidden containers on #${id}`);
  }

  ok(await go('#nonsense', 'dashboard') && await shownViews() === 'dashboard', 'an unknown hash falls back to the dashboard');
  ok(await dashboardFilled(), 'and the page is not blank');
  await page.goto(`${base}/#nonsense`);
  await page.reload();
  ok(await loaded() && await shownViews() === 'dashboard' && await dashboardFilled(), 'loading an unknown hash directly does the same');
  await page.goto('about:blank');
  await page.goto(`${base}/#followups`);
  ok(await rowsAre(1) && await shownViews() === 'followups', 'loading #followups directly opens it');

  // Settings: the four controls that left the header, each still working from there
  const settings = page.locator('#settings');
  ok(await page.locator('header').locator('#checkUpdate, #healthGo, #kw, .setup-link').count() === 0, 'the header no longer holds the four settings controls');
  // by its name, so this holds for whatever link leads there
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  ok(await until(() => !document.getElementById('settings').hidden) && await shownViews() === 'settings', 'a link called Settings opens it');
  await page.fill('#kw', 'welder, baker');
  await settings.getByRole('button', { name: 'Save', exact: true }).click();
  for (let i = 0; i < 50 && app.settings().keywords.join() !== 'welder,baker'; i++) await page.waitForTimeout(100);
  ok(app.settings().keywords.join() === 'welder,baker', 'Settings saves the Job Bank keywords');
  const asked2 = page.waitForRequest('**/api/update?force=1', { timeout: 5000 }).then(() => true, () => false);
  await page.route('**/api/update?force=1', r => r.fulfill({ json: { available: false } }));
  await settings.getByRole('button', { name: 'Check for updates', exact: true }).click();
  ok(await asked2 && await until(() => document.getElementById('checkUpdate').textContent === 'You have the newest version'), 'Check for updates asks and answers');
  await page.unroute('**/api/update?force=1');
  await settings.getByRole('button', { name: 'Health check', exact: true }).click();
  ok(await until(() => document.getElementById('health').dataset.done === '1') && await page.locator('#health').isVisible(), 'Health check draws its report');
  await settings.getByRole('link', { name: 'Edit setup', exact: true }).click();
  ok(await page.waitForURL('**/setup', { timeout: 5000 }).then(() => true, () => false), 'Edit setup opens setup');

  await page.setViewportSize({ width: 400, height: 900 });
  await page.goto(`${base}/`);
  ok(await rowsAre(10), 'the board loads at 400px');
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok(over <= 0, `no horizontal page scroll at 400px (${over}px over)`);
  await go('#settings');
  const overSettings = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok(overSettings <= 0, `nor on Settings at 400px (${overSettings}px over)`);
} catch (e) { ok(false, `the check stopped early: ${e.stack}`); } finally { await done(); }
