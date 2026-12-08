# The questions box — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the job card's "Application answers" button — which answers questions it invents and never checks what it says — with a box the owner pastes the form's real questions into, where every answer is drawn from his own material and checked before he sees it.

**Architecture:** A new `block.mjs` splits a pasted block into questions and routes each one: anything already in his answer store is filled from the store before anything else, attestations are handed back as his, factual questions with no stored answer get an inline box he fills once, and only the open-ended remainder goes to the AI — all of them in a single call, each answer then checked separately by the existing `checkDraft` and `soleClaim`. Nothing in the apply assistant's browser half is touched.

**Tech Stack:** Node 22, `node:test`, no npm runtime dependencies. Branch `private-job-city-address`, worktree `/home/claude/mig`.

**Spec:** `docs/superpowers/specs/2026-12-08-answer-box-design.md`

## Global Constraints

- No npm runtime dependencies. Runtime code imports `node:*` and relative paths only.
- Nothing logs an answer, a question, a draft or a `why` string.
- Every answer shown to the owner has passed `checkDraft`, or is a value he stored himself, or is declined with a reason.
- A decline must read as a decision, never as a malfunction.
- Do not touch `cdp.mjs`, `chrome.mjs`, `session.mjs`, `allowed.mjs`, `nosubmit.mjs` or `adapters/`. The apply assistant stays.
- `FLOOR` stays at `0.75` (`fields.mjs:14`). Do not lower it to make a match.
- The attestation vocabulary (`ATTEST` in `vocab.mjs`) is unchanged — neither widened nor narrowed. It is broader
  than it sounds (current compensation, security clearance, "are you 18 or older", references), and the owner was
  asked twice about narrowing it and did not answer. Only the wording he sees changes.
- Work on `private-job-city-address` only. Never merge from a main-based branch into it — cherry-pick (see that branch's `CLAUDE.md`).
- Commit after each task. Do not push, open a PR, or merge: the owner asks for those explicitly.

## Review Focus

1. **The AI returns fewer answers than questions, or in a different order.** The worst failure here is a correct answer shown under the wrong question, because he would paste it. Answers must be matched back by the question text, never by position. Task 4.
2. **A paste with no questions in it** — he pastes the whole job description by mistake. It must say so rather than send prose to the AI as if it were a question. Task 2.
3. **The same question twice in one paste.** Answer it once and show it once; two AI answers to one question that differ is a thing he has to arbitrate. Task 2.
4. **A question carrying its own limit** — "Why this role? (max 300 characters)". The limit belongs to that question, and an answer over it must be declined with the count, not silently truncated. Tasks 2 and 4.
5. **A paste of forty questions.** One prompt, one 180s timeout. There must be a cap with a clear message rather than a hang. Task 4.

---

### Task 1: Seven new answer keys

Seven common factual questions have no key at all today, so they can never be answered however good the matching is. Measured on the real classifier: `Have you previously worked for us?`, `Do you have any relatives employed here?`, `Do you have a valid driver's licence?`, `Are you willing to travel?`, `How many days can you work onsite?`, `What is your commute to our office?`, `Do you require any accommodations?` — all classify `factual`, all resolve to no key.

**Files:**
- Modify: `b3spoken/src/helper/apply/keys.mjs` (`KEYS`)
- Modify: `b3spoken/src/helper/apply/fields.mjs` (`RULES`)
- Test: `b3spoken/test/apply-fields.test.mjs`, `b3spoken/test/apply-answers.test.mjs`

**Interfaces:**
- Produces: `KEYS` gains `workedHereBefore`, `relativesHere`, `driversLicence`, `willTravel`, `onsiteDays`, `commute`, `accommodations`. Later tasks read them through the existing `valueFor(fields, key)`.

- [ ] **Step 1: Write the failing tests**

In `apply-fields.test.mjs`, one test `the seven questions that had no key now resolve to one`: for each of the seven question strings above, `matchField({ label: q })` returns a match whose `.key` is the matching new key and whose `.confidence` is `>= FLOOR`.
In `apply-answers.test.mjs`, extend the existing every-key-has-a-writer test so the seven are covered, and assert `writeAnswer(dir, 'driversLicence', 'Yes, full G')` round-trips through `readAnswers`.

- [ ] **Step 2: Run them and watch them fail**

Run: `cd b3spoken && node --test test/apply-fields.test.mjs test/apply-answers.test.mjs`
Expected: FAIL — the seven labels match nothing.

- [ ] **Step 3: Add the keys and their rules**

Seven entries appended to `KEYS`, and seven `RULES` entries in the existing `[key, anchoredRegex, looseRegex]` shape. Anchor each on the whole label so it scores above `FLOOR`; give a loose pattern only where the word is unambiguous on its own (`relocat`-style). `accommodations` must not match "accommodation" in the sense of housing — anchor it to the question forms, not the bare word.

- [ ] **Step 4: Run the whole suite**

Run: `cd b3spoken && npm test`
Expected: all pass. A pre-existing test asserts every member of `KEYS` has a writer in the setup panel; if the seven break it, they are added to `PANEL_KEYS` in `main.mjs` in this task.

- [ ] **Step 5: Commit**

---

### Task 2: Splitting a pasted block into questions

**Files:**
- Create: `b3spoken/src/helper/apply/block.mjs`
- Test: `b3spoken/test/apply-block.test.mjs`

**Interfaces:**
- Produces: `export function splitQuestions(text)` → `Array<{ question: string, maxlength: number|null }>`, in the order pasted, with exact duplicates (by `normalise`) collapsed to one. Empty array when nothing reads as a question.

- [ ] **Step 1: Write the failing tests**

Named tests, each over one pasted block:
`a numbered list is split` — "1. Why do you want to work here?\n2. Tell us about a project." → two entries.
`a bulleted list is split` — leading `-`, `*` and `•` each stripped from the question text.
`one question per line is split`, and `questions separated by blank lines are split`.
`a label with no question mark is a question` — "Why this role" is kept.
`a stated limit belongs to its question` — "Why this role? (max 300 characters)" → one entry, `maxlength: 300`, and the limit text is not part of `question`.
`the same question twice is answered once` — a block repeating a question yields one entry.
`prose with no questions yields nothing` — a pasted job description paragraph → `[]`.

- [ ] **Step 2: Run them and watch them fail**

Run: `cd b3spoken && node --test test/apply-block.test.mjs`
Expected: FAIL — `splitQuestions` is not exported.

- [ ] **Step 3: Implement `splitQuestions(text)`**

Rules only, never the AI: a splitter that needs the AI fails exactly when the AI is down, which is the common case. Strip list markers, read a trailing parenthesised character limit into `maxlength`, drop lines that are neither a question nor a short label, and collapse duplicates on `normalise` from `bank.mjs`.

- [ ] **Step 4: Run and commit**

Run: `cd b3spoken && node --test test/apply-block.test.mjs` then `npm test`

---

### Task 3: Routing a question without the AI

Everything that must not reach the model. Store-first is the security-relevant part: measured, `Please share your LinkedIn profile` and `How did you hear about this role?` both classify `draftable` today and go to the AI, although both are in his store, and an invented URL passes every existing check.

**Files:**
- Modify: `b3spoken/src/helper/apply/block.mjs`
- Test: `b3spoken/test/apply-block.test.mjs`

**Interfaces:**
- Consumes: `splitQuestions` (Task 2); `matchField`, `FLOOR` from `fields.mjs`; `classify`, `normalise`, `lookup` from `bank.mjs`; `valueFor` from `keys.mjs`; `readAnswers` from `answers.mjs`.
- Produces: `export function routeQuestion(entry, { fields, dir })` → one of
  `{ kind: 'stored', text }` · `{ kind: 'saved', text }` · `{ kind: 'needs-you', why, key }` ·
  `{ kind: 'yours', why }` · `{ kind: 'draftable' }`.
  `key` is present only on `needs-you` and only when a key exists, so the UI knows where an inline answer is written.

- [ ] **Step 1: Write the failing tests**

`a question whose answer is stored never reaches the AI` — with `linkedin` in the store, "Please share your LinkedIn profile" → `{kind: 'stored'}`, not `draftable`, even though `classify` says draftable.
`an attestation is handed back as his` — "Are you legally authorised to work in Canada?" → `kind: 'yours'`, and the `why` names no technical reason.
`a factual question with a key but nothing stored asks him for it` — "What is your notice period?" with an empty store → `{kind: 'needs-you', key: 'noticePeriod'}`.
`a factual question with no key still asks him for it` — after Task 1 every one of the seven has a key, so use a factual question outside the rules; → `needs-you` with `key: null`.
`a salary question below the floor asks him rather than guessing` — "What are your salary expectations?" scores 0.5, so → `needs-you`, never a filled value.
`a saved bank answer is used` — after `writeEntry`, the same question → `{kind: 'saved'}`.
`an open-ended question is left for the AI` — "Tell us about a project you are proud of" → `{kind: 'draftable'}`.

- [ ] **Step 2: Run them and watch them fail; Step 3: implement `routeQuestion`**

Order is the whole design: store-first, then `classify`, then the bank, then draftable. A `parametrized` question is `yours` with its own reason — a number comes off his resume, not out of a model.

- [ ] **Step 4: Run the suite and commit**

---

### Task 4: The one AI call, and checking every answer

**Files:**
- Modify: `b3spoken/src/helper/apply/block.mjs`
- Test: `b3spoken/test/apply-block.test.mjs`

**Interfaces:**
- Consumes: Tasks 2 and 3; `checkDraft`, `soleClaim` from `bank.mjs`; `findAiTrap`, `trapNote`, `usesTrap` from the existing review path.
- Produces: `export async function answerBlock(text, ctx)` where `ctx` is `{ dir, library, employer, otherEmployers, posting, ask }`, returning `Array<{ question, maxlength, kind, text?, why?, key? }>` in the pasted order. `kind` adds `'drafted'` and `'declined'` to Task 3's set.

- [ ] **Step 1: Write the failing tests**

`answers come back matched to their own questions, not by position` — a fake `ask` returns the answers in reversed order; each answer still lands on the question it was written for. **This is the finding that would put a correct answer under the wrong question on a real form.**
`a missing answer declines only its own question` — the fake omits one; its neighbours are unaffected and it reads `declined`.
`an answer that fails checkDraft is declined and its neighbours stand`.
`an answer claiming a shared project alone is declined` — via `soleClaim`.
`an answer longer than that question's limit is declined with the count` — not truncated.
`an answer using the posting's AI trap phrase is dropped` — same rule as the existing review path.
`the AI is called once for many draftable questions` — count the `ask` invocations: exactly 1.
`the AI is never called when nothing is draftable` — 0 invocations.
`a block over the cap is refused with a message` — more than 25 questions → every entry `declined` with one reason naming the cap, and `ask` not called.
`a failed AI call declines only the draftable questions` — the stored and saved answers still come back.

- [ ] **Step 2: Run them and watch them fail**

- [ ] **Step 3: Implement `answerBlock`**

One prompt carrying all draftable questions and `trapNote(findAiTrap(ctx.posting))`, asking for a reply that restates each question with its answer, so answers are matched back by question text. The per-answer rules that live inside `answerFor` and are **not** inherited here must be carried over explicitly: the maxlength check, the stricter `source: 'letter'` path (refuse when no company is on file; pass the letter's own employer as an extra `otherEmployers`), and `checkDraft` on a hand-written bank entry. Those are the reviewed part of the apply work and losing them silently is this plan's main risk.

- [ ] **Step 4: Run the suite and commit**

---

### Task 5: The route

**Files:**
- Modify: `b3spoken/src/helper/main.mjs`
- Test: `b3spoken/test/helper.test.mjs`

**Interfaces:**
- Consumes: `answerBlock` (Task 4).
- Produces: `POST /api/jobs/:id/questions` taking `{ text }` and returning `{ answers: [...] }`; `POST /api/answers/:key` taking `{ value }` for the inline save.

- [ ] **Step 1: Write the failing tests**

`pasting questions against a job answers them from his own material` — end to end with a fake `ask`, asserting the employer and posting reach `answerBlock` so `checkDraft` can refuse another company's name.
`the factual path sees the profile overlay` — `payFloor`, `payTarget` and `earliestStart` come through `applyAnswers()`, not `readAnswers` alone; a stored answer still wins.
`an inline answer is saved and used by the next paste` — `POST /api/answers/:key`, then the same question answers itself.
`a key outside KEYS is refused` — `POST /api/answers/fullName` → 400, since `writeAnswer` refuses derived keys.
`a kept answer is found again by the same question` — keep an answer, then paste the same question worded with different
punctuation and capitalisation; it comes back `saved`. `writeEntry` must be keyed on `normalise(question)` or a kept
answer is written somewhere nothing will ever look.
`with no AI configured the stored and saved answers still come back` — only the draftable ones decline.

- [ ] **Step 2-4: Watch them fail, implement, run `npm test`, commit**

---

### Task 6: The card's button becomes the box

**Files:**
- Modify: `b3spoken/src/helper/public/app.js`, `app.css`
- Test: `b3spoken/test/apply-panel-copy.test.mjs` (source-text assertions, as the repo does for front-end copy)

**Interfaces:**
- Consumes: Task 5's routes.

- [ ] **Step 1: Write the failing tests**

Assert the source carries: a textarea with a label telling him to paste the questions from the form; an "Answer these" button; per-answer blocks each with a copy action; a "keep this answer" action; an inline input on a `needs-you` answer; and that the words "Application answers" and the old invented-question rendering are gone.
Assert no copy tells him an answer was checked for anything beyond what was checked.

- [ ] **Step 2-3: Watch it fail, implement**

Where "Application answers" is today. A `yours` answer restates the question and says it is his to answer; it must not look like an error.

- [ ] **Step 4: Check it in a real browser**

Run the repo's dev UI script against a fake pool and read the rendered panel; a real Chromium is available in this sandbox. Front-end source-text tests alone were called out in the apply work's final review as too weak.

- [ ] **Step 5: Run the suite and commit**

---

### Task 7: Remove the unchecked path

Not before Task 6 works: this is the deletion that leaves him with no answers feature if it lands early.

**Files:**
- Modify: `b3spoken/src/helper/tailor/review.mjs` (`REVIEW_PROMPT`, `cleanReview`), `b3spoken/src/helper/main.mjs`
- Test: `b3spoken/test/review.test.mjs`, `b3spoken/test/helper.test.mjs`

- [ ] **Step 1: Write the failing test**

`the review no longer invents application questions` — `REVIEW_PROMPT` asks for the fit summary and not for an `answers` array; `cleanReview` on a reply containing one drops it.

- [ ] **Step 2-5: Watch it fail, remove the answers half, keep the fit summary, run `npm test`, commit**

The review's other output is unaffected, and the AI-trap filtering moves with the answers to `block.mjs` in Task 4 rather than being deleted.

---

### Task 8: Make Apply findable

The owner kept the apply assistant and asked for it to be findable instead of scrapped. Small, independent, and may be rejected on its own.

**Files:**
- Modify: `b3spoken/src/helper/public/app.js`
- Test: `b3spoken/test/apply-panel-copy.test.mjs`

- [ ] **Step 1: Write the failing test**

Assert the card's Apply control says which of the two it is: that B3spoken can fill this form in Chrome, or that this one opens at the employer's site. The existing `canApply` / `applyNeedsChrome` flags already carry what is needed; today nothing but a `title` distinguishes them.

- [ ] **Step 2-5: Watch it fail, implement, check in a real browser, run `npm test`, commit**

---

## Notes for whoever executes this

- Tasks 1-5 are sequential. Task 6 needs 5. Task 7 must come after 6. Task 8 is independent.
- Nothing here pushes. The owner asks for a push explicitly.
- Nothing here touches the apply assistant's browser half.
- There is no new HTML page: the box replaces a control already on the job card. So `ASSET_FILES` in
  `assets.mjs` and the `PAGES`/`STATIC` maps in `server.mjs` need no change. If you find yourself adding a page,
  that is a deviation worth a ruling, and all three must then be updated or the packaged `.exe` 404s while the
  source build works.
