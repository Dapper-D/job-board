// The questions box and the setup page are plain browser scripts, so their wording is pinned here as source
// text: it is what he reads before he pastes an answer into a real application. (The dev-only
// scripts/questions-ui-check.mjs drives them in a real browser.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const appJs = read('src/helper/public/app.js');





test('every answer key has an input on the setup page, or is filled from the pay and start-date answers above it', () => {
  const html = read('src/helper/public/setup.html');
  const keys = ['firstName', 'lastName', 'email', 'phone', 'addressLine', 'city', 'province', 'postalCode', 'country', 'linkedin', 'github', 'portfolio', 'noticePeriod', 'earliestStart', 'heardAbout', 'willRelocate'];
  for (const k of keys) assert.match(html, new RegExp(`id="ac-${k}"`), k);
  assert.match(read('src/helper/public/setup.js'), /"noticePeriod", "earliestStart", "heardAbout", "willRelocate"/);
});

// ---- the questions box ----
test('the card asks him to paste the questions the form actually asks', () => {
  assert.match(appJs, /paste[^"']{0,60}questions/i, 'the textarea says what to paste');
  assert.match(appJs, /Answer these/, 'there is a button that answers them');
  assert.match(appJs, /\/questions`/, 'it posts to the questions route');
});

test('the old invented-question answers are gone', () => {
  assert.doesNotMatch(appJs, /Application answers/, 'the old button label is gone');
  assert.doesNotMatch(appJs, /questions applications usually ask/, 'the old heading is gone');
});

test('a question that is his to answer reads as a decision, not a fault', () => {
  // The decline copy comes from block.mjs; the card must not dress it up as an error.
  const block = read('src/helper/apply/block.mjs');
  assert.match(block, /yours to answer/);
  assert.doesNotMatch(block, /could not answer|failed to answer|error answering/i);
});

test('an answer he can keep, and an unanswered one he can fill in', () => {
  assert.match(appJs, /Keep this answer/i, 'he can keep an answer for next time');
  assert.match(appJs, /\/api\/answers\//, 'the inline save posts to the answers route');
});

test('every answer is copyable on its own', () => {
  assert.match(appJs, /Copy/, 'each answer has a copy action');
});


test('the box does not claim more checking than it does', () => {
  // checkDraft has no credential, job-title or seniority check, so "Every answer comes from your own resume"
  // over-promised: a drafted answer is checked against the resume, not derived from it.
  assert.doesNotMatch(appJs, /Every answer comes from your own resume/);
  assert.match(appJs, /read each one before you paste it/i, 'it says plainly that he is the last check');
});

test('every helper the board calls is actually defined in app.js', () => {
  // Removing the apply panel by line range also took download(), which has nothing to do with it: it is what
  // the Resume PDF, Cover letter PDF and Download both buttons call. Every file button threw and did nothing.
  const defined = new Set([...appJs.matchAll(/(?:^|\n)(?:async )?function ([A-Za-z_$][\w$]*)/g)].map(m => m[1]));
  for (const m of appJs.matchAll(/(?:^|\n)const ([A-Za-z_$][\w$]*) = (?:async )?[({]/g)) defined.add(m[1]);
  // The ones a card's own buttons reach for. If a future removal takes one again, this says so.
  for (const name of ['download', 'showFiles', 'drawQuestionBox', 'drawQuestionAnswers', 'trackerControls', 'documentControls', 'drawPicker'])
    assert.ok(defined.has(name), `${name} is called by the board but not defined in app.js`);
});

test('the country questions live in one file, loaded by both pages', () => {
  const kit = read('src/helper/public/country.js');
  assert.match(kit, /window\.countryKit\s*=\s*\{/);
  for (const f of ['block', 'fill', 'read']) assert.match(kit, new RegExp(`\\b${f}\\b`), f);
  for (const page of ['index.html', 'setup.html']) assert.match(read(`src/helper/public/${page}`), /src="\/country\.js"/, page);
  assert.match(read('src/helper/server.mjs'), /'\/country\.js'/);
});
test('setup no longer carries its own copy of the country questions', () => {
  const s = read('src/helper/public/setup.js');
  for (const gone of ['function countryBlock', 'const readCountry', 'function fillCountry', 'AUTH_LABEL =', 'AUTH_HINT =']) assert.ok(!s.includes(gone), gone);
});
test('the work-authorisation wording a person reads is unchanged', () => {
  const kit = read('src/helper/public/country.js');
  for (const w of ['Canadian citizen', 'Permanent resident', 'Settled status', 'Skilled Worker visa', 'Will need sponsorship',
                   'Eligible to work in Canada', 'Eligible to work in the UK',
                   'Where for on-site or hybrid (tick none for anywhere)']) assert.ok(kit.includes(w), w);
});

test('the board has a country chip field, not a country select', () => {
  const html = read('src/helper/public/index.html');
  assert.match(html, /id="countries"/);
  assert.ok(!html.includes('id="country"'));
});
test('a country is never added or removed without the whole profile going back', () => {
  const app = read('src/helper/public/app.js');
  assert.match(app, /putCountries[\s\S]{0,200}api\("\/api\/profile"\)[\s\S]{0,400}"PUT"/);  // read fresh, then PUT, inside the one function every change goes through
  assert.match(app, /countryNote\(REFRESH_FAILED\)/);  // a refresh that fails after the save is worded as such, and said
});
test('a chip error goes where the five-second status poll cannot overwrite it', () => {
  const app = read('src/helper/public/app.js');
  assert.match(read('src/helper/public/index.html'), /id="countryNote"/);
  assert.match(app, /countryNote\(`Couldn't add the country/);
  assert.match(app, /countryNote\(`Couldn't remove the country/);
  assert.doesNotMatch(app, /\$\("status"\)\.textContent = (REFRESH_FAILED|`Couldn't (add|remove))/);
  assert.doesNotMatch(app, /\$\("countryNote"\)[^;]*status/); // and the poll never writes to it
});
test('a chip click leaves the Job Bank keywords as they were', () => {
  const app = read('src/helper/public/app.js');
  assert.match(app, /const \{ keywords \} = await api\("\/api\/settings"\);[\s\S]{0,200}"\/api\/profile"[\s\S]{0,200}"\/api\/settings"[\s\S]{0,80}keywords/);
});
test('Edit setup fills the answers of a set-aside country as well as the active ones', () => {
  assert.match(read('src/helper/public/setup.js'), /\.\.\.\(profile\.countries \|\| \[\]\), \.\.\.\(profile\.setAside \|\| \[\]\)\]/);
});
test('the last country cannot be removed, and the board says why', () => {
  const app = read('src/helper/public/app.js');
  assert.match(app, /Your only country|only country/);
});
test('a country with stored answers comes back without asking again', () => {
  const app = read('src/helper/public/app.js');
  assert.match(app, /setAside/);                       // the board knows about the second list
  assert.match(app, /setAside[\s\S]{0,400}countryKit\.block|block[\s\S]{0,400}setAside/);  // and chooses on it
});

test('the board asks for a region per country, not one region', () => {
  const app = read('src/helper/public/app.js');
  assert.ok(!app.includes('boardCountry'));
  assert.match(app, /region:\s*JSON\.stringify|regionsBy|regionMap/);
});
test('an old saved view keeps its region', () => {
  assert.match(read('src/helper/public/app.js'), /settings\.country\s*&&\s*settings\.region\b/);
});

test('the wait is drawn in the list area and named in the status line', () => {
  const app = read('src/helper/public/app.js');
  assert.match(app, /skel/);
  assert.match(app, /fetching/);
});
test('the skeletons stop when the refresh stops, however it ends', () => {
  const app = read('src/helper/public/app.js');
  // The whole waiting block — the hourglass and the cards — follows s.refreshing alone, which the helper clears
  // in a finally, so a refresh that fails ends the wait too. The country now only decides whether the cards are
  // named; it used to decide whether anything was shown at all, which left the first stretch of every refresh an
  // empty page under the words "Updating jobs…".
  assert.match(app, /const arriving = s\.refreshing \? s\.fetching \|\| "" : null;/);
  assert.match(app, /function drawSkeletons/);
  assert.match(app, /box\.hidden = !on;/);
});
test('the skeleton pulse is an animation, so the stylesheet-wide reduced-motion guard turns it off', () => {
  const css = read('src/helper/public/app.css');
  assert.match(css, /\.skel[^}]*\{[^}]*animation/s);
  assert.match(css, /prefers-reduced-motion[^}]*\*[^}]*animation-duration:\s*\.01ms\s*!important/s);
});

// ---- the dashboard's figures ----
// The source of drawDashboard alone, so a phrase elsewhere in app.js cannot satisfy these.
const dashboard = appJs.slice(appJs.indexOf('function drawDashboard('), appJs.indexOf('async function loadDashboard('));

test('the two figures counted over the whole pool say "all countries"', () => {
  for (const name of ['Applications', 'Follow-Ups']) assert.match(dashboard, new RegExp(`figure\\("${name}",[^\\n]*all countries`), name);
});

test('Avg Fit Score is shown out of 10 and comes from the AI fit score alone', () => {
  assert.match(dashboard, /"Avg Fit Score",[\s\S]{0,200}out of 10/);
  assert.match(dashboard, /review\?\.fitScore/);
  assert.doesNotMatch(dashboard, /match\??\.score/);
});

test('the board never converts between the score out of 100 and the fit out of 10', () => {
  assert.doesNotMatch(appJs, /fitScore\s*\)?\s*\*\s*10\b/);
  assert.doesNotMatch(appJs, /match\??\.score\s*\)?\s*\/\s*10\b/);
});

// ---- the fit ring ----
const ring = appJs.slice(appJs.indexOf('function fitRing('), appJs.indexOf('function cardHead('));

test('the ring keeps each score on its own scale and draws nothing for an unscored job', () => {
  assert.match(ring, /return null;/);
  // a score of 0 is a score: the test for "nothing scored" must not be a truthiness test
  for (const name of ['fit', 'score']) assert.match(ring, new RegExp(`Number\\.isFinite\\(${name}\\)`), name);
  assert.match(ring, /\[fit, 10\] : \[score, 100\]/);
  for (const bad of [/fitScore\s*\)?\s*\*\s*100\b/, /match\??\.score\s*\)?\s*\*\s*10\b/, /\bfit\s*\*\s*10+\b/, /\bscore\s*\/\s*10\b/]) assert.doesNotMatch(appJs, bad);
});

test('"What the labels mean" explains the ring and its two scales', () => {
  const html = read('src/helper/public/index.html').replace(/\s+/g, ' ');
  assert.ok(html.includes("The ring shows one score: B3spoken's own, out of 100, from the posting and your resume, or, once your AI has read the job, its <b>fit</b>, out of 10; a job with no ring has not been scored."));
  assert.doesNotMatch(html, /The number beside the label/);
});

// ---- the documents, prep and contacts pages ----
test('a picker with nothing to pick says so in words', () => {
  assert.match(appJs, /Nothing to pick yet: no job is tracked and none has been scored\./);
});

test('the sole-authorship caution is worded as it was, and the board shows it as a warning', () => {
  assert.match(read('src/helper/main.mjs'), /Your cover letter says you built \$\{claimed\} alone, and you have it marked as built with someone else\. Worth a look before you send it\./);
  const files = appJs.slice(appJs.indexOf('function showFiles('), appJs.indexOf('function drawContacts('));
  assert.match(files, /if \(d\.caution\)[^\n]*"trap caution", `Warning: \$\{d\.caution\}`/);
});
