# Workday: one pass per country

**Status:** built on the branch `workday-uk` (on top of `countries-uk`; the suite passes with no
failures). **Not pushed, no pull request, not released.** **The live measurement has not been run, and the branch
is waiting on it.** The repository owner pushes, runs the measurement, opens any pull request and cuts the release.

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

## Not yet measured

The probe that chose this design priced it at about 40 extra pages and 636 UK jobs across 18 boards. Those are
expectations, not results. The measurement is a manual-only workflow,
`.github/workflows/b3spoken-measure-workday-uk.yml`, running `b3spoken/scripts/measure-workday-uk.mjs`. It fetches
every Workday board in the catalog three times - for Canada alone, for Canada and the UK, and for the country filters
alone with no whole-board pass behind them - and reports:

- UK jobs reaching the pool (expectation: 636);
- extra pages requested against the Canada-only run (expectation: about 40 on boards with a UK filter), and
  separately the extra pages on boards with no UK filter, which pay for the unfiltered pass;
- extra per-job lookups (expectation: **none at all on any board with a Canadian filter** - the lookups can only
  learn Canada, and that board's Canadian pass has already answered. Anything above zero there means the narrowing
  is not working);
- wall time added by the extra passes, per board and in total. This is the number that decides whether the
  unfiltered-pass rule for boards with no filter survives;
- any board newly reaching the 2,000-job paging ceiling (three already hit it: Accenture, Nvidia, Walmart Canada);
- any board reporting `partial`;
- **jobs under both countries' filters, before and after** (expectation: about 400). Each of those now carries
  `['CA','GB']`, which is a different de-duplication key from the same role arriving from another source as `['CA']`,
  so this is the number that prices the duplicate risk below;
- **what a pasted link now costs**, per board and in total: the country filters alone, which is what the link check
  asks for first, against the whole-board pass it falls back to when the posting is not in them.

The script reads public job lists at the source's own pace and writes only a results file.

## The risk this carries

**One role can appear twice on the Canadian board.** De-duplication matches two listings by a shared link, or by
company, title and country list together. A Workday requisition under both filters now carries `['CA','GB']`, so it no
longer matches the same company and title arriving from another source as `['CA']` - only a shared link can still join
them. The rule is deliberate and belongs to the countries work (the same role posted separately in two countries is
two jobs), so it is not changed here; the cost is that boards whose jobs also come from a job site may show a visible
duplicate. The design measured about 400 jobs in the two-country shape. The measurement reports the count before and
after, and the first real scan's `duplicates merged` line against the previous run's is the other half of the answer.
Watch for it rather than be surprised by it.

## Waiting on him

1. **Push the branch**, then run `Measure Workday per-country pass` from the Actions tab (`workflow_dispatch`
   only; allow up to a few hours). Read the summary in the run and the `measure-workday-uk` artifact against the
   expectations above.
2. **Decide from the numbers:** keep the unfiltered pass for boards with no filter for a requested country, or drop
   it; leave the ceiling or move it. Nothing in the code changes either until he says.
3. **One release after this ships, remove the two compatibility leftovers:** `parse`'s `{ canada }` option (the old
   name for `{ country: 'CA' }`, kept working for installed 0.1.21 and 0.1.22 copies) and `findCanadaFacet`, which no
   longer has a caller in the source and is exported only for `test/coverage.test.mjs`. Nothing else records when that
   window closes.
4. **Open any pull request, merge, cherry-pick onto the private branch, and release.**
