### Task 9: Wiring into the app and the API

**Files:**
- Modify: `b3spoken/src/helper/main.mjs` (a `session` binding in `createApp`; `apply` added to the `status()` return; `startApply`, `applyContinue`, `applyAnswer`, `applyCancel` on the returned object)
- Modify: `b3spoken/src/helper/server.mjs` (routes)
- Modify: `b3spoken/test/helper.test.mjs` (one new test)

**Interfaces:**
- Consumes: `createSession` from Task 8.
- Produces: `POST /api/jobs/:id/apply` → 202; `POST /api/apply/continue`; `POST /api/apply/answer`; `POST /api/apply/cancel`; `status().apply`.

- [ ] **Step 1: Write the failing test** in `helper.test.mjs`, with a fake cdp injected through the existing `deps` seam: `POST /api/jobs/<id>/apply` returns 202 and `status().apply.jobId` is that job; **Review Focus 5:** a second `POST` while a session is live returns 409 and the first session is untouched; `POST /api/apply/cancel` returns the state to `idle`; apply is refused with 409 while `state.refreshing`; **there is no route that submits** — assert a `POST /api/apply/submit` returns 404.
- [ ] **Step 2: Run it and watch it fail.**
- [ ] **Step 3: Implement the wiring.** `deps.cdp` defaults to the real transport. `prepareAll` is skipped while a session is live (guard in `status()` next to the existing `preparing` check).
- [ ] **Step 4: Run the whole suite.** Run: `cd b3spoken && npm test` — Expected: all green, including the 219 that existed before.
- [ ] **Step 5: Commit.** `git commit -m "Apply: wire the session into the app and the local API"`

---

