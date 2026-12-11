# Countries (UK first): what happened

A readable account of the eleven build tasks, written for this repository. The working ledger it comes from was
kept outside the repository and is not reproduced.

Spec: [`../../../superpowers/specs/2026-12-10-countries-design.md`](../../../superpowers/specs/2026-12-10-countries-design.md).
Plan: [`../../../superpowers/plans/2026-12-10-countries.md`](../../../superpowers/plans/2026-12-10-countries.md).
Branch `countries-uk`, cut from `main` at `bffffd6`. Baseline 461 tests; end 605, 0 failing.

Each task was built by one implementer and reviewed by a separate reviewer; every finding was checked against the
code before a fix was dispatched. Nothing was pushed.

## What each task did

| Task | What | Result |
|---|---|---|
| 1 | Widen the place vocabulary so a UK place is not read as a Canadian one | `Halifax, West Yorkshire` is no longer Nova Scotia |
| 2 | `countriesOf`: list a job's countries from positive evidence only | 4 review findings, all about wrong-country answers; fixed |
| 3 | Dedupe on the country list | two postings in two countries stay two jobs |
| 4 | `places-gb.mjs`: UK regions and unambiguous UK cities | review found written-out US state names filed as British; fixed |
| 5 | Read pay in pounds and always say which currency | 16 existing assertions edited, each only by adding `currency` |
| 6 | The profile holds a list of countries; old profiles migrate | idempotent, tolerant of malformed input |
| 7 | Score and tailor by the job's own country's rules | two-country jobs were using the first country alphabetically; fixed |
| 8 | One pool per country, `pool.json.gz` kept as Canada | the scan was dropping every UK-only job; fixed |
| 9 | The helper downloads and filters only its countries | the board filter was taking orders from a saved view; fixed |
| 10 | Setup country picker and board filter | suite back to green; one first-save bug fixed |
| 11 | Discovery per country, `homeCountry`, UK seeds | `Austin, TX` at a home-country employer was mis-stamped; fixed |

## Rulings that shaped the work

The ones a future session should not re-decide are in [`../../../DECISIONS.md`](../../../DECISIONS.md) under
2026-12-11. The rest, briefly:

- **A job carries a list, not one country.** The plan had a single value, with two positive countries resolving
  to none. Measured on the live pool, 103 jobs name both Canada and the UK, so that design would have hidden
  them from both boards.
- **The two "skip a foreign place" lists stay separate.** The Canadian lookup skips UK names and the UK lookup
  skips Canadian and US ones. Sharing a list would make a UK county skip itself.
- **`poolFiles` lives in `country.mjs`,** which imports nothing, so the helper does not pull the scan pipeline
  into the desktop bundle.
- **`report.json` now carries per-country counts,** because the "this country lost most of its jobs" guard needs
  yesterday's number. The half-loss test applies only above 100 jobs; below that it warns, so a 42-job country
  wobbling cannot stop Canada publishing. Canada's absolute floor is unconditional.
- **A failed fetch of yesterday's report no longer silently disarms the guard.** A 404 is an empty baseline;
  any other failure logs loudly and skips only the half-loss check.
- **The pay stop compares only figures in the same currency.** A pound figure is never measured against a
  Canadian-dollar floor, and a currency mismatch can no longer produce zero stops that win a tie-break.
- **Where two of a person's countries both apply to a job, documents print nothing about work authorisation**
  rather than guess. Pay is judged separately, per currency.
- **Pasted and tracked jobs skip the country gate,** because they may carry no country at all and must never
  vanish.
- **The Canadian description carry-forward is fetched first, at its unchanged URL,** with the other countries'
  fetches isolated so one failing cannot lose the Canadian map.

## Defects found by review, not by the plan's own tests

The pattern across the branch: a green suite did not mean the feature worked, and the review caught each of these.

- The scan's keep-filter discarded every UK-only job before dedupe. The plan had assigned the filter to nobody.
- `--clobber` deletes every named asset before uploading any, in parallel, so "pools before metas" in one call
  was impossible. Now two sequential calls.
- A renamed report field zeroed a column in the workflow's step summary.
- A failed network read silently disabled the collapse guard.
- Canada could vanish from today's counts exactly when it collapsed, because a zero-job country is not written.
- The board's saved view filter was driving which documents get prepared.
- A one-country user's first Save stored a country they never chose, which would have filtered the board to
  Canada when they later added the UK.
- Written-out US state names (`Leeds, Alabama`) were filed as British; US states at a home-country employer were
  stamped with the employer's country.

## Measurements

**Read this first: nothing below is from a full production scan.** The sandbox could reach only some sources and
has no release access. Every figure is labelled with how it was taken; a figure not taken is marked unmeasured.

### Country of each job: the live Canadian pool, 12,071 jobs, classified by the final code

| | Jobs |
|---|---|
| One country | 10,818 |
| More than one country | 103 (all name both Canada and the UK) |
| No country | 1,150 (9.5%) |
| Canada (any) | 10,916 |
| UK (any) | 108 |

All counts in this table were measured against the final code. An earlier count in the working notes (106 jobs
naming a UK word and Canada too) came from a cruder test before the final classifier existed; it is superseded,
not a discrepancy.

This pool was already Canada-filtered, so the UK figure is a floor and says nothing about UK supply. The
country-less jobs are mostly not bare city names: 402 read "N Locations", 260 are blank, 254 are remote-anywhere
wording, 178 are store or site codes. Against the old Canada test the new classification differs on 75 jobs, 69
of them Canadian jobs the old test missed.

### Pool sizes

| Run | Canada | UK | Notes |
|---|---|---|---|
| Production scan, 2026-12-10 (before this branch) | 11,381 jobs, 14.9 MB gzipped | none | the baseline |
| Bounded run, 20 employers (Task 8) | 521 | 341 (307 UK-only, 34 also Canadian) | pool checks passed |
| Bounded run, 68 healthy employers (Task 11) | 457 | 905 | 1,310 jobs in the pool; 49 of the 68 employers had UK jobs |

Both bounded runs were taken in a sandbox where only Greenhouse was reachable. Sizes in bytes for the UK pool
are **unmeasured**. A full-run size is **unmeasured**, so the 80 MB per-file ceiling is argued from the
baseline (14.9 MB) rather than observed.

### Jobs with no country, and the cost of bare "London"

In the bounded run with UK seeds, 103 UK-located postings carried no country. 66 of them are a bare "London",
about 6% of UK postings. Wiring UK cities into the classifier did not change that count (103 before and after)
because boards already write "London, UK"; it did make `Edinburgh` and `Leeds` resolve.

### Scan wall time against the 120-minute budget

**Unmeasured on this branch.** No full scan has been run, and a bounded run's duration says nothing about a full
one. What is known is the baseline: the production scan of 2026-12-10 spent about 7.9 minutes fetching employers,
and 4,889 of its 5,171 descriptions were carried forward from the previous pool rather than re-read, which is
what keeps the run inside its budget. The branch's design protects that: the Canadian carry-forward is fetched
first from its unchanged URL, a second country's new jobs share a daily description cap rather than taking it
from Canada, and a reviewer traced the sharing against ten inputs without finding a path over the cap. Adding
UK employers adds fetch time that cannot be estimated here. The first real run will measure it, and the workflow
summary should be read for it.

## A note from the releases around this work

0.1.21 shipped with the resume and cover-letter download buttons broken: `download()` was deleted by a
line-range removal that took it along with an unrelated panel. 0.1.22 fixed it. Removal by line range is worth a
second look at what else sat in the range.

## What was deliberately not done

- No currency conversion in the pay floor or goal a person types; each country has its own, in its own currency.
- Eight sources are pinned to Canada in their own query; they, and Workday's multi-location pass, are the follow-up.
- No test drives the release workflow's upload step. See the work page.
