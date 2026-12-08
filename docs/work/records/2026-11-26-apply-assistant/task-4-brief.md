### Task 4: Free-text boxes — classify, reuse, and check a draft

**Files:**
- Create: `b3spoken/src/helper/apply/bank.mjs`
- Create: `b3spoken/test/apply-bank.test.mjs`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: `classify(question) -> "draftable" | "parametrized" | "attestation"`; `normalise(question) -> string`; `readBank(dir)`, `saveAnswer(dir, question, text, {slot})`, `lookup(dir, question) -> {text, writtenAt, uses, lastSentTo} | null`; `checkDraft(text, {library, employer, maxlength}) -> {ok: true} | {ok: false, why}`.

- [ ] **Step 1: Write the failing test.**
  - `classify`: "Describe a time you handled conflict" → `draftable`; "How many years of Kubernetes do you have?" → `parametrized`; "Rate your React skill 1-5" → `parametrized`; "Are you legally authorized to work in Canada?" → `attestation`; "Will you now or in the future require sponsorship?" → `attestation`; "Have you ever been convicted of a criminal offence?" → `attestation`.
  - `normalise`: two spellings of the same question ("Why do you want to work here?" / "why do you want to work here") produce the same key; a different question does not.
  - `checkDraft` returns `ok: false` with a `why` for each of: text containing `[your start date]`; text naming a company other than `employer`; text asserting "3 years of Kubernetes" when the library has no Kubernetes duration; text longer than `maxlength`; text claiming "I built X" for a project the library marks as shared. `ok: true` for a draft built only from library sentences.
- [ ] **Step 2: Run it and watch it fail.**
- [ ] **Step 3: Implement `bank.mjs`**, storing to `join(dir, "answers-bank.json")` via `writeJson`. `checkDraft` is a set of independent checks returning the first failure; shared-project detection reads the library entry's existing shared/joint marker.
- [ ] **Step 4: Run it and watch it pass.**
- [ ] **Step 5: Commit.** `git commit -m "Apply: free-text classification, the answer bank, and the checks a draft must pass"`

---

