# Task 2 report: the answer store

Commit: 724eb25 "Apply: the answer store, with the two never-stored lists"
Files: b3spoken/src/helper/apply/answers.mjs, b3spoken/test/apply-answers.test.mjs

## RED
`cd b3spoken && node --test test/apply-answers.test.mjs`
-> ERR_MODULE_NOT_FOUND: Cannot find module '.../src/helper/apply/answers.mjs'; pass 0, fail 1.

## GREEN
Same command -> tests 11, pass 11, fail 0.

## Full suite
`npm test` -> tests 333, pass 333, fail 0 (322 before + 11 new).

## Design notes
- cleanAnswers is an allow-list over KEYS (Object.hasOwn), so NEVER_STORED keys, unknown keys and `__proto__` are dropped silently.
- writeAnswer throws on NEVER_STORED keys (message names the key only) and ALSO on unknown keys (my addition: otherwise the write would be a silent no-op). Neither message contains the value; tests assert this.
- Empty value after trim clears the answer. Values: control chars to space, trim, 2000 cap. source defaults to 'user', capped 40.
- A hand-edited answers.json containing `sin` is cleaned on read (tested).
- Uses readJson/writeJson/ensureDir (0600 asserted in test). Only node:path import plus ../paths.mjs. grep of src/helper/apply/ for Runtime.evaluate, Runtime.callFunctionOn, scan/http, console.: no matches.

## Fix round (review)
- dir is now REQUIRED by readAnswers/writeAnswer/clearAnswer/answersFile (throws "answers: dir is required"); dataDir import dropped. Tested for undefined/null/''.
- Clearing is deliberate: new clearAnswer(dir, key); writeAnswer throws on blank or non-string value and leaves the stored answer intact. clearAnswer refuses NEVER_STORED/unknown keys; no-op if nothing stored.
- __proto__ test now uses JSON.parse so it creates an own key. Added tests: source default 'user' and 40-char cap; unknown-key write leaves no file.
- Kept: throw on unknown key. Deferred untouched: String(v) coercion, epoch fallback, read-modify-write on corrupt file.
- Result: focused 14/14; full suite 336 tests, 336 pass, 0 fail.
