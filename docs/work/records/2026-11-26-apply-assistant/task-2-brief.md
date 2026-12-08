### Task 2: The answer store

**Files:**
- Create: `b3spoken/src/helper/apply/answers.mjs`
- Create: `b3spoken/test/apply-answers.test.mjs`

**Interfaces:**
- Produces: `KEYS` (frozen array of the allowed field keys: `firstName`, `lastName`, `email`, `phone`, `addressLine`, `city`, `province`, `postalCode`, `country`, `linkedin`, `github`, `portfolio`, `noticePeriod`, `earliestStart`, `payFloor`, `payTarget`, `heardAbout`, `willRelocate`); `NEVER_STORED` (frozen array: `workAuth`, `sponsorship`, `criminalRecord`, `visa`, `references`, `nonCompete`, `reasonForLeaving`, `eeoRace`, `eeoGender`, `eeoDisability`, `eeoVeteran`, `sin`, `dateOfBirth`, `salaryHistory`); `cleanAnswers(obj) -> {fields: {[key]: {value, updatedAt, source}}}`; `readAnswers(dir)`, `writeAnswer(dir, key, value, source)`.
- Consumes: `readJson`/`writeJson`/`dataDir` from `src/helper/paths.mjs`.

- [ ] **Step 1: Write the failing test.** Assert: a key outside `KEYS` is dropped by `cleanAnswers`; every key in `NEVER_STORED` is dropped even when passed explicitly; `writeAnswer` on a `NEVER_STORED` key throws; values are trimmed and capped (2000 chars); `readAnswers` on a missing file returns `{fields:{}}`; a round trip through `writeAnswer`/`readAnswers` in a temp dir preserves `value` and sets `updatedAt`.
- [ ] **Step 2: Run it and watch it fail.** Run: `cd b3spoken && node --test test/apply-answers.test.mjs`
- [ ] **Step 3: Implement** `b3spoken/src/helper/apply/answers.mjs`, writing to `join(dir, "answers.json")` through `writeJson`, in the style of `cleanProfile` in `src/helper/profile.mjs`.
- [ ] **Step 4: Run it and watch it pass.**
- [ ] **Step 5: Commit.** `git commit -m "Apply: the answer store, with the two never-stored lists"`

---

