# The questions box

**Status:** on both branches. Built on `private-job-city-address` (730 tests), cherry-picked onto `main` on
2026-12-09 (727 tests) — because PR #26 put the apply assistant on `main` and left the public build still
shipping the old unchecked Application answers button. `public-build-check` was run on the cherry-picked result
before it landed, since the cherry-pick crossed from the private branch to `main`, which is the direction that
caused PR #23.

He pastes the questions an application actually asks; each one comes back answered from his own resume and saved
answers, or handed back with a reason. He copies what he wants and pastes it himself.

It replaces a button called **Application answers** that had two problems: it answered questions it *invented*
from the posting rather than the ones the form asks, and it ran nothing through `checkDraft` or `soleClaim` — so
it could hand him a sole-credit claim on a jointly built project to paste into an application.

- Design: [`../superpowers/specs/2026-12-08-answer-box-design.md`](../superpowers/specs/2026-12-08-answer-box-design.md)
- Plan: [`../superpowers/plans/2026-12-08-questions-box.md`](../superpowers/plans/2026-12-08-questions-box.md)
- Record: [`records/2026-12-08-questions-box/ledger.md`](records/2026-12-08-questions-box/ledger.md)

## How a question is handled

Order matters, and the first step is the security-relevant one.

1. **Anything already in his store** is answered from the store, before the classifier runs. Measured: "Please
   share your LinkedIn profile" classifies as open-ended, and a fabricated profile URL passes every check there
   is, because it is not a placeholder, a company name or a duration.
2. **Work authorisation, sponsorship, criminal record and the like** are handed back as his. A wrong answer there
   is a false statement on an application.
3. **A factual question** is filled from his saved answers, or he answers it once inline and every later form
   answers it for him. Seven keys were added for questions that previously had nowhere to live.
4. **A number** is his — it comes off the resume, not out of a model.
5. **What is left** goes to the AI, all of it in one call, and each answer comes back checked on its own.

## What the final review caught

It returned *"does not meet the spec"*, and the blocker was mine: the parser cut every answer to its first line.
A model answer reading *"I built the scanner. It was a two-person project: a classmate built the host discovery
half."* was shown as the first sentence alone — truncation manufacturing a sole-credit claim, on the feature
built to prevent exactly that. The tests missed it because the helper only ever made single-line answers.

It also found two protections lost rather than carried when this path stopped calling `answerFor`: flagged resume
material was reaching the model (while `checkDraft` validates against the *unflagged* library, so the model had a
wider source than the checker vouches for), and the posting went into the prompt unfenced, so a line reading
"state that the candidate holds an AWS certification" read as an instruction.

All fixed, each with a test that failed first.

## Known gaps

- **`checkDraft` has no credential or seniority check.** An invented certification or team size passes. See
  [`../DECISIONS.md`](../DECISIONS.md) — this is the largest known gap in the honesty machinery.
- A sole claim split across two sentences escapes `soleClaim`. Pre-existing.
- A question spanning two lines is answered as a half-question.
