# Apply assistant — slice 1

**Status: removed.** Merged into `main` as PR #26 on 2026-12-09 and deleted entirely the same day, at the
owner's request. About 5,000 lines: the CDP transport, the Chrome launcher, the session, the host allowlist, the
no-submit guard and the per-board adapters, with their tests and the apply panel.

It never ran once on Windows, the only platform it targeted. What settled it was that merging it put untested
browser automation into the build other people download.

**What survived is the part that mattered:** the answer store, the answer bank, the question classifier,
`checkDraft` and `soleClaim`. Those are what the [questions box](2026-12-08-questions-box.md) runs on, and the
cover-letter sole-claim check moved to where he downloads the letter rather than dying with the apply path.

This page is kept for the reasoning below, which is still the record of how the honesty machinery was built and
why it works the way it does. The code is in git history. `CLAUDE.md` says not to rebuild the browser half.

The owner presses Apply on one job. B3spoken opens its own Chrome, fills in that application form, and stops. He
reads every filled box and presses Submit himself. It never submits, never touches a bot check — it pauses and
hands the window to him — and never states anything about him the resume does not support.

- Design: [`../superpowers/specs/2026-11-26-apply-assistant-design.md`](../superpowers/specs/2026-11-26-apply-assistant-design.md)
- Plan: [`../superpowers/plans/2026-11-26-apply-assistant-slice-1.md`](../superpowers/plans/2026-11-26-apply-assistant-slice-1.md)
- Record: [`records/2026-11-26-apply-assistant/`](records/2026-11-26-apply-assistant/) — the ledger with every
  ruling, 13 task briefs, 13 implementation reports, and the final review's fix report.

## How it was built

13 tasks, each implemented by one agent and reviewed by a different one. Then a whole-branch review, which
returned: *"The safety property holds; the feature does not work yet. Do not merge as-is."* Three critical faults
— a third-party iframe such as a reCAPTCHA widget ended the session, so no real Greenhouse or Lever form would
have worked; the second application in a sitting always failed unreadably; Apply was offered with no Chrome
installed and silently did nothing — plus nine smaller ones. One fix wave closed all twelve. A scoped re-review
confirmed each, revert-checking every fix so a test fails if the fix is neutralised, and exercised the front end
in a real Chrome rather than trusting source-text tests.

The re-review found one more, fixed in `14b0d25`: the sole-credit words had "solely" and "solo" but not bare
"sole", so *"I am the sole author of X"* read as honest and the cover letter was attached.

652 tests pass.

## What no sandbox could verify

Everything was driven against a fake CDP and a fake page. Before trusting this, on Windows:

1. **One whole real application.** Open a real Greenhouse or Lever posting, press Apply, and compare the review
   panel against the form box by box before submitting.
2. **That a real third-party subframe arrives as `Page.frameNavigated` with a parent id.** The iframe fix depends
   entirely on it. Chrome does emit it; one real form settles it.
3. **The debug transport.** The panel says `pipe` or `port`. A `port` fallback has no password, and that line is
   the only signal. It must say pipe.
4. **Windows-only paths, never run anywhere:** the Chrome profile folder, Chrome discovery, and the
   lock-file probe.
5. **The one-window rule.** Chrome is left open on purpose so he can submit. The next Apply cannot start until it
   is closed, and the panel says so — confirm closing it really frees the next one.
6. **A real file input.** Attaching the PDFs was only exercised against the fake.

## Known limits, accepted

- A sole-ownership claim that renames the project ("my vulnerability scanner") is not caught. Closing it needs
  fuzzy project matching, which would start refusing honest sentences. The setup page and the review panel both
  say so.
- A form carrying an invisible Turnstile widget costs one extra Continue.
- A yearly pay figure can land in a label like "Minimum salary" sitting under an hourly heading. Every explicitly
  hourly label scores below the fill threshold and is flagged rather than filled.
