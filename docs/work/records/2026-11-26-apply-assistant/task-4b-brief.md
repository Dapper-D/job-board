### Task 4b: Drafting a free-text answer

**Files:**
- Create: `b3spoken/src/helper/apply/draft.mjs`
- Create: `b3spoken/test/apply-draft.test.mjs`

**Interfaces:**
- Consumes: `lookup`, `classify`, `checkDraft` from Task 4; the existing `ask(provider, prompt)` seam from `src/helper/ai.mjs`, injected.
- Produces: `answerFor(question, ctx) -> {text, source} | {blank: true, why}` where `ctx` is `{dir, library, posting, employer, maxlength, ask}`. `source` is `"written"` (his own, from the bank) or `"drafted"`.

- [ ] **Step 1: Write the failing test** with a stub `ask`:
  - a question already in the bank returns that text with `source: "written"` and never calls `ask`;
  - an unknown draftable question calls `ask` once and returns `source: "drafted"`;
  - a draft that fails `checkDraft` returns `{blank: true, why}` and is **not** retried into something weaker;
  - an `attestation` question returns `{blank: true, why: "pause"}` without calling `ask`;
  - a `parametrized` question with no figure in the library returns `{blank: true}` without calling `ask`;
  - `ask` throwing or timing out returns `{blank: true, why}` rather than propagating;
  - the prompt sent to `ask` contains the person's library and the question, and the posting text only after `fold()` from `tailor/guard.mjs`.
- [ ] **Step 2: Run it and watch it fail.** Run: `cd b3spoken && node --test test/apply-draft.test.mjs`
- [ ] **Step 3: Implement `answerFor`.** Bank first, then draft. The prompt instructs plainly: use only the facts in the library, no placeholders, no company name but this employer's, and stay under `maxlength`. The checks are what enforce that, not the instruction.
- [ ] **Step 4: Run it and watch it pass.**
- [ ] **Step 5: Commit.** `git commit -m "Apply: draft a free-text answer, or leave the box blank and say why"`

---

