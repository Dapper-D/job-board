### Task 11: Seed the bank from the letters already written

**Files:**
- Create: `b3spoken/src/helper/apply/seed.mjs`
- Create: `b3spoken/test/apply-seed.test.mjs`
- Modify: `b3spoken/src/helper/public/setup.js` (one panel: contact fields, and "Use my old cover letters to start the answer bank")

**Interfaces:**
- Consumes: `saveAnswer` from Task 4.
- Produces: `seedFromLetters(dir, letters) -> {added, skipped}` where `letters` is `[{employer, text}]`.

- [ ] **Step 1: Write the failing test.** Two sample letters produce bank entries marked `source: "letter"` and `approved: false`; an entry still naming its original employer is kept but flagged so `checkDraft` refuses it elsewhere; the same letter twice adds nothing the second time.
- [ ] **Step 2: Run it and watch it fail.**
- [ ] **Step 3: Implement** `seed.mjs` and the setup panel (contact fields write through `writeAnswer`).
- [ ] **Step 4: Run the suite.**
- [ ] **Step 5: Commit.** `git commit -m "Apply: start the answer bank from the cover letters already written"`

---

## Needs a Windows run before this slice is done

- The `--remote-debugging-pipe` handshake from the built `B3spoken.exe` (Task 6). If it fails, the port fallback ships and the design's stated residual risk applies.
- Task 6 pipe details, same run: Chrome's pipe messages end with a NUL byte (the plan said newline; the reader accepts both, the writer sends NUL), and the extra inherited descriptors 3 and 4 from a Node SEA exe on Windows. Check `startChrome(...).transport` is `"pipe"` there, or `"port"` if the fallback was taken.
- One real application on a Greenhouse or Ashby posting, filled and read but not submitted, to confirm the five boards' forms match the fixtures.
