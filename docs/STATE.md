# Where things stand

This is state, not rules. Rules are in [`../CLAUDE.md`](../CLAUDE.md); decisions already made are in
[`DECISIONS.md`](DECISIONS.md). Rewrite this file whenever one of the lines below moves.

Last checked: 2026-12-24, against the releases, the branches and the Actions runs that day.

## Live

- **The daily job scan.** Runs twice a day and publishes one pool per country as the `job-pool` release:
  `pool.json.gz` (Canada) and `pool-GB.json.gz`, each with its own meta file, plus `report.json`. Verified
  2026-12-18: two runs since the countries code merged, both publishing both pools with the gzips uploaded
  ahead of the metadata, `countsByCountry` at CA 11,573 and GB 2,506.
- **The public build**, from `main`, at 0.1.24. `b3spoken-v0.1.24` was tagged on 2026-12-24 (the board's
  country picker) and its release build was running at the time of writing; `b3spoken-v0.1.23` was the Latest
  release until it publishes: countries (the UK second) and Workday searched per country. 0.1.21 shipped with the resume and cover-letter download buttons broken,
  because `download()` was deleted by a line-range removal that took it along with an unrelated panel; 0.1.22
  was the fix. Delete by what the code is, not by line range.
- **The private build**, from `private-job-city-address`. Latest release `b3spoken-v0.1.22-private`, a
  pre-release, as that branch's releases always are. **It is a release behind the public build and 140 commits
  behind `main`**: it has none of the countries work and none of the Workday per-country passes, so it is still
  Canada-only. Shared work reaches it by cherry-pick, never by merge.
- **CI on main:** the test suite, the Windows and Mac/Linux builds, the public-build identity check, and the
  docs privacy check.
- **The macOS runners have not been answering since 2026-12-19.** On the last four commits the macOS jobs were
  cancelled with no steps run, after sitting ~15 minutes; Ubuntu and Windows pass throughout. So a release cut
  now ships Windows, Linux and source, and the Mac app is added later if those runners come back. Not a code
  problem, and worth re-checking rather than debugging.

## In flight

Nothing is in flight.

Shipped in 0.1.24 on 2026-12-24:

- **Choosing a country from the board** — [`work/2026-12-20-board-country-picker.md`](work/2026-12-20-board-country-picker.md).
  Country chips with a remove button, setup's country block inline, one region dropdown per country, and
  placeholder cards while a pool downloads. It answers the board hiding its country control while only one
  country is picked. What it cost is in `DECISIONS.md`: there is no longer a way to look at one country without
  removing it.

Shipped in 0.1.23 on 2026-12-19:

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

1. **Approve the 0.1.24 publish** when the release workflow asks. See the macOS note under Live for what the
   release will and will not carry.

2. **Add two checks to the "Protect main" ruleset.** `main` is already protected and already requires the test
   suite on all three platforms. It does not require `public-build-check` or `docs-privacy-check`, so the two
   guards that exist to stop the public build turning into the private one can report but cannot block a merge —
   and the merge that did exactly that was PR #23.

3. **Bring the private build up to date.** `private-job-city-address` is well over a hundred commits behind
   `main` and still Canada-only. Shared work goes across by cherry-pick, never by merge — PR #23 merged it the
   other way once and turned the public app into the private one for everyone who downloaded it — and then it
   gets its own `-private` pre-release. Parked by him on 2026-12-24.

4. **`spike-workday-gb` can go whenever.** Two commits, both throwaway probe scripts; its Actions runs and logs
   survive the branch.

5. **`b3spoken-board-redesign` holds one unmerged commit** — a board redesign worth looking at before it is
   thrown away.

## Branches

Four exist on the remote: `main`, `private-job-city-address`, `b3spoken-board-redesign` (one unmerged commit)
and `spike-workday-gb` (two throwaway probe commits).

Sixteen were deleted on 2026-12-24, every one verified to hold nothing `main` did not already have — checked by
counting commits ahead of `origin/main` before deleting, not by name: `ai-resume-reader`,
`apply-assistant-slice-1`, `b3spoken`, `b3spoken-0.1.19`, `b3spoken-new-job-popups`, `board-country-picker`,
`board-counts`, `countries-uk`, `docs-ready`, `fix-release-handoff`, `master-reader-contact`,
`matching-and-letters`, `private-merge-0.1.19`, `release-latest`, `release-mac-optional` and `workday-uk`. That
retired the earlier note about `apply-assistant-slice-1` carrying a collaborator's first name in its fixtures.
Thirteen more had been deleted locally on 2026-12-08.

Deleting a remote branch is not possible from a Claude session here: the API path is refused by the proxy and
`git push --delete` answers 403, while pushing new commits works. So branch deletion is always his.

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
