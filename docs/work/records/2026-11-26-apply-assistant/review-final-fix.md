# Final fix wave: report

Suite: 651 tests, all passing (616 before). Runtime imports still `node:*` only; nothing under `src/helper/apply/` imports `src/scan/http.mjs`; no `Runtime.evaluate`/`Runtime.callFunctionOn` anywhere there; nothing new logs an answer, draft, question, typed value or `why`.
Commits: 4544118 (C1), 5405409 and 921375f (C2, C3, I2, I3, I6, I7 and the ledger items; two commits carry one message by a slip in the commit command), and the last one (I1, I4, I5, I8, panel copy).

## Critical

**C1, third-party iframe ended the session.** `session.mjs` `Page.frameNavigated`: a subframe never trips the session now. An allowed subframe is ignored; a recognised challenge frame (`allowed.mjs` `challengeFrame()`: reCAPTCHA on google.com/recaptcha.net, hCaptcha, challenges.cloudflare.com; `size=invisible` is a "badge", not a challenge) sets a flag, and when the adapter reached `done` without having seen the CAPTCHA itself the session pauses once as `blocked: captcha` (continue then proceeds); any other foreign frame adds one flag "Content from another site". Main-frame rule unchanged and strict. `fake-page.mjs` now emits `Page.frameNavigated` (with `parentId`) for every iframe in the spec, which is what made the two CAPTCHA tests fail before the fix.
Tests: apply-session (subframe from another site does not end it; main frame outside the allowlist still ends it; hidden challenge frame pauses once then continues; invisible badge neither pauses nor flags; fake reports embedded frames), apply-allowed (`challengeFrame`).

**C2, second application failed unreadably.** `readable()` passes the messages of `chrome-not-installed`, `chrome-did-not-start`, `profile-in-use` through. The review and done panels tell the person to close the B3spoken Chrome window.
Tests: apply-session (three codes, each shows its own message, not "something unexpected"); apply-panel-copy (copy present).

**C3, Apply offered with no Chrome.** `main.mjs` `chromeFound()` (injected `deps.findChrome`; a test or caller supplying `deps.cdp` counts as having one); `status().chrome`; `/api/jobs` and `/api/paste` give `canApply: false` and `applyNeedsChrome: true` when Chrome is missing; `app.js` leaves the anchor a plain link and adds a one-line note.
Tests: helper.test (jobs and status with and without Chrome), apply-panel-copy.

## Important

**I1, six keys with no writer.** Setup panel gains `noticePeriod`, `earliestStart`, `heardAbout`, `willRelocate` (html, js, `PANEL_KEYS`). Pay is NOT given a second input: `payFloor`/`payTarget` come from the profile figures (`app.applyAnswers()`, passed to the session as a new optional `answers` seam) as yearly numbers (hourly x 2080, the helper's existing `yearly()`), and `earliestStart` falls back to the profile start date. A stored answer always wins; nothing is written back. Yearly digits only, because a number input would reject "100000 per year" and the read-back would end the session.
Tests: helper.test (every KEYS member has a writer; bridge values and precedence), apply-session (supplied answers fill factual boxes), apply-panel-copy.

**I2, dead path that skipped the honesty check.** `bank.saveAnswer` deleted from shipped code (the writer lives in `test/helpers/bank-writer.mjs` for fixtures). Also, an entry with `source: 'written'` (the hand-edited case) is now run through `checkDraft` in `answerFor`, so it can no longer bypass the check. Test: apply-draft (a hand-written sole claim on a joint project is blank). NOT done: the unused `unknown-answer` block kind, `POST /api/apply/answer` and `blocked.field` are left in place (an existing test pins the route's behaviour; nothing in them bypasses a check).

**I3, blank question answered.** `answerFor` returns blank for an empty normalised question without asking; `onepage.soft()` returns `unmatched` for a labelless textarea. Tests: apply-draft, apply-adapter-onepage.

**I4, letter claims sole credit.** Three layers: rules-only letter writes "In our X project" for a project marked shared (`tailor.mjs`, library passed through `withShared` in `makeDocuments`); at apply time `applyPaths` reads the stored letter text with the new `bank.soleClaim()` against the CURRENT ticks and, if it claims a joint project alone, does not attach the letter and the session lists why; the panel says the attached files are listed by name only and have not been checked beyond that one thing. Not covered: a paraphrase of a project name (same limit as the draft check). Tests: tailor, apply-bank (`soleClaim`), helper.test (end to end through `applyPaths`), apply-session (caution is listed, only the resume goes on).

**I5, thin panel and contradicting copy.** `state().filled[]` carries the field's `maxlength`; the panel shows "N of M characters" (marked when over); copy no longer says "fix anything in Chrome" and says plainly that B3spoken does not edit a box once filled. Per-box provenance and proper-noun highlighting stay deferred (comment in `app.js`). Tests: apply-session (maxlength carried), apply-panel-copy.

**I6, read-back mismatch aborted everything.** A value longer than `node.maxlength` is flagged (`too-long`) before anything is typed. A read-back that differs only in non-letter/digit characters (or adds a prefix) is flagged `reformatted` and the session carries on; different text, or an empty read-back, still aborts. Tests: apply-session (mask, too long, different text still aborts).

**I7, transport.** `state().transport` is `'pipe' | 'port' | null`; the panel warns on `port` in blocked, review and done. Tests: apply-session, apply-panel-copy.

**I8, profile.** SECURITY.md section "The Chrome window the apply assistant opens" and a paragraph on the setup page. Test: apply-panel-copy.

**I9, duplicate `fold`.** `bank.mjs` imports it from `vocab.mjs`.

## Ledger items

- "Under 50": `squash()` joins a word and a trailing number before names are compared (also in `soleClaim`). Test apply-bank.
- Months: duration check covers month/months/mo (and the filler list). Test apply-bank. Side effect: "within 3 months" prose is refused unless the resume says it (blank is the safe side).
- "Available start date" and "Date available" restored to the anchored `earliestStart` set. Test apply-fields.
- Apply refused while `prepareAll` is running (409, own message). Test helper.test (deterministic: it calls `prepareAll()` and checks synchronously).
- "Cover letter was not attached" reworded: "This form has no cover-letter box, so the cover letter you prepared was not attached. Nothing to do unless they ask for one."
- Country/State `<select>`: reason code `select` ("This is a drop-down list. Pick the option in the Chrome window."). Test adapter.
- Combined "Resume or cover letter" box: `isResume` no longer excludes `/cover/`, so the resume goes there and the session's cover search skips a filled box. Tests adapter and session.
- `canApply` vs `applyUrl`: new `drivable(job)` in `adapters/index.mjs`, used by both the board flag and `startApply`; a job whose `applyUrl` leads to a different form than `url` is left to the plain link (422 from the route). Test helper.test.

## Could not fix or chose the smaller version
- Challenge routing is at the `done` decision only (pause once before review); a hidden Turnstile widget therefore asks for one Continue on every form that has one. Could not tell a visible Turnstile from an invisible one from the frame URL alone.
- The panel still cannot edit a box; the design's edit-in-panel is not built (copy now says so).
- The front-end changes are pinned by source-text tests plus node checks; the dev Playwright script was not run here (no browser in this sandbox).
