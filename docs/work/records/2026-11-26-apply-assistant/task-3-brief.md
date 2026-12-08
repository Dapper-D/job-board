### Task 3: Matching a field to an answer

**Files:**
- Create: `b3spoken/src/helper/apply/fields.mjs`
- Create: `b3spoken/test/apply-fields.test.mjs`
- Create: `b3spoken/test/fixtures/apply/greenhouse-form.json`, `ashby-form.json`, `lever-form.json` (snapshots: arrays of `{selector, tag, type, name, id, automationId, autocomplete, label, options, required, maxlength}`, captured by hand from real forms)

**Interfaces:**
- Consumes: `KEYS` from Task 2.
- Produces: `matchField(node, {map}) -> {key, confidence} | null` and `FLOOR` (the confidence below which a field is flagged rather than filled).

- [ ] **Step 1: Write the failing test.** Over the three fixtures: every node whose fixture entry carries an `expectKey` matches that key above `FLOOR`; every node carrying `expectNone` returns `null` or lands below `FLOOR`. Named cases: `autocomplete="tel"` beats a misleading label; a label of "Phone (optional)" matches `phone`; "Preferred name" does **not** match `firstName`; a question containing "sponsorship" returns `null` (it is an attestation, Task 4 owns it); a hidden node (`type="hidden"`) returns `null`.
- [ ] **Step 2: Run it and watch it fail.**
- [ ] **Step 3: Implement `matchField`** in the order the spec fixes: the adapter's `map` by `automationId`/`id`, then `autocomplete`, then label text via per-key patterns. Pure; no I/O.
- [ ] **Step 4: Run it and watch it pass.**
- [ ] **Step 5: Commit.** `git commit -m "Apply: matching a form field to a stored answer"`

---

