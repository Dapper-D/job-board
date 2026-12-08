### Task 6b: The navigation allowlist

**Files:**
- Create: `b3spoken/src/helper/apply/allowed.mjs`
- Create: `b3spoken/test/apply-allowed.test.mjs`

**Interfaces:**
- Consumes: the blocked-address predicate used by `src/scan/http.mjs`, **by copy, not by import** (the apply tree must not import that module): duplicate the check and add a test asserting the two agree over a fixture list of addresses.
- Produces: `allowedNavigation(url, {posting, adapterHosts, hops}) -> true | {refused, why}`.

- [ ] **Step 1: Write the failing test.** Allowed: the posting's own registrable domain; a registrable domain in `adapterHosts`; one recorded redirect hop away from the posting. Refused, each with a `why`: a second hop to an unrelated domain; `http://127.0.0.1:4747/` (the board's own origin, which carries the API token); `http://localhost:9222/`; a private or reserved address; a `file://` or `data:` URL; a subframe URL outside the allowlist.
- [ ] **Step 2: Run it and watch it fail.**
- [ ] **Step 3: Implement `allowedNavigation`.** Compare registrable domains, not hosts, so `boards.greenhouse.io` and `job-boards.greenhouse.io` both pass while `greenhouse.io.evil.test` does not.
- [ ] **Step 4: Run it and watch it pass.**
- [ ] **Step 5: Commit.** `git commit -m "Apply: where the browser is allowed to go"`

---

