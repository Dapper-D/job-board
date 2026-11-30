// Dev-only browser check for the setup page's "Applying from B3spoken" panel.
// Run by hand: node scripts/setup-ui-check.mjs [--shots <folder>]. Starts the real helper on a temporary data folder
// and drives /setup in Playwright. Never imported by shipped code. Needs Playwright (PLAYWRIGHT_PATH or global).
import { mkdtempSync, readFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { createApp } from '../src/helper/main.mjs';
import { createServer } from '../src/helper/server.mjs';
import { readAnswers } from '../src/helper/apply/answers.mjs';
import { readShared } from '../src/helper/apply/shared.mjs';
import { readBank } from '../src/helper/apply/bank.mjs';

const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
const require = createRequire(import.meta.url);
const pwPath = process.env.PLAYWRIGHT_PATH || join(execSync('npm root -g').toString().trim(), 'playwright');
const { chromium } = require(pwPath);
let failed = 0;
const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) failed++; };

const dir = mkdtempSync(join(tmpdir(), 'b3-setup-'));
const app = createApp(dir, { offline: true, log: () => {}, deps: { detect: async () => ({}) } });
app.uploadResume({ filename: 'r.docx', dataBase64: readFileSync(new URL('../test/fixtures/resume/sample-resume.docx', import.meta.url)).toString('base64') });
const srv = createServer(app, { token: 'tok' });
const port = await srv.listen(0);
const base = `http://127.0.0.1:${port}`;
const letters = mkdtempSync(join(tmpdir(), 'b3-letters-'));
const { writeFileSync } = await import('node:fs');
const body = ['Dear Fortinet Hiring Team,', 'I am drawn to Fortinet because its security work is practical, and I have built small tools that check software for known weaknesses.', 'One project I am proud of is a scanner that checks software for known vulnerabilities and reports what it finds in plain language.', 'Thank you for your time.', 'Sincerely,', 'Oladapo Omoworare'].join('\n\n');
writeFileSync(join(letters, 'Oladapo Omoworare - Cover Letter - Fortinet SOC.txt'), body);

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1100, height: 1400 } })).newPage();
page.on('pageerror', e => { console.log('page error:', e.message); failed++; });
page.on('console', m => { if (m.type() === 'error') console.log('console error:', m.text()); });
try {
  // the real show() hook runs from the Next button; drive it the way a person does
  await page.goto(`${base}/setup`);
  await page.waitForFunction(() => !document.getElementById('step-ai').hidden);
  await page.click('#aiNext');
  await page.waitForSelector('#step-resume:not([hidden])');
  await page.locator('#resumeNext').evaluate(b => { b.disabled = false; b.click(); });
  await page.waitForSelector('#step-questions:not([hidden])');
  await page.waitForFunction(() => !document.getElementById('contactSave').disabled);
  ok(true, 'panel loaded and Save became available only after the load');
  ok(await page.locator('#sharedNudge').isVisible(), 'first run: the joint-project nudge is shown');
  const projects = await page.locator('#sharedList input[type=checkbox]').count();
  ok(projects > 0, `projects listed (${projects})`);

  // contacts
  await page.fill('#ac-firstName', 'Jordan'); await page.fill('#ac-email', 'me@example.com');
  await page.click('#contactSave'); await page.waitForFunction(() => document.getElementById('contactMsg').textContent === 'Saved.');
  ok(readAnswers(dir).fields.firstName?.value === 'Jordan', 'contact fields saved through writeAnswer');

  // shared: an empty save is refused in the page, then ticking saves
  await page.click('#sharedSave');
  ok(/Tick the projects/.test(await page.textContent('#sharedMsg')) && readShared(dir).length === 0, 'an empty save is not sent without confirming');
  await page.locator('#sharedList input[type=checkbox]').first().check();
  await page.click('#sharedSave'); await page.waitForFunction(() => document.getElementById('sharedMsg').textContent === 'Saved.');
  ok(readShared(dir).length === 1 && await page.locator('#sharedNudge').isHidden(), 'ticked project saved; nudge gone');

  // letters through the real file input and FileReader
  await page.setInputFiles('#letterFiles', join(letters, 'Oladapo Omoworare - Cover Letter - Fortinet SOC.txt'));
  await page.click('#letterGo');
  await page.waitForSelector('#bankReview textarea');
  ok(await page.locator('#bankReview textarea').count() === 2, 'two answers found and shown for review');
  ok(Object.values(readBank(dir).answers).every(e => e.approved === false), 'nothing approved by reading');
  await page.locator('#bankReview button').first().click();
  await page.waitForFunction(() => document.querySelectorAll('#bankReview textarea').length === 1);
  ok(Object.values(readBank(dir).answers).filter(e => e.approved).length === 1, 'approve makes exactly one usable');
  if (shots) await page.screenshot({ path: join(shots, 'setup-panel.png'), fullPage: true });

  // a failed load leaves Save off and sends nothing
  await page.route('**/api/shared', r => r.abort());
  await page.goto(`${base}/setup`);
  await page.waitForFunction(() => !document.getElementById('step-ai').hidden);
  await page.click('#aiNext'); await page.waitForSelector('#step-resume:not([hidden])');
  await page.locator('#resumeNext').evaluate(b => { b.disabled = false; b.click(); });
  await page.waitForFunction(() => /Could not load/.test(document.getElementById('contactMsg').textContent));
  ok(await page.locator('#contactSave').isDisabled() && await page.locator('#sharedSave').isDisabled(), 'load failed: Save buttons stay off');
  ok(readShared(dir).length === 1 && readAnswers(dir).fields.firstName?.value === 'Jordan', 'and nothing was wiped');
} finally { await browser.close(); await srv.close(); }
console.log(failed ? `${failed} failed` : 'all ok');
process.exit(failed ? 1 : 0);
