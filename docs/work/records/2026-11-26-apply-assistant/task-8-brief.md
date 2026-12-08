### Task 8: The session

**Files:**
- Create: `b3spoken/src/helper/apply/session.mjs`
- Create: `b3spoken/test/apply-session.test.mjs`

**Interfaces:**
- Consumes: everything above, injected: `createSession({dir, job, cdp, adapter, documents, now})`.
- Produces: `createSession(...) -> {state(), start(), continue(), answer(key, value), cancel()}` where `state()` returns `{jobId, state, step, blocked, filled: [{question, key, text, source}], flagged: [{label, why}]}` and `state` is one of `idle, attaching, documents, navigating, filling, blocked, review, done, failed, cancelled`.

- [ ] **Step 1: Write the failing test**, against the fake CDP server and a fixture form:
  - a happy run reaches `review` with `filled` naming every matched field and `flagged` naming the rest;
  - **Review Focus 2:** when the fake returns a different node id for a selector between snapshot and fill, the session ends `failed` with a reason mentioning the field — it does not write;
  - after a fill, the session reads the value back through `Accessibility.getFullAXTree` and aborts on a mismatch;
  - a `blocked` state resolves through `continue()`, and on resume the session re-snapshots and leaves fields it did not fill untouched (a value the test writes into the fake between pause and resume survives);
  - **Review Focus 4:** when the transport closes mid-run, the next `state()` is `failed` with a readable reason;
  - the idle timeout moves `blocked` to `failed` using the injected clock;
  - reaching `review` **detaches** (the fake records a close) and never kills the browser;
  - a navigation the allowlist refuses ends the session `failed` with the `why`, and no `Page.navigate` reaches the fake.
- [ ] **Step 2: Run it and watch it fail.**
- [ ] **Step 3: Implement `session.mjs`.** Documents come from the injected `documents` accessor; when none exist it enters `documents`, makes them without the AI, then continues.
- [ ] **Step 4: Run it and watch it pass.**
- [ ] **Step 5: Commit.** `git commit -m "Apply: the session, pausing for a human and never submitting"`

---

