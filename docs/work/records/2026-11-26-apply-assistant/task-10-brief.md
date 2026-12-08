### Task 10: The board

**Files:**
- Modify: `b3spoken/src/helper/public/app.js` (the Apply control, the apply panel, the poll)
- Modify: `b3spoken/src/helper/public/app.css` (panel styles, using the existing tokens only)
- Create: `b3spoken/scripts/apply-ui-check.mjs` (a dev-only Playwright check in the shape of the pager check, run by hand, never imported by shipped code)

**Interfaces:**
- Consumes: `status().apply` and the four routes from Task 9.

- [ ] **Step 1: Write the failing check** in `b3spoken/scripts/apply-ui-check.mjs`. Drive the board in Playwright the way the pager check does, against a helper with a fake cdp: clicking Apply on a one-page job shows the panel; the panel lists filled fields with their text and source and flagged fields with why; a `blocked` state shows the prompt and a Continue button; `review` shows "Read the form in Chrome, then submit it yourself" and a "Did you submit?" control; clicking that marks the job applied through the existing tracker route; a job whose source has no adapter opens the posting exactly as today.
- [ ] **Step 2: Run it and watch it fail.**
- [ ] **Step 3: Implement.** Keep the card's layout unchanged: Apply starts a session for a supported source and remains a plain link otherwise. The panel follows `DESIGN.md` tokens; no new colours.
- [ ] **Step 4: Run the check and the suite.**
- [ ] **Step 5: Commit.** `git commit -m "Board: start an application from the Apply button and show what was filled"`

---

