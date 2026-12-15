# Where things stand

This is state, not rules. Rules are in [`../CLAUDE.md`](../CLAUDE.md); decisions already made are in
[`DECISIONS.md`](DECISIONS.md). Rewrite this file whenever one of the lines below moves.

Last checked: 2026-12-11. The two release lines below were confirmed against the releases that day; the scan
line was last verified 2026-12-08.

## Live

- **The daily job scan.** Runs on a schedule and publishes the pool as the `job-pool` release. Verified working:
  the most recent run succeeded, and `pool-meta.json` was updated on 2026-12-08.
- **The public build**, from `main`. Latest release `b3spoken-v0.1.22`, marked Latest. 0.1.21 shipped with the resume and cover-letter
  download buttons broken, because `download()` was deleted by a line-range removal that took it along with an
  unrelated panel; 0.1.22 is the fix. Delete by what the code is, not by line range.
- **The private build**, from `private-job-city-address`. Latest release `b3spoken-v0.1.22-private`, a
  pre-release, as that branch's releases always are. It is at the same version as the public build.
- **CI on main:** the test suite, the Windows and Mac/Linux builds, the public-build identity check, and now the
  docs privacy check.

## In flight

- **Workday per-country pass** — [`work/2026-12-14-workday-uk.md`](work/2026-12-14-workday-uk.md). Built on
  the branch `workday-uk` (on top of `countries-uk`; the suite and all three checks pass). **Pushed and
  measured (the 2026-12-15 run of `Measure Workday per-country pass`); no pull request, not merged, nothing released, nothing from it live.**
  610 UK jobs, 41 extra pages on the boards with a UK filter, 66 seconds added to the scan, no board at the
  paging ceiling, 5 jobs under both countries' filters. Waiting on him to merge - after `countries-uk`, which it
  sits on top of.

- **Countries, the UK first** — [`work/2026-12-11-countries-uk.md`](work/2026-12-11-countries-uk.md). Built and
  reviewed on the branch `countries-uk` (off `main` at `bffffd6`; the suite and all three checks pass).
  **Not pushed, no pull request, nothing released, nothing from it live.** The scan still publishes only
  `pool.json.gz` until it is merged and the workflow runs.

- **The apply assistant is gone.** It drove a real Chrome over the DevTools protocol to fill employers' forms.
  Removed entirely on 2026-12-09 at the owner's request, about 5,000 lines, after it had never once run on
  Windows — the only platform it targeted — and PR #26 had just put it into the public build. Its honesty
  machinery was kept and is what the questions box runs on. Its record stays at
  [`work/2026-11-26-apply-assistant.md`](work/2026-11-26-apply-assistant.md) for the reasoning; the code is in
  git history and `CLAUDE.md` says not to rebuild it.

- **The questions box** — [`work/2026-12-08-questions-box.md`](work/2026-12-08-questions-box.md). On both
  branches as of 2026-12-09: built on `private-job-city-address` (730 tests), then cherry-picked onto `main`
  (727 tests) after PR #26 put the apply assistant on main and left the public build still shipping the old
  unchecked Application answers button.
- **Folder-based working record** — [`work/2026-12-08-folder-based-workflow.md`](work/2026-12-08-folder-based-workflow.md). Done.

## Waiting on him

1. **The Workday branch.** Push `workday-uk`, run the `Measure Workday per-country pass` workflow from the Actions
   tab, and read its summary against the work page's expectations before merging anything. See
   [the work page](work/2026-12-14-workday-uk.md).

2. **The countries branch.** Run the release workflow once by hand with `workflow_dispatch` and read the upload
   step's output before any release: the two new `gh release upload --clobber` calls
   (`pool/pool*.json.gz`, then `pool/pool-meta*.json pool/report.json`) have never run, and no reviewer could
   test how `gh` expands those globs. Then push, open any pull request, cherry-pick onto
   `private-job-city-address` and cut the release. See [the work page](work/2026-12-11-countries-uk.md).

3. **Add two checks to the "Protect main" ruleset.** `main` is already protected and already requires the test
   suite on all three platforms. It does not require `public-build-check` or `docs-privacy-check`, so those two
   report but cannot block a merge — and the PR that turned the public app into the private one was a merge.
   Adding those two contexts to the existing ruleset closes it.
4. **Delete twelve merged remote branches** at github.com/Dapper-D/job-board/branches. All verified to hold
   nothing `main` or the private branch lack. Deleting a remote branch is blocked from this session by policy,
   so it is his to do. Keep `main`, `private-job-city-address` and `b3spoken-board-redesign`, which holds one
   unmerged commit — a board redesign worth looking at before it is thrown away.
5. **`apply-assistant-slice-1` can go now,** along with its test fixtures that carry a collaborator's real first
   name in sentences about who built what. The branch's code was removed from both builds on 2026-12-09.

## Branches

Three are live: `main`, `private-job-city-address`, and `apply-assistant-slice-1`. A fourth, `countries-uk`, exists locally only (a worktree) and has not been pushed.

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
- `checkDraft` has no credential, job-title or seniority check. An invented certification passes every check the
  software has. See [`DECISIONS.md`](DECISIONS.md); it is the largest known gap in the honesty machinery.
