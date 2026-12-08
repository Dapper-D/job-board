### Task 7: The one-page adapter

**Files:**
- Create: `b3spoken/src/helper/apply/adapters/index.mjs`, `b3spoken/src/helper/apply/adapters/onepage.mjs`
- Create: `b3spoken/test/apply-adapter-onepage.test.mjs`

**Interfaces:**
- Consumes: the snapshot fixtures from Task 3, `classify` from Task 4.
- Produces: `adapterFor(job) -> adapter | null` (by `job.source`, then by host); adapter shape `{id, hosts, startUrl(job), map, isAccountWall(snapshot), isCaptcha(snapshot), isReviewPage(snapshot), next(snapshot, state) -> {action, …}}` where `action` is one of `fill`, `upload`, `blocked`, `done`. Pure: it never touches a transport.

- [ ] **Step 1: Write the failing test.** `adapterFor({source:'greenhouse'})` returns the one-page adapter; `adapterFor({source:'workday'})` returns `null` (slice 2). Over each fixture: `next()` returns a `fill` action naming every field Task 3 matched, an `upload` action for the resume input, and `done` once the fixture's state marks them filled. A fixture containing a visible CAPTCHA iframe returns `blocked` with `kind: "captcha"`; a fixture that is a sign-in wall returns `blocked` with `kind: "account"`.
- [ ] **Step 2: Run it and watch it fail.**
- [ ] **Step 3: Implement both files.** One adapter covers all five boards; `hosts` lists their registrable domains.
- [ ] **Step 4: Run it and watch it pass.**
- [ ] **Step 5: Commit.** `git commit -m "Apply: the one-page board adapter"`

---

