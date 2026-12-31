// Dev-only browser check for the setup page's "Applying from B3spoken" panel.
// Run by hand: node scripts/setup-ui-check.mjs [--shots <folder>]. Starts the real helper on a temporary data folder
// and drives /setup in Playwright. Never imported by shipped code. Needs Playwright (PLAYWRIGHT_PATH or global).
import { mkdtempSync, readFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/helper/main.mjs';
import { createServer } from '../src/helper/server.mjs';
import { readAnswers } from '../src/helper/apply/answers.mjs';
import { readShared } from '../src/helper/apply/shared.mjs';
import { readBank } from '../src/helper/apply/bank.mjs';
import { startHarness } from './lib/ui-harness.mjs';

const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
// This check drives /setup as a first run, so setup is not marked done; it also aborts requests on purpose.
const { app, base, dir, page, ok, done } = await startHarness({ done: false, failOnConsoleError: false });
app.uploadResume({ filename: 'r.docx', dataBase64: readFileSync(new URL('../test/fixtures/resume/sample-resume.docx', import.meta.url)).toString('base64') });
const letters = mkdtempSync(join(tmpdir(), 'b3-letters-'));
const { writeFileSync } = await import('node:fs');
const body = ['Dear Fortinet Hiring Team,', 'I am drawn to Fortinet because its security work is practical, and I have built small tools that check software for known weaknesses.', 'One project I am proud of is a scanner that checks software for known vulnerabilities and reports what it finds in plain language.', 'Thank you for your time.', 'Sincerely,', 'Oladapo Omoworare'].join('\n\n');
writeFileSync(join(letters, 'Oladapo Omoworare - Cover Letter - Fortinet SOC.txt'), body);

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

  // two countries: each has its own mode, regions, pay (in its own currency) and work authorization
  ok(await page.locator('#c-CA').isVisible() && await page.locator('#c-GB').isHidden(), 'a new profile starts with Canada picked and no United Kingdom block');
  await page.check('#countryPick input[value=GB]');
  ok(await page.locator('#c-GB').isVisible(), 'picking the United Kingdom reveals its own block');
  ok(/GBP/.test(await page.textContent('#c-GB')) && /CAD/.test(await page.textContent('#c-CA')), 'each block names its own currency');
  const authOf = c => page.$$eval(`#c-${c}-workAuth option`, o => o.map(x => x.value).filter(Boolean));
  ok((await authOf('GB')).join() === 'citizen,settled,pre-settled,skilled-worker,graduate-visa,needs-sponsorship' && (await authOf('CA')).includes('permanent-resident') && !(await authOf('GB')).includes('permanent-resident'), 'each country offers its own work-authorization list');
  ok(await page.locator('#c-GB-regions input').count() === 12 && await page.locator('#c-CA-regions input').count() === 13, 'regions come from the country, 12 and 13');
  await page.fill('#targetRoles', 'Software Developer');
  await page.selectOption('#c-CA-mode', 'remote'); await page.fill('#c-CA-payFloor', '22'); await page.selectOption('#c-CA-payFloorUnit', 'hour');
  await page.selectOption('#c-CA-workAuth', 'study-permit'); await page.check('#c-CA-regions input[value=MB]');
  await page.selectOption('#c-GB-mode', 'hybrid'); await page.fill('#c-GB-payFloor', '30000'); await page.selectOption('#c-GB-payFloorUnit', 'year');
  await page.selectOption('#c-GB-workAuth', 'skilled-worker'); await page.check('#c-GB-regions input[value=LDN]');
  await page.click('#questionsNext');
  await page.waitForFunction(() => !document.getElementById('step-roles').hidden || document.querySelector('#roleWarn button'));
  if (await page.locator('#roleWarn button').count()) { await page.locator('#roleWarn button', { hasText: 'Keep' }).first().click(); await page.click('#questionsNext'); }
  await page.waitForSelector('#step-roles:not([hidden])');
  const saved = app.profile().countries;
  ok(saved.map(c => c.code).join() === 'CA,GB', 'both entries saved, in the order they were picked');
  ok(saved[0].mode === 'remote' && saved[0].payFloor === 22 && saved[0].payFloorUnit === 'hour' && saved[0].workAuth === 'study-permit' && saved[0].regions.join() === 'MB' && saved[0].currency === 'CAD', 'Canada kept its own values');
  ok(saved[1].mode === 'hybrid' && saved[1].payFloor === 30000 && saved[1].payFloorUnit === 'year' && saved[1].workAuth === 'skilled-worker' && saved[1].regions.join() === 'LDN' && saved[1].currency === 'GBP', 'the United Kingdom kept its own values');
  ok(saved.every(c => !('province' in c)) && !('province' in app.profile()) && !('payFloor' in app.profile()), 'no flat profile keys');
  await page.goto(`${base}/setup`);
  await page.waitForFunction(() => !document.getElementById('step-ai').hidden);
  await page.click('#aiNext'); await page.waitForSelector('#step-resume:not([hidden])');
  await page.locator('#resumeNext').evaluate(b => { b.disabled = false; b.click(); });
  await page.waitForSelector('#step-questions:not([hidden])');
  const val = id => page.inputValue(id);
  ok([await val('#c-CA-mode'), await val('#c-CA-payFloor'), await val('#c-CA-payFloorUnit'), await val('#c-CA-workAuth')].join() === 'remote,22,hour,study-permit' && await page.isChecked('#c-CA-regions input[value=MB]'), 'after reload Canada shows what was saved');
  ok([await val('#c-GB-mode'), await val('#c-GB-payFloor'), await val('#c-GB-payFloorUnit'), await val('#c-GB-workAuth')].join() === 'hybrid,30000,year,skilled-worker' && await page.isChecked('#c-GB-regions input[value=LDN]'), 'after reload the United Kingdom shows what was saved');
  ok(await page.locator('#c-CA').isVisible() && await page.locator('#c-GB').isVisible(), 'after reload both blocks are open');
  await page.uncheck('#countryPick input[value=CA]'); await page.uncheck('#countryPick input[value=GB]');
  await page.click('#questionsNext');
  ok(/at least one country/.test(await page.textContent('#countryMsg')) && app.profile().countries.length === 2, 'with no country picked nothing is saved');
  if (shots) { await page.check('#countryPick input[value=CA]'); await page.check('#countryPick input[value=GB]'); await page.screenshot({ path: join(shots, 'setup-countries.png'), fullPage: true }); }

  // The job list and its country chips are on Job Matches. A bare hash change would not reload, so leave the page first.
  const openMatches = async url => { await page.goto('about:blank'); await page.goto(`${url}/#matches`); };

  // the board: one chip per searched country, and one region dropdown for each
  app.saveProfile({ ...app.profile(), done: true });
  await openMatches(base);
  await page.waitForFunction(() => document.querySelectorAll('#countries .chip').length === 2);
  const opts = id => page.$$eval(`#${id} option`, o => o.map(x => x.textContent));
  const chips = () => page.$$eval('#countries .chip > span', o => o.map(x => x.textContent));
  const toView = hash => page.evaluate(async h => { location.hash = h; await new Promise(r => setTimeout(r)); }, hash); // a move in the page, no reload
  ok((await chips()).join('|') === 'Canada|United Kingdom', 'the board shows a chip for each of the two searched countries');
  await page.waitForSelector('#region-CA'); await page.waitForSelector('#region-GB');
  ok(await page.locator('#regions select').count() === 2 && (await opts('region-CA'))[0] === 'Anywhere in Canada' && (await opts('region-GB'))[0] === 'Anywhere in the United Kingdom', 'with two countries each has its own region dropdown, reading Anywhere in <country>');
  ok((await opts('region-CA')).includes('Ontario') && !(await opts('region-CA')).includes('London') && (await opts('region-GB')).includes('London') && !(await opts('region-GB')).includes('Ontario'), 'each dropdown offers only its own country\'s regions');
  // choosing Ontario on Canada and leaving the UK on anywhere asks for the union: a map with only Canada narrowed
  const asked = page.waitForRequest(r => r.url().includes('/api/jobs?') && r.url().includes('region=') && decodeURIComponent(r.url()).includes('"CA":"ON"'));
  await page.selectOption('#region-CA', 'ON');
  const q = new URL((await asked).url());
  ok(q.searchParams.get('country') === 'CA,GB' && q.searchParams.get('region') === '{"CA":"ON"}', 'the board asks for both countries, narrowing only Canada');
  if (shots) await page.screenshot({ path: join(shots, 'board-two-regions.png'), fullPage: true });
  ok(await page.locator('#countries .chipx:disabled').count() === 0, 'with two countries both removes are enabled');
  // a chip click is not a change of roles: keywords the person set on the board stay as they were
  app.saveSettings({ ...app.settings(), keywords: ['security analyst'] });
  // remove the UK: it goes to the set-aside list with its answers, and the board follows
  await page.click('button[aria-label="Remove United Kingdom"]');
  await page.waitForFunction(() => document.querySelectorAll('#countries .chip').length === 1);
  await new Promise(r => setTimeout(r, 300));
  ok(app.settings().keywords.join() === 'security analyst', 'removing a country leaves the Job Bank keywords alone');
  ok(app.profile().countries.map(c => c.code).join() === 'CA' && app.profile().setAside.map(c => c.code).join() === 'GB' && app.profile().setAside[0].workAuth === 'skilled-worker', 'removing the United Kingdom sets it aside with its answers');
  ok(await page.locator('#countries .chipx').isDisabled() && /only country/.test(await page.locator('#countries .chipx').getAttribute('title')), 'the only remaining country cannot be removed, and says why');
  await page.waitForFunction(() => (document.getElementById('region-CA')?.options.length || 0) > 1);
  ok(await page.locator('#regions select').count() === 1 && (await opts('region-CA'))[0] === 'Anywhere in Canada' && (await opts('region-CA')).includes('British Columbia'), 'with one country its regions are offered');
  if (shots) await page.screenshot({ path: join(shots, 'board-one-chip.png'), fullPage: true });
  // add it back: its answers are stored, so no block opens
  await page.selectOption('#countryPickAdd', 'GB');
  await page.waitForFunction(() => document.querySelectorAll('#countries .chip').length === 2);
  ok(await page.locator('#countryAdd .kit').count() === 0 && app.profile().countries.find(c => c.code === 'GB').workAuth === 'skilled-worker' && app.profile().setAside.length === 0, 'adding a country with stored answers restores them and opens no block');
  // a country with no stored answers opens the block; Cancel leaves the profile alone
  app.saveProfile({ ...app.profile(), countries: [app.profile().countries[0]], setAside: [] });
  await openMatches(base);
  await page.waitForSelector('#countryPickAdd');
  await page.waitForFunction(() => /\d/.test(document.getElementById('count')?.textContent || ''));
  const countBefore = await page.textContent('#count');
  await page.selectOption('#countryPickAdd', 'GB');
  await page.waitForSelector('#countryAdd #c-GB');
  ok(await page.textContent('#count') === countBefore && await page.locator('#regions select').count() === 1, 'opening the block does not move the job count or add a dropdown');
  ok(app.profile().countries.length === 1 && (await chips()).join() === 'Canada', 'the block opens but nothing is saved yet');
  if (shots) await page.screenshot({ path: join(shots, 'board-add-block.png'), fullPage: true });
  await page.click('#countryAdd button:has-text("Cancel")');
  ok(await page.locator('#countryAdd .kit').count() === 0 && app.profile().countries.length === 1, 'Cancel removes the block and leaves the profile alone');
  await page.selectOption('#countryPickAdd', 'GB');
  await page.waitForSelector('#countryAdd #c-GB');
  await page.selectOption('#c-GB-mode', 'hybrid');
  await page.click('#countryAdd button.primary');
  await page.waitForFunction(() => document.querySelectorAll('#countries .chip').length === 2);
  await page.waitForFunction(() => !document.querySelector('#countryAdd .kit')); // the chips are drawn before the block closes
  ok(app.profile().countries.map(c => c.code).join() === 'CA,GB' && app.profile().countries[1].mode === 'hybrid' && await page.locator('#countryAdd .kit').count() === 0, 'Save adds the country with the answers given, and closes the block');
  await openMatches(base);
  await page.waitForFunction(() => document.querySelectorAll('#countries .chip').length === 2);
  ok(await page.locator('#remote').inputValue() === 'yes', 'the view starts from the profile (modes differ, so the default view)');
  // a chip error is not on the status line, which the poll rewrites: it stays until the person acts
  {
    const both = app.profile().countries;
    await page.route('**/api/refresh', r => r.abort());
    await page.click('button[aria-label="Remove United Kingdom"]');
    await page.waitForFunction(() => /couldn't refresh/.test(document.getElementById('countryNote')?.textContent || ''));
    await page.evaluate(() => status()); await page.evaluate(() => status());
    ok(await page.locator('#countryNote').isVisible() && /couldn't refresh/.test(await page.textContent('#countryNote')) && !/couldn't refresh/.test(await page.textContent('#status')), 'a chip error stays on its own line through the status poll');
    await page.unroute('**/api/refresh');
    await page.selectOption('#countryPickAdd', 'GB');
    await page.waitForFunction(() => document.querySelectorAll('#countries .chip').length === 2);
    ok(await page.locator('#countryNote').isHidden(), 'and goes when the person acts again');
    // Edit setup after a country was set aside: ticking it again brings its answers back, and saving keeps them
    const gb = { ...both.find(c => c.code === 'GB'), workAuth: 'skilled-worker', payFloor: 30000, payFloorUnit: 'year' };
    app.saveProfile({ ...app.profile(), countries: [both.find(c => c.code === 'CA')], setAside: [gb] });
    await page.goto(`${base}/setup`);
    await page.waitForFunction(() => !document.getElementById('step-ai').hidden);
    await page.click('#aiNext'); await page.waitForSelector('#step-resume:not([hidden])');
    await page.locator('#resumeNext').evaluate(b => { b.disabled = false; b.click(); });
    await page.waitForSelector('#step-questions:not([hidden])');
    await page.check('#countryPick input[value=GB]');
    ok(await page.inputValue('#c-GB-workAuth') === 'skilled-worker' && await page.inputValue('#c-GB-payFloor') === '30000', 'a set-aside country ticked again shows the answers that were kept');
    await page.click('#questionsNext');
    await page.waitForFunction(() => !document.getElementById('step-roles').hidden || document.querySelector('#roleWarn button'));
    if (await page.locator('#roleWarn button').count()) { await page.locator('#roleWarn button', { hasText: 'Keep' }).first().click(); await page.click('#questionsNext'); }
    await page.waitForSelector('#step-roles:not([hidden])');
    const back = app.profile().countries.find(c => c.code === 'GB');
    ok(back?.workAuth === 'skilled-worker' && back.payFloor === 30000 && app.profile().setAside.length === 0, 'saving setup keeps the answers of the country that came back');
    app.saveProfile({ ...app.profile(), countries: both, setAside: [] });
  }
  app.saveProfile({ ...app.profile(), countries: [{ ...app.profile().countries[1], mode: 'remote' }] });
  await openMatches(base);
  await page.waitForFunction(() => (document.getElementById('region-GB')?.options.length || 0) > 1);
  ok(await page.locator('#remote').inputValue() === 'only' && (await opts('region-GB')).includes('London'), 'one country: remote-only seeds the view, regions are that country\'s');
  ok(app.profile().countries[0].mode === 'remote' && app.settings().viewSaved === false, 'the view default was not written anywhere');
  app.saveProfile({ ...app.profile(), countries: [{ code: 'CA', mode: 'any' }, { code: 'GB', mode: 'any' }], setAside: [] });

  // Save on the board stores only what was chosen: a one-country user's fallback country is not a choice
  app.saveProfile({ ...app.profile(), countries: [{ code: 'CA', mode: 'any' }] });
  await openMatches(base);
  await page.waitForFunction(() => (document.getElementById('region-CA')?.options.length || 0) > 1);
  ok(await page.locator('#countries .chipx').isDisabled() && await page.locator('#region-CA').isVisible(), 'one country: remove disabled, regions shown');
  await toView('#settings'); await page.fill('#kw', 'developer'); await page.click('#saveKw');
  await page.waitForFunction(() => document.getElementById('saveKw'));
  for (let i = 0; i < 50 && app.settings().keywords.join() !== 'developer'; i++) await new Promise(r => setTimeout(r, 100));
  ok(app.settings().country === '' && app.settings().viewSaved === false, 'saving without choosing a country or remote writes neither');
  app.saveProfile({ ...app.profile(), countries: [{ code: 'CA', mode: 'any' }, { code: 'GB', mode: 'any' }] });
  await openMatches(base);
  await page.waitForFunction(() => document.querySelectorAll('#countries .chip').length === 2);
  ok(await page.locator('#region-CA').inputValue() === '' && await page.locator('#region-GB').inputValue() === '', 'adding the United Kingdom later: the board opens on anywhere in both, not Canada');
  await page.selectOption('#remote', 'only'); await toView('#settings'); await page.click('#saveKw');
  for (let i = 0; i < 50 && !app.settings().viewSaved; i++) await new Promise(r => setTimeout(r, 100));
  ok(app.settings().remote === 'only' && app.settings().country === '', 'a remote choice the person made is saved as their view');
  // regions chosen per country are saved per country, and come back on the right dropdown
  await toView('#matches'); await page.selectOption('#region-GB', 'LDN'); await page.selectOption('#region-CA', 'ON'); await toView('#settings'); await page.click('#saveKw');
  for (let i = 0; i < 50 && !Object.keys(app.settings().regions || {}).length; i++) await new Promise(r => setTimeout(r, 100));
  ok(JSON.stringify(app.settings().regions) === '{"CA":"ON","GB":"LDN"}' && app.settings().country === '' && app.settings().region === '', 'the view saves a region for each country');
  await openMatches(base);
  await page.waitForFunction(() => document.querySelectorAll('#countries .chip').length === 2);
  ok(await page.locator('#region-CA').inputValue() === 'ON' && await page.locator('#region-GB').inputValue() === 'LDN', 'a reload puts each region back on its own dropdown');
  // a view saved before there was a dropdown per country: Ontario on Canada, nothing on the UK
  app.saveSettings({ ...app.settings(), regions: {}, country: 'CA', region: 'ON' });
  await openMatches(base);
  await page.waitForFunction(() => document.querySelectorAll('#countries .chip').length === 2);
  ok(await page.locator('#region-CA').inputValue() === 'ON' && await page.locator('#region-GB').inputValue() === '', 'an old saved view becomes Ontario on Canada and is not applied to the UK');
  app.saveSettings({ ...app.settings(), regions: {}, country: 'GB', region: '' });
  await openMatches(base);
  await page.waitForFunction(() => document.querySelectorAll('#countries .chip').length === 2);
  ok(await page.locator('#region-CA').inputValue() === '' && await page.locator('#region-GB').inputValue() === '', 'an old view with a country and no region is that country anywhere');

  // skeleton cards while a country's pool downloads: named, in the list area only, gone when the refresh ends
  {
    let st = { refreshing: true, fetching: 'GB' };
    await page.route('**/api/status', async r => { const real = await (await r.fetch()).json(); await r.fulfill({ json: { ...real, ...st } }); });
    await openMatches(base);
    await page.waitForFunction(() => document.querySelectorAll('#countries .chip').length === 2);
    await page.waitForSelector('#skel .skel');
    const rowY = async () => (await page.locator('#countries').boundingBox()).y;
    const y0 = await rowY();
    ok(await page.locator('#skel .skel').count() === 3 && /Getting jobs for the United Kingdom/.test(await page.textContent('#status')) && await page.locator('#list .skel').count() === 0, 'while the UK downloads: three skeleton cards above the list, and the status line names the country');
    ok(await page.locator('#skel .skel').first().evaluate(e => getComputedStyle(e).animationName) === 'skel-pulse', 'the skeletons pulse with an animation');
    // refresh fails: the helper clears refreshing and fetching, and the next status poll takes the skeletons away
    st = { refreshing: false, fetching: null };
    await page.evaluate(() => status());
    ok(await page.locator('#skel .skel').count() === 0 && await page.locator('#skel').isHidden() && !/Getting jobs/.test(await page.textContent('#status')), 'when the refresh stops, however it ended, no skeleton is left and the status line is back');
    ok(Math.abs(await rowY() - y0) < 40 && await page.locator('#countries .chip').count() === 2, 'the filter row still holds its chips');
    // on a tracked tab the placeholders step aside, and come back on the board tab
    st = { refreshing: true, fetching: 'GB' };
    await page.evaluate(() => status());
    const tab = page.locator('[data-view]:not([data-view=""])').first();
    if (await tab.count()) {
      await toView('#tracked'); // the tabs live on the Tracked view
      await tab.click();
      ok(await page.locator('#skel .skel').count() === 0, 'on a tracked tab no skeleton shows above the tracker');
      await page.locator('[data-view=""]').first().click();
      ok(await page.locator('#skel .skel').count() === 3, 'and they return on the board tab');
    } else ok(false, 'a tracked tab exists to test');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    st = { refreshing: true, fetching: 'GB' };
    await page.evaluate(() => status());
    ok(await page.locator('#skel .skel').first().evaluate(e => getComputedStyle(e).animationName) === 'none', 'with reduced motion the pulse is off');
    if (shots) await page.screenshot({ path: join(shots, 'board-skeleton.png'), fullPage: true });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.unroute('**/api/status');
  }

  // the new country's pool cannot be fetched: the country is still saved, the problem is said, and no placeholder is left
  {
    const skipWas = process.env.B3SPOKEN_SKIP_JOBBANK;
    process.env.B3SPOKEN_SKIP_JOBBANK = '1';
    const dir2 = mkdtempSync(join(tmpdir(), 'b3-unreach-'));
    const app2 = createApp(dir2, { offline: false, log: () => {}, deps: { detect: async () => ({}), updatePool: async () => { throw new Error('connection refused'); } } });
    app2.saveProfile({ ...app2.profile(), done: true, countries: [{ code: 'CA', mode: 'any' }], setAside: [] });
    const srv2 = createServer(app2, { token: 'tok' });
    const base2 = `http://127.0.0.1:${await srv2.listen(0)}`;
    try {
      await openMatches(base2);
      await page.waitForSelector('#countryPickAdd');
      await page.selectOption('#countryPickAdd', 'GB');
      await page.waitForSelector('#countryAdd #c-GB');
      await page.click('#countryAdd button.primary');
      await page.waitForFunction(() => document.querySelectorAll('#countries .chip').length === 2);
      await page.waitForFunction(() => /connection refused/.test(document.getElementById('problems')?.textContent || ''), null, { timeout: 15000 });
      ok(app2.profile().countries.map(c => c.code).join() === 'CA,GB', 'pool unreachable: the country stays in the profile');
      ok(/job pool/.test(await page.textContent('#problems')), 'pool unreachable: the problem line is shown');
      for (let i = 0; i < 30 && app2.status().refreshing; i++) await new Promise(r => setTimeout(r, 100));
      await page.evaluate(() => status());
      ok(await page.locator('#skel .skel').count() === 0 && await page.locator('#list .skel').count() === 0, 'pool unreachable: no placeholder is left on screen');
    } finally {
      srv2.close(); // not awaited: it never resolves while the browser holds a spare socket; done() exits anyway
      if (skipWas === undefined) delete process.env.B3SPOKEN_SKIP_JOBBANK; else process.env.B3SPOKEN_SKIP_JOBBANK = skipWas; }
  }

  // the frieze at 400px. On the board the rail lies along the top below 900px and carries the one band the page
  // gets, so the header's is dropped there. Setup loads the same stylesheet and has no rail, so dropping it here
  // would leave the page with no band at all.
  await page.setViewportSize({ width: 400, height: 900 });
  await page.goto(`${base}/setup`);
  await page.waitForFunction(() => !document.getElementById('step-ai').hidden);
  const frieze = await page.locator('header').evaluate(h => getComputedStyle(h).backgroundImage);
  ok(frieze !== 'none', `setup keeps its frieze at 400px (${frieze.slice(0, 48)})`);
  await page.setViewportSize({ width: 1100, height: 1400 });

  // The board's rail carries the sigil and steps its header's name back to make room for it. Setup shares that
  // header and has no rail, so neither rule may reach here: the name keeps its own size and its wreath, and
  // there is no stray mark on the page. This is the page that breaks when a board-only rule escapes .shell.
  await page.goto(`${base}/setup`);
  await page.waitForFunction(() => !document.getElementById('step-ai').hidden);
  const brand = await page.evaluate(() => {
    const b = document.querySelector('.brand');
    return { marks: document.querySelectorAll('.mark').length, size: getComputedStyle(b).fontSize, wreath: getComputedStyle(b, '::before').backgroundImage.includes('url('), shell: document.body.classList.contains('shell') };
  });
  ok(brand.marks === 0 && brand.size === '21px' && brand.wreath && !brand.shell,
    `the board's rail sigil does not reach setup, and the name keeps its size and wreath (${JSON.stringify(brand)})`);

  // a failed load leaves Save off and sends nothing
  await page.route('**/api/shared', r => r.abort());
  await page.goto(`${base}/setup`);
  await page.waitForFunction(() => !document.getElementById('step-ai').hidden);
  await page.click('#aiNext'); await page.waitForSelector('#step-resume:not([hidden])');
  await page.locator('#resumeNext').evaluate(b => { b.disabled = false; b.click(); });
  await page.waitForFunction(() => /Could not load/.test(document.getElementById('contactMsg').textContent));
  ok(await page.locator('#contactSave').isDisabled() && await page.locator('#sharedSave').isDisabled(), 'load failed: Save buttons stay off');
  ok(readShared(dir).length === 1 && readAnswers(dir).fields.firstName?.value === 'Jordan', 'and nothing was wiped');
} catch (e) { ok(false, `the check stopped early: ${e.stack}`); } finally { await done(); }
