# Choosing a country from the board

Status: drafted 2026-12-19; the owner's answers from the builder check folded in 2026-12-20,
and the region filter settled the same day after he reviewed the mockups. Awaiting his
approval.

## Intent, and why

B3spoken ships two countries but shows one. After 0.1.23 a person's profile migrates into a single
Canadian entry, and `drawCountries` in `public/app.js` hides the board's country `<select>` while fewer
than two countries are in the profile. So the board looks exactly as it did before the release, the UK
pool is never downloaded, and nothing in the app says a second country exists. The picker is real, but it
is in Edit setup, and only someone who read the changelog would go looking for it.

The fix the owner asked for: put the choice in the board's own filter row, beside the region and remote
filters. Pick Canada and the UK there, the board populates, and the region filter beside it then offers
that country's regions — "Anywhere in the UK" the way it says "Anywhere in Canada" today.

His constraint, in his words: do not change the structure or functionality of the board too much.

## Goals

1. A person who has only ever had Canada can turn the UK on without leaving the board.
2. The filter row keeps its place, its search box and its remote, match, sort and age controls. The
   country and region controls change: a native
   `<select>` cannot carry a remove button per option, and the owner asked for one (2026-12-20), so the
   country control becomes a field of chips — `Canada ×` `United Kingdom ×` — with the add-a-country
   picker beside it. Everything else in the row stays where it is.
3. A country turned on this way is a real country in the profile — its jobs are downloaded, scored and
   tailored for exactly as if it had been set up in Edit setup.
4. The wait after turning one on is visible, not a frozen screen.
5. A country can be taken off the board without going to Edit setup, and taking it off does not cost its
   answers.

## Non-goals

- Changing what the region, remote, match, sort or age filters do.
- A third country. The work is shaped so a third needs a `FACET_LABELS`-style data entry, not a UI change,
  but nothing here adds one.
- Moving or redesigning Edit setup. It keeps collecting the same answers for the same countries; this adds
  a second door to the same room.
- Changing how a job is scored, how documents are tailored, or how pay is judged.

## Anti-goals — what would make this a failure even if it worked

- **A country in the profile that the person did not knowingly turn on.** Every country carries a work
  mode, a pay floor, a work-authorisation answer and a resume line. A country added silently would apply
  answers nobody gave to documents the person sends to employers.
- **A board that looks empty or broken while the new pool downloads.** The UK pool is about 3.5 MB and the
  jobs must be scored after it lands. Without feedback that reads as "B3spoken found nothing in the UK".
- **Removing a country throwing away answers the person typed.** The pay floor, the regions, the
  work-authorisation answer and the resume line are theirs, and the × is one click.
- **Two definitions of what a country asks for.** If the board hand-rolls its own version of the country
  fields, the next country — or the next field — has to be added in two places, and one of them will be
  missed.

## Constraints

- No npm runtime dependencies. Runtime code imports `node:*` and relative paths only. The browser scripts
  are plain `<script defer>` files, not modules.
- The page's CSP is `script-src 'self'`, so any new script must be served from the helper's own static map
  (`STATIC` in `server.mjs`) and listed in the two HTML pages.
- Every branch of this repository is public: no personal detail in any committed file, including fixtures.
- `DECISIONS.md`, 2026-12-11: **pay floor and goal are per country, typed in, with no currency conversion.**
  A figure is only compared with a floor in its own currency. This work does not change that.
- The existing suite stays green.

## Approaches

**A — the country block lives on the board, shared with setup. Chosen.**
`setup.js` already builds one country's fields in `countryBlock(m)` from `/api/countries`, fills them in
`fillCountry(e)` and reads them back in `readCountry(code)`. Those three move into a new shared script that
both pages load, the way `roles.js` is already shared between setup's last step and the board's role-ideas
pop-up. The board renders the identical block under the filter row and saves through `PUT /api/profile`,
which already exists.

*Trade-off:* a fourth served file and an entry in the static map, and `setup.js` loses three functions to a
file it now depends on. Paid once, and `roles.js` is the precedent for exactly this.

**B — the board sends the person to Edit setup and brings them back.** The dropdown lists every country;
picking one that is not in the profile jumps to `/setup` scrolled to that country's block, and returns on
save. No new UI, nothing shared, the smallest possible diff.

*Trade-off:* it is a page change, which is the thing the owner asked to avoid, and it is the slower path —
the opposite of what he wanted.

**C — hand-write a trimmed five-field panel inside `app.js`. Dropped.** Quickest to type and the direct
route to the second anti-goal above: the country's fields would exist in two places.

The owner picked **A** on 2026-12-19.

## How it behaves

**The control.** The country `<select>` at the head of the filter row becomes a field of chips, one per
country in the profile, each with a remove button: `Canada ×` `United Kingdom ×`. Beside them sits a
picker offering the countries `/api/countries` knows that the profile does not hold. The rest of the row
is untouched.

**One region dropdown per active country,** in the chips' order. The single region `<select>` the board has
today shows one country's regions, chosen by `boardCountry()` — the country filter's value, or the only
country when there is one — and hides itself entirely when several countries are active and none is
chosen (`drawRegions`: "with several countries and none chosen there is no one list of regions"). The
chips remove the control that answered that question, so the model goes with it: each active country gets
its own region dropdown, defaulting to "Anywhere in <country>", and the board shows the union. Canada set
to Ontario and the UK left on anywhere means Ontario jobs and all UK jobs, in one list.

A one-country board is unchanged: one country, one dropdown reading "Anywhere in Canada", exactly as now.
The second dropdown exists only once a second country does.

**This needed a small server change, which the first draft of this document wrongly ruled out.** `queryJobs`
in `jobs.mjs` already accepts `country` as one code or several and `region` as "one code or a list (for the
first country), or `{ CA: [...], GB: [...] }`", and `inRegion` already refuses to match across countries — its
comment says the generosity "must not cross countries, or UK jobs would pass an Ontario filter" — so Ontario
and Scotland coexist in one query without leaking into each other. But the `GET /api/jobs` route that builds
`queryJobs`' arguments from the query string took one country and one region string, so it could not carry a
per-country choice. `server.mjs` now reads `country` as a comma list and `region` as either one code (for the
first country) or a JSON map of one region per country, and still honours the old single-region and
`?province=` forms. Likewise `cleanSettings` gained a validated `regions` field, because the saved view had
nowhere to keep a per-country choice; an old view's `country` and `region` still load, as that country's entry.

**`boardCountry()` goes away,** and its three readers change with it: the query sends every active country
with a region map, `drawRegions` becomes one draw per country, and the saved view stores a region per
country instead of a single country plus a single region. An old saved view carrying a country and a
region migrates to that country's entry in the map; one carrying a country and no region becomes that
country's "anywhere".

**Picking one not in the profile** opens that country's block, rendered by the shared script, directly
under the filter row. The job list below it does not change until the block is saved — the owner's call:
the jobs for a country whose answers do not exist yet would have to be re-scored the moment they did.
Cancelling returns the dropdown to its previous value and leaves the profile untouched.

**Saving the block** PUTs the profile with the new country appended, then triggers the same `refresh()` the
Refresh button uses. That one call already downloads each picked country's pool, reloads, re-merges and
scores ahead, because it reads `pickedCountries()` — nothing new is needed for the work itself.

**Removing a country** (the ×) takes it out of the active list and off the board, and keeps its answers.
The owner chose this on 2026-12-20 over forgetting them: switching a country off for a week and back on
should not cost re-entering a pay floor and a work-authorisation answer. So the profile grows a second
list holding the full entries of countries that are not currently active. Nothing that reads a country
changes: `countryIn`, `boardFilterOf`, `rulesFor`, the pool download and the Job Bank check all keep
reading `countries`, which still means "the countries I am searching". `cleanProfile` cleans the second
list with the same `cleanCountry`, and a code may appear in one list or the other, never both. A profile
without the second list reads as an empty one, which is the whole migration.

Re-adding a country whose answers are in that second list moves the entry back and does **not** show the
block — that is the point of keeping them. Only a country with no stored answers opens the block.

**The last country cannot be removed.** Setup already refuses to save with none picked, and a board with
no countries has nothing to show, so the × on the only remaining country is disabled and says why.

**The wait** is two things, the owner's choice of 2026-12-20:

1. **Skeleton cards.** While the new country's pool downloads and its jobs are scored, the job-list area
   fills with placeholder cards that pulse, replaced by real cards as they arrive. They stay inside the
   list area so the filter row never moves. `app.css` already turns animation off under
   `prefers-reduced-motion`, and the skeletons must sit inside that guard.
2. **A status line that names what it is doing.** `refresh()` already sets `state.refreshing`, and the
   header already polls and shows "Updating jobs…" while it is true. That line should say which country
   it is fetching instead, which needs one additive field on `/api/status` — a small backend change,
   with its own test.

## Decisions already made, and by whom

- **Blocking until saved** — the owner, 2026-12-19.
- **The existing status line carries the progress** — my call. He asked for "an animation of sorts"; the
  header already has a live status line driven by a poll that exists, and a second progress mechanism in
  the same header would be the structure change he asked to avoid.
- **No currency conversion, and no converted suggestion either** — my call, and a change from what I
  proposed to him mid-conversation. I had offered to pre-fill the UK pay fields with a figure converted
  from the Canadian ones. It is unnecessary: `countryBlock` already carries UK placeholders (`30000` for
  the floor, `50000` for the goal) against Canada's `35` and `100000`. Building a conversion to produce a
  suggestion the code already shows would add machinery against a written decision for no gain. Measured
  on the live pools the same day: 26% of Canadian jobs state pay, against 10% of UK jobs, and under 4% of
  UK jobs state a parseable yearly figure — so a UK pay floor screens very little either way today.
- **Saving reads a fresh profile, appends the country, and PUTs the whole object** — my call, from the
  builder check. `PUT /api/profile` runs `cleanProfile` over what it is given and overwrites the file, and
  the board holds only its own `GET` copy, so a partial or stale PUT would quietly drop the setup-only
  fields.
- **The block's rules are setup's rules** — my call. Setup requires only that at least one country is
  picked (`setup.js`: "Pick at least one country to search"); work authorisation and pay may be left
  blank. The board is not stricter: filling the block is the knowing act, and a blank field there is the
  same choice it is in setup.
- **The shared file takes the field helpers and the label tables with it** — my call. `countryBlock`
  depends on `el`, `select`, `field`, `amount`, `cid`, `csv`, `MODE_LABEL`, `AUTH_LABEL` and `AUTH_HINT`;
  copies left behind in `setup.js` would be the second definition this design exists to avoid.
- **A failed download after a successful save leaves the country in the profile** — my call. The existing
  problem line explains it and Refresh retries. A refresh already running answers "already refreshing";
  the board shows the busy line rather than queueing a second one.
- **After saving, the new country's own region dropdown appears, set to anywhere in it** — my call. (This
  replaces an earlier line about selecting the new country in a single country filter, which the
  one-dropdown-per-country decision below it made obsolete.)
- **A country added from the board is a full country** — follows from the third anti-goal. There is no
  lightweight or provisional country entry; `cleanProfile` would accept one (`cleanCountry` defaults the
  mode to "any" and the regions to none), and that is exactly the silent-answers failure above.

## What is left to the builder

- The wording of the dropdown's options, and how a not-yet-set-up country is marked.
- Where the block sits and how it is dismissed — inline under the filter row is the shape; the markup is
  the builder's.
- How much the status line says during a first fetch, within what `/api/status` already carries.
- Whether the shared script exposes one object or three functions, following `roles.js`'s
  `window.rolePicker = { draw }`.
- The chips' markup, and how the add-a-country picker is presented beside them.
- Whether the region dropdowns carry a visible country label or rely on their "Anywhere in <country>"
  default to say which is which. The mockups rely on the default.
- Whether the chips move to their own line above the filters if the row wraps too hard with two countries.
- What the second list in the profile is called, and whether re-adding moves the entry or copies it.
- How many skeleton cards are drawn, and whether their count comes from the country's expected job count
  or is fixed.
- What the block does with a country whose `/api/countries` entry is missing a currency or an
  authorisation list. `countriesPayload` already warns once about that case; the block should not render
  something broken.
