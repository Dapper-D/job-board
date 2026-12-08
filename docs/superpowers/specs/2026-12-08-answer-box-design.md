# The questions box — design

Date: 2026-12-08
Status: awaiting the owner's approval
Size: a project.

## Intent and why

The owner wants to paste the questions a posting actually asks and get answers drawn from his own resume.

He already has something close, and could not find it: an **"Application answers"** button on every job card,
backed by `POST /api/jobs/:id/review`. Two things are wrong with it, and they are the whole reason for this work.

1. **It answers questions nobody asked.** Its prompt asks for "every screening question the posting says it will
   ask" plus the usual ones — so it guesses. His words: *"the application answers button only deals with
   hypothetical questions, most postings post questions that differ and theres no way for me to ask the ai those
   questions hence the need for the box."*
2. **It is not checked.** It runs the AI-trap filter, so it will not echo a planted phrase. It never runs
   `checkDraft` or `soleClaim`. In the build he is running today, that button can hand him an answer claiming
   sole credit for a jointly-built project, naming a different employer, or inventing a duration — and he would
   paste it into an application. That is a live risk, not a hypothetical one.

So: the button becomes a box. He pastes the real questions, presses Answer, and gets one answer per question,
each one through the same honesty checks the apply work was built around.

## Goals

1. Paste a block of questions as they appear on the form; get one answer per question, each copyable alone.
2. Every answer comes from his stored answers, a saved answer of his own, or a draft that passed `checkDraft`
   and `soleClaim`. Nothing invented.
3. A question the software should not answer for him is handed back as his, with the reason, never guessed.
4. A question with no stored answer can be answered inline, once, and is then answered for him forever after.
5. Works with no AI available — his `claude` login expires, and that is the common case, not the edge case.

## Non-goals

- No form filling, no browser, no submitting. He pastes the answers himself.
- Nothing saved to the reusable bank automatically; bank entries count as his own words and feed later answers.
- Not a cover-letter writer. That exists.

## Anti-goals

- An answer stating something his resume does not support. This is the failure that costs him an offer.
- An invented contact detail. A made-up LinkedIn URL passes every existing check, because it is not a
  placeholder, a company name or a duration. See the store-first rule below.
- A decline he reads as a malfunction. He will paste past it.
- Leaving the unchecked path in place beside the checked one.

## Constraints

- No npm runtime dependencies; `node:*` and relative imports only.
- The AI is the local `claude` CLI, spawned per call, and his login expires.
- `main` and every branch are public. Nothing personal in a committed file.
- Built on `private-job-city-address`. It reaches `main` by his decision, later.
- **The apply assistant stays.** He chose to keep it and make it findable rather than scrap it: it has never run
  on Windows, so "it does not work" is unproven, while "he could not see it" is proven. Nothing here deletes
  `cdp.mjs`, `chrome.mjs`, `session.mjs`, `allowed.mjs`, `nosubmit.mjs` or `adapters/`.

## Approaches considered

**A — a second, checked box beside the existing feature.** Rejected by the owner: two answer features, one safe
and one not, and nothing telling him which to use.

**B — a new box, deleting the old feature.** Rejected: throws away a working prompt and the AI-trap filtering.

**C — the existing button becomes the box. CHOSEN by the owner.** *"i say we scrap the application button and
make it a questions box instead with an answer button that does what the application button would do."* One
feature, in the place he already looks, now answering the questions he actually has, and checked.

Within C, how each question is handled — his pick from the earlier round:

| Kind | What happens | AI? |
|---|---|---|
| anything already in his store | filled from the store **before** `classify` runs | no |
| `attestation` | handed back as his, question restated | no |
| `factual`, key known | filled from his stored answers | no |
| `factual`, no key or none stored | an inline box: he answers once, it saves, later pastes use it | no |
| `parametrized` | declined with the reason — a number comes off his resume, not a model | no |
| `draftable` | a saved bank answer if one matches, else drafted; all of them in one AI call | one call |

## What gets built

```
b3spoken/src/helper/apply/block.mjs    splitQuestions(text), answerBlock(text, ctx)
b3spoken/src/helper/apply/keys.mjs     seven new keys (below)
b3spoken/src/helper/public/app.js      the card's button becomes the box
b3spoken/src/helper/main.mjs           the route, and applyAnswers feeding the factual path
```

Reused: `bank.mjs` (`classify`, `normalise`, `lookup`, `writeEntry`, `checkDraft`, `soleClaim`), `answers.mjs`
(`readAnswers`, `valueFor`, `writeAnswer`), `fields.mjs` (`matchField`), `vocab.mjs`, `shared.mjs`,
`findAiTrap`/`trapNote`/`usesTrap` from the existing review path.

Removed: `REVIEW_PROMPT`'s invented-question half and the old unchecked answers rendering. The review's other
output (the fit summary) stays as it is.

### Decided here, as my calls

- **Store-first, before `classify`.** Measured on 21 real questions: "How did you hear about this role?" and
  "Please share your LinkedIn profile" both classify as `draftable` today and go to the AI, although `heardAbout`
  and `linkedin` are both in his store. A fabricated profile URL passes every existing check. So anything
  `matchField` resolves to a key he has filled is answered from the store and never reaches the model.
- **Seven new keys** so the inline box has somewhere to write: `workedHereBefore`, `relativesHere`,
  `driversLicence`, `willTravel`, `onsiteDays`, `commute`, `accommodations`. Measured: those seven questions have
  no key at all today, so they can never be answered however good the matching is.
- **`FLOOR` stays at 0.75, and the inline box covers the gap.** "What are your salary expectations?" scores 0.5
  and so is not auto-filled. Lowering the floor is how a yearly figure lands against an hourly question, which an
  earlier review already flagged. He answers it inline once instead.
- **The declined set is unchanged.** It is broader than it sounds — besides work authorisation and sponsorship it
  catches current compensation, security clearance, "are you 18 or older" and references. The owner was asked
  twice whether to narrow it and did not answer; keeping it is the conservative reading of his November ruling
  that attestations always come back to him. Only the wording changes.
- **The AI call carries `trapNote(findAiTrap(posting))`, and answers using the trap phrase are dropped**, exactly
  as the existing review path does. `draft.mjs`'s own prompt does neither today; this path must not inherit that
  gap, because an answer echoing a planted phrase is precisely the AI tell he does not want.
- **`answerFor` is not called.** Approach C needs one AI call for many questions, so the per-answer honesty rules
  inside `answerFor` — the maxlength check, the stricter `source: 'letter'` path, `checkDraft` on a hand-written
  entry — are lifted into `block.mjs` rather than left behind. They are the reviewed part; losing them silently
  is the main risk in this design.
- **Nothing saved to the bank automatically.** Each answer gets a "keep this" action writing through
  `writeEntry` keyed on `normalise(question)`, so a later paste of the same question finds it.
- **The page is registered in all three places** — `ASSET_FILES` in `assets.mjs`, and `PAGES`/`STATIC` in
  `server.mjs`. Omitting these works from source and 404s in the packaged `.exe`, which is the only build he runs.

### Corrections to my first draft, found by the builder check

- `promptFor` and `BLANK` are private to `draft.mjs`, and `BLANK.attestation` is the sentinel `'pause'`, not a
  sentence. New copy is needed; none of it is reusable as text.
- `checkDraft` with no employer is **stricter**, not weaker: `sameName(n, '')` is false, so the other-employer
  loop and the company backstop both still fire. My first draft said the opposite.
- The factual path depends on `applyAnswers()` in `main.mjs`, which lays `payFloor`, `payTarget` (yearly) and
  `earliestStart` from the onboarding profile under the stored answers. Reading `readAnswers` alone reports "not
  set" for the three most answerable questions.

## Left to the builder

- Page copy, except that a decline must read as a decision.
- Whether the box is inline on the card or a panel, so long as it is where "Application answers" is now.
- How the draftable questions are packed into one prompt and parsed back, so long as one failed answer cannot
  take its neighbours with it.
- Whether `splitQuestions` handles a numbered list, a bulleted list, one-per-line and blank-line-separated in one
  pass or several. It is rules-only either way: a splitter needing the AI fails exactly when the AI is down.
