# Task 3 report: matching a field to an answer

Commit 77f168b on apply-assistant-slice-1.

RED: `node --test test/apply-fields.test.mjs` -> `ERR_MODULE_NOT_FOUND: Cannot find module .../src/helper/apply/fields.mjs`, `# fail 1`.
GREEN: same command -> `# pass 63`, `# fail 0`.
Full suite (`npm test` in b3spoken/): `# tests 399`, `# pass 399`, `# fail 0` (336 prior + 63 new).

Design: attestation/non-fillable check first (label, name, id, automationId words; hidden/file/checkbox/radio/textarea -> null), then map (automationId, id; confidence 1, ignored if key not in KEYS), then autocomplete last token (0.95), then anchored label rules (0.9). Loose keyword containment returns confidence 0.5, under FLOOR = 0.75.
Fixtures: greenhouse 17 entries, ashby 11, lever 17, hand-built from memory of the real forms (no network); include resume/cover-letter files, EEO blocks, sponsorship/authorization, free-text questions, awkward labels.
Concerns: fixtures are from memory, not captured from live pages; reviewer should eyeball them. "Full name"/"Name" intentionally match nothing (no fullName key). Task 8 owns attestation prompts; matcher returns null for them with no marker saying why. Map shape assumed: plain object {automationId|id: key}.

## Fix round (review findings)
- DERIVED + valueFor added to answers.mjs; KEYS unchanged; writeAnswer/clearAnswer still throw on fullName (tested). matchField returns fullName for "Full name"/"Name" at 0.9. Lever/Ashby fixtures now expectKey fullName. Greenhouse already had first/last entries, so no addition needed.
- ATTEST gains permission to work, permanent resident, residency status, legally able, employment eligibility, nationality, work auth/status; loose path returns null on work/legal/status/eligibility vocabulary.
- isAttestation(node) exported from fields.mjs and used by matchField (single list); also checks the id/name with spaces squashed, closing the workAuth/id-only gap.
- "Start date" and "Availability" moved to loose (0.5); Earliest start date, Notice period anchored.
- New tests: name-only/id-only/automationId-only attestations, permission phrasings, derived fullName.
- Results: fields+answers tests 82/82; full suite 404/404.
