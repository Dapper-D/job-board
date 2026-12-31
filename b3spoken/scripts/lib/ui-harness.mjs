// Shared bootstrap for the dev-only browser checks: the real helper on a temporary data folder, with one Playwright
// page. Never imported by shipped code. Needs Playwright (PLAYWRIGHT_PATH or global).
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { createApp } from '../../src/helper/main.mjs';
import { createServer } from '../../src/helper/server.mjs';

// The two files the daily download would have left behind.
export function seedPool(dir, jobs) {
  const gz = gzipSync(JSON.stringify({ version: 1, jobs }));
  const meta = { version: 1, count: jobs.length, generatedAt: new Date().toISOString(), bytes: gz.length, sha256: createHash('sha256').update(gz).digest('hex') };
  writeFileSync(join(dir, 'pool.json.gz'), gz);
  writeFileSync(join(dir, 'pool-meta.json'), JSON.stringify(meta));
}

/**
 * Nothing is loaded yet: the caller does its own goto.
 * done: mark setup finished, since the board redirects to /setup otherwise. The setup check passes false.
 * failOnConsoleError: false for a check that provokes failed requests on purpose; they are still printed.
 */
export async function startHarness({ jobs = [], deps = {}, viewport = { width: 1100, height: 1400 }, done: setupDone = true, failOnConsoleError = true } = {}) {
  const require = createRequire(import.meta.url);
  const pwPath = process.env.PLAYWRIGHT_PATH || join(execSync('npm root -g').toString().trim(), 'playwright');
  const { chromium } = require(pwPath);
  let failed = 0;
  const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) failed++; };

  const dir = mkdtempSync(join(tmpdir(), 'b3-ui-'));
  if (jobs.length) seedPool(dir, jobs);
  const app = createApp(dir, { offline: true, log: () => {}, deps: { detect: async () => ({}), ...deps } });
  if (setupDone) app.saveProfile({ ...app.profile(), done: true });
  await app.refresh();
  const srv = createServer(app, { token: 'tok' });
  const base = `http://127.0.0.1:${await srv.listen(0)}`;

  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const page = await (await browser.newContext({ viewport })).newPage();
  page.on('pageerror', e => { console.log('page error:', e.message); failed++; });
  // A check that provokes a failed request on purpose turns this off around that passage and straight back on;
  // the message is still printed either way, so nothing goes unseen.
  let allowConsole = false;
  const allowConsoleErrors = on => { allowConsole = !!on; };
  page.on('console', m => { if (m.type() === 'error') { console.log('console error:', m.text()); if (failOnConsoleError && !allowConsole) failed++; } });

  const done = async () => {
    await browser.close();
    await srv.close();
    console.log(failed ? `${failed} failed` : 'all ok');
    process.exit(failed ? 1 : 0);
  };
  return { app, base, dir, page, browser, ok, done, allowConsoleErrors };
}
