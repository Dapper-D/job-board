# Where things stand

This is state, not rules. Rules are in [`../CLAUDE.md`](../CLAUDE.md); decisions already made are in
[`DECISIONS.md`](DECISIONS.md). Rewrite this file whenever one of the lines below moves.

Last checked: 2026-12-31, against the releases, the branches and the Actions runs that day.

## Live

- **The daily job scan.** Runs twice a day and publishes one pool per country as the `job-pool` release:
  `pool.json.gz` (Canada) and `pool-GB.json.gz`, each with its own meta file, plus `report.json`. Verified
  2026-12-18: two runs since the countries code merged, both publishing both pools with the gzips uploaded
  ahead of the metadata, `countsByCountry` at CA 11,573 and GB 2,506.
- **The public build**, from `main`, at 0.1.26, released 2026-12-31 and now the Latest release. Both
  approvals went through and it carries all four artefacts — `B3spoken-Setup-0.1.26.exe`,
  `B3spoken-linux-x64-0.1.26.tar.gz`, `B3spoken-mac-arm64-0.1.26.zip` and the source package — with
  `SHA256SUMS` and `SHA256SUMS.sig`. 0.1.24 was tagged on 2026-12-24 and never approved; it is still sitting
  there unpublished. 0.1.26 is the
  Olympus interface: a dashboard, a navigation rail, standalone pages for documents, prep and contacts, the
  fit ring, and the classical identity. 0.1.25 carried four silent scan failures found and fixed, 53 British
  employers, and the check that would have caught all four. 0.1.21 shipped with the resume and cover-letter
  download buttons broken,
  because `download()` was deleted by a line-range removal that took it along with an unrelated panel; 0.1.22
  was the fix. Delete by what the code is, not by line range.
- **The private build**, from `private-job-city-address`. Latest release `b3spoken-v0.1.22-private`, a
  pre-release, as that branch's releases always are. **It is a release behind the public build and 140 commits
  behind `main`**: it has none of the countries work and none of the Workday per-country passes, so it is still
  Canada-only. Shared work reaches it by cherry-pick, never by merge.
- **CI on main:** the test suite, the Windows and Mac/Linux builds, the public-build identity check, and the
  docs privacy check. **The two browser checks are not in CI and nothing tells anyone to run them**: 297
  assertions over the board and 65 over setup, as `npm run ui-check` and `npm run setup-ui-check` from
  `b3spoken/`. They need a real browser, so they are deliberately dev-only — but they are also the only
  coverage the interface has, and they are invisible to anyone who does not already know they exist.
- **The macOS runners came back.** They had answered nothing since 2026-12-19 — jobs cancelled with no steps
  run after sitting about fifteen minutes — but 0.1.26 built and shipped `B3spoken-mac-arm64-0.1.26.zip` in
  the release itself rather than needing `add-mac` to catch up later. Three workflows still request macOS on
  every push, so starvation can recur; it was never a code problem.

## In flight

Nothing is in flight.

Shipped in 0.1.26 on 2026-12-31, ten tasks over the interface:

- **The Olympus interface.** A dashboard of four figures and the top matches, a navigation rail of eight
  sections in three groups, standalone pages for documents, interview prep and contacts, a fit ring in place
  of the score badge, and the classical identity built from the mockup he signed off on. The card keeps every
  entry point it had. See [the work page](work/2026-12-31-olympus-ui.md) for the seven calls taken on his
  behalf and the issues carried deliberately.
- **The sole-authorship caution now reaches him.** `main.mjs` has always built "your cover letter says you
  built X alone, and you have it marked as built with someone else" into the tracker payload, and `app.js`
  never displayed it — the word `caution` appeared nowhere in the client. A standing rule had been generating
  a warning into the void. It now renders on the card and on the documents page, pinned by five tests.
- **Two scales kept apart.** The ring shows B3spoken's own score out of 100 or an AI's fit out of 10, never
  one dressed as the other, and a job with neither renders no ring rather than a zero.
- **Cormorant Garamond ships as two woff2 files** under the SIL Open Font Licence, and the CSP gained
  `font-src 'self'` to serve them.

Shipped in 0.1.25 on 2026-12-28, all four found by a throwaway probe after `live-check` came back red:

- **Links kept what identifies a job.** `urlKey` read a link as host and path only, so a board that names its
  jobs in the query string gave every posting one key and deduplication kept one of them. 925 listings a day
  across 23 employers - Stripe, Databricks, Elastic, Okta, MongoDB, MDA Space, Agnico Eagle - and the copies
  were not even recorded in `alsoAt`, so the loss left no trace anywhere.
- **Jobvite's 215 jobs.** Its feed sends its own links over http and a job whose link is not https is dropped,
  so all three employers reported "ok, found 0" with no error. Dynacare alone had 206.
- **City of Edmonton's 52.** Its Taleo board has no location column and column index 1 was read as one, so
  every job was located "Permanent" or "Casual Ongoing", named no place, and was dropped.
- **Four dead jibe boards removed.** Rivian's careers host now answers behind a bot check, so it is left alone.
  Porter Airlines is no longer on that system; AMD and Fraser Health do not answer.
- **53 British employers** in the catalogue, ten of them carrying `homeCountry: 'GB'`. 992 UK jobs measured end
  to end. The UK pool was 2,516 Canadian companies' overseas offices; it is 2,953 and a third British now.
- **UK regions read for a job already known to be British**, so a bare "London" is London and not every region
  at once. 127 jobs put in their own region, and six towns added to the map.
- **`checkSources`**, which warns - never fails - when a source goes dark across all its employers, when kept
  jobs never reach a pool, when an employer that names its country keeps nothing, or when a board that
  produced yesterday produces nothing. Over the last published report it raised six warnings, all six real.
  Its collapse threshold was retuned from a quarter to a tenth after the first live run flagged jobvite at
  24.7%, which was deduplication working.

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

## Next

**Tell him an update is available instead of making him click.** His, 2026-12-31, to start after the next
release. Most of it already exists and is simply never triggered:

- `checkUpdate(force)` in `b3spoken/src/helper/main.mjs` caches for six hours, and the only callers are
  `GET /api/update` — the Check for updates button — and `installUpdate()`. So `updateInfo` stays `null`
  until someone clicks.
- `status()` already returns `update: updateInfo`, and `index.html` already carries the `#update` banner with
  its "Update now" button, which `app.js` unhides whenever `s.update?.available`. That banner has worked all
  along; nothing ever populates the field that reveals it.
- So the smallest version is: call `checkUpdate()` on the poll cycle. The six-hour cache already stops it
  hammering GitHub, and the banner appears by itself.
- A desktop pop-up, for when the window is not in front, is a second step with its own machinery already
  present: `showNotice` is what tells him about new matches, gated on the `notifyNew` setting. An update
  notice should get its own setting rather than borrowing that one, since someone may want one and not the
  other.

**Decided by him, 2026-12-31, so the builder does not have to ask:**

- **Everywhere on the board, which means leave it where it is.** He first said dashboard-only, then relaxed
  it the same day. No work either way: the `#update` banner sits between the header and `<main>`, outside
  every view, so it already shows on all eight routes once something populates `updateInfo`. The setup page
  stays clear without anyone doing anything — the banner's markup is in `index.html` only and `setup.js`
  never references it, so putting it there would take a deliberate addition nobody has asked for.
- **Dismissible, and back after 24 hours.** Dismissing hides it for a day; if the update is still not
  installed it returns. So the dismissal is a timestamp, not a flag, and it belongs in the helper's settings
  on disk rather than in the browser — `localStorage` is per-browser and would be lost or inconsistent, and
  the helper already has a settings store. A new version appearing while a dismissal is still running should
  show the banner again rather than wait out the day, since it is news.

That leaves nothing open on this one except the desktop-notice setting named above.

## Waiting on him

1. **Approve the 0.1.26 publish, twice.** The `B3spoken release` workflow builds with no secrets, then stops
   at `publish` and waits in the `release` environment; that approval is where the release key signs
   `SHA256SUMS` and the release is created marked Latest. `add-mac` then waits for a second approval to
   attach the Mac app and re-sign over every file. See the macOS note under Live for whether that second one
   will have anything to attach.

2. **Decide `tailor/review.mjs:69`.** It does `score: r.fitScore * 10`. No converted number is ever
   displayed, but the ordering runs across both scales, so an AI-reviewed job is ranked by fitScore x 10
   against an unreviewed job's genuine out-of-100 score — and that ordering drives Job Matches, the
   dashboard's top four and the pickers. `fromReview` already preserves `ruleScore`, so ranking on one scale
   everywhere is small if he wants it. Raised 2026-12-31.

3. **Add two checks to the "Protect main" ruleset.** `main` is already protected and already requires the test
   suite on all three platforms. It does not require `public-build-check` or `docs-privacy-check`, so the two
   guards that exist to stop the public build turning into the private one can report but cannot block a merge —
   and the merge that did exactly that was PR #23.

4. **Bring the private build up to date.** `private-job-city-address` is well over a hundred commits behind
   `main` and still Canada-only. Shared work goes across by cherry-pick, never by merge — PR #23 merged it the
   other way once and turned the public app into the private one for everyone who downloaded it — and then it
   gets its own `-private` pre-release. Parked by him on 2026-12-24.

5. **`spike-workday-gb` can go whenever.** Two commits, both throwaway probe scripts; its Actions runs and logs
   survive the branch.

6. **`b3spoken-board-redesign` holds one unmerged commit** — a board redesign worth looking at before it is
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
