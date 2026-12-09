# Where things stand

This is state, not rules. Rules are in [`../CLAUDE.md`](../CLAUDE.md); decisions already made are in
[`DECISIONS.md`](DECISIONS.md). Rewrite this file whenever one of the lines below moves.

Last checked: 2026-12-08.

## Live

- **The daily job scan.** Runs on a schedule and publishes the pool as the `job-pool` release. Verified working:
  the most recent run succeeded, and `pool-meta.json` was updated on 2026-12-08.
- **The public build**, from `main`. Latest release `b3spoken-v0.1.19`.
- **The private build**, from `private-job-city-address`. Latest release `b3spoken-v0.1.20-private`, a
  pre-release, as that branch's releases always are. It is one version ahead of the public build.
- **CI on main:** the test suite, the Windows and Mac/Linux builds, the public-build identity check, and now the
  docs privacy check.

## In flight

- **Apply assistant, slice 1** — [`work/2026-11-26-apply-assistant.md`](work/2026-11-26-apply-assistant.md).
  **Merged into `main` by the owner as PR #26 on 2026-12-09**, and cherry-picked onto
  `private-job-city-address` the day before so he can test Apply in the build he actually runs (port 4748, with
  his own resume and tracker). It is on both branches and in neither release yet. **It has still never run on
  Windows** — see what is waiting on him, below.
- **The questions box** — [`work/2026-12-08-questions-box.md`](work/2026-12-08-questions-box.md). On both
  branches as of 2026-12-09: built on `private-job-city-address` (730 tests), then cherry-picked onto `main`
  (727 tests) after PR #26 put the apply assistant on main and left the public build still shipping the old
  unchecked Application answers button.
- **Folder-based working record** — [`work/2026-12-08-folder-based-workflow.md`](work/2026-12-08-folder-based-workflow.md). Done.

## Waiting on him

1. **One real application on Windows, for the apply assistant.** Everything so far was driven against a fake
   browser. Open a real Greenhouse or Lever posting, press Apply, compare the review panel against the form box
   by box, and check the panel says `pipe` and not `port` — a `port` fallback has no password and that line is the
   only signal. Then close the Chrome window and press Apply on a second job, to confirm the one-window rule
   really frees the next one. The full list is on the apply assistant's page.
2. **Whether to merge `apply-assistant-slice-1`,** after that run.
3. **Whether to change the apply branch's test fixtures,** which use a real first name in sentences like
   "I built Under50 with <name>". That branch is pushed and this repository is public. Rewriting it would be a
   push and a history rewrite on a pushed branch, so it was left for him to decide.
4. **Add two checks to the "Protect main" ruleset.** `main` is already protected and already requires the test
   suite on all three platforms. It does not require `public-build-check` or `docs-privacy-check`, so those two
   report but cannot block a merge — and the PR that turned the public app into the private one was a merge.
   Adding those two contexts to the existing ruleset closes it.
5. **Nothing on local `main` is pushed.** The commits from this run sit locally until he asks.

## Branches

Three, and all three are live: `main`, `private-job-city-address`, and `apply-assistant-slice-1`.

Thirteen were deleted on 2026-12-08, every one fully merged into main with nothing on it main did not already
have, checked individually before deletion with `git branch -d` (which refuses an unmerged branch): the
`b3spoken` migration branch and `migrate/kit-to-b3spoken`, `prep/main-only`, `board-counts`, `docs-ready`,
`fix/scan-dates-salary-northbeam`, `ci/earlier-job-pool-scan`, `fix-release-handoff`, `release-latest`,
`release-mac-optional`, and the three sandbox branches. Two stale worktrees holding two of them were removed
after confirming both were clean. **Local only** — nothing on the remote was touched, because deleting a remote
branch is a push.

## Standing gaps

- Most of the product predates any committed design or plan. Two reconstructed pages now cover it —
  [the product as it stood](work/2026-11-05-b3spoken-product.md) and
  [the page-fill work](work/2026-11-26-resume-page-fill.md) — both labelled as reconstructed, with the fuller
  working notes left in the private claude.ai project rather than copied here. Neither is a contemporaneous
  record, and where a decision's reasoning was never written down, the pages say so instead of guessing.
- The private build's address fallback has no record on `main`, deliberately: he asked for everything except that
  on main. It is described on `private-job-city-address` in that branch's own `CLAUDE.md`.
- The apply assistant has never run on Windows, and its three form fixtures were written from memory rather than
  captured from a live page.
- `checkDraft` has no credential, job-title or seniority check. An invented certification passes every check the
  software has. See [`DECISIONS.md`](DECISIONS.md); it is the largest known gap in the honesty machinery.
