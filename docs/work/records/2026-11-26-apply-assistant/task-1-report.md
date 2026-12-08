# Task 1 report: no-submit guard
Status: DONE. Files: b3spoken/src/helper/apply/nosubmit.mjs, test/apply-nosubmit.test.mjs, test/fixtures/apply/buttons.json (57 labels, 23 submit / 34 not).
RED: `cd b3spoken && node --test test/apply-nosubmit.test.mjs` -> #     throw new ERR_MODULE_NOT_FOUND( # Error [ERR_MODULE_NOT_FOUND]: Cannot find module '/home/claude/apply/b3spoken/src/helper/apply/nosubmit.mjs' imported from /home/claude/apply/b3spoken/test/apply-nosubmit.test.mjs 
GREEN: same command -> tests 66, pass 66, fail 0. Full `npm test`: see below, suite green (219 existing + new).
Design: fold() = NFKC, strip zero-width/soft-hyphen, strip accents, collapse whitespace, lowercase. Throws on type=submit or any of label/value/ariaLabel/automationId matching submit|soumet|send application|envoyer ma/la candidature|apply|postuler.
Concern: bare "Apply" / "Apply for this job" labels are blocked (conservative); on Greenhouse the job-page Apply link would also be blocked, so later tasks must navigate by URL rather than click that link.
No Runtime.evaluate in src/helper/apply; no npm deps.

## Fix report (review round 1)
1. Separators/camelCase: fold turns _ - . into spaces and checks both a camelCase-split and plain reading (split alone broke "sUbMiT"). apply_button, applyNow, send_application etc. now throw.
2. Invisible chars: strip \p{Cf} plus U+180E and U+FE00-FE0F.
3. Malformed argument (undefined, null, string, number) now throws "[malformed]"; test changed to assert that.
4. Wording added: finish, complete application, confirm, done, send, create application; envoyer*, valider, terminer, confirmer, candidater, postul*, je postule. Each has a fixture entry.
Minor: errors name the rule that fired ([type], [apply], ...) and tests assert on it; comment explains why fold differs from tailor/guard.mjs; fixture now has a `board` field, no duplicate label+board+id rows, with near-misses (apply_* ids, empty-label icon button blocked by id, empty everything allowed, "Applicant details" allowed); header comment states the caller must pass the resolved el.type property.
Tests: focused 90/90, full npm test 309/309.

## Fix report (review round 2)
- Concatenated ids: a third reading with all spaces removed is matched by a 'squashed' rule (sendapp|applynow|applybutton|applybtn|applyfor); submitapplication/submitapp already hit the submit substring. The split reading now also splits at digit/letter boundaries (apply2 -> apply 2). Fixture rows: sendapplication, SENDAPPLICATION, applynow, applybutton, apply2, submitapplication, submitapp; near-misses allowed: applicantdetails, applicants2, step2.
- Array argument now throws [malformed] (tests: [] and [{label}]).
- Terminé/Confirmé/Validé did NOT fall out of accent folding (folded forms termine/confirme/valide missed the infinitive-only rules), so the three rules were widened (termine[re], confirm(er|e|ed), valide[re]) and fixture rows added.
- Tests: focused 103/103, full npm test 322/322.
