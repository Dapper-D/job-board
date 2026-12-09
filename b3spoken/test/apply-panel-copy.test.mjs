// The apply panel and the setup page are plain browser scripts, so their wording is pinned here as source text: it
// is the part of the feature a person reads before they press Submit. (The dev-only scripts/apply-ui-check.mjs
// drives them in a real browser.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const appJs = read('src/helper/public/app.js');

test('the review panel tells the person to close the Chrome window, and does not send edits to the employer box', () => {
  assert.match(appJs, /close the B3spoken Chrome window/i);
  assert.doesNotMatch(appJs, /fix anything in Chrome/i);
  assert.match(appJs, /by file name only/);
});

test('the panel shows each box\'s character count against its own limit, and the debugging-port warning', () => {
  assert.match(appJs, /of \$\{f\.maxlength\} characters/);
  assert.match(appJs, /a\.transport === "port"/);
  assert.match(appJs, /debugging connection open/);
});

test('with no Chrome the card keeps its plain link and says why', () => {
  assert.match(appJs, /j\.applyNeedsChrome/);
  assert.match(appJs, /once Google Chrome is installed/);
});

test('the Chrome profile is explained in SECURITY.md and on the setup page', () => {
  for (const [name, text] of [['SECURITY.md', readFileSync(new URL('../../SECURITY.md', import.meta.url), 'utf8')], ['setup.html', read('src/helper/public/setup.html')]]) {
    assert.match(text, /chrome-profile/, name);
    assert.match(text, /personal email/i, name);
  }
});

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

test('the card says which kind of Apply this is, visibly and not only in a tooltip', () => {
  // Before: a driveable job and a plain link both read "Apply" and differed only by a title attribute, which is
  // why he could not find the apply assistant at all.
  assert.match(appJs, /Apply with B3spoken/, 'a form B3spoken can fill says so on the control');
  assert.match(appJs, /Apply on their site/, 'a form it cannot fill says so too');
});

test('the box does not claim more checking than it does', () => {
  // checkDraft has no credential, job-title or seniority check, so "Every answer comes from your own resume"
  // over-promised: a drafted answer is checked against the resume, not derived from it.
  assert.doesNotMatch(appJs, /Every answer comes from your own resume/);
  assert.match(appJs, /read each one before you paste it/i, 'it says plainly that he is the last check');
});
