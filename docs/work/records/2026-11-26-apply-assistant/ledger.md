# SDD ledger — plan: docs/superpowers/plans/2026-11-26-apply-assistant-slice-1.md

Spec: docs/superpowers/specs/2026-11-26-apply-assistant-design.md (read)
Worktree: /home/claude/apply, branch apply-assistant-slice-1, from 97be279 on main.
Tasks: 13 (1, 2, 3, 4, 4b, 5, 6, 6b, 7, 8, 9, 10, 11).

## Pre-flight scan

Pairs sharing a file or an interface:

| Tasks | produces → consumes | finding |
|---|---|---|
| 1 → 5 | `isSubmit(el)` → the click path | **CONFLICT.** Task 5 lists `Input.dispatchMouseEvent` on the allowlist but never calls `isSubmit`. The spec puts the guard in the transport: "every click resolves the element under the point first and passes it to `isSubmit()`". No task implemented that. |
| 2 → 3 | `KEYS` → match targets | agree |
| 2 → 9, 2 → 11 | `writeAnswer`, `readAnswers` → API + setup panel | agree |
| 3 → 7 | adapter `map` → `matchField(node, {map})` | agree; Task 7 must supply `map` in the shape Task 3 reads (`automationId`/`id` keys) |
| 3 → 8 | `matchField`, `FLOOR` → fill decisions | agree |
| 4 → 4b | `classify`, `lookup`, `checkDraft` → `answerFor` | agree |
| 4 → 7 | `classify` → the adapter's free-text handling | agree |
| 4b → 8 | `answerFor` → filling a textarea | agree |
| 5 → 6 | `connect()` shape → pipe transport behind the same interface | agree |
| 5 → 8, 5 → 9 | transport → injected `cdp` / `deps.cdp` | agree |
| 6b → 8 | `allowedNavigation` → navigate step | agree |
| 7 → 8 | adapter object → session loop | agree |
| 7 → 9, 7 → 10 | `adapterFor(job)` → 409 on unsupported, Apply button behaviour | agree |
| 8 → 9 | `createSession` → `createApp` wiring | agree |
| 9 → 10 | `status().apply` + 4 routes → the panel | agree |
| 3 → 7 (fixtures) | `test/fixtures/apply/*-form.json` → adapter tests | agree; Task 3 owns their creation |

Each task against itself:

| Task | self-consistent? |
|---|---|
| 1 | yes — fixture, test and signature agree |
| 2 | yes |
| 3 | yes — fixtures carry `expectKey`/`expectNone`, which the test reads |
| 4 | yes — `maxlength` case covers Review Focus 3 |
| 4b | yes |
| 5 | **no** — see the 1 → 5 row |
| 6 | yes; Step 6 only appends to the plan's Windows list |
| 6b | the agreement test imports `src/scan/http.mjs` from `test/`, which the no-import constraint does not cover (it binds `src/helper/apply/**`) |
| 7 | yes |
| 8 | yes |
| 9 | yes — modifies existing files only, adds no route that submits |
| 10 | yes |
| 11 | yes |

## Rulings

- Ruling: the click guard lands in Task 5 — `cdp.mjs` exports `click(nodeId, el)` which calls `isSubmit(el)` before any `Input.dispatchMouseEvent`, and Task 5's test asserts a submit-labelled element throws and dispatches nothing. Reason: the spec puts the guard in the transport, so a caller cannot forget it; the plan dropped it between Task 1 and Task 8. Cost if wrong: the guard sits one layer higher than the spec intends and a future caller could bypass it.
- Ruling: Task 6b's agreement test may import `src/scan/http.mjs`; the no-import constraint binds shipped code under `src/helper/apply/**`, not tests. Cost if wrong: none at runtime; the test would need its own fixture list instead.
- Ruling: implementers work in /home/claude/apply on branch `apply-assistant-slice-1`, never on main. Nothing is pushed until the final review is clean and the owner says so.

## Progress

- Task 1: fix round 1/5 (4 of 4 Important addressed, 1 new open — concatenated ids `sendapplication` fail open; commits 15698e3..ec6b87f)
- Task 1: fix round 2/5 (1 of 1 addressed, 0 open; commits ec6b87f..c81577b)
- Task 1: complete (commits 97be279..c81577b, review clean). 322 tests pass.
- Task 1: minor (deferred): a digit sandwiched mid-id (`step1apply`) still passes the guard — pre-existing, not a regression; a lookaround digit split would close it.
- Task 1: minor (deferred): bare folded French forms (`termine`, `valide`, `confirme`) could block an unrelated English control; none known on these five boards.
- Carry to Task 5: `isSubmit` requires the resolved DOM `type` property, not the HTML attribute (an untyped <button> in a form submits by default). Pass the control's OWN label/value/aria-label, never surrounding question text, or the wide rules (`done`, `confirm`, `send`) will misfire on consent copy.
- Task 2: fix round 1/5 (1 Important + 3 minors addressed, 0 open; commits 724eb25..3fd0b04)
- Task 2: complete (commits c81577b..3fd0b04, review clean). 336 tests pass.
- Task 2: minor (deferred): `String(v)` coerces a non-scalar to "[object Object]"; invalid `updatedAt` falls back to epoch; a corrupt answers.json loses fields on the next write.
- Task 2 interface for later tasks: `dir` is REQUIRED on `readAnswers`/`writeAnswer`/`clearAnswer`/`answersFile` (no dataDir default); `writeAnswer` throws on an unknown key as well as a NEVER_STORED one; `clearAnswer(dir, key)` is how a value is removed.
- Task 3: fix round 1/5 (3 Important + 2 minors addressed, 0 open; commits 77f168b..8821d0f)
- Task 3: complete (commits 3fd0b04..8821d0f, review clean). 404 tests pass.
- Task 3: Ruling: a full name is matchable but never stored — `DERIVED = {fullName: [firstName,lastName]}` + `valueFor(fields,key)` in answers.mjs; KEYS unchanged and writeAnswer still throws on fullName. Reason: Lever and Ashby ask only "Full name", so without this the most basic field is unfillable on two of three boards; storing a full name beside its parts is how the two drift. Cost if wrong: one more indirection for the filler.
- Task 3: Ruling: the three form fixtures are provisional — written from memory, not captured live (this sandbox cannot reach those sites). The plan's Windows item now also covers confirming them. Tasks 7/8 must not lean on: the Ashby EEO block, Greenhouse `tag:select` entries (newer boards render react-select comboboxes), or `autocomplete` being present on Greenhouse core fields. Cost if wrong: adapter tests pass against a form that differs from the live one, caught on the first real run.
- Task 3: minor (deferred): the fix also dropped "Available start date" and "Date available" from the anchored set (only "Start date"/"Availability" were asked for), so both now score 0.5 and are left blank. One-line restore; for the final review.
- Task 3: minor (deferred): camelCase ids built from abbreviations (`authToWork`) still slip past ATTEST; the squashed-string fallback in isAttestation is near-dead code.
- Carry to Tasks 7/8: a `fullName` match must be resolved through `valueFor`, not by indexing `answers.fields`.
- Task 4: pre-review fix (other-employer check made exact-name rather than trigger-based; commits 38c2ed0..f795522)
- Task 4: fix round 1/5 (3 Critical + 3 Important addressed — reviewer ran probes and got 5 drafts past the honesty checks; commits f795522..08d3033)
- Task 4: fix round 2/5 (1 Important + 3 carried deferreds addressed, 2 new Important opened; commits 08d3033..48965ac)
- Task 4: fix round 3/5 (2 Important + 1 minor addressed, 0 open, regression set re-run; commits 48965ac..91ec298)
- Task 4: complete (commits 8821d0f..91ec298, review clean). 438 tests pass.
- Task 4: Ruling: `classify` has a fourth class, `factual` (salary, hourly rate, start date, notice, relocation, on-site days, travel, vehicle, relatives, accommodation, licence) — never drafted; the caller fills from the answer store or pauses. Reason: checkDraft has no library evidence to test an invented start date or salary against, so the AI must not write one. Cost if wrong: more pauses than strictly needed.
- Task 4: Ruling: the shared-project check reads an explicit `shared: true` on a library entry and is INERT until something sets it. `src/helper/resume/library.mjs` has no such marker today. Task 11 owns populating it. Reason: where a project was built jointly, an unqualified sole-ownership sentence is the failure mode this tool is most likely to produce and least likely to notice, because it reads as ordinary resume prose. Cost if wrong: the check never fires and the final review must catch it.
- Task 4: minor (deferred): "with Zig"/"with Deno" — a plain capitalised word not on the TECH allowlist reads as a person, so a sole claim with no sole-wording passes. Bounded; the TECH list can only grow.
- Task 4: minor (deferred): fractional durations ("two and a half years", "18 months"); project-name variants ("Under 50", "Under-50"); present-tense ownership ("I maintain Under50"); "in a team of one" read as a co-author marker; "Apple Music" matching employer "Apple" by prefix; "Can you drive?" draftable.
- Carry to Task 4b and Task 8: `classify` returns draftable | parametrized | attestation | factual. Only `draftable` may reach the AI. `checkDraft(text, {library, employer, otherEmployers, maxlength})` — the caller supplies otherEmployers from the tracker and document index, and the check is only as good as that list.
- Task 4b: complete (commits 91ec298..b012419, review clean, spec ✅ quality approved, no fix round). 452 tests pass.
- Task 4b: minor (deferred): two tests ("an attestation is never answered from the bank", and the factual twin) never seed the bank, so they would pass even if the classify guard moved below the lookup; seed the bank and assert on the result to pin that ordering.
- Task 4b: minor (deferred): a missing `ctx.ask` is swallowed by the catch and reported as "AI did not answer", masking a caller wiring bug.
- Task 4b: `fold` in src/helper/tailor/guard.mjs is now exported (one-word widening, body unchanged, existing callers unaffected).
- Carry to Tasks 9/10: `checkDraft`'s `why` echoes short draft-derived fragments (a company name, a claim like "9 years"). It is written for the person reading the panel — never log it.
- Task 5: fix round 1/5 (2 Critical + 4 Important + smaller items addressed; the click guard was bypassable through the public `send`; commits 2e2860c..993e035) and a controller ruling on multi-line text (..3161c16)
- Task 5: fix round 2/5 (3 Important + 2 minors addressed, 0 open; commits 3161c16..d4df2e8)
- Task 5: complete (commits b012419..d4df2e8, review clean). 473 tests pass.
- Task 5: Ruling: the no-submit promise covers three routes, not one — a mouse event (guarded by isSubmit on a description derived from the node itself), an Enter/Return/Space key event or a non-empty `commands` field, and a `Page.navigate` to a non-http(s) scheme. All three are refused by the public `send`; the raw sender is private to the connect closure. Reason: the design says the guard must be a missing capability, and a public send with the mouse method allowlisted made it advisory. Cost if wrong: a Space-activated checkbox or custom combobox must be clicked rather than keyed.
- Task 5: Ruling: `type()` passes line breaks through `Input.insertText` unchanged. Reason: free-text answers are multi-line, and insertText synthesises no key events, so a newline there cannot submit. Cost if wrong: none found.
- Task 5 interface for later tasks: `connect({port})` → `conn` with `send`, `attach(targetId)`, `click(nodeId)`, `type(text)`, `key(params)`, `on(event, fn)`, `close()`. `click` derives the control description itself and ignores anything passed. `cdp.mjs` must never spell the forbidden method names even in a comment — the static pin scans every file under src/helper/apply/.
- Task 5: minor (deferred): a coordinate click can land on a child span, a `<label for>` or an overlay rather than the node judged — Task 8's re-resolve and read-back is where that is caught; `connect` does not enforce loopback on the `host` option; the open and close timeouts have no tests; `String(url)` is checked while CDP serialises the original object (a `typeof url === 'string'` guard would close it).
- Task 6: fix round 1/5 (1 Important + 4 minors addressed, 0 open; commits 82dad97..8b64bed)
- Task 6: complete (commits d4df2e8..8b64bed, review clean). 487 tests pass.
- Task 6: Ruling: my brief was wrong — Chrome's `--remote-debugging-pipe` is NUL-framed, not newline-delimited. The writer sends NUL and the reader accepts either. Confirmed by both the implementer and the reviewer against Puppeteer's behaviour; still unverified against real Chrome.
- Task 6: cdp.mjs was refactored (`connect()` now delegates to an exported `connectTransport(t)`) so the pipe reuses one copy of the guards. All five guard properties were re-traced and hold, and the refusals are now pinned over both transports.
- Task 6: minor (deferred): `fs.lexists` is injectable with no fallback — a caller supplying its own `fs` without it gets a TypeError on the early-exit path; a one-line fallback would close it.
- Task 6: UNVERIFIABLE ON LINUX, for the Windows run: whether real Chrome answers on fds 3 and 4 from a Node SEA exe, the NUL framing, Windows `lockfile` semantics, and whether a handed-off second instance exits promptly.
- Task 6b: fix round 1/5 (2 Important + 2 minors addressed, 0 open; commits 15bec14..d37681b)
- Task 6b: complete (commits 8b64bed..d37681b, review clean). 510 tests pass.
- Task 6b: Ruling: tenant-scoped host patterns, not bare registrable domains, for ATS hosts. `oraclecloud.com` as a whole domain allowed Oracle object storage, which can serve attacker HTML; `workday.com`, `ukg.com`, `jazz.co`, `neogov.com` and bare `rippling.com`/`csod.com` were similarly broad. Reason: one entry in a list of job boards must not allow a general-purpose file host. Cost if wrong: a legitimate ATS host shape we did not anticipate is refused and the session stops with a clear reason.
- Task 6b: HARD REQUIREMENT CARRIED TO TASK 8: a public name can resolve to loopback (`127.0.0.1.nip.io`, `localtest.me`), which no string rule can catch, and the board's own origin carries the API token. Task 8 MUST check the resolved `remoteIPAddress` on every navigation response against the blocked-address predicate and end the session when it is private or loopback, with a test. This gap is not accepted.
- Task 6b: minor (deferred): the Oracle pattern allows `x.fa.objectstorage.<region>.oraclecloud.com` (theoretical — Oracle's DNS probably does not serve that shape); `*.csod.com` and `*.jobs.personio.*` allow any tenant registrant, which is inherent to tenant hosting; the embedded public-suffix list remains an approximation that errs strict.
- Task 7: fix round 1/5 (1 Critical + 3 Important + 2 minors addressed, 0 open; commits e1e119f..7a899ef)
- Task 7: complete (commits d37681b..7a899ef, review clean). 534 tests pass.
- Task 7: Ruling (correcting my own dispatch wording): a `factual` question is never DRAFTED but IS filled from the stored answer — and only with a key that actually answers it (pay, notice period, earliest start, relocation). A factual or attestation label matched by id or autocomplete to an unrelated key goes to needsPerson. Reason: the id must not win over the question; "Do you know anyone who works here?" with id="email" was typing in the person's email.
- Task 7: Ruling: SmartRecruiters and company-embedded Greenhouse get a null `startUrl` — the session does not start for them and Apply behaves as it does today. Reason: their form URL cannot be derived and reaching it would need a click the no-submit guard forbids.
- Task 7: shared vocabulary moved to pure `keys.mjs` and `vocab.mjs`; answers/fields/bank re-export unchanged, verified export-by-export against the old head. The adapter is now pure by construction (no node:fs in its import chain).
- Task 7: minor (deferred): bank.mjs keeps a local literal copy of `fold` identical to vocab.mjs's (drift risk); index.mjs duplicates `handles`; Turnstile may false-block; duplicate selectors dropped silently; fills may overwrite a board's own autofill; labelless nodes classify as draftable.
- Task 7: for the Windows list: the board host allowlist (boards/job-boards[.eu].greenhouse.io, jobs.ashbyhq.com, jobs[.eu].lever.co, apply.workable.com, jobs.smartrecruiters.com) is from memory; `careers.smartrecruiters.com` and legacy `<co>.workable.com` are excluded. A missed real host means the session silently never starts for that posting.
- CONTRACT FOR TASK 8 (from Task 7): the snapshot must carry, per node, `role`/`ariaHasPopup`/`ariaAutocomplete` (or a combobox is typed into), `visible`, and for iframes `src`, `width`, `height` (or a captcha is never detected). Task 8 needs a test that its capture emits them.
- Task 8: implemented (commit 33d34b4, session.mjs 587 lines + 40 tests, 574 tests pass). First review attempt dispatched on opus was cut off by a 5-hour model rate limit before delivering a report; re-dispatched on sonnet. Note for the rest of this run: opus is unavailable until ~06:40 UTC, so reviews and the final review run on sonnet.
- Task 8: fix round 1/5 (2 Important + 4 minors addressed, 0 open; commits 33d34b4..1836e6e). Reviewer traced ten browser-lifecycle paths for a cancel landing at each stage; all dispose correctly and no terminal state can be overwritten.
- Task 8: complete (commits 7a899ef..1836e6e, review clean). 587 tests pass.
- Task 8: the three carried requirements are met — the resolved `remoteIPAddress` is checked on every main-frame navigation (unbracketed first, fails closed when absent), the capture emits role/aria/visible/iframe fields with a test, and nothing logs an answer, draft, question, typed value or `why`.
- Task 8 interface for Task 9: `createSession({dir, job, cdp, adapter, documents, now, draft})`. `cdp()` → `{conn, kill}` (startChrome's shape). `documents` = `{paths(job) -> {resume, letter}|null, make(job)}` with the stamp check already applied and `make` on the no-AI path. `start/continue/cancel` never reject; `answer()` throws on a refused key (400). `state()` returns `{jobId, state, step, reason, blocked, filled, flagged}` with flagged projected to `{label, why}`. Task 9 must bind `draft` to `answerFor` and is the only thing preventing two concurrent sessions.
- Task 8: minor (deferred): a non-required "cover letter was not attached" flag fires on a resume-only form (Lever) whenever a letter was prepared — information rather than a miss, worth rewording; no test cancels during navigate or the post-attach sends (paths hold by trace); redirect-hop IPs unchecked; test 40's log grep would miss `process.stderr.write`; `capture()` is a good seam to split out later.
- Task 9: fix round 1/5 (2 Important + 2 minors + 6 test gaps addressed, 1 Important opened; commits 021e5dc..2c3db7d)
- Task 9: fix round 2/5 (1 Important + 1 minor addressed, 0 open; commits 2c3db7d..e8d1091). The one-session lock is now a shared in-flight promise covering both the overlapping-cancel and the cancel-while-cdp()-pending windows; the reviewer traced the deadlock cases and every await in `start()` is bounded in production.
- Task 9: complete (commits 1836e6e..e8d1091, review clean). 591 tests pass.
- Task 9: Ruling (correcting my own constraint again): `state().filled` keeps the text that went into each box. "The API returns presence and masks" was written about an endpoint that dumps the answer store — which does not exist — not about the verification list, which is the owner's explicit requirement ("I verify before I hit submit"). Cost if wrong: the text is served to a localhost page behind a per-run token.
- Task 9: Ruling: an unsupported job returns 422 (no adapter, or a startUrl that cannot be derived); 409 is for a live session or a refresh in progress. The no-session `POST /api/apply/answer` write path was removed — Task 11 owns the setup panel that legitimately writes answers.
- Task 9: minor (deferred): a cancel now waits on `start()`, so a cancel landing during an AI draft can take up to ~180s to release the lock, with Apply refused meanwhile — capping it with a race would improve it; `starting` covers only the first run, not a later continue/answer loop; a hanging pipe-transport `close()` would hold the lock; an apply is not refused while `prepareAll` is running.
- Task 10: fix round 1/5 (1 Important + 4 smaller addressed, 0 open; commits fea3818..a3bcdfe). The "Yes, I submitted it" path was saving the tracker twice and wiping the 7-day follow-up; it now goes through the card's own select, one PUT, with the follow-up kept.
- Task 10: complete (commits e8d1091..a3bcdfe, review clean). 592 tests pass; the dev-only Playwright check passes every case including blocked, review, cancel, phone width and dark mode.
- Task 10: `server.mjs` gained `canApply` on GET /api/jobs and POST /api/paste so the board never offers Apply on a job that would return 422 — reviewed and kept as justified scope.
- Task 10: minor (deferred): no test covers the no-card tracker PUT path or a fresh-fetch paste; the card's own `save()` rejection is silent on the card; `f.source` is concatenated into a className; focus moves to the next card when the applied card leaves the tab; the `* 4` scroll-margin multiplier is tied to the header wrapping to four lines.
- Note: a weekly model rate limit interrupted the run between Task 10's fix and its re-review (Nov 27 → Nov 30). No work was lost; the re-review was re-dispatched and came back clean.
- Task 11: fix round 1/5 (4 Important addressed + the setup page given a real browser check; commits bcaabc9..d3c5390)
- Task 11: fix round 2/5 (1 confirmed finding addressed — a stopword guard, since "The Home Depot" made the bare word "the" refuse every sentence; commits d3c5390..d64b2ab)
- Task 11: complete (commits a3bcdfe..d64b2ab, review clean). 616 tests pass.
- Task 11: Ruling: the `shared` flag lives in its own `shared-projects.json` keyed by project name, not on library.json, because the library is rewritten whenever the resume is re-read. `withShared` lays it on in one place, reached through `applyLibrary()`, and the reviewer traced that both `checkDraft` and the draft prompt see it on the production path. The Task 4 check is no longer inert.
- Task 11: minor (deferred): `withShared` flags any entry whose heading matches, not only projects (fails safe); `saveAnswer` resets `source` to written, which would silently disable the letter checks if a future caller re-saved an approved letter answer; one test is a source-text regex that restates the implementation; entries seeded before the `origin` hash could be re-added once if edited; the check is by project name only, so a paraphrase ("my vulnerability scanner") slips past — the setup copy now says so.
- Task 11: NOT COVERED anywhere: a tailored cover letter is generated from the raw library and never passes through `checkDraft`, so a sole-ownership claim in an attached document is not caught by this feature. Pre-existing, but worth the final review's attention.
- ALL 13 TASKS COMPLETE. 616 tests pass. Next: the whole-branch final review.
- FINAL REVIEW (opus, 97be279..d64b2ab): "The safety property holds; the feature does not work yet." C1-C3 critical + I1-I9 important.
- FINAL FIX WAVE: commits 4544118, 5405409, 921375f, 1a6914c. 651 tests pass.
- SCOPED RE-REVIEW of the fix wave (opus, d64b2ab..1a6914c): all 12 findings ADDRESSED; every fix revert-checked (the named test fails when the fix is neutralised); 651/0 confirmed and the 616 baseline confirmed from a git archive of d64b2ab. Verdict: mergeable as slice 1. The reviewer also ran the front end in a real Chrome (one is installed in this sandbox), which the fix wave had only covered by source-text tests: the no-Chrome degrade, the four new setup inputs round-tripping, the character counts and the corrected panel copy were all seen working.
- Re-review correction to the fixer's pessimism: the CAPTCHA pause is NOT done-only. A VISIBLE challenge frame blocks on the first pass (onepage.mjs isCaptcha); the done-decision route is the fallback for hidden/zero-size frames. Cost on a real form is one extra Continue on a form carrying an invisible Turnstile.
- Re-review new finding, FIXED here (commit 14b0d25): SOLE_WORDS had "solely" and "solo" but not bare "sole", so a noun-phrase claim ("I am the sole author of <project>") read as honest and the letter was attached. One word + one test; 652 tests pass.
- Ruling: the re-review's three remaining new findings are accepted, not fixed. (a) a yearly pay figure can land in a label like "Minimum salary" sitting under an hourly heading — every explicitly hourly label scores 0.5 and is flagged rather than filled, and the figure appears in the review panel. (b) the `reformatted` tolerance accepts a read-back that CONTAINS the typed value, so a prefilling box continues with a flag instead of aborting. (c) `chromeFound` defaults to present when the method is absent, reachable only from a stub. Reason: all three surface in the panel the owner reads before submitting, which is the layer the design relies on. Cost if wrong: a wrong pay number or a mangled value reaches a box he has to correct in Chrome himself.
- Ruling: the paraphrase gap in the sole-claim check stays open (a claim that renames the project — "my vulnerability scanner" — is not caught). Reason: closing it needs fuzzy project matching, which would start refusing honest sentences. Cost if wrong: a shared project referred to by another name could be claimed without its qualifier; the setup copy and the panel both say so.
