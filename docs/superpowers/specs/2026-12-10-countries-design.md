# Countries: one build, several countries, each with its own rules

Date: 2026-12-10
Status: approved by the owner on 2026-12-10. Builder-checked once; the findings are folded in below.
Size: a project, in slices.

## Intent and why

The owner has people in the UK who want to use B3spoken, and he plans to add more countries after that. His
words: *"they could search for remote jobs in canada and onsite or hybrid jobs in uk sorta stuff cause i also
plan on adding more countries so there should be a place to choose countries no?"*

Today B3spoken is Canada-only, and not by configuration. Country is a **boolean** on every job
(`canada`, set in `makeJob`, `src/scan/job.mjs:81`), and `scanEmployers` drops everything else outright
(`.filter(j => j.canada)`, `src/scan/scan.mjs:23`). The scan is already seeing UK postings and throwing most of
them away on purpose.

The sources are mostly not the problem: Greenhouse, Lever, Workable, Ashby, Teamtailor and Personio are
international and UK employers are on them today. Eight sources *are* pinned to Canada in their own query and
need a second call per country — see "Hidden work" below. What else is Canadian: the filter, the catalog,
`places.mjs`, the pay parser, the pay floor, the work-authorisation setting, the remote-region hard stop, and
discovery's own keep/reject test.

## Goals

1. One build. A person picks the countries they want, and can add or remove them later.
2. Each country carries its own rules: work mode (remote / on-site / hybrid), region within the country, pay
   floor and goal, and whether that person may work there without sponsorship.
3. A helper downloads only the countries it is set to, so adding a sixth country costs nothing to someone who
   picked one.
4. Adding the next country is data, not a rewrite.
5. The UK ships first, and works for someone who lives there.
6. Nobody's installed helper breaks. Someone on 0.1.21 or 0.1.22 keeps getting the Canadian board they have now.

## Non-goals

- No currency conversion in the settings a person types. See the decisions below.
- No change to how documents are tailored, or to the questions box.
- Not every UK city on day one. Coverage starts thin and grows; see the approach.

## Anti-goals

- **A job silently skipped by a rule from the wrong country.** The pay floor, the work-authorisation check and
  the remote-region check are *hard stops* — they send a job to Skip and the person never sees it. A Canadian
  floor applied to a London salary, or a sponsorship rule meant for one country applied in another, loses jobs
  invisibly. This is the worst thing this project can do and the reason the middle state of approach B was
  rejected.
- **A job put in the wrong country.** This already happens; see "The hard part".
- **One country's thin week stopping the other country's publish.** The scan aborts the whole run on a small
  pool today (`src/scan/daily.mjs:132`). A deliberately thin UK pool must not take Canada down with it.
- **Canada's job descriptions starving** because a fresh country's newer jobs take the daily description budget.
- A UK user seeing a board built from Canadian assumptions — provinces, "Anywhere in Canada", CAD figures.
- Breaking the Canadian board that two people use today.

## Constraints

- No npm runtime dependencies. `node:*` and relative imports only.
- The pool is a public GitHub release asset, verified by SHA-256 against `pool-meta.json` before use, with the
  last good copy kept on a mismatch (`src/helper/pool.mjs`). Any new layout keeps that property.
- The scan runs twice a day in GitHub Actions and must stay inside its time budget. Measured on the live run of
  2026-12-10: 11,381 jobs, 14.9 MB gzipped, ~7.9 min of employer fetching, and **4,889 of 5,171 descriptions
  carried forward from yesterday's published pool** rather than re-read. That carry-forward is the budget.
- `b3spoken/scripts/public-build-check.mjs` runs on main and on every PR into it, and CLAUDE.md says not to
  weaken it. It names `b3spoken/src/helper/places.mjs` by path and treats a missing file as a failure
  (`public-build-check.mjs:33,43`). The private build's one extra feature also lives inside that same file.
- `main` is public; so is the private branch. Nothing personal in any committed file, including this one.
- Never scrape LinkedIn, Indeed or Glassdoor. Job-site listings are kept only when the employer's own board
  carries the same job.
- The existing suite stays green. Two people depend on the Canadian board while this is built.

## The hard part: a place name does not name a country

`places.mjs:14` carries this comment:

> Names shared with a big place elsewhere (Richmond, Victoria, London, Kingston, Windsor, Hamilton, Cambridge,
> Waterloo, Burlington, Delta, Mission, Hope, Surrey, Langley, Halifax...) are fine here because each part of the
> location that names another country or a US state is skipped (see `foreign()`).

The builder check measured where that holds and where it does not, and the answer is not where this design
first said it was:

- **The scan is careful.** `isCanada` leaves the ambiguous names out of its city list on purpose
  (`job.mjs:97`). Measured: `London`, `Surrey`, `Cambridge`, `London, UK`, `Reading, Berkshire`,
  `Manchester, England` all return **false** today. A bare "London" is dropped, not filed as Canadian.
- **The board is not.** `provincesOf` in `places.mjs` *does* list `london, cambridge, waterloo, windsor,
  kingston, hamilton` (ON) and `surrey, richmond, victoria, delta, langley` (BC), and only skips a part that
  names a country it knows. So the wrong-country answer lives in the province filter, not in the scan.
- **`NOT_CANADA` is leaky, and one UK city is already in the Canadian pool.** The regex
  (`job.mjs:99`) knows `uk|united kingdom|england` but not Scotland, Wales, Northern Ireland, Britain or GB.
  Measured: `isCanada('Glasgow, Scotland')`, `('Cardiff, Wales')`, `('London, GB')`, `('Great Britain')` are all
  false — fine, they are dropped — but **`isCanada('Halifax, West Yorkshire') === true`**, and `provincesOf`
  files it under Nova Scotia. A UK Halifax job is on the Canadian board today, in the wrong province. That is a
  bug that exists without this project and the first slice fixes it.

**The rule this design takes:** a job is assigned to a country only on positive evidence — a country name, a
country code, a region or county that belongs to one country only, a postcode shape, or the hiring system's own
country field where it has one. **A bare ambiguous city name assigns no country**, and a job with no country goes
to nobody's board rather than to the wrong one. Being invisible is recoverable; being wrong is not. The same rule
applies to `provincesOf`: a part that names no country resolves to a region only when the picked country is the
only one that claims that name.

**What the rule costs, measured.** `countriesOf` run over the published pool (12,071 jobs, every one of them
currently on the Canadian board) gives an empty list to **1,150 (9.5%)**, exactly one country to 10,818, and two or
more to 103. By country: Canada 10,916, United Kingdom 108; 103 name both and 5 name the UK alone. The empty
lists are mostly not bare city names but locations that name no place at all: 260 are blank, 402 are "N Locations"
(Workday's summary of a multi-site job), 254 are remote-anywhere wording ("Remote, Global", "Americas Remote",
"North America / United States"), 178 are store or site codes such as "VICTORIA STORE - 7074", and 56 are the
rest, a few of them real Canadian places the rule does not know ("Rimouski", "Mount Pearl, NL", "Moosejaw, SK").
Counted from the location string alone: `makeJob` also adds Canada when the source itself asserts it (Workday's
Canada-filtered lists, Job Bank, Apple), which covers most of the blank and "N Locations" rows in practice.
Those jobs stay on the Canadian board only while `isCanada`'s remote-anywhere branch exists, or while the source
asserts `canada: true`; once that path is retired they reach no board unless a source supplies the country itself.

## Approaches considered

**A — everything at once.** The full model change plus complete UK data before anything ships. Correct from the
first run, longest stretch with nothing usable.

**B — UK jobs first, per-country rules second.** Faster to see UK jobs, but in between a London job is scored
against a CAD floor and a Canadian citizenship regex. The scoring would be confidently wrong and the hard stops
would skip jobs silently. Rejected: it breaks the first anti-goal by design.

**C — model correct at once, data thin and self-improving. CHOSEN by the owner.** Everything in A, but UK place
data starts with the obvious regions and cities and grows, and the UK employer catalog starts near-empty and
fills through the daily discovery that already runs. Friends see real UK jobs from the ATS sources immediately;
coverage thickens over the following weeks on its own. The honest cost is that their first week is sparser than
the Canadian board is today.

**C has one dependency the owner should know about:** discovery cannot currently find a UK employer at all. It
keeps a candidate board only if that board has Canadian jobs (`discover.mjs:90,98`), and the 582 seeds it works
from are Canadian companies with no country field. "Self-improving" is true only after that gate is made
per-country and a UK seed list exists. Writing that seed list is the builder's job, not the owner's.

## What the owner decided

- **Countries are picked, several at once**, each with its own work mode and region. Not one country per build.
- **Each helper downloads only the countries it is set to.**
- **Per-country pay floor and goal, typed in. No currency conversion.** (My call, stated to him and not
  contested: the floor is a hard stop, so a converted figure drifting with the exchange rate would silently
  change which jobs he sees from one day to the next; nobody thinks in converted figures; and an FX feed is a new
  dependency and a new way to fail in a codebase with no runtime dependencies.) Note that `parsePay`
  (`tailor/match.mjs:81`) internally normalises USD to CAD at a fixed 1.37 today, so "no conversion" is a
  statement about settings, and the builder must decide what a mixed-currency score means.
- **Work authorisation is per country.** Today it is one global `workAuth` setting, so it cannot say one thing
  for one country and something different for the next. The same person can be free to work in one country and
  need sponsorship in another, and the setting must be able to say so per country, because it drives a hard stop.
  The option list is itself country-specific: the current enum is Canadian immigration vocabulary
  (`profile.mjs:5`) and the UK's categories are different ones, not translations.
- **A job in two countries at once is split into one record per country.** `dedupe` groups by company + title
  with parentheses stripped (`scan.mjs:46`, `job.mjs:127`), so "Account Executive (Toronto)" and
  "Account Executive (London)" are *one* record today, located `Toronto / London`, with
  `canada: items.some(...)`. The owner's reason for splitting them is stronger than the one this design first
  gave, and it decides the matter on its own: **country is not a label on a job, it is half of a filter pair.**
  A person picks a country *and* a work mode for that country — "remote in Canada, on-site or hybrid in the UK".
  A single record located `Toronto / London` cannot answer both halves, because remote-in-Canada and
  on-site-in-UK are two different answers about the same record. So the dedupe group is keyed by country as
  well, and each country's pool carries its own record. Same-country duplicates keep merging into `alsoAt`
  exactly as now.
  The visible cost, accepted: a multinational posting the same role in both places appears on a board set to
  both countries twice — once per country, each answering that country's filter.
- **The UK is first**, and the design must make the second country cheap.

## The shape

```
Job record        canada: true            ->  country: 'CA' | 'GB' | null
Pool              pool.json.gz            ->  kept as-is (Canada), plus pool-<CC>.json.gz per other country
                  pool-meta.json          ->  kept as-is (Canada), plus pool-meta-<CC>.json per other country
Helper            downloads the pool      ->  downloads only the picked countries, each verified as now
Setup             province + remote       ->  a list of countries, each with mode, region, pay, work auth
Place data        places.mjs (CA only)    ->  places.mjs stays, as the CA data and the registry;
                                              places-<cc>.mjs beside it, same shape
Catalog           employers.json          ->  employers carry a country; seeds too
Scoring           one floor, one authority->  the rules of the job's own country
```

Three of those rows changed after the builder check, and each change buys something:

1. **`pool.json.gz` keeps its name and keeps being Canada.** Renaming it to `pool-CA.json.gz` would have broken
   three things at once: every installed helper (`pool.mjs` hardcodes the filename), the scan's own
   description carry-forward, which fetches that exact URL (`describe.mjs:206`), and the release workflow's
   upload list. Keeping it means an older helper needs no change at all and the 4,889-description carry-forward
   keeps working. The cost is one extra asset per added country, about 15 MB per run at today's size, against a
   120-minute job budget and an 80 MB per-file ceiling — no budget is threatened.
2. **Each country gets its own meta file, not one meta listing all countries.** A combined meta would change the
   top-level shape that `pool.mjs:19-26` validates (`meta.sha256` as one 64-hex string, `meta.version === 1`),
   which is the thing that must keep working for installed helpers. One meta per pool keeps the invariant and
   the verification code identical per country.
3. **`places.mjs` is not moved or renamed.** It becomes the Canadian data *and* the registry that hands back a
   country's module. That leaves `public-build-check.mjs`'s path and its `mustNot` regex working untouched — no
   weakening of the check — and keeps the private branch's job-city feature, which lives in that same file, off
   the cherry-pick conflict path.

## What the builder decides, with my lean stated

- **Per-country description budget.** `describeMissing` sorts the whole to-do list newest-first and truncates at
  3,000 / 35 minutes (`describe.mjs:13,172`). A batch of fresh UK jobs is newer than the Canadian backlog and
  would take the budget. **My lean: allocate the budget per country in proportion to pool size, with a floor,**
  so Canada cannot be starved by a new country's first week.
- **The small-pool guard.** `pool.length < 100` aborts the run before publishing (`daily.mjs:132`). **My lean:
  guard per country, publish the countries that pass, and fail the run only when a country that had jobs
  yesterday loses most of them** — which is the thing the guard was actually protecting against.
- **`'GB'`, not `'UK'`,** as the code, since it is the ISO code and the design table already says so; the
  existing regexes spell it `uk|united kingdom|england` and need a mapping either way.
- Which UK regions and counties ship first, and how a county maps to a region the board can filter by.
- How UK right-to-work phrasings are recognised, given the Canadian regex only knows "Canadian citizen".
  Getting this wrong in the safe direction shows a job the person cannot take; the other way hides one they can.
- Whether the board shows one country at a time or all picked countries together, and how a mixed list sorts
  when the pay figures are in different currencies and must not be compared as numbers — which also means
  deciding whether `match.score` stays comparable across countries at all.
- How many postings the positive-evidence rule leaves with no country, measured on the real pool.

## Hidden work the shape table does not name

Found by the builder check, with file:line, because none of it is visible from the table above and all of it
assumes Canada:

- **A third hard stop.** `match.mjs:338` sends any remote job whose title names another region to Skip, and
  `OTHER_REGION` (`match.mjs:252`) contains `uk|united kingdom` while `THIS_REGION` is Canada/North America.
  Every "… (UK, Remote)" job is skipped for a UK user until this is per-country.
- **The pay parser has no `£`.** `CUR` (`match.mjs:82`) matches only dollar currencies and is mandatory, and the
  salary-from-text regexes in `job.mjs:55` have no `£` either. A UK posting's "£55,000 – £65,000" parses to
  nothing, so UK jobs arrive with no pay and the per-country floor never fires. Safe direction, but it makes the
  floor decorative until fixed.
- **`inProvince` returns true when it finds no province** (`jobs.mjs:40`, deliberate), so a GB job passes an
  "Ontario" filter. Every Canadian user with a province filter set would see UK jobs until `queryJobs` and
  `server.mjs:65` take a country.
- **`canadaFirst()`** (`jobs.mjs:70`) reorders a job's places to put Canadian ones first — exactly backwards for
  a UK user.
- **Job Bank runs on the user's own machine** (`jobs.mjs:13`) and is a Canadian government feed; a GB-only user
  should not be making those calls twice a day, and the "Check Job Bank now" button should not be there.
- **`e.canadaOnly`** (20 of 324 employers) force-flags a job Canadian unless `NOT_CANADA` matches, and
  `NOT_CANADA` does not match Scotland or Wales (`scan.mjs:23`).
- **Eight sources are pinned to Canada in their own query**: `amazon.mjs:33`, `apple.mjs:34`, `google.mjs:37`,
  `jobicy.mjs:31`, `remotive.mjs:11`, `remoteok.mjs:9`, `himalayas.mjs:27`, `jobbank.mjs`. Workday is worse than
  pinned: `findCanadaFacet` (`workday.mjs:22`) is a paging optimisation on the second-largest source
  (2,550 jobs), and without a GB equivalent UK Workday jobs are either missed or paged at much higher cost.
- **`country: 'CA'` is hardcoded** in the pool body and the meta (`daily.mjs:111,116`) and in the step summary.
- **The resume prints a work-authorisation line** (`profile.mjs:22`, `tailor/tailor.mjs:198`). One line, one
  resume, now two countries.
- **The application-answer prefill uses the single pay floor** (`main.mjs:646`, `apply/fields.mjs:46`).
- **`career.mjs:14`** hardcodes "where this person can realistically get hired in Canada".
- **`quality.mjs:53`**'s ATS placeholder check lists Canadian provinces and cities.
- **`importkit.mjs:30-78`** maps the old board's config onto the Canadian enum and stamps every imported job
  `canada: true`.
- **The real employer surface is bigger than the catalog.** 324 in `employers.json`, but the live run scanned
  413, and the published `report.json` carries 1,643 `knownBoards` and 355 `discovered`. "Employers carry a
  country" means tagging two memories that live inside a release asset, and deciding what an untagged
  remembered board counts as.
- **The suite encodes Canada-only behaviour**: `coverage.test.mjs:9` asserts
  `isCanada('London, England / Vancouver, WA') === false` and asserts the Workday Canada facet; `places.test.mjs`,
  `feeds.test.mjs`, `sources.test.mjs` and `job.test.mjs` carry ~86 Canada references between them.
- **The release upload is not atomic across assets** (`b3spoken-daily.yml:64`, one tag, `--clobber`). Between
  the meta upload and the pool upload a refreshing helper can see a meta whose SHA does not match the pool it
  downloads and throw. That window exists today with two assets and widens with each country.

## First slice, before any model change

Fix the live bug: `isCanada('Halifax, West Yorkshire')` returns true and the board files that job under Nova
Scotia. Extend the foreign-place vocabulary (`NOT_CANADA` in `job.mjs:99` and `COUNTRY` in `places.mjs:70`) to
know Scotland, Wales, Northern Ireland, Britain and GB, and make the ambiguous-city path require that no part of
the location names a foreign region. This is small, it is correct whether or not the rest of the project
happens, and it is the positive-evidence rule applied to the one country that exists today.
