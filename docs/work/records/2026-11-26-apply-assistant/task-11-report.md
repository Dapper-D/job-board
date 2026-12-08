# Task 11 report: seed the bank from the letters already written

Status: DONE (with concerns below). Branch apply-assistant-slice-1.

## What was built
- `b3spoken/src/helper/apply/seed.mjs`: `seedFromLetters`, `reviewList`, `approveAnswer`, `lettersFromFiles`, `employerFromFilename`, `WORDINGS`.
- `b3spoken/src/helper/apply/shared.mjs` (the Task 4 obligation): `markShared`, `readShared`, `withShared`, `projectList`.
- `bank.mjs`: entries now carry `source` / `approved` / `employer` / `flagged` / `question`; `lookup` returns nothing for an unapproved entry; `writeEntry`, `namesEmployer` added; `nameKey`, `projectName` exported.
- `draft.mjs`: a reused letter answer is run through `checkDraft` (its original employer counts as "another") before use.
- `main.mjs` / `server.mjs`: `GET/PUT /api/answers`, `POST /api/bank/seed`, `GET /api/bank/review`, `POST /api/bank/approve`, `GET/PUT /api/shared`; `startApply` now passes `applyLibrary()`.
- `setup.html` / `setup.js`: one panel in the Questions step: contact fields (through `writeAnswer`, source "setup"), "Projects you built with someone else" tick list, "Use my old cover letters to start the answer bank" with a review list (edit, then "Use this answer"). Classic script, DOM built with textContent, existing classes only.

## Decisions
- Letters come from files the person picks on the setup page (docx/pdf/txt, read by the existing `extractText`); employer is taken from the file name ("Cover Letter - Affirm - ..."), blank if it does not fit (then flagged).
- A letter holds no questions. A paragraph is filed under usual wordings of "why do you want to work here" or "tell us about a project" by cue words; everything else is dropped. Up to three wordings per kind, so up to three letters per kind land (first free wording). Same paragraph text already in the bank is skipped (idempotent); a hand-written answer is never overwritten.
- Where `shared` is written: not on library.json (it is rewritten on every resume re-read and ids renumber). Ticks live in `shared-projects.json` (0600), keyed by project name, laid over the library by `withShared` at the single place the apply flow takes the library. `checkDraft` and the draft prompt both read it. The stored library is never mutated.
- Unapproved seeded entries are invisible to `lookup`, so nothing reaches a form unseen. Even approved, letter entries are checked by `checkDraft` on every use (old employer name, jointly built project claimed alone, invented durations).

## TDD
RED: `node --test test/apply-seed.test.mjs` (before any source file) -> `ERR_MODULE_NOT_FOUND ... src/helper/apply/seed.mjs`, 1 test failed, 0 passed.
Mid-way failure fixed (test arg bug): "answerFor: an approved letter answer ..." failed with `Your answer from an old cover letter does not fit this form: The draft names another company (Affirm).`
GREEN: `node --test test/apply-seed.test.mjs` -> tests 19, pass 19, fail 0.
Full suite: `npm test` from b3spoken/ -> tests 611, pass 611, fail 0 (592 before + 19 new).

Tests that would fail if `shared` never reached `checkDraft`: "shared: marked projects land on ..." (control passes without the flag, refusal required with it) and "answerFor: ... marked shared" (the letter answer is reused without the tick, blank with it). Tests that fail if a seeded entry is used unseen: "a seeded entry is never used until the person approves it" and the answerFor unapproved assertion. Route wiring: "setup routes ..." plus a source assertion that `startApply` passes `applyLibrary()`.

## Concerns
- The bank matches question wording exactly, so a seeded answer only hits forms using one of the six wordings; others fall to the normal draft. Employer-specific wording ("Why do you want to work at Affirm?") will not match.
- Project ticks are keyed by name; a project renamed on the resume silently loses its tick (fails open). The panel lists current projects with their state, so it is visible there. The tick list is only as good as what the person ticks: nothing pre-ticks the owner's known joint projects.
- The setup page itself was not run in a browser (no DOM in the test setup); ids were checked against setup.html and `node --check` passes.
- PDF letters with wrapped lines and no blank lines may split into short fragments that are dropped.

## Fix section (review round)
1. Employer matching: `employerNames` in bank.mjs gives the full name and its first word; `namesEmployer` and `answerFor` use both, so "Fortinet SOC" catches a plain "Fortinet" on a Cohere form. Test uses his real file name shapes (Fortinet SOC / React / FortiSASE, Affirm IAM, Delta Controls). Known over-refusal: first word only ("Electronic" for "Electronic Arts"), which only blanks.
2. Blank employer: `approveAnswer` refuses without a company (panel now has a "Company this was written for" box on every review card); `answerFor` also refuses outright a letter entry with no company on file.
3. Panel safety: Save buttons are disabled until all three loads succeed; a failed load shows a message and leaves them off. An empty project list needs the explicit "None of these" box and the server rejects `shared: []` without `none: true`. `sharedStatus` reports `reviewed` / `unreadable`; an unreadable file shows a warning. First run (not reviewed, projects exist) shows a nudge asking the person to tick the joint projects. Setup copy now says the check goes by project name only and a paraphrase can slip past.
4. Idempotence: entries keep `origin` (hash of the letter paragraph); reseeding compares on it, so an edited answer is not re-added and no wording is burned. Test asserts `added === 0` and an unchanged file.
Browser: `scripts/setup-ui-check.mjs` (new, Playwright) loads /setup, exercises the Questions step hook, contacts, the nudge, empty-save guard, ticking, the FileReader upload of a letter, approval, and a failed load: all ok.
Tests: focused apply-seed 23/23; full `npm test`: tests 615, pass 615, fail 0.
Not done (deferred per coordinator): withShared on non-project entries, name-only check, saveAnswer resetting source, source-regex test.

## Fix section 2 (stopword guard)
`employerNames` skips the first-word entry when that word is generic (the, a, an, first, general, american, national, electronic, urban, new, global, united, international, plus a few more); the full name is always kept. Test: "The Home Depot" does not match "I shop at the store...", "Fortinet SOC" still matches "Fortinet". Focused 24/24; full suite tests 616, pass 616, fail 0.
