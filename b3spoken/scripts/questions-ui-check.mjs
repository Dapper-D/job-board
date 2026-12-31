// Dev-only browser check for the questions box. Run by hand: node scripts/questions-ui-check.mjs [--shots <folder>]
// It starts the real helper on a temporary data folder with a stubbed AI, then drives the board in Playwright the
// way a person would: open a job, paste questions, press Answer these, and read what comes back. Nothing contacts
// an employer. Never imported by shipped code. Needs Playwright (PLAYWRIGHT_PATH, or a global install).
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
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

const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
const require = createRequire(import.meta.url);
const pwPath = process.env.PLAYWRIGHT_PATH || join(execSync('npm root -g').toString().trim(), 'playwright');
const { chromium } = require(pwPath);

let failed = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) failed++; };
const wait = ms => new Promise(r => setTimeout(r, ms));

const dir = mkdtempSync(join(tmpdir(), 'b3-qbox-'));
const day = new Date(Date.now() - 864e5).toISOString();
const job = makeJob({ source: 'greenhouse', company: 'Acme', nativeId: 4242, title: 'Software Developer',
  url: 'https://boards.greenhouse.io/acme/jobs/4242', location: 'Vancouver, BC', postedAt: day,
  description: 'We build payments infrastructure in Vancouver. Five years of experience preferred.' });
const jobs = [job];
const gz = gzipSync(JSON.stringify({ version: 1, jobs }));
writeFileSync(join(dir, 'pool.json.gz'), gz);
writeFileSync(join(dir, 'pool-meta.json'), JSON.stringify({ version: 1, count: 1, generatedAt: day, bytes: gz.length, sha256: createHash('sha256').update(gz).digest('hex') }));
writeAnswer(dir, 'linkedin', 'linkedin.com/in/someone');

// The AI answers in the shape answerBlock asks for, deliberately in the WRONG ORDER, so this also shows the
// matching-by-question-text working in a real browser and not only in a unit test.
const ask = async (_ai, prompt) => {
  const qs = [...prompt.matchAll(/^Q: (.+)$/gm)].map(m => m[1]);
  return qs.slice().reverse().map(q => `Q: ${q}\nA: Answer for "${q.slice(0, 40)}" drawn from the resume.`).join('\n\n');
};

const app = createApp(dir, { offline: true, log: () => {}, deps: { detect: async () => ({}), allowOfflinePrep: true, ask } });
app.uploadResume({ filename: 'r.docx', dataBase64: readFileSync(new URL('../test/fixtures/resume/sample-resume.docx', import.meta.url)).toString('base64') });
app.saveProfile({ targetRoles: ['Software Developer'], province: 'BC', done: true });
await app.refresh();
for (let i = 0; i < 200 && (await app.status()).preparing?.running !== false; i++) await wait(20);
const srv = createServer(app, { token: 'tok' });
const port = await srv.listen(0);

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1100, height: 1000 } })).newPage();
page.on('pageerror', e => { console.log('page error:', e.message); failed++; });
await page.goto(`http://127.0.0.1:${port}/?token=tok#matches`);
await page.waitForSelector('li');

ok(await page.locator('button:has-text("Answer their questions")').count() > 0, 'the card offers to answer their questions');
ok(await page.locator('button:has-text("Application answers")').count() === 0, 'the old invented-question button is gone');

await page.locator('button:has-text("Answer their questions")').first().click();
await page.waitForSelector('textarea[aria-label="The questions this application asks"]');
await page.fill('textarea[aria-label="The questions this application asks"]',
  'Why do you want to work here?\nTell us about a project you are proud of\nPlease share your LinkedIn profile\nWhat is your notice period?\nAre you legally authorised to work in Canada?');
if (shots) await page.screenshot({ path: join(shots, 'questions-pasted.png'), fullPage: true });
await page.locator('button:has-text("Answer these")').first().click();
await page.waitForSelector('.answer', { timeout: 30000 });
await wait(400);

// Read the answer blocks themselves: the card has several .prep boxes and .first() is not this one.
const text = (await page.locator('.answer').allInnerTexts()).join('\n');
ok(/Why do you want to work here\?/.test(text), 'the first question is shown');
ok(/linkedin\.com\/in\/someone/.test(text), 'LinkedIn comes from his saved answers, not the AI');
ok(/yours to answer/i.test(text), 'the work-authorisation question is handed back to him');
ok(/not set this yet|answer it once/i.test(text), 'the notice period asks him for it once');
ok(await page.locator('button:has-text("Copy")').count() > 0, 'answers can be copied');
ok(await page.locator('button:has-text("Keep this answer")').count() > 0, 'a drafted answer can be kept');

// the AI replied in reverse order; each answer must still sit under its own question
const blocks = await page.locator('.answer').allInnerTexts();
const mismatched = blocks.filter(b => {
  const m = /^(.+?)\n/.exec(b);
  const ans = /Answer for "(.+?)"/.exec(b);
  return m && ans && !m[1].startsWith(ans[1].slice(0, 20));
});
ok(mismatched.length === 0, 'every answer sits under the question it was written for');

// The document buttons: a real click, because a missing helper shows up as a page error and nothing else.
// Removing the apply panel by line range once took download() with it and every file button silently did nothing.
const docRequests = [];
page.on('request', (r) => { if (/\/documents\//.test(r.url())) docRequests.push(r.url()); });
for (const label of ['Resume PDF', 'Cover letter PDF', 'Download both']) {
  const b = page.locator(`button:has-text("${label}")`).first();
  ok(await b.count() > 0, `the card offers ${label}`);
  if (await b.count()) { await b.click(); await wait(300); }
}
ok(docRequests.length >= 3, `the document buttons actually fetch (saw ${docRequests.length} requests)`);

if (shots) await page.screenshot({ path: join(shots, 'questions-answered.png'), fullPage: true });
await browser.close();
await srv.close?.();
console.log(failed ? `\n${failed} FAILED` : '\nall ok');
process.exit(failed ? 1 : 0);
