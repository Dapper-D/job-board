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
  `jobs.partial` and reaches `report.json`; every pass failing still throws.
- **`scanEmployers`** tells each source which countries the scan is for and refuses an empty list. The pasted-link
  check forwards the countries the profile selected.
- Unchanged on purpose: `MAX_PAGES = 100`, `PAGE = 20`, `MAX_DETAILS = 150`, one second between page requests and
  half a second between detail lookups.

## Not yet measured

The probe that chose this design priced it at about 40 extra pages and 636 UK jobs across 18 boards. Those are
expectations, not results. The measurement is a manual-only workflow, `.github/workflows/measure-workday-uk.yml`,
running `b3spoken/scripts/measure-workday-uk.mjs`. It fetches every Workday board in the catalog twice, for Canada
alone and then for Canada and the UK, and reports:

- UK jobs reaching the pool (expectation: 636);
- extra pages requested against the Canada-only run (expectation: about 40 on boards with a UK filter), and
  separately the extra pages and detail lookups on boards with no UK filter, which pay for the unfiltered pass;
- wall time added by the extra passes, per board and in total. This is the number that decides whether the
  unfiltered-pass rule for boards with no filter survives;
- any board newly reaching the 2,000-job paging ceiling (three already hit it: Accenture, Nvidia, Walmart Canada);
- any board reporting `partial`.

The script reads public job lists at the source's own pace and writes only a results file.

## Waiting on him

1. **Push the branch**, then run `Measure Workday per-country pass` from the Actions tab (`workflow_dispatch`
   only; allow up to a few hours). Read the summary in the run and the `measure-workday-uk` artifact against the
   expectations above.
2. **Decide from the numbers:** keep the unfiltered pass for boards with no filter for a requested country, or drop
   it; leave the ceiling or move it. Nothing in the code changes either until he says.
3. **Open any pull request, merge, cherry-pick onto the private branch, and release.**
