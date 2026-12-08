### Task 1: The no-submit guard

**Files:**
- Create: `b3spoken/src/helper/apply/nosubmit.mjs`
- Create: `b3spoken/test/apply-nosubmit.test.mjs`
- Create: `b3spoken/test/fixtures/apply/buttons.json` (array of `{label, type, automationId, submit: true|false}`, at least 40 real control labels across the five boards: "Submit application", "Submit Application", "Apply now", "Send application", "Next", "Continue", "Add another", "Upload", "Save draft", "Review", "Attach resume", French and bilingual variants)

**Interfaces:**
- Produces: `isSubmit(el) -> void` where `el` is `{tag, type, label, value, ariaLabel, automationId}`. **Throws** on a submit control; returns undefined otherwise. Never returns a boolean — a caller cannot forget to check a thrown error.

- [ ] **Step 1: Write the failing test** in `b3spoken/test/apply-nosubmit.test.mjs`: load the fixture, assert `isSubmit` throws for every entry with `submit: true` and does not throw for every entry with `submit: false`; plus explicit cases for `type: "submit"` with an innocuous label, for `aria-label="Submit application"` on a `div`, and for a label differing only by case and spacing.
- [ ] **Step 2: Run it and watch it fail.** Run: `cd b3spoken && node --test test/apply-nosubmit.test.mjs` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement `isSubmit`** in `b3spoken/src/helper/apply/nosubmit.mjs`. Normalise with the same `fold()` approach as `src/helper/tailor/guard.mjs` (NFKC, strip zero-width, collapse whitespace, lowercase) before matching, so a zero-width character inside "submit" does not get past it. Match `type === "submit"` or any of `label`, `value`, `ariaLabel`, `automationId` against the submit wording.
- [ ] **Step 4: Run it and watch it pass.** Run: `cd b3spoken && node --test test/apply-nosubmit.test.mjs` — Expected: PASS.
- [ ] **Step 5: Commit.** `git add b3spoken/src/helper/apply/nosubmit.mjs b3spoken/test/apply-nosubmit.test.mjs b3spoken/test/fixtures/apply/buttons.json && git commit -m "Apply: the no-submit guard"`

---

