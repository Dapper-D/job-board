# Countries: the UK first, and room for more

**Status:** built and reviewed on the branch `countries-uk` (22 commits on top of `main` at `bffffd6`, suite
594 pass / 0 fail). **Not pushed, no pull request, not released.** The owner pushes, opens any pull request,
cherry-picks onto the private branch and cuts the release.

Before this work B3spoken was Canada-only, and not by setting: a job's country was a boolean (`canada`) and the
scan threw away everything else. Now a job carries a list of countries, the scan publishes one pool per country,
the helper downloads only the countries it is set to, scoring and document tailoring use the rules of the job's
own country, and setup has a country picker where each country has its own work mode, regions, pay floor and
goal, and work-authorisation setting. The UK is the second country; the next one is data, not a rewrite.

- Design: [`../superpowers/specs/2026-12-10-countries-design.md`](../superpowers/specs/2026-12-10-countries-design.md)
- Plan: [`../superpowers/plans/2026-12-10-countries.md`](../superpowers/plans/2026-12-10-countries.md)
- Record: [`records/2026-12-11-countries-uk/ledger.md`](records/2026-12-11-countries-uk/ledger.md) — what
  happened, the measurements, and what is not measured.

## What changed, in one paragraph per layer

- **Scan.** `countriesOf(location, remote)` lists the countries a location gives *positive* evidence for. Dedupe
  keys on that list. `daily.mjs` writes `pool.json.gz` (Canada, unchanged name and shape), `pool-GB.json.gz`, and a
  meta file per country, and its small-pool guards run per country so a thin UK week cannot stop Canada
  publishing. Discovery looks for employers in every country and ships 54 UK seed employers.
- **Helper.** The profile holds `countries: [...]`; an old profile migrates into a one-entry list. The pool
  download, the board filter, the pay parser (reads pounds, always says which currency) and the hard stops all
  work per country. The board's country filter is built from the profile, never from the board's own saved view.
- **Setup.** A country picker, with each country's regions, work modes and work-authorisation choices read from
  one registry.

## Known gaps

All recorded in [`../DECISIONS.md`](../DECISIONS.md) or the ledger; none is a surprise.

- **Bare "London" reaches no board.** 66 of the 103 country-less UK postings in a bounded run, about 6% of UK
  postings. Deliberate; see the 2026-12-11 decisions.
- **Worldwide-remote jobs from the four remote feeds land Canada-only,** because each feed's own "open to Canada"
  test is Canada-pinned. Eight sources in all are pinned to Canada in their own query, and Workday's
  multi-location pass sets the old boolean without the list. These are the follow-up plan's work, scoped out here
  on purpose.
- **54 UK seed employers is a floor.** Only Greenhouse was reachable while seeding, so the Lever, Ashby, Workable
  and Personio gates are unit-tested but not exercised live.
- **On a job in two of the person's countries, prompts for negotiation and review print "not given"** for floor,
  goal and work authorisation rather than guess which country's figure applies. Conservative, weaker than ideal.

## Waiting on him

1. **Run the release workflow once by hand before any release.** Its upload step is new and has never run:
   two sequential `gh release upload --clobber` calls, first `pool/pool*.json.gz`, then
   `pool/pool-meta*.json pool/report.json`. No reviewer could test how `gh` expands those globs, because the
   sandbox has no release access. Trigger it with `workflow_dispatch` and read the upload step's output.
2. **Push the branch, open the pull request if he wants one, and merge it** — none of that has happened.
3. **Cherry-pick onto `private-job-city-address`** after the merge, never merge across, and run
   `public-build-check` in the direction that matters. `places.mjs` kept its path for exactly this reason.
4. **Cut the release.** The one gate the work named for itself (pound figures parsed before the pay stop was
   guarded) closed in Task 7; nothing else blocks it besides item 1.
5. **Decide on the follow-up plan** for the Canada-pinned sources and Workday, which is what makes worldwide-remote
   jobs show up for a UK board.
