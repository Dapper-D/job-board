# Task 7 report: the one-page adapter

Commit e1e119f on apply-assistant-slice-1. Files: src/helper/apply/adapters/{index,onepage}.mjs, test/apply-adapter-onepage.test.mjs.

## Contract chosen (Task 8 owns the loop)
- snapshot = {url, nodes:[fixture-shaped nodes]} (bare array accepted). Optional node fields: visible (false = ignored), role, src/width/height for iframes.
- state = {answers:{fields}, filled:[selectors]}. next() never mutates it.
- next returns: upload {selector} | fill {fields:[{selector,key,value}]} (all matched, answerable, unfilled at once) | blocked {kind:'captcha'|'account'} | done {needsPerson:[{selector,label,why,required}]}.
- why: attestation | combobox | no-answer | draftable | parametrized | factual | unmatched. Uses classify (4 classes) and valueFor (fullName derived, never indexed).
- Order: account wall, captcha, resume upload, fills, done. Upload precedes fills because boards autofill from the resume.
- startUrl: Lever +/apply, Ashby +/application, Workable +/apply, Greenhouse #app (form inline on job page), SmartRecruiters unchanged. null for off-board host, http, or missing url (company page embedding a board): caller must ask, not click.
- adapterFor: source first (case-insensitive, five names), then registrable-host match (subdomain-aware; evilgreenhouse.io and greenhouse.io.evil.com rejected). workday (even on its own host) -> null.

## TDD
RED (adapters moved aside): `node --test test/apply-adapter-onepage.test.mjs` -> `ERR_MODULE_NOT_FOUND: Cannot find module .../adapters/index.mjs`, tests 1, pass 0, fail 1.
GREEN: same command -> tests 17, pass 17, fail 0.
Full suite: `npm test` from b3spoken/ -> tests 527, pass 527, fail 0 (510 before, +17).
Honesty note: I wrote the implementation before running RED, then moved it aside to capture the failure; the tests were not shaped by a failing-first loop.

## Tests that pin the risky behaviour
- An attestation node carrying a map id (`email`) and autocomplete (`email`) yields done/attestation, never fill.
- All attestation/EEO fixture questions land in needsPerson with why=attestation in all three fixtures.
- Missing stored answer -> no-answer, not guessed. Textarea -> draftable/factual; combobox never typed into.
- Invisible reCAPTCHA badge (size=invisible) does not block; visible bframe/hcaptcha does.
- Unsupported/lookalike hosts return null. Static scan: node:*/relative imports only, no I/O or Date, no Runtime.evaluate.

## Fixture-dependent behaviour I do not trust
- Ashby EEO block: only asserted as "left for the person" (attestation); nothing depends on it existing.
- Greenhouse tag:select: nothing depends on it. Selects are never filled (only input text-like types are). Real react-select comboboxes (input type=text, id question_N) are caught only if the snapshot supplies `role==='combobox'` (or ariaHasPopup/ariaAutocomplete). The fixtures have no such field, so the combobox path is tested with a hand-built node, and the capture code (Task 8) must emit role. If it does not, a Greenhouse combobox whose label matches a key would be "filled" by typing text that does not select.
- Greenhouse autocomplete: not relied on. Core ids (first_name, last_name, email, phone) are mapped by id in `map`, so they match without autocomplete. Ashby `_systemfield_*` ids are also from memory. Lever core fields have no id, so they rely on labels.
- The iframe/captcha and password snapshot shape (tag 'iframe', src, width/height) is my invention; no fixture has one. Task 8's snapshot must emit it. `visible` is likewise assumed.

## Concerns
- isReviewPage is minimal (thanks/confirmation URL and no inputs); one-page boards have no real review step.
- Company-hosted pages embedding Greenhouse (gh_jid) get adapterFor=adapter if source says greenhouse, but startUrl null.
- SmartRecruiters apply URL is not derivable; its form may need a click the guard forbids. Unverified; belongs on the Windows list.

## Fix round (after review)
Done test-first this time: tests added, RED run (5 failed of 24: factual-by-id, empty snapshot, react-select id, startUrl credentials/marketing host, transitive purity; the factual-fill and attestation tests passed already), then code.
- reason() now runs classify(label) before any fill on every path. attestation -> needsPerson always; factual fills only if the matched key is payTarget/payFloor/noticePeriod/earliestStart/willRelocate, else needsPerson (why=factual); draftable/parametrized unchanged. Tests: id/autocomplete/automationId pointing at email/phone/first_name on "Do you know anyone who works here?" -> factual; Expected salary / Notice period / relocate still fill; attestation on three paths.
- Empty/missing snapshot ({nodes:[]}, [], {}, undefined, null, only-hidden nodes) -> {action:'blocked', kind:'empty'} (after account and captcha checks).
- Combobox: added /^react-select-/ id heuristic beside role/aria; tested with no role.
- Purity by construction: new keys.mjs (KEYS, DERIVED, valueFor) and vocab.mjs (fold, words, attestation vocabulary, classify). answers.mjs, fields.mjs and bank.mjs import and re-export from them (public names unchanged). The adapter now reaches no node:fs and not paths.mjs; the test walks transitive imports and asserts it.
- startUrl strips username/password; onBoard narrowed to posting hosts (boards/job-boards[.eu].greenhouse.io, jobs.ashbyhq.com, jobs[.eu].lever.co, jobs.smartrecruiters.com, apply.workable.com), so www.lever.co/pricing -> null. These host names are from memory, unverified against live pages (Windows list).
- Results: apply-*.test.mjs 315/315; full suite via npm test written in the final status.
