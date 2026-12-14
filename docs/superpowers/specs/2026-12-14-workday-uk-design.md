# Workday: a job pass per country, not a Canada filter

Date: 2026-12-14
Status: approved 2026-12-14. Builder-checked once; the answers are folded in below.
Size: a project, in slices. Smaller than the countries project it builds on.

## Intent and why

The UK board now works — it has its own regions, pay floor, work-authorisation vocabulary, scoring and pool —
but almost nothing on it. Its supply comes from whatever the Canadian employer catalog happens to post in
Britain, plus 54 UK seeds.

Workday is the second-largest source in the whole scan: **2,944 of the pool's 11,678 jobs**. It produces that
many because `findCanadaFacet` locates a facet value called "Canada" and filters every board to it. The same
employers post in Britain and the scan never asks.

Measured, in CI, across all 55 Workday employers in the catalog:

| | |
|---|---|
| Boards exposing a "United Kingdom" facet | **18 of 55** |
| UK jobs behind those facets | **636** |
| UK jobs on the whole board today | 109 |
| Boards where Canada and the UK share one facet parameter | 17 of 18 |

So one source change is worth roughly six times the UK supply the board has now, from employers already in the
catalog, needing no new seeds and no new terms to check.

## Goals

1. A board that offers a country the person picked gets a pass for that country, with its own trustworthy
   country flag.
2. A board that offers no facet for a picked country costs nothing extra. 37 of 55 are in this group.
3. The next country is a facet vocabulary entry, not a code change.
4. The Canadian board does not change. Two people depend on it today.

## Non-goals

- The other seven Canada-pinned sources (`amazon`, `apple`, `google`, `jobbank`, `jobicy`, `remotive`,
  `remoteok`, `himalayas`). Measured at 439 jobs between them, 275 of which are Amazon. A separate, later piece.
- More employer seeds, UK or otherwise.
- Any change to how a job's country is decided from its location text. `countriesOf` stays as it is.
- Rescuing the multi-location jobs on boards that have no country facet at all. That path exists and is unchanged.

## Anti-goals

- **A job assigned a country it is not in.** The project this builds on ranks that as the unrecoverable error.
  A country facet is the employer's own statement about where the job is, which is why it is trusted at all.
- **A job silently stranded with no country.** It reaches no board and nothing says so. This is what killed
  approach A' below: 36 jobs, invisibly.
- Slowing the daily scan enough to matter. Workday is already 20.3 minutes of the scan's work.
- Special-casing one employer. Exactly one board is irregular; the design must absorb it without a branch
  named after it.

## Constraints

- No npm runtime dependencies. `node:*` and relative imports only.
- Every branch of this repository is public. Nothing personal in any committed file.
- The scan runs twice a day in GitHub Actions against a 120-minute job budget; employer fetching is currently
  about 7.9 minutes of wall time at concurrency 6, of which Workday is 20.3 minutes of work.
- One second between requests to a Workday host; the existing `request` helper enforces it.
- `MAX_PAGES = 100` at `PAGE = 20`, so 2,000 jobs is the per-board ceiling. Three boards already report exactly
  2,000 and are therefore truncated: Accenture, Nvidia and Walmart Canada.
- `MAX_DETAILS = 150` caps the per-board detail lookups on the no-facet path.
- **The `canada: true` invariant.** `workday.mjs` sets it on every result when the Canada facet applied, and
  that is what makes a job listed as "3 Locations" trustworthy without opening it. 780 jobs in the live pool
  rely on it. Whatever replaces it must be exactly as sound, per country.
- `scanEmployers` already accepts the picked `countries`, but does not pass them to `fetchJobs`. See
  "The one interface decision".

## Approaches considered

All three were priced in CI on the 18 boards that have a UK facet, not estimated.

**A — one paged pass, both facet values OR'd.** Canada and the UK are values of one parameter on 17 of 18
boards, and Workday ORs values within a parameter. Zero extra requests.
**Rejected.** It destroys the country flag: in a Canada-or-UK list a "3 Locations" job is in one of them with
nothing to say which. 400 jobs in the combined passes are exactly that shape.

**A' — A, then a detail lookup on every multi-location job to recover its country.** The mechanism already
exists for boards with no facet.
**Rejected on its own numbers**, which are worse than B's in every column:

| | A' | B |
|---|---|---|
| Extra time | **182 s** of lookups | **40 s** of paging |
| Jobs that end up with no country | **36** | 0 |
| Boards hitting the 150 cap | 1 (TD Bank, 186 multi-location jobs) | — |

The 36 stranded jobs reach no board and nothing reports it. And the cost falls in the wrong place: Accenture
and Thomson Reuters, the two boards with the most UK jobs, have *zero* multi-location jobs, while TD Bank —
20 UK jobs — carries 186 of the 400.

**B — one paged pass per picked country the board offers. CHOSEN.** Page 0 is fetched unfiltered anyway and
carries the whole facet list, so discovering which countries a board offers is free. Where a facet exists, run
a paged pass under it and flag those results with that country. Where it does not, do nothing.
**Costs 40 extra pages across all 18 boards** — 14 of them Accenture, one to four each for the rest. Each pass
keeps a country flag exactly as sound as today's. The irregular board needs no special case, because B never
combines facets.

**D — page every board unfiltered and classify by location text.** Dropped before costing: Walmart Canada,
Intel and Accenture alone would exhaust the 2,000-job ceiling, and it discards the employer's own statement
about where a job is.

## What was decided

- **Approach B**, on the measured numbers above rather than on preference.
- **`findCanadaFacet` becomes a country-general lookup.** A facet vocabulary maps a country code to the labels
  Workday boards use for it. Canada's existing pattern — `canada`, `can`, `(ca)`, `(can)` — moves into that
  vocabulary unchanged, so the Canadian board cannot shift.
- **The UK vocabulary must include the short forms.** 17 of 18 boards label it `"United Kingdom"`; one labels
  it `"UK"`. A vocabulary that only knows the long form silently loses that board.
- **A board with no facet for a picked country gets no pass for it**, and the existing no-facet behaviour —
  the unfiltered pass plus capped detail lookups — is unchanged.
- **The country flag becomes per country.** Where `parse` is told the list was filtered to country X, every job
  in it carries X. `canada: true` continues to be written for `'CA'`, because installed 0.1.21 and 0.1.22
  copies read that boolean.

## The one interface decision

`scanEmployers` takes `countries` but calls `src.fetchJobs({ name: e.name, ...e.target })`, so a source cannot
know which countries to scan for. Exactly one source reads anything like it today (`successfactors.mjs`).

This design needs that to change, and the choice is not Workday's alone to make — whatever shape it takes is
the shape the other seven pinned sources will use when their turn comes. **The builder picks the shape and
states it; the constraint is that a source which ignores the new argument keeps working exactly as it does
now.** That rules out a required positional parameter and favours an options object alongside the target.

## Answers the builder check surfaced

A fresh engineer read this and asked five things. One was already settled by the project this builds on and
had simply not been written down; the other four are my calls, recorded here so they can be overturned.

**A requisition that appears under two country passes is ONE job carrying both countries.** This was the
sharpest finding: `nativeId` is the requisition id, so the same posting returns from the Canada pass and the UK
pass with the same `id`, and `scanEmployers` keeps only the first copy per id — losing the other country
silently, which is this design's second anti-goal. The rule is already decided by the countries project and
applies unchanged: *two separate postings of one role in different countries stay two jobs; one posting that
spans countries stays one record carrying both.* A Workday requisition under both facets is the second case.
So the passes are merged by `id` with the **union** of their countries, inside `fetchJobs`, before
`scanEmployers` ever sees them. Where the merge lives is the builder's; that it happens is not.

**A board with a facet for one picked country and none for another still runs the unfiltered pass.** Exactly one
board is in this shape today (a UK facet, no Canada facet). Dropping the unfiltered pass there would cost that
board its Canadian jobs and break goal 4. So: run a faceted pass for every country the board offers, and the
existing unfiltered-plus-capped-lookups path as well whenever any picked country has no facet. Duplicates
between the two are the merge above.

**A pass's country is added to what the location text says, not substituted for it.** A UK pass marks its
results `GB`, and `countriesOf(location)` still contributes whatever else it finds — so a job returned by the
UK pass and located "London / Toronto" comes out with both. This matches how the Canada flag already behaves
(`makeJob` unions `canada` with `countriesOf`), and the facet is evidence the employer gave, not a reason to
discard evidence in the posting.

**The report needs no new field.** `kept` and `byCountry` in `scanEmployers` are already derived per job from
`countries`, so they account for a UK pass with no change. A per-pass breakdown would be nice and is not worth
a task.

**Facet matching prefers the parameter that already carries a known country.** The vocabulary must accept short
forms, and a bare `"UK"` or `"GB"` could in principle be a site code rather than a country. Two safeguards: the
descriptor match is whole-string, as it is today, and where a board exposes a known country on one parameter,
a second country is looked for on that parameter first and elsewhere only if it is absent. That is exactly the
17-of-18 and 1-of-18 shape the measurement found.

The measurement scripts are on the `spike-workday-gb` branch
(`b3spoken/scripts/spike-workday-gb.mjs`, `spike-workday-ap.mjs`) and are throwaway, but they are a working
example of paging a faceted Workday board if one is wanted.

## What is left to the builder

- The facet vocabulary's shape and where it lives — beside the Workday source, or somewhere the other pinned
  sources can share later.
- How a pass's country reaches `makeJob`. `parse` takes `{ canada }` today; it needs a country, and the CA
  boolean has to keep being written alongside.
- Whether the per-board facet map is remembered between runs. It is free to rediscover (page 0 carries it), so
  the bar for adding memory is that it buys something measurable.
- Whether a board that offers a facet for a country the person has **not** picked should be passed over
  entirely, or scanned anyway because the pool serves several people. The pool is shared, so the default should
  be to scan every country the build knows, not only the countries one person picked — but say so explicitly.
- How to test a paged, faceted, multi-country fetch without network. The suite has no Workday fixtures today.
- Whether the three truncated boards (Accenture, Nvidia, Walmart Canada) are worth raising `MAX_PAGES` for.
  Accenture's UK pass alone is 14 pages and its board is already at the ceiling, so its 275 UK jobs may be
  reachable only if the ceiling moves. Measure before changing it.
