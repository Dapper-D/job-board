# Task 4b report: answerFor

Files: b3spoken/src/helper/apply/draft.mjs, b3spoken/test/apply-draft.test.mjs; one-word change in src/helper/tailor/guard.mjs (`fold` now exported).

## RED
`cd b3spoken && node --test test/apply-draft.test.mjs` -> fails: cannot import ../src/helper/apply/draft.mjs (module missing); `# tests 1 / # pass 0 / # fail 1`.

## GREEN
Same command -> `# tests 14 / # pass 14 / # fail 0`.
(One first-run failure was my own test regex matching the fixed "timed out" sentence in `why`; test corrected to check only that the error text is absent.)

## Mutation checks
- `if (!verdict.ok)` -> `if (false)`: tests 4, 5, 11 fail (checkDraft deletion is caught).
- non-draftable early return removed: tests 6, 7, 8, 9 fail (ask would be called for attestation/parametrized/factual).

## Full suite
`npm test` from b3spoken/: tests 452, pass 452, fail 0 (438 before + 14 new).

## Decisions
- ctx.ask is `ask(prompt)`; the caller binds the provider (ai.mjs `ask(provider, prompt)`).
- Classify runs BEFORE the bank lookup: only draftable reaches the bank, so an attestation/factual is never answered from a (tampered) bank.
- factual -> `{blank:true, why:"This asks for a fact about you: fill it from the stored answer if there is one, otherwise pause and ask the person."}`. attestation -> why exactly "pause". parametrized -> blank with a fixed why (no library-figure lookup attempted; always blank).
- Banked answer longer than maxlength -> blank (not truncated).
- ask throw/timeout -> fixed `why`; the error message is dropped (it may echo the prompt).
- Prompt omits flagged entries/bullets, marks `shared` projects as joint, folds the posting with guard `fold()`, delimits data blocks and says to ignore instructions inside. checkDraft is the enforcement.
- No retry loop; one ask, one check.
