# Workday: one pass per country

**Status:** built on the branch `workday-uk` (on top of `countries-uk`; the suite passes with no
failures). **Pushed, no pull request, not merged, not released.** **The live measurement has been run (2026-12-15) and
its numbers are below.** The repository owner opens any pull request, merges and cuts the release.

The Workday source used to page one country only: a board's Canada location filter, or its whole list where it had
none. Boards whose filter offers the United Kingdom had those jobs left out of the pool. Now the source reads the
filter list that comes back with the first page, runs one paged pass for each requested country the board offers a
filter for, flags each pass's jobs with that country, and merges passes by job id so a requisition under two filters
is one job with both countries. A country the board has no filter for keeps the old path: the unfiltered list plus
capped per-job location lookups.

- Design: [`../superpowers/specs/2026-12-14-workday-uk-design.md`](../superpowers/specs/2026-12-14-workday-uk-design.md)
- Plan: [`../superpowers/plans/2026-12-14-workday-uk.md`](../superpowers/plans/2026-12-14-workday-uk.md)
- Decisions: [`../DECISIONS.md`](../DECISIONS.md), the 2026-12-14 section.

## What changed, by layer

- **`makeJob`** takes the country a hiring system itself reports, unioned with what the location text says.
- **`workday.mjs`** has `facetFor(facets, country, { preferParam })` over a per-country label vocabulary
  (`findCanadaFacet` kept as a wrapper), and `fetchJobs` runs the per-country passes. A pass that fails is recorded as
  `jobs.partial` and reaches `report.json`; every pass failing still throws. A country the facet vocabulary has no
  labels for is skipped with one warning rather than counted, because counting it would put every board on the
  unfiltered path.
- **`scanEmployers`** tells each source which countries the scan is for and refuses an empty list. It also reads back
  which countries the source got the hiring system's own filtered answer for (`jobs.faceted`) and will not give a job
  with no country of its own the employer's home country for one of those: the filter already said the job is not
  there. The capped per-job lookups behind the unfiltered pass are spent only where they can still gain a job.
- **The pasted-link check** forwards the countries the profile selected (before setup, Canada) and asks for the
  filtered passes alone first; the whole-board pass runs only if the posting was not in them.
- Unchanged on purpose: `MAX_PAGES = 100`, `PAGE = 20`, `MAX_DETAILS = 150`, one second between page requests and
  half a second between detail lookups.

## Measured, 2026-12-15

The 2026-12-15 run of `Measure Workday per-country pass`, 14 minutes, 54 of 55 boards
answered. Intel returned HTTP 429 on both of its runs, so it is absent from every figure below rather than
counted as zero. Full results in the run's `measure-workday-uk` artifact.

| | Expected | Measured |
|---|---|---|
| UK jobs reaching the pool | 636 | **610** |
| Extra pages, boards with a UK filter | about 40 | **41** |
| Extra pages, boards with no UK filter | unpriced | **172** |
| Extra per-job lookups | none on any board with a Canadian filter | **~0** (net -1, inside noise) |
| Wall time added, whole scan | unpriced | **66 seconds** (8 on filtered boards, 59 on the rest) |
| Jobs under both countries' filters | about 400 | **5** |
| Boards at the 2,000 paging ceiling | 3 already | **none** |
| Boards reporting `partial` | - | **none** |

What each number settles:

- **The design's page estimate was right.** 41 against 40 on the boards with a UK filter. Approach B cost what the
  probe said it would.
- **The unfiltered pass for boards with no UK filter costs about a minute of wall time and buys 26 UK jobs.** The
  172 extra pages are fetched four-wide across different hosts, so they cost 59 seconds of wall time rather than the
  172 their one-second pace suggests. The 26 jobs come from six boards: Mastercard 11, Arctic Wolf 10, Nike 2, and
  one each from Walmart Canada, Plusgrade and Clio. The other 584 UK jobs come from the 18 boards with a filter. So
  the rule stays - see the ruling in `DECISIONS.md`.
- **The lookup narrowing works.** Per-job lookups on boards with a Canadian filter are zero, which is what it was
  written to achieve; this was the expensive half of the unfiltered pass, at half a second each.
- **The duplicate risk is 5 jobs, not 400.** CAE 2, and one each at CPP Investments, Thomson Reuters and Live
  Nation. See the risk section below, which is now a much smaller risk than it was written as.
- **The ceiling is not binding.** No board's job total exceeds 2,000 today, including the three previously recorded
  as truncated. Nothing about `MAX_PAGES` needs deciding.
- **A pasted link's cost is unchanged in shape but slow on big boards.** The filtered-only ask the link check makes
  first costs 107 seconds on Walmart Canada, 49 on TD Bank, 29 on Accenture, and seconds elsewhere. That is the
  Canadian pass those boards already ran before this change, so it is not a regression - but a pasted link from a
  large board is a minute-scale wait, and worth knowing.

The script reads public job lists at the source's own pace and writes only a results file. It is manual-only
(`workflow_dispatch`), so re-running it is a deliberate act; note that GitHub lists a dispatch-only workflow only
once it is on the default branch, so until this merges it can only be started by a push trigger.

## The risk this carries

**One role can appear twice on the Canadian board.** De-duplication matches two listings by a shared link, or by
company, title and country list together. A Workday requisition under both filters now carries `['CA','GB']`, so it no
longer matches the same company and title arriving from another source as `['CA']` - only a shared link can still join
them. The rule is deliberate and belongs to the countries work (the same role posted separately in two countries is
two jobs), so it is not changed here; the cost is that boards whose jobs also come from a job site may show a visible
duplicate. The design estimated about 400 jobs in the two-country shape; the measurement found **5** - CAE 2, and one
each at CPP Investments, Thomson Reuters and Live Nation. So at most five roles can double up, and only where the
same role also arrives from a job site. Worth watching on the first real scan's `duplicates merged` line, not worth
changing anything for.

## Waiting on him

1. **Merge it** - but `countries-uk` goes first; this branch sits on top of it. The measurement is done and
   nothing else gates the merge.
2. **Known on merge day:** the first scan after this lands is the first time two pools are uploaded in one
   `gh release upload --clobber` call. The dispatch test of that workflow ran its publish job correctly but with one
   pool, because its build job checks out `main` by design. Watch the first run's assets.
3. **One release after this ships, remove the two compatibility leftovers:** `parse`'s `{ canada }` option (the old
   name for `{ country: 'CA' }`, kept working for installed 0.1.21 and 0.1.22 copies) and `findCanadaFacet`, which no
   longer has a caller in the source and is exported only for `test/coverage.test.mjs`. Nothing else records when that
   window closes.
4. **Open any pull request, merge, cherry-pick onto the private branch, and release.**
