// Dev-only browser check for the Apply panel. Run by hand: node scripts/apply-ui-check.mjs [--shots <folder>]
// It starts the real helper on a temporary data folder, points its Chrome at the fake DevTools endpoint the tests
// use (so no employer is contacted and nothing is typed anywhere real), then drives the board in Playwright the way
// a person would. Never imported by shipped code. Needs Playwright (PLAYWRIGHT_PATH, or a global install).
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { createApp } from '../src/helper/main.mjs';
import { createServer } from '../src/helper/server.mjs';
import { makeJob } from '../src/scan/job.mjs';
import { writeAnswer } from '../src/helper/apply/answers.mjs';
import { connect } from '../src/helper/apply/cdp.mjs';
import { startFakeCdp } from '../test/helpers/fake-cdp.mjs';
import { fakePage } from '../test/helpers/fake-page.mjs';

const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
const require = createRequire(import.meta.url);
const pwPath = process.env.PLAYWRIGHT_PATH || join(execSync('npm root -g').toString().trim(), 'playwright');
const { chromium } = require(pwPath);

let failed = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) failed++; };
const wait = ms => new Promise(r => setTimeout(r, ms));

// ---- the helper, with a fake Chrome behind it ----
const dir = mkdtempSync(join(tmpdir(), 'b3-ui-'));
const day = new Date(Date.now() - 864e5).toISOString();
const gh = n => makeJob({ source: 'greenhouse', company: 'Acme', nativeId: n, title: n === 4242 ? 'Software Developer' : 'Python Developer', url: `https://boards.greenhouse.io/acme/jobs/${n}`, location: 'Vancouver, BC', postedAt: day, description: 'Python, Flask, REST APIs, pytest, Docker.' });
const a = gh(4242), b = gh(4243);
const wd = makeJob({ source: 'workday', company: 'Beta', nativeId: 3, title: 'Systems Developer', url: 'https://beta.wd1.myworkdayjobs.com/en/job/3', location: 'Vancouver, BC', postedAt: day, description: 'Python, Flask, REST APIs.' });
const jobs = [a, b, wd];
const gz = gzipSync(JSON.stringify({ version: 1, jobs }));
writeFileSync(join(dir, 'pool.json.gz'), gz);
writeFileSync(join(dir, 'pool-meta.json'), JSON.stringify({ version: 1, count: jobs.length, generatedAt: day, bytes: gz.length, sha256: createHash('sha256').update(gz).digest('hex') }));
for (const [k, v] of Object.entries({ firstName: 'Jordan', lastName: 'Lee', email: 'me@example.com', phone: '604-555-0142' })) writeAnswer(dir, k, v);
const FIX = JSON.parse(readFileSync(new URL('../test/fixtures/apply/greenhouse-form.json', import.meta.url), 'utf8'));
const spec = [{ tag: 'iframe', src: 'https://www.google.com/recaptcha/api2/anchor', label: 'reCAPTCHA' },
  ...FIX.map(n => ({ tag: n.tag, type: n.tag === 'input' ? n.type : '', id: n.id ?? '', name: n.name ?? '', automationId: n.automationId ?? '', label: n.label ?? '', autocomplete: n.autocomplete ?? '', required: !!n.required, maxlength: n.maxlength ?? null }))];
const { api, script } = fakePage(spec);
const fake = await startFakeCdp(script); api.fake = fake;
const app = createApp(dir, { offline: true, log: () => {}, deps: { detect: async () => ({}), ask: async () => 'I like building small reliable services.', allowOfflinePrep: true, cdp: async () => ({ conn: await connect({ port: fake.port }), kill() {} }) } });
app.uploadResume({ filename: 'r.docx', dataBase64: readFileSync(new URL('../test/fixtures/resume/sample-resume.docx', import.meta.url)).toString('base64') });
app.saveProfile({ targetRoles: ['Software Developer'], province: 'BC', done: true });
await app.refresh();
for (let i = 0; i < 200 && (await app.status()).preparing?.running !== false; i++) await wait(20);
const srv = createServer(app, { token: 'tok' });
const port = await srv.listen(0);
const base = `http://127.0.0.1:${port}/`;

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
const page = await ctx.newPage();
const requests = [];
page.on('request', r => requests.push(`${r.method()} ${new URL(r.url()).pathname}`));
page.on('pageerror', e => { console.log('page error:', e.message); failed++; });
const card = title => page.locator('li.job', { has: page.locator('h2', { hasText: title }) });
const shot = async name => { await page.locator('.applypanel').first().scrollIntoViewIfNeeded().catch(() => {}); if (shots) await page.screenshot({ path: join(shots, `${name}.png`), fullPage: false }); };
const trackerOf = async () => (await (await fetch(`${base}api/tracker`, { headers: { 'x-b3spoken-token': 'tok' } })).json()).entries;
try {
  await page.goto(base);
  await card('Software Developer').waitFor();

  // 1. A job whose source has no adapter opens the posting exactly as before: a plain link in a new tab, no session.
  const wdLink = card('Systems Developer').locator('a.apply');
  ok(await wdLink.getAttribute('target') === '_blank' && /myworkdayjobs/.test(await wdLink.getAttribute('href')), 'no-adapter job keeps its plain link');
  const popup = ctx.waitForEvent('page', { timeout: 4000 }).catch(() => null);
  await page.route(/myworkdayjobs/, r => r.fulfill({ body: 'posting' }));
  await wdLink.click();
  const opened = await popup;
  ok(!!opened, 'no-adapter job opens the posting in a new tab');
  await opened?.close();
  ok(!requests.some(r => /\/apply$/.test(r)), 'no apply session was requested for it');
  ok(await card('Systems Developer').locator('.applypanel').count() === 0, 'and no panel shows on it');

  // 2. Apply on a supported job starts a session and shows the panel; it blocks on a CAPTCHA.
  const ghCard = card('Software Developer');
  await ghCard.locator('a.apply').click();
  const panel = ghCard.locator('.applypanel');
  await panel.waitFor({ timeout: 5000 });
  ok(true, 'Apply shows the panel on the card');
  ok(requests.includes('POST /api/jobs/' + encodeURIComponent(a.id) + '/apply') || requests.some(r => /^POST \/api\/jobs\/.*\/apply$/.test(r)), 'Apply posted to the apply route');
  await panel.getByRole('button', { name: 'Continue' }).waitFor({ timeout: 30000 });
  ok(/CAPTCHA/.test(await panel.innerText()), 'blocked state shows the prompt');
  ok(await panel.getByRole('button', { name: 'Cancel' }).count() === 1, 'blocked state offers Cancel');
  await shot('blocked');

  // 3. The person solves it in Chrome; here that is the iframe going away. Continue carries on to review.
  api.patch('iframe', { visible: false });
  await panel.getByRole('button', { name: 'Continue' }).click();
  await panel.getByText('Read the form in Chrome, then submit it yourself').waitFor({ timeout: 30000 });
  ok(true, 'review says to read the form in Chrome and submit it yourself');
  const filled = panel.locator('.ap-filled li');
  ok(await filled.count() >= 3, `lists every filled box (${await filled.count()})`);
  const text = await panel.innerText();
  ok(/Jordan/.test(text) && /me@example\.com/.test(text), 'shows the text that went into each box');
  ok(/Written by you|Your saved answer/.test(text) && /Your file/.test(text), 'says where each one came from');
  ok(await panel.locator('.ap-flagged li').count() >= 1, 'lists what was left for the person, with the reason');
  { const t = await panel.locator('.ap-flagged li').first().innerText(); console.log('     flagged:', JSON.stringify(t)); ok(t.split('\n').length >= 2 && t.length > 20, 'a flagged box carries its why'); }
  console.log('     sources:', await panel.locator('.ap-src').allInnerTexts());
  ok(/Drafted for you/.test(text), 'a drafted answer is labelled "Drafted for you"');
  ok(/left \d+ for you/.test(text), 'the opening note counts what is left for you');
  ok(await panel.getByText('Did you submit it?').count() === 1, 'asks "Did you submit it?"');
  ok(await page.getByRole('button', { name: /^submit$/i }).count() === 0, 'there is no Submit button on the board');
  ok(await page.evaluate(() => document.activeElement?.closest('.applypanel') !== null), 'keyboard focus is inside the panel');
  await shot('review');

  // 4. "Not yet" marks nothing. "Yes" marks it applied through the tracker route.
  await panel.getByRole('button', { name: 'Not yet' }).click();
  ok((await trackerOf())[a.id]?.status !== 'applied', '"Not yet" marks nothing');
  ok(await panel.getByText('Read the form in Chrome, then submit it yourself').count() === 1, 'and the review panel stays');
  await panel.getByRole('button', { name: 'Yes, I submitted it' }).click();
  for (let i = 0; i < 50 && (await trackerOf())[a.id]?.status !== 'applied'; i++) await wait(100);
  ok((await trackerOf())[a.id]?.status === 'applied', '"Yes" marks the job applied');
  ok(!!(await trackerOf())[a.id]?.followUp, 'and keeps the follow-up date a week out');
  ok(requests.filter(r => r === 'PUT /api/tracker/' + encodeURIComponent(a.id)).length === 1, 'with exactly one tracker save');
  ok(requests.some(r => r === 'PUT /api/tracker/' + encodeURIComponent(a.id)), 'through the existing tracker route');
  for (let i = 0; i < 50 && (await app.status()).apply.state !== 'done'; i++) await wait(100);
  ok((await app.status()).apply.state === 'done', 'and the session is released');

  // 5. Cancel on the next job goes back to idle and the Apply link is where focus lands.
  await page.reload();
  const bCard = card('Python Developer');
  await bCard.waitFor();
  api.patch('iframe', { visible: true });
  await bCard.locator('a.apply').click();
  await bCard.locator('.applypanel').getByRole('button', { name: 'Cancel' }).waitFor({ timeout: 30000 });
  await bCard.locator('.applypanel').getByRole('button', { name: 'Cancel' }).click();
  await bCard.locator('.applypanel').waitFor({ state: 'detached', timeout: 10000 });
  ok((await app.status()).apply.state === 'idle', 'Cancel goes back to idle and the panel goes');
  ok(await page.evaluate(() => document.activeElement?.classList.contains('apply')), 'focus goes back to the Apply link');

  // 6. Phone width and dark mode stay usable: no sideways scroll.
  await page.reload();
  await bCard.waitFor();
  await bCard.locator('a.apply').click();
  await bCard.locator('.applypanel').getByRole('button', { name: 'Continue' }).waitFor({ timeout: 30000 });
  await page.setViewportSize({ width: 390, height: 800 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await wait(200);
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'no sideways scroll at phone width');
  await shot('phone-dark-blocked');
  api.patch('iframe', { visible: false });
  await bCard.locator('.applypanel').getByRole('button', { name: 'Continue' }).click();
  await bCard.locator('.applypanel').getByText('Did you submit it?').waitFor({ timeout: 30000 });
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'no sideways scroll in review either');
  await shot('phone-dark-review');
  await bCard.locator('.applypanel').getByRole('button', { name: "I'm not submitting this one" }).click();
  await bCard.locator('.applypanel').getByRole('button', { name: 'Close' }).click();
} finally {
  await browser.close(); await srv.close(); await fake.stop();
}
console.log(failed ? `\n${failed} check(s) FAILED` : '\nall checks passed');
process.exit(failed ? 1 : 0);
