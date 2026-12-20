# Choosing a country from the board

**Status:** built on the branch `board-country-picker`; the suite passes with no failures and the browser check
walks it end to end. **Not pushed, no pull request, not merged, not released.** The repository owner does all of
those.

Before this work the board hid its country control while only one country was in the profile, so a profile that
held just Canada showed no sign that the United Kingdom could be searched; the way in was Edit setup. The board's
filter row now carries the choice itself:

- **Country chips**, one per searched country, each with a remove button. The only remaining country's button is
  disabled and says why.
- **Add a country** picker beside the chips. A country with no stored answers opens setup's own country block
  inline, under the filter row, and nothing is saved or reloaded until it is saved; Cancel leaves the profile
  alone. The block is the same script setup uses (`public/country.js`), so there is one definition of a country's
  questions.
- **Removing a country** takes it off the board and keeps its answers in a second profile list, `setAside`.
  Adding it back restores them without asking again.
- **One region dropdown per active country**, each reading "Anywhere in <country>". A one-country board looks as
  it did.
- **Placeholder cards** above the list, and a status line naming the country, while that country's pool downloads.
  They go when the refresh ends however it ended, and they step aside on the tracked tabs.

- Design: [`../superpowers/specs/2026-12-19-board-country-picker-design.md`](../superpowers/specs/2026-12-19-board-country-picker-design.md)
- Plan: [`../superpowers/plans/2026-12-20-board-country-picker.md`](../superpowers/plans/2026-12-20-board-country-picker.md)

## What changed, by layer

- **`profile.mjs`** keeps the `setAside` list alongside `countries`.
- **`server.mjs`** reads `country` on `GET /api/jobs` as a comma list and `region` as one code or a JSON map of
  one region per country, keeping the old single-region and `?province=` forms working. The design first said no
  server change was needed; that was wrong, and the design now says so.
- **`cleanSettings`** gained a validated `regions` field so the saved view can hold a region per country. A view
  saved in the old shape (`country`, `region`) loads as that region on that country and "anywhere" on the other.
- **`app.js`** replaces the single country select and region dropdown with the chips, the add picker, and one
  region dropdown per country; `boardCountry()` is gone.
- **`main.mjs` and `pool.mjs`** report which country's pool is being fetched, so the status line and the
  placeholders can name it.

## Checked

- The test suite, the public-build check and the docs privacy check.
- `b3spoken/scripts/setup-ui-check.mjs`, the dev-only Playwright script (`node scripts/setup-ui-check.mjs`,
  optionally `--shots <folder>`), drives the real helper in a browser. It covers the chips and their disabled
  remove, add and remove with the answers coming back and no block, the inline block with Cancel and Save, the job
  count not moving while the block is open, one region dropdown per country, the old saved-view shape, the
  placeholders and their reduced-motion and tracked-tab cases, and a country saved while its pool cannot be
  fetched (it stays in the profile, the problem line shows, no placeholder is left). It is never run in CI.

## Not verified

- The script uses a stand-in for the pool download; it has not been run against the live `job-pool` release.
- Only Chromium was driven.
- A person upgrading from the previous release sees their saved view migrate; that migration is tested in the
  suite and in the script, not on a real upgraded install.
