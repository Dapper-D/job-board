# Where things stand

This is state, not rules. Rules are in [`../CLAUDE.md`](../CLAUDE.md); decisions already made are in
[`DECISIONS.md`](DECISIONS.md). Rewrite this file whenever one of the lines below moves.

Last checked: 2026-12-20; the release and Actions figures below are from 2026-12-19.

## Live

- **The daily job scan.** Runs twice a day and publishes one pool per country as the `job-pool` release:
  `pool.json.gz` (Canada) and `pool-GB.json.gz`, each with its own meta file, plus `report.json`. Verified
  2026-12-18: two runs since the countries code merged, both publishing both pools with the gzips uploaded
  ahead of the metadata, `countsByCountry` at CA 11,573 and GB 2,506.
- **The public build**, from `main`. Latest release `b3spoken-v0.1.23`, marked Latest: countries (the UK second)
  and Workday searched per country. 0.1.21 shipped with the resume and cover-letter download buttons broken,
  because `download()` was deleted by a line-range removal that took it along with an unrelated panel; 0.1.22
  was the fix. Delete by what the code is, not by line range.
- **The private build**, from `private-job-city-address`. Latest release `b3spoken-v0.1.22-private`, a
  pre-release, as that branch's releases always are. **It is a release behind the public build and 140 commits
  behind `main`**: it has none of the countries work and none of the Workday per-country passes, so it is still
  Canada-only. Shared work reaches it by cherry-pick, never by merge.
- **CI on main:** the test suite, the Windows and Mac/Linux builds, the public-build identity check, and now the
  docs privacy check.

## In flight

- **Choosing a country from the board** — [`work/2026-12-20-board-country-picker.md`](work/2026-12-20-board-country-picker.md).
  Built on `board-country-picker`, not pushed: country chips with a remove button, setup's country block inline,
  one region dropdown per country, and placeholder cards while a pool downloads. This is the answer to the board
  hiding its country control while only one country is picked.

Shipped in 0.1.23 on 2026-12-19, and no longer in flight:

- **Workday per-country pass** — [`work/2026-12-14-workday-uk.md`](work/2026-12-14-workday-uk.md). Merged and
  released. Measured before merge: 610 UK jobs, 41 extra pages on the boards with a UK filter against the 40
  the design predicted, 66 seconds added to the scan, no board at the paging ceiling, 5 jobs under both
  countries' filters.
- **Countries, the UK first** — [`work/2026-12-11-countries-uk.md`](work/2026-12-11-countries-uk.md). Merged and
  released.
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

1. **Bring the private build up to 0.1.23.** `private-job-city-address` is 140 commits behind `main` and still
   Canada-only. The shared work goes across by cherry-pick, never by merge — PR #23 merged it the other way once
   and turned the public app into the private one for everyone who downloaded it — and then it gets its own
   `-private` pre-release.

2. **Tell existing users the country picker exists.** It ships with the board country picker, and that branch is
   not pushed or released, so every installed copy still shows nothing: a migrated profile holds one country and
   the old board hides its country control while only one is picked. Once it is released the chips are always
   there, so the gap closes by itself; a one-time note after the upgrade would still be kind.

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

Three are live: `main`, `private-job-city-address`, and `apply-assistant-slice-1`. Two more exist locally only and have not been pushed: `countries-uk`, and `board-country-picker` (the board's country chips, listed under In flight).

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
