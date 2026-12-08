# Task 4 report

Files: b3spoken/src/helper/apply/bank.mjs, b3spoken/test/apply-bank.test.mjs.

## TDD
- RED: `node --test test/apply-bank.test.mjs` before bank.mjs existed: fail 1 (ERR_MODULE_NOT_FOUND, whole file failed to load).
- GREEN: same command after: tests 14, pass 14, fail 0 (one first run had a case-sensitive assert in my test, fixed).
- Mutation check: removing each of placeholder, maxlength, other-company, years-claim, shared-project checks each made the file fail (fail 1 each).
- Full suite `npm test`: tests 418, pass 418, fail 0 (404 before + 14 new).

## Findings
- library.mjs has NO shared/joint marker (entry = id, kind, heading, dates, details, bullets, flagged). The shared check reads an explicit `shared: true` on the entry; it cannot fire on real data until a later task sets that.
- classify: attestation (isAttestation({label})) wins first; then parametrized = how many/much/long, rate your, scale, "1-5", proficiency, years of experience; everything else draftable.
- `slot` was unspecified: I treat it as the employer the answer is used for; saving with a slot adds one use and sets lastSentTo. Only draftable questions can be banked (saveAnswer throws otherwise; messages carry no text/question).
- Evidence for years claims and company names ignores flagged library entries/bullets.

## Limits (concerns)
- Company check is trigger-based (join/joining/at/work at|for + Capitalised name), not a global name scan: "Fortinet is great" with no trigger passes. Possible false positive: "at Python".
- Years check compares the number and first subject word against years claims stated in the library text; a library with no "N years of X" phrase supports no years claim (strict by design).
- Sole-ownership check is sentence-level, keyed on the project's heading prefix.

## Fix section (coordinator follow-up)
- checkDraft now takes `otherEmployers = []`. Any listed name appearing in the text (case-insensitive, word boundaries, same folding) is refused, trigger or not; a name that is also this employer's is skipped. The join/at trigger check stays as a second-line backstop.
- Tests added: "Fortinet is great" refused with Fortinet listed, passes with empty list, "I use Python at scale" passes, "Fortinetics" not matched, employer overlap not refused.
- Comment added above the shared check: flag set in setup (Task 11), inert until then.
- Results: apply-bank 15/15; full suite 419 tests, 419 pass, 0 fail.

## Fix section 2 (review: five bypasses)
- Shared project: "with" counts as co-author only before a person noun (partner, friend, teammate, team, ...), plus we/our/us/jointly/together/co-built/"X and I". Claims no longer need "I": ownership verb (added shipped, led, owned, deployed, delivered, founded, started), "by me/myself", "solo/alone/solely", "my <project>", "is my". Name is stripped from every occurrence before the co-author test. An honest "with <a person's name>" is refused (unsure = blank).
- Names: every comparison is whole-word on folded text (hasName/sameName); legal suffixes (Inc, Ltd, LLC, Corp, Corporation, Limited, plc, GmbH, Co) stripped both sides. Fixes Meta/metadata, Metaverse/Meta, Apple/Pineapple, "Palo Alto Networks, Inc.".
- Durations: "N years" anywhere (N-year, N+, apostrophe, thirteen..twenty, thirty, decades, "a decade", several/many/..., "since <year>"). Subject = content words after the claim, else before. Allowed only when the library states the same length and shares a subject word; undeterminable subject is refused. Added proficiency claims (expert/proficient/fluent/mastery/extensive experience): subject must appear in the library.
- classify: new class `factual` (salary expectation, start date/availability, notice, relocation, on-site/office, commute, previous/current employee, relatives, accommodation, driver's licence, own vehicle): never drafted. Overlap with work-authorization went into ATTEST in fields.mjs (security clearance, 18+/age of majority, "confirm the information ... ", "certify ... true"), no second list in bank.mjs.
- Placeholders: ___, (your name)/(insert ...), $NAME, ${x}. Comment duplication fixed.
- Tests: 10 new tests covering each reported bypass plus passing counterparts. Mutation checks: removing each new piece fails the file, except the explicit empty-subject branch, which is redundant with the support check (it only sets the message).
- Results: apply-bank 25/25; full suite 429 tests, 429 pass, 0 fail.
- Known limits: a sentence copied from a shared project's bullet that never names the project is not caught; "with <Name>" is not recognised as a co-author; proficiency check is vocabulary-based.

## Fix section 3 (re-review)
- Proficiency: the subject drops generic role words (developer, engineer, software, skills, experience, professional, specialist, ...) and every remaining skill word must be on the resume; nothing left to match is refused. "Expert Rust developer" and "I am an expert developer" are refused against a "Software developer" library.
- "with <Name>": a capitalised word after "with" that is not a known technology or a word on the resume is a person, so "I built Under50 with <a person's name>" passes and "with Next.js/PostgreSQL/React" still refuses. Limit: an unknown technology name reads as a person.
- classify: FACTUAL split into hard (money, dates, travel, vehicle, relatives, licence, relocation, notice) and soft (availability, on-site, office, hybrid, commute, accommodation, related to). A leading prose cue (describe, tell us, explain, why, share...) beats soft words only. Added hourly rate, bare "Salary?", "how soon can you join", travel, vehicle, "know anyone who works here".
- Placeholders: __NAME__, %NAME%.
- Tests: 5 new. Mutation checks on each new piece fail the file.
- Results: apply-bank 30/30; full suite 434 tests, 434 pass, 0 fail.
- Deferred per coordinator: fractional/month durations, project-name variants, present-tense ownership, "team of one", prefix employer match.

## Fix section 4 (round 3)
- withPerson no longer rescues a sole claim: a sentence with SOLE_WORDS (now also "entirely", "all by myself") is refused regardless of anything after "with". A person must now be one plain name, optionally a plain surname or possessive (no dots, digits, +/#, internal capitals, not on the resume, not a technology, not a common word such as Great/Care/Pride). TECH allowlist widened (Svelte, Bootstrap, Nuxt, Laravel, Rails, Vite, ...). Residual: an unlisted plain-word technology after "with" without sole wording ("with Zig") still reads as a person.
- classify: "describe/tell us about/explain/share your [<=2 words] <soft word>" stays factual (ASKS_SOFT); "describe a time you improved site availability" and "describe your experience improving site availability and uptime" stay draftable. "have/own/drive/access to a car" is factual.
- Tests: 3 new tests (sole+unknown tech incl. the four reported cases; describe-your-soft-word; car). Mutation checks on each piece fail the file.
- Results: apply-bank 34/34 (one more test for common-word and tech-shaped tokens after "with"); full suite 438 tests, 438 pass, 0 fail.
