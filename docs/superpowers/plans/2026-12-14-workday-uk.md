# Workday per-country pass Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run one paged Workday pass per country a board offers, instead of one Canada-only pass, so the 636 UK jobs behind 18 boards' United Kingdom facets reach the pool.

**Architecture:** `findCanadaFacet` becomes `facetFor(facets, country)` over a per-country label vocabulary. `fetchJobs` runs a paged pass for each country the board offers a facet for, tags each pass's results with that country, and merges passes by job id taking the union of countries. Boards offering no facet for a picked country keep today's unfiltered-plus-capped-lookups path unchanged.

**Tech Stack:** Node 22 ESM, `node:*` only, `node:test` + `node:assert/strict`. No npm runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-12-14-workday-uk-design.md`

## Global Constraints

- No npm runtime dependencies. Runtime code imports `node:*` and relative paths only.
- Every branch of this repository is public. No personal detail in any committed file, including fixtures.
- Country codes are ISO 3166-1 alpha-2, uppercase: `'CA'`, `'GB'`. Never `'UK'` as a code — `"UK"` appears only as a Workday facet *label*.
- One second between requests to a Workday host; `request`'s `gapMs: 1000` already enforces it. Detail lookups keep `gapMs: 500`.
- `MAX_PAGES = 100`, `PAGE = 20`, `MAX_DETAILS = 150` — do not change these in this plan. Three boards are already truncated at 2,000 (Accenture, Nvidia, Walmart Canada); the design says measure before moving the ceiling.
- **The country flag must stay exactly as sound as today's.** `canada: true` is set because Workday did the filtering, which is what makes an "N Locations" job trustworthy without opening it. 780 live jobs rely on it.
- A pass's country is **added** to what `countriesOf(location)` finds, never substituted for it.
- The existing suite stays green. It is at 605 pass / 0 fail on the branch this builds on.
- Run before any commit: `cd b3spoken && npm test`, `node b3spoken/scripts/public-build-check.mjs`, `node b3spoken/scripts/docs-privacy-check.mjs`.
- Commit after each task. **Do not push and do not open a pull request** — the owner does both himself.

## Review Focus

Five failure modes the spec implies that no task's happy path exercises. Each has its test named in the task that owns it.

1. **A requisition returned by two passes.** Same `nativeId`, so same `id`; `scanEmployers` keeps the first copy per id, so a naive implementation loses the second country silently. (Task 3)
2. **A board whose second-country facet is on a different parameter.** One board is in this shape and has no Canada facet at all. A lookup that only searches Canada's parameter misses it. (Task 2)
3. **Canadian output changing.** Every existing Canada-only board must produce byte-identical jobs, flags included. (Tasks 1, 3)
4. **A facet label that matches the vocabulary but is not a country.** A site or region facet whose whole label is `"UK"` would start a bogus pass. (Task 2)
5. **A board at the 2,000 paging ceiling.** Accenture's UK pass alone is 14 pages and its unfiltered board is already truncated; a faceted pass must page independently of that truncation. (Task 3)

---

### Task 1: `makeJob` takes the country a hiring system reports

**Files:**
- Modify: `b3spoken/src/scan/job.mjs` (`makeJob`)
- Test: `b3spoken/test/job.test.mjs`

**Interfaces:**
- Produces: `makeJob({ …, country })` — a single ISO code meaning *the hiring system's own list said this job is in this country*. It is unioned with `countriesOf(location, isRemote)`, sorted and deduped, exactly as `canada: true` behaves today. `canada: true` keeps working and is equivalent to `country: 'CA'`. The existing `countries` array parameter is unchanged and still replaces the lookup outright.

Why this task exists: `makeJob`'s `countries` array *replaces* `countriesOf`'s answer, but the spec requires a pass's country to be **added** to it. Rather than make every source compute the union itself, `makeJob` gains the general form. The other seven Canada-pinned sources will use it when their turn comes.

- [ ] **Step 1: Write the failing tests**

```js
test('a country reported by the hiring system is added to what the location says', () => {
  const j = makeJob({ source: 'workday', company: 'Acme', nativeId: 'R1', title: 'Engineer',
    url: 'https://x.wd3.myworkdayjobs.com/s/job/R1', location: 'Toronto, ON', country: 'GB' });
  assert.deepEqual(j.countries, ['CA', 'GB']);
});
test('country and canada:true agree', () => {
  const base = { source: 'workday', company: 'Acme', nativeId: 'R2', title: 'Engineer',
    url: 'https://x.wd3.myworkdayjobs.com/s/job/R2', location: '3 Locations' };
  assert.deepEqual(makeJob({ ...base, country: 'CA' }).countries, makeJob({ ...base, canada: true }).countries);
  assert.equal(makeJob({ ...base, country: 'CA' }).canada, true);
});
test('a reported country survives a location that names nowhere', () => {
  const j = makeJob({ source: 'workday', company: 'Acme', nativeId: 'R3', title: 'Engineer',
    url: 'https://x.wd3.myworkdayjobs.com/s/job/R3', location: '3 Locations', country: 'GB' });
  assert.deepEqual(j.countries, ['GB']);
  assert.equal(j.canada, false);
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd b3spoken && node --test test/job.test.mjs`
Expected: FAIL — `country` is ignored, so the first test gives `['CA']`.

- [ ] **Step 3: Add `country` to `makeJob` in `b3spoken/src/scan/job.mjs`**

Fold it into the existing `countryList` expression rather than adding a branch beside it: an explicit `countries` array still wins outright; otherwise the union of `countriesOf(loc, isRemote)` with `country` (when given) and `'CA'` (when `canada === true`). Keep the comment above that line true.

- [ ] **Step 4: Run the suite**

Run: `cd b3spoken && npm test`
Expected: PASS, 605 plus the new tests, 0 fail. Any existing failure here means `canada: true` changed meaning — stop and report rather than editing the assertion.

- [ ] **Step 5: Commit**

```bash
git add b3spoken/src/scan/job.mjs b3spoken/test/job.test.mjs
git commit -m "makeJob takes the country a hiring system reports, not only Canada"
```

---

### Task 2: `facetFor(facets, country)` over a label vocabulary

**Files:**
- Modify: `b3spoken/src/scan/sources/workday.mjs`
- Modify: `b3spoken/test/sources.test.mjs` (the existing `findCanadaFacet` assertion)
- Modify: `b3spoken/test/fixtures/workday.json` — add a United Kingdom value to its facet list
- Create: `b3spoken/test/fixtures/workday-uk-short.json` (the facet labelled `"UK"`), `workday-uk-twoparams.json` (that label on two parameters), `workday-uk-decoy.json` (a value labelled `"UK Operations"`, which must not match)
- Test: `b3spoken/test/sources.test.mjs`

**Interfaces:**
- Consumes: nothing from Task 1.
- Produces:
  - `export const FACET_LABELS = { CA: /…/, GB: /…/ }` — whole-string, case-insensitive patterns for the labels Workday boards use. `CA` keeps today's exact vocabulary: `canada`, `can`, optionally suffixed `(ca)` or `(can)`. `GB` accepts `united kingdom`, `uk`, `u.k.`, `great britain`, `gb`, `england`, optionally suffixed `(gb)` or `(gbr)`.
  - `export function facetFor(facets, country, { preferParam = null } = {})` → `{ param, id } | null`. Walks the nested facet list as `findCanadaFacet` does. When `preferParam` is given, a match on that parameter wins over a match elsewhere.
  - `findCanadaFacet(facets)` stays exported as `facetFor(facets, 'CA')` so nothing outside this file breaks.

- [ ] **Step 1: Write the failing tests**

```js
test('facetFor finds each country by its own labels', () => {
  const f = json('workday.json').facets;
  assert.deepEqual(facetFor(f, 'CA'), { param: 'locationHierarchy1', id: 'ca9' });
  assert.ok(facetFor(f, 'GB'));
});
test('facetFor accepts the short label a real board uses', () => {
  // the one board labelling it "UK" rather than "United Kingdom"
  assert.ok(facetFor(json('workday-uk-short.json').facets, 'GB'));
});
test('facetFor prefers the parameter that already carries a country', () => {
  // a fixture with "UK" on both locationHierarchy1 and an unrelated parameter
  assert.equal(facetFor(json('workday-uk-twoparams.json').facets, 'GB',
    { preferParam: 'locationHierarchy1' }).param, 'locationHierarchy1');
});
test('facetFor matches a whole label, never a fragment', () => {
  // a facet value labelled "UK Operations" must not match GB
  assert.equal(facetFor(json('workday-uk-decoy.json').facets, 'GB'), null);
});
test('findCanadaFacet still answers as it did', () => {
  assert.deepEqual(findCanadaFacet(json('workday.json').facets), { param: 'locationHierarchy1', id: 'ca9' });
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd b3spoken && node --test test/sources.test.mjs`
Expected: FAIL — `facetFor` is not exported.

- [ ] **Step 3: Implement the vocabulary and `facetFor` in `b3spoken/src/scan/sources/workday.mjs`**

Keep the existing recursive walk; it already handles the nesting and the `facetParameter` inheritance. The only additions are the country argument, the `preferParam` preference (collect matches, return the preferred parameter's if present), and the vocabulary. Leave `findCanadaFacet`'s behaviour identical — it is what `scan.mjs` and the existing test rely on.

- [ ] **Step 4: Run the suite**

Run: `cd b3spoken && npm test`
Expected: PASS, 0 fail.

- [ ] **Step 5: Commit**

```bash
git add b3spoken/src/scan/sources/workday.mjs b3spoken/test/sources.test.mjs b3spoken/test/fixtures
git commit -m "find a Workday location facet for any country, not only Canada"
```

---

### Task 3: One paged pass per country the board offers

The core of the change, and where Review Focus 1, 3 and 5 live.

**Files:**
- Modify: `b3spoken/src/scan/sources/workday.mjs` (`parse`, `fetchJobs`)
- Test: `b3spoken/test/sources.test.mjs`

**Interfaces:**
- Consumes: `makeJob`'s `country` (Task 1), `facetFor` and `FACET_LABELS` (Task 2).
- Produces:
  - `parse(data, target, now, { country })` — tags every job with `country` via `makeJob`. The old `{ canada }` option keeps working for one release; a caller passing `canada: true` behaves as `country: 'CA'`.
  - `fetchJobs(target, { countries = Object.keys(FACET_LABELS) } = {})` — for each country in `countries` that the board offers a facet for, runs its own paged pass and tags those results. When at least one requested country has **no** facet, the existing unfiltered pass and its capped detail lookups run as well. Results from all passes are merged by `id`, taking the union of `countries` and keeping the first copy's other fields.

- [ ] **Step 1: Write the failing tests**

Drive `fetchJobs` with an injected fetcher rather than the network; `request` is module-scoped, so take the same approach the task's implementer finds in `discover.mjs`, which accepts an injected `get`.

```js
test('a requisition in two country passes comes out once, carrying both', async () => {
  // CA pass and GB pass both return nativeId R1
  assert.equal(jobs.filter(j => j.nativeId === 'R1' || j.id.endsWith(':R1')).length, 1);
  assert.deepEqual(jobs.find(j => j.id.endsWith(':R1')).countries, ['CA', 'GB']);
});
test('a Canada-only board produces exactly what it produces today', async () => {
  // no GB facet in the fixture: assert the full job list deep-equals the pre-change output
});
test('a board with a UK facet and no Canada facet still runs the unfiltered pass', async () => {
  // asserts both that GB jobs appear and that the unfiltered pass was requested
});
test('each faceted pass pages independently of the unfiltered board size', async () => {
  // a facet total of 40 pages its own 2 pages even when the unfiltered total is at the 2000 ceiling
});
test('a country the board has no facet for starts no pass', async () => {
  // assert the requested facet sets, so a missing facet means no extra request
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd b3spoken && node --test test/sources.test.mjs`
Expected: FAIL — `fetchJobs` takes no options and runs one Canada pass.

- [ ] **Step 3: Implement the per-country passes and the merge**

The paging loop already exists; it becomes a function of `(facets, country)` called once per offered country. The merge is a `Map` keyed by `id`: first copy wins for every field except `countries`, which is the sorted union, with `canada` recomputed from it so the boolean and the list cannot disagree.
A board offering a facet for every requested country skips the unfiltered pass entirely — that is today's behaviour for Canada, generalised.

- [ ] **Step 4: Run the suite**

Run: `cd b3spoken && npm test`
Expected: PASS, 0 fail.

- [ ] **Step 5: Commit**

```bash
git add b3spoken/src/scan/sources/workday.mjs b3spoken/test/sources.test.mjs
git commit -m "run a Workday pass per country the board offers, merging by requisition"
```

---

### Task 4: `scanEmployers` tells a source which countries to scan

**Files:**
- Modify: `b3spoken/src/scan/scan.mjs`
- Test: `b3spoken/test/scan.test.mjs`

**Interfaces:**
- Consumes: `fetchJobs(target, { countries })` (Task 3).
- Produces: `scanEmployers` calls `src.fetchJobs({ name: e.name, ...e.target }, { countries })`. A source whose `fetchJobs` takes one argument ignores the second and behaves exactly as now.

The design's one interface decision: an options object alongside the target, so the other 34 sources need no change and the seven other pinned sources inherit the shape.

- [ ] **Step 1: Write the failing test**

```js
test('a source is told which countries the scan is building for', async () => {
  // a stub source recording its second argument; scanEmployers(…, { countries: ['CA','GB'] })
  assert.deepEqual(seen, { countries: ['CA', 'GB'] });
});
test('a source that ignores the second argument is unaffected', async () => {
  // a stub whose fetchJobs takes only (target) still returns its jobs
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd b3spoken && node --test test/scan.test.mjs`
Expected: FAIL — `fetchJobs` is called with one argument.

- [ ] **Step 3: Pass the options object in `b3spoken/src/scan/scan.mjs`**

- [ ] **Step 4: Run the suite**

Run: `cd b3spoken && npm test`
Expected: PASS, 0 fail.

- [ ] **Step 5: Commit**

```bash
git add b3spoken/src/scan/scan.mjs b3spoken/test/scan.test.mjs
git commit -m "tell a source which countries the scan is building for"
```

---

### Task 5: Document the source, then measure it

**Files:**
- Modify: `b3spoken/SOURCES.md`
- Modify: `docs/STATE.md`, `docs/DECISIONS.md`, `docs/work/`

- [ ] **Step 1: Update `SOURCES.md`'s Workday row**

It currently says *"we use its Canada filter when it has one"*. It now uses each country's filter where the board offers one, and the unfiltered pass only where a requested country has none. Keep the one-second pacing note.

- [ ] **Step 2: Record the decisions and the work**

In `DECISIONS.md`, in that file's own format with a cost-if-wrong on each: approach B over A′ with the measured 40 seconds against 182 seconds, 0 jobs stranded against 36; and one requisition under two facets being one job with both countries. Add a `docs/work/` page following the convention of the pages already there, linking this plan and the design, and update `docs/STATE.md`'s in-flight section.

- [ ] **Step 3: Run all three checks**

Run: `cd b3spoken && npm test`, `node b3spoken/scripts/public-build-check.mjs`, `node b3spoken/scripts/docs-privacy-check.mjs`
Expected: all pass.

- [ ] **Step 4: Measure the result against the live boards**

The sandbox cannot reach `*.myworkdayjobs.com` — its egress policy answers HTTP 403 — so this runs in Actions, as the spike did. Report UK jobs reaching the pool, the extra wall time Workday now costs, and whether any board newly hits the 2,000 ceiling. The expectation to check against: **636 UK jobs, about 40 extra pages**.

- [ ] **Step 5: Commit, then stop**

The owner pushes, merges, cherry-picks and releases. Do none of those.
