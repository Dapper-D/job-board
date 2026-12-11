# Countries (UK first) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Canada-only boolean with a per-country model, so one build serves a person who picks several countries, each with its own work mode, region, pay floor and work authorisation, and each helper downloads only the countries it is set to.

**Architecture:** `countries: string[]` replaces `canada` as the truth on a job record, holding every country the location gives positive evidence for. The scan writes one pool file per country; `pool.json.gz` keeps its name and keeps being Canada, so installed helpers need no change, and the CA pool keeps writing `canada: true` alongside `country` for the same reason. Place data, pay floors, work authorisation and the remote-region stop become per-country lookups behind one registry in `places.mjs`, which does not move.

**Tech Stack:** Node 20+ ESM, `node:*` only, `node:test` + `node:assert/strict`. No npm runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-12-10-countries-design.md`

**Out of scope, deliberately — a follow-up plan:** the eight Canada-pinned feed sources (`amazon.mjs:33`, `apple.mjs:34`, `google.mjs:37`, `jobicy.mjs:31`, `remotive.mjs:11`, `remoteok.mjs:9`, `himalayas.mjs:27`, `jobbank.mjs`), the Workday GB facet (`workday.mjs:22`), and widening the UK employer catalog beyond the seed list in Task 11. Those are coverage work on top of a finished model. At the end of this plan a GB user has a correct, correctly-filtered, correctly-scored board; Task 11 is what puts jobs on it.

## Global Constraints

- No npm runtime dependencies. Runtime code imports `node:*` and relative paths only.
- Every branch of this repository is public. No personal detail in any committed file, including tests and fixtures.
- `b3spoken/scripts/public-build-check.mjs` must keep passing unchanged. Do not move, rename or restructure `b3spoken/src/helper/places.mjs` — it is named by path at `public-build-check.mjs:33` and a missing file is a failure at `:43`. The private build's job-city feature lives in that same file.
- `b3spoken/scripts/docs-privacy-check.mjs` must pass after any documentation change.
- Country codes are ISO 3166-1 alpha-2, uppercase: `'CA'`, `'GB'`. Never `'UK'`.
- A job carries `countries: string[]` — every country it has positive evidence for, sorted, possibly empty. An
  empty list means nobody's board. A bare ambiguous city name contributes nothing. **This replaces the single
  `country` field the spec's shape table sketches; see ruling R1 in the ledger — 96 jobs in the live pool name
  both Canada and the UK, and a single-valued field would drop every one of them from both boards.**
- Pay floors and goals are typed in per country and never converted between currencies.
- The published pool keeps these invariants: `meta.version === 1`, `meta.sha256` a 64-hex string of the gzip, `meta.bytes` its exact length, `pool.version === 1`, `pool.jobs` an array. `checkPool` is not loosened.
- Run before any commit: `cd b3spoken && npm test`, then `node b3spoken/scripts/public-build-check.mjs`, then `node b3spoken/scripts/docs-privacy-check.mjs`.
- **Ledger R20 — the suite's baseline is red from Task 6 to Task 10.** Task 6 removes `cleanProfile`'s old
  top-level keys while Tasks 7, 9 and 10 still own their readers, so 8 tests fail in between. Those 8 are
  listed in the ledger and are the *only* permitted failures: adding a ninth is an Important finding. A derived
  top-level shim was considered and rejected — it would apply a Canadian pay floor and work-authorisation
  answer to a UK job, which is the spec's worst anti-goal. **Task 10 does not close until the suite is green
  again.**
- Commit after each task. Do not push, and do not open a pull request; the owner does both.

## Review Focus

Five things the spec requires that no task's own happy path exercises. Each has its test named in the task that owns the code.

1. **A person upgrading from 0.1.22 with an old `profile.json`** — province + remote + workAuth, no `countries`. Must land on a CA-only profile with the same filters, not an empty one. (Task 6)
2. **An installed 0.1.22 helper meeting the new published pool** — must keep working unchanged, because `pool.json.gz` is still CA and still carries `canada: true`. (Task 8)
3. **A job whose `countries` is empty** — must appear on no board, be counted in no country's pool, and not crash the scorer or the board. A job with *two* countries must appear on both. (Tasks 2, 8, 9)
4. **A GB job reaching a CA-only user's board** through a filter that returns true when it finds nothing (`inProvince`, `jobs.mjs:40`). (Task 9)
5. **A pay figure in a currency the job's country does not use** — a `£` job scored against a CAD floor, or a USD-converted figure compared to a GBP floor. The floor is a hard stop; a wrong comparison hides jobs silently. (Tasks 5, 7)

---

### Task 1: Foreign-place vocabulary — the Halifax bug

Ships on its own and is correct whether or not the rest of this plan happens. `isCanada('Halifax, West Yorkshire')` returns `true` today and the board files that job under Nova Scotia.

**Files:**
- Modify: `b3spoken/src/scan/job.mjs:99` (`NOT_CANADA`)
- Modify: `b3spoken/src/helper/places.mjs:70` (`COUNTRY`)
- Test: `b3spoken/test/job.test.mjs`, `b3spoken/test/places.test.mjs`

**Interfaces:**
- Consumes: nothing.
- Produces: `NOT_CANADA` and `COUNTRY` both recognise `scotland`, `wales`, `northern ireland`, `britain`, `great britain`, `gb`. No signature changes.

- [ ] **Step 1: Write the failing tests**

```js
// test/job.test.mjs
test('UK places outside England are not Canada', () => {
  for (const loc of ['Halifax, West Yorkshire', 'Glasgow, Scotland', 'Cardiff, Wales',
                     'Belfast, Northern Ireland', 'London, GB', 'Bristol, Great Britain'])
    assert.equal(isCanada(loc, false), false, loc);
});
test('Canadian places with UK-shared names still are Canada', () => {
  for (const loc of ['Halifax, NS', 'Halifax, Nova Scotia', 'London, ON', 'Toronto, Canada'])
    assert.equal(isCanada(loc, false), true, loc);
});

// test/places.test.mjs
test('a UK location resolves to no province', () => {
  for (const loc of ['Halifax, West Yorkshire', 'Surrey, GB', 'Richmond, Greater London'])
    assert.equal(provincesOf(loc).size, 0, loc);
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd b3spoken && node --test test/job.test.mjs test/places.test.mjs`
Expected: FAIL — `'Halifax, West Yorkshire'` is `true`, and `provincesOf` returns `Set {'NS'}`.

- [ ] **Step 3: Extend both regexes**

Add `scotland|wales|northern ireland|britain|great britain|gb` to the alternation in `NOT_CANADA` (`job.mjs:99`) and in `COUNTRY` (`places.mjs:70`). `gb` is two letters and must not match inside a word — the existing `\b…\b` wrapper handles that; check it does not fire on `GB` as a storage unit by asserting `isCanada('Toronto, Canada — 16GB RAM role')` is still `true`.
Add `west yorkshire|greater london|greater manchester` to `COUNTRY` as well: a UK location naming only a county and a city must be skipped by `provincesOf`, and a county is the positive evidence that it is British. Keep the list to counties that exist in one country only.

- [ ] **Step 4: Run the full suite**

Run: `cd b3spoken && npm test`
Expected: PASS. If `coverage.test.mjs:9`'s `isCanada('London, England / Vancouver, WA') === false` still passes, the change is behaviour-compatible.

- [ ] **Step 5: Commit**

```bash
git add b3spoken/src/scan/job.mjs b3spoken/src/helper/places.mjs b3spoken/test/job.test.mjs b3spoken/test/places.test.mjs
git commit -m "fix: a UK Halifax is no longer a Canadian job in Nova Scotia"
```

---

### Task 2: `countriesOf` — positive evidence, on the job record

**Files:**
- Create: `b3spoken/src/scan/country.mjs`
- Modify: `b3spoken/src/scan/job.mjs` (`makeJob`, keep `isCanada` as a thin wrapper over `countriesOf`)
- Test: `b3spoken/test/country.test.mjs`

**Interfaces:**
- Consumes: Task 1's widened vocabulary.
- Produces:
  - `export const COUNTRIES = ['CA', 'GB']` — the codes this build knows, in registry order.
  - `export function countriesOf(location, remote = false): string[]` — sorted, distinct, possibly empty.
  - `export function poolFiles(country): { pool: string, meta: string }` — lives here, not in `daily.mjs`, because the helper's `pool.mjs` consumes it in Task 9 and must not import the scan pipeline (ledger R3). `'CA'` gives `{ pool: 'pool.json.gz', meta: 'pool-meta.json' }`; any other code gives `{ pool: 'pool-<CC>.json.gz', meta: 'pool-meta-<CC>.json' }`.
  - `makeJob` sets `countries: countries ?? countriesOf(loc, isRemote)` and, when that list includes `'CA'`, also `canada: true` (see Task 8 for why the boolean stays).
  - `isCanada(location, remote)` stays exported and becomes `countriesOf(location, remote).includes('CA')`, so `scan.mjs:23`'s `canadaOnly` override and every existing test keep working.

- [ ] **Step 1: Write the failing test**

```js
test('a country is listed only on positive evidence', () => {
  assert.deepEqual(countriesOf('Toronto, Canada'), ['CA']);
  assert.deepEqual(countriesOf('Vancouver, BC'), ['CA']);
  assert.deepEqual(countriesOf('London, United Kingdom'), ['GB']);
  assert.deepEqual(countriesOf('Edinburgh, Scotland'), ['GB']);
  assert.deepEqual(countriesOf('Reading, Berkshire'), ['GB']);   // county: one country only
  assert.deepEqual(countriesOf('Manchester, M1 4BT'), ['GB']);   // postcode shape
  assert.deepEqual(countriesOf('Austin, TX'), []);
  assert.deepEqual(countriesOf('Remote'), []);
});
test('a bare ambiguous city belongs to nobody', () => {
  for (const loc of ['London', 'Surrey', 'Cambridge', 'Richmond', 'Hamilton', 'Windsor', 'Kingston', 'Halifax'])
    assert.deepEqual(countriesOf(loc), [], loc);
});
test('a posting open in two countries is in both — this is ruling R1', () => {
  assert.deepEqual(countriesOf('London, UK / Toronto, ON'), ['CA', 'GB']);
  assert.deepEqual(countriesOf('Remote (Canada, United Kingdom, United States)', true), ['CA', 'GB']);
  assert.deepEqual(countriesOf('Remote / Vancouver, BC'), ['CA']);
});
test('remote-anywhere belongs to nobody until a person picks it', () => {
  assert.deepEqual(countriesOf('Remote - Anywhere', true), []);
});
test('the Canadian pool filenames do not change', () => {
  assert.deepEqual(poolFiles('CA'), { pool: 'pool.json.gz', meta: 'pool-meta.json' });
  assert.deepEqual(poolFiles('GB'), { pool: 'pool-GB.json.gz', meta: 'pool-meta-GB.json' });
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd b3spoken && node --test test/country.test.mjs`
Expected: FAIL — `country.mjs` does not exist.

- [ ] **Step 3: Implement `countriesOf` and `poolFiles` in `b3spoken/src/scan/country.mjs`**

Split the location on the separators `isCanada` uses (` / `, `;`) **and on commas inside a parenthesised list**, so `'Remote (Canada, United Kingdom, United States)'` yields three parts rather than one. Resolve each part independently, union the codes, sort, return. Evidence per part, strongest first: a country name or code; a region, province or county that belongs to one country only; a postcode shape (`/\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/` for GB, `/\b[A-Z]\d[A-Z]\s*\d[A-Z]\d\b/` for CA); then a city name, but only one that is unique to that country — reuse `job.mjs`'s existing ambiguity rule rather than inventing a second list.
`'Remote'` with no place contributes nothing, which is a change in meaning from `isCanada`'s `remote && /anywhere|worldwide|global/` branch. Keep that branch inside `isCanada` only, so the Canadian pool keeps the remote-anywhere jobs it has today; a remote-anywhere job gets `countries: []` and reaches no board.
`poolFiles` is a pure string function with no imports.

- [ ] **Step 4: Run the tests and the suite**

Run: `cd b3spoken && node --test test/country.test.mjs && npm test`
Expected: PASS, including the existing `isCanada` tests unchanged.

- [ ] **Step 5: Measure, and write the number into the spec**

Run the scan's own parse over the published pool and report how many jobs get an empty list, how many get one
country, and how many get two or more:
`cd b3spoken && node -e "..."` reading the live release asset, printing each count and the top 20 empty-list
locations by frequency. The measurement that produced ruling R1 found 96 jobs naming both Canada and the UK and
12 naming the UK but not Canada; this step should corroborate both.
Append the measured figure to the spec's "The hard part" section, replacing the sentence that says the builder must measure it. This number is what tells the owner whether the positive-evidence rule costs too much.

- [ ] **Step 6: Commit**

```bash
git add b3spoken/src/scan/country.mjs b3spoken/src/scan/job.mjs b3spoken/test/country.test.mjs docs/superpowers/specs/2026-12-10-countries-design.md
git commit -m "feat: list a job's countries from positive evidence only"
```

---

### Task 3: Dedupe keyed by country

The owner's decision: country is half of a filter pair, so one record cannot answer "remote in Canada" and "on-site in the UK" at once.

**Files:**
- Modify: `b3spoken/src/scan/scan.mjs:42-62` (`dedupe`)
- Test: `b3spoken/test/scan.test.mjs`

**Interfaces:**
- Consumes: `countries` from Task 2.
- Produces: `dedupe(jobs)` returns one record per (company, title, country list). Each record keeps its own `countries`; `alsoAt` and `duplicates` cover duplicates with the same country list only. The `canada: items.some(...)` line is gone.

- [ ] **Step 1: Write the failing test**

```js
test('the same role in two countries stays two jobs', () => {
  const out = dedupe([
    { id: 'a', company: 'Acme', title: 'Account Executive (Toronto)', location: 'Toronto, ON', countries: ['CA'], url: 'https://a/1' },
    { id: 'b', company: 'Acme', title: 'Account Executive (London)',  location: 'London, UK', countries: ['GB'], url: 'https://a/2' },
  ]);
  assert.equal(out.length, 2);
  assert.deepEqual(out.flatMap(j => j.countries).sort(), ['CA', 'GB']);
  assert.ok(out.every(j => j.duplicates === 0));
});
test('the same role twice in one country still merges', () => {
  const out = dedupe([
    { id: 'a', company: 'Acme', title: 'Account Executive', location: 'Toronto, ON', countries: ['CA'], url: 'https://a/1' },
    { id: 'b', company: 'Acme', title: 'Account Executive', location: 'Ottawa, ON',  countries: ['CA'], url: 'https://a/2' },
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].location, 'Toronto, ON / Ottawa, ON');
  assert.equal(out[0].alsoAt.length, 1);
});
test('a job with no country merges only with others that have none', () => { /* two empty + one CA -> 2 records */ });
test('a posting open in both countries stays one job in both', () => {
  const out = dedupe([{ id: 'a', company: 'Acme', title: 'Engineer', location: 'Remote (Canada, UK)', countries: ['CA', 'GB'], url: 'https://a/1' }]);
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].countries, ['CA', 'GB']);
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd b3spoken && node --test test/scan.test.mjs`
Expected: FAIL — the two-country case returns 1 record.

- [ ] **Step 3: Add country to the title key and drop the boolean**

In `dedupe`, make the title key `` `t:${companyKey(j.company)}|${titleKey(j.title)}|${(j.countries ?? []).join('+')}` ``. Leave the URL key alone — the same URL is the same posting whatever its location says. Replace `canada: items.some(i => i.canada)` with `countries: best.countries ?? []`.
Two records sharing a URL still collapse to one, which is right: one URL is one posting, and under ruling R1 that one posting simply carries both countries.

- [ ] **Step 4: Run the suite**

Run: `cd b3spoken && npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add b3spoken/src/scan/scan.mjs b3spoken/test/scan.test.mjs
git commit -m "feat: dedupe jobs per country list, so one role in two places stays two jobs"
```

---

### Task 4: Per-country place data behind a registry

**Files:**
- Create: `b3spoken/src/helper/places-gb.mjs`
- Modify: `b3spoken/src/helper/places.mjs` (add the registry; the Canadian data and the private-build exports stay exactly where they are)
- Test: `b3spoken/test/places.test.mjs`

**Interfaces:**
- Consumes: `COUNTRIES` from Task 2.
- Produces, from `places.mjs`:
  - `export function regionsOf(location, country): Set<string>` — the country's own region codes. For `'CA'` it is today's `provincesOf`, unchanged.
  - `export function regionsFor(country): string[]` — the pickable region codes, in display order.
  - `export function regionName(country, code): string`
  - `provincesOf` stays exported and unchanged, so nothing that uses it breaks.
- `places-gb.mjs` exports `REGIONS` (code → display name) and `regionsOf(location)` with the same signature as the Canadian one. A third country is this file plus one registry line.

- [ ] **Step 1: Write the failing test**

```js
test('UK regions come from counties, cities and postcode areas', () => {
  assert.deepEqual([...regionsOf('Manchester, Greater Manchester', 'GB')], ['NW']);
  assert.deepEqual([...regionsOf('Edinburgh, Scotland', 'GB')], ['SCT']);
  assert.deepEqual([...regionsOf('Reading, Berkshire', 'GB')], ['SE']);
  assert.deepEqual([...regionsOf('London, UK', 'GB')], ['LDN']);
});
test('a region lookup never crosses countries', () => {
  assert.equal(regionsOf('Toronto, ON', 'GB').size, 0);
  assert.equal(regionsOf('London, UK', 'CA').size, 0);
  assert.equal(regionsOf('Toronto, ON', 'CA').has('ON'), true);
});
test('an unknown country has no regions and does not throw', () => {
  assert.equal(regionsOf('Berlin, Germany', 'DE').size, 0);
  assert.deepEqual(regionsFor('DE'), []);
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd b3spoken && node --test test/places.test.mjs`
Expected: FAIL — `regionsOf` is not exported.

- [ ] **Step 3: Write `places-gb.mjs`, then the registry in `places.mjs`**

**Added by ledger R12:** `places-gb.mjs` also exports `CITIES_GB` — UK cities and towns whose names are *not*
shared with a Canadian or US place of any size (Edinburgh, Glasgow, Birmingham, Leeds, Bristol, Sheffield,
Nottingham, Liverpool, Newcastle upon Tyne, Cardiff, Belfast, Aberdeen, Brighton, Southampton and the like —
never London, Surrey, Cambridge, Richmond, Hamilton, Windsor, Kingston, Halifax, Birmingham's US namesake is
large so leave Birmingham out too if in doubt). `src/scan/country.mjs` imports nothing, so Task 11 is what wires
this list into `countriesOf`; your job is to ship the list and a test that each name in it resolves to its
region. Without it a bare "Edinburgh" reaches no board.

`places-gb.mjs` ships the twelve ITL level-1 regions as codes — `LDN, SE, SW, EE, EM, WM, NW, NE, YH, SCT, WLS, NIR` — each with its counties, its larger towns and cities, and its postcode-area prefixes. Follow the Canadian file's shape exactly: a `NAMES` map, a `CITIES` map, a foreign-place skip, and the same "used up" replacement so `greater manchester` does not also match `manchester`. Leave out any town whose name is shared with a big place in Canada unless the part also carries a county, a postcode or the country.
`places-gb.mjs` carries **its own** foreign-place skip list, naming Canada and the US, exactly as the Canadian
one names the UK. Do not share `COUNTRY` between them: Task 1 added UK counties to `COUNTRY` so the *Canadian*
lookup skips them, and the GB lookup must recognise those same counties as British (ledger R2).
In `places.mjs`, add a registry that maps a code to its module and have `regionsOf`/`regionsFor`/`regionName` dispatch through it, with `'CA'` served by the existing code in that same file. Import `places-gb.mjs` at the top; a static import keeps the no-dependency rule and the SEA build simple.

- [ ] **Step 4: Run the suite and the public-build check**

Run: `cd b3spoken && npm test && node ../b3spoken/scripts/public-build-check.mjs`
Expected: PASS both. The public-build check passing is the point: `places.mjs` kept its path and its contents still fail the private-feature regex.

- [ ] **Step 5: Commit**

```bash
git add b3spoken/src/helper/places-gb.mjs b3spoken/src/helper/places.mjs b3spoken/test/places.test.mjs
git commit -m "feat: per-country region lookup, with the UK as the second country"
```

---

### Task 5: Pounds in the pay parsers

Until this lands a UK posting's "£55,000 – £65,000" parses to nothing, every GB job arrives with no pay, and the per-country floor in Task 7 never fires. Review Focus #5.

**Files:**
- Modify: `b3spoken/src/helper/tailor/match.mjs:82` (`CUR`), `:100` (the USD conversion), `parsePay`'s return
- Modify: `b3spoken/src/scan/job.mjs:55-56` (`AMT`, `PAY_RANGE`)
- Test: `b3spoken/test/match.test.mjs`, `b3spoken/test/job.test.mjs`

**Interfaces:**
- Consumes: nothing.
- Produces: `parsePay(text, opts)` returns `{min, max, unit, currency}` with `currency` always present and one of `'CAD' | 'USD' | 'GBP'` — it is no longer omitted for Canadian dollars. Every caller must now read `currency`; Task 7 is the one that compares it to a floor.

- [ ] **Step 1: Write the failing test**

```js
test('pounds parse, and stay pounds', () => {
  const p = parsePay('£55,000 - £65,000 per annum', { salaryField: true });
  assert.deepEqual(p, { min: 55000, max: 65000, unit: 'year', currency: 'GBP' });
});
test('a GBP hourly rate parses', () => {
  assert.deepEqual(parsePay('£28 per hour', { salaryField: true }),
                   { min: 58240, max: 58240, unit: 'hour', currency: 'GBP' });
});
test('pounds are never converted', () => {
  assert.equal(parsePay('£100,000 a year', { salaryField: true }).max, 100000);
});
test('Canadian dollars now say so', () => {
  assert.equal(parsePay('$90,000 a year', { salaryField: true }).currency, 'CAD');
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd b3spoken && node --test test/match.test.mjs`
Expected: FAIL — `£` is not in `CUR`, so the match does not happen at all.

- [ ] **Step 3: Add `£` to both parsers and make `currency` explicit**

In `match.mjs`, add `£` and `GBP` to `CUR`, capture which one matched, and set `currency` from it. Leave `USD_TO_CAD` and the USD branch exactly as they are — that conversion is between two dollar currencies for a Canadian floor, and Task 7 is what stops a converted figure ever meeting a non-CAD floor. Default `currency` to `'CAD'` when no symbol distinguishes, which is what the code assumes today.
In `job.mjs`, add `£` to `AMT`/`PAY_RANGE` so `makeJob` populates `salary` for UK postings.

- [ ] **Step 4: Run the suite**

Run: `cd b3spoken && npm test`
Expected: PASS. Existing assertions that compare a whole `parsePay` result with `assert.deepEqual` and no `currency` key will fail; update them to expect `currency: 'CAD'` — that is the behaviour change, not a regression.

- [ ] **Step 5: Commit**

```bash
git add b3spoken/src/helper/tailor/match.mjs b3spoken/src/scan/job.mjs b3spoken/test/match.test.mjs b3spoken/test/job.test.mjs
git commit -m "feat: read pay in pounds, and always say which currency a figure is in"
```

---

### Task 6: The profile holds a list of countries

Review Focus #1 lives here: an existing `profile.json` must migrate, not reset.

**Files:**
- Modify: `b3spoken/src/helper/profile.mjs`
- Test: `b3spoken/test/profile.test.mjs`

**Interfaces:**
- Consumes: `regionsFor` from Task 4, `COUNTRIES` from Task 2.
- Produces:
  - `cleanProfile(p)` returns a profile whose `countries` is an array of
    `{ code, mode, regions, cities, payFloor, payFloorUnit, payGoal, payGoalUnit, currency, workAuth, workAuthLine }`,
    where `mode` is `'remote' | 'onsite' | 'hybrid' | 'any'`, `regions` is a list of that country's codes, and `currency` is `'CAD' | 'GBP'`.
  - `export const AUTH_BY_COUNTRY = { CA: [...], GB: [...] }` — each country's own vocabulary. `CA` keeps today's six exactly. `GB` is `['citizen', 'settled', 'pre-settled', 'skilled-worker', 'graduate-visa', 'needs-sponsorship']`.
  - `export function countryIn(profile, code)` → that country's entry or `undefined`.
  - The old top-level `province`, `remote`, `workAuth`, `workAuthLine`, `payFloor`, `payGoal` keys are gone from the cleaned output.

- [ ] **Step 1: Write the failing test**

```js
test('an old profile becomes a one-country profile with the same filters', () => {
  const out = cleanProfile({ province: 'BC', remote: 'yes', workAuth: 'open-work-permit',
                             workAuthLine: 'Open work permit, no sponsorship needed',
                             payFloor: 35, payFloorUnit: 'hour', payGoal: 100000, payGoalUnit: 'year', done: true });
  assert.equal(out.countries.length, 1);
  const ca = countryIn(out, 'CA');
  assert.deepEqual(ca.regions, ['BC']);
  assert.equal(ca.mode, 'any');            // 'yes' meant remote allowed, not required
  assert.equal(ca.workAuth, 'open-work-permit');
  assert.equal(ca.workAuthLine, 'Open work permit, no sponsorship needed');
  assert.equal(ca.payFloor, 35);
  assert.equal(ca.currency, 'CAD');
  assert.equal(out.done, true);
});
test("remote 'only' becomes remote mode, remote 'no' becomes onsite", () => {
  assert.equal(countryIn(cleanProfile({ remote: 'only' }), 'CA').mode, 'remote');
  assert.equal(countryIn(cleanProfile({ remote: 'no'   }), 'CA').mode, 'onsite');
});
test('two countries each keep their own rules', () => {
  const out = cleanProfile({ countries: [
    { code: 'CA', mode: 'remote', regions: ['BC'], payFloor: 100000, payFloorUnit: 'year', currency: 'CAD', workAuth: 'needs-sponsorship' },
    { code: 'GB', mode: 'hybrid', regions: ['LDN'], payFloor: 55000, payFloorUnit: 'year', currency: 'GBP', workAuth: 'citizen' },
  ]});
  assert.equal(countryIn(out, 'GB').workAuth, 'citizen');
  assert.equal(countryIn(out, 'CA').workAuth, 'needs-sponsorship');
});
test('junk is dropped, not kept', () => {
  const out = cleanProfile({ countries: [
    { code: 'ZZ' }, { code: 'GB', mode: 'teleport', regions: ['BC', 'LDN'], workAuth: 'open-work-permit' } ]});
  assert.equal(out.countries.length, 1);
  assert.equal(countryIn(out, 'GB').mode, 'any');          // unknown mode falls back
  assert.deepEqual(countryIn(out, 'GB').regions, ['LDN']);  // a CA region is not a GB region
  assert.equal(countryIn(out, 'GB').workAuth, '');          // a CA authority is not a GB one
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd b3spoken && node --test test/profile.test.mjs`
Expected: FAIL — `countries` is not produced.

- [ ] **Step 3: Implement the new shape and the migration in `b3spoken/src/helper/profile.mjs`**

Validate each entry against its own country: `regions` filtered through `regionsFor(code)`, `workAuth` through `AUTH_BY_COUNTRY[code]`, `mode` through the four-value list, `currency` through the country's own. Reuse the existing `str`/`list`/`money` helpers; do not write new ones.
Migration runs only when `p.countries` is absent: build one `'CA'` entry from the old keys, mapping `remote: 'yes' -> 'any'`, `'only' -> 'remote'`, `'no' -> 'onsite'`. An old profile with no `province` gets `regions: []`, which means the whole country.

- [ ] **Step 4: Run the suite**

Run: `cd b3spoken && npm test`
Expected: PASS once every consumer of the old keys is updated — Tasks 7, 9 and 10 own those consumers, so expect this task's commit to leave them reading a migrated shape through `countryIn`.

- [ ] **Step 5: Commit**

```bash
git add b3spoken/src/helper/profile.mjs b3spoken/test/profile.test.mjs
git commit -m "feat: the profile holds a list of countries, and an old profile migrates into one"
```

---

### Task 7: Scoring and tailoring use the rules of the job's own country

Three hard stops are Canadian today, and each sends a job to Skip where the person never sees it. Review Focus #5 lives here too.

**Files:**
- Modify: `b3spoken/src/helper/tailor/match.mjs` (`scoreJob` hard stops at `:300-340`, `OTHER_REGION`/`THIS_REGION` at `:252`, `CITIZEN_ONLY` at `:256`)
- Modify: `b3spoken/src/helper/tailor/career.mjs:14` (the "in Canada" prompt line)
- Modify: `b3spoken/src/helper/tailor/tailor.mjs:198` (the work-authorisation line printed on the resume)
- Modify: `b3spoken/src/helper/resume/quality.mjs:53` (`PLACEY`, the ATS header check)
- Modify: `b3spoken/src/helper/tailor/drafts.mjs` and `b3spoken/src/helper/tailor/review.mjs` — both read `profile.payGoalUnit` and are part of this task's inherited-failure set (ledger R21)
- Test: `b3spoken/test/match.test.mjs`, `b3spoken/test/quality.test.mjs`

**Interfaces:**
- Consumes: `countryIn` and `AUTH_BY_COUNTRY` from Task 6; `currency` from Task 5.
- Produces:
  - `scoreJob(job, ctx)` reads the rules from `countryIn(ctx.profile, job.country)`. A job whose `country` is not in the profile scores as before but is filtered out upstream (Task 9), so `scoreJob` must not throw on a missing entry — it skips every country-specific stop instead.
  - `export const REGION_WORDS = { CA: {...}, GB: {...} }` — each country's "this region" and "other region" vocabulary, replacing the two module-level regexes.
  - `export const CITIZEN_ONLY_BY_COUNTRY = { CA: /.../, GB: /.../ }`.

- [ ] **Step 1: Write the failing test**

```js
test('a pay floor only meets a figure in its own currency', () => {
  const job = { title: 'Engineer', country: 'GB', salary: '£45,000 a year', description: '' };
  const profile = { countries: [{ code: 'GB', payFloor: 55000, payFloorUnit: 'year', currency: 'GBP' }] };
  assert.ok(scoreJob(job, ctx(profile)).stops.some(s => /below your lowest/.test(s)));
});
test('a CAD floor never judges a GBP figure', () => {
  const job = { title: 'Engineer', country: 'GB', salary: '£45,000 a year', description: '' };
  const profile = { countries: [{ code: 'GB', payFloor: 90000, payFloorUnit: 'year', currency: 'CAD' }] };
  assert.deepEqual(scoreJob(job, ctx(profile)).stops.filter(s => /below your lowest/.test(s)), []);
});
test('a remote UK job is not skipped for a UK person', () => {
  const job = { title: 'Engineer (UK, Remote)', country: 'GB', remote: true, description: '' };
  const profile = { countries: [{ code: 'GB', mode: 'remote' }] };
  assert.deepEqual(scoreJob(job, ctx(profile)).stops, []);
});
test('a remote UK job is still skipped for a Canada-only person', () => {
  const job = { title: 'Engineer (UK, Remote)', country: 'GB', remote: true, description: '' };
  const profile = { countries: [{ code: 'CA', mode: 'remote' }] };
  assert.ok(scoreJob(job, ctx(profile)).stops.some(s => /another region/.test(s)));
});
test("a UK citizen is not stopped by a job wanting Canadian citizenship", () => {
  const job = { title: 'Engineer', country: 'GB', description: 'Must be a British citizen.' };
  const gb = { countries: [{ code: 'GB', workAuth: 'citizen' }] };
  assert.deepEqual(scoreJob(job, ctx(gb)).stops, []);
});
test('a job in a country the person did not pick scores without country stops', () => {
  const job = { title: 'Engineer', country: 'GB', salary: '£10,000 a year', description: '' };
  const profile = { countries: [{ code: 'CA', payFloor: 90000, payFloorUnit: 'year', currency: 'CAD' }] };
  assert.doesNotThrow(() => scoreJob(job, ctx(profile)));
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd b3spoken && node --test test/match.test.mjs`
Expected: FAIL — `scoreJob` reads `p.payFloor` and `p.workAuth` off the top level.

- [ ] **Step 3: Make each stop read the job's country's rules**

At the top of `scoreJob`, resolve `const rules = countryIn(p, job.country) ?? null` and guard all three country-specific stops on it.
The pay stop fires only when `rules.currency === pay.currency`; a figure in another currency produces no stop and no score contribution, because a wrong hide is worse than a missing signal.
The region stop reads `REGION_WORDS[rules.code]`; a job's own country is never "another region".
The citizenship stop reads `CITIZEN_ONLY_BY_COUNTRY[rules.code]`. Split the Canadian regex's security-clearance half out into its own stop that fires in every country, since a clearance requirement is not about citizenship.
In `career.mjs:14`, replace the hardcoded "in Canada" with the names of the person's picked countries.

**Added by ledger R19 — two currency hazards the caller audit found, both in this task's files.** Neither caller
of `parsePay` reads the currency it returns:
- `marketFor` (`career.mjs:63`) folds every parsed figure into one median, so a GBP figure drags a CAD median.
  Group by currency and never mix; a currency with too few figures to be meaningful reports nothing rather than
  joining another's pool. Test: a set containing both CAD and GBP figures yields two medians, not one.
- `scoreJob` (`match.mjs` ~319 and 436-444) formats the figure with a hardcoded `$`. Print each figure with its
  own currency's symbol. Test: a GBP job's stop text contains `£` and no `$`.
Measured: exactly one live job is exposed to these today, so this is about not shipping a wrong number rather
than a backlog — but a "market rate" that averages two currencies is exactly the kind of quietly false
statement the project's standing rules forbid.

- [ ] **Step 4: Make the resume say the right thing in the right country**

The resume prints one work-authorisation line (`tailor.mjs:198`), and there is now one per country. Have it
print the line belonging to the country of the job the resume is being tailored for, and print nothing when
that country has no line. Test:

`tailor.mjs` has no `tailorResume`; the work-authorisation line is used inside **`planResume(lib, job, opts)`**
(exported at `:110`), so assert on the plan it returns (ledger R4):

```js
test('the resume prints the authorisation line of the job’s own country', () => {
  const profile = { countries: [
    { code: 'CA', workAuthLine: 'Open work permit' },
    { code: 'GB', workAuthLine: 'British citizen, no sponsorship needed' } ]};
  const plan = planResume(lib, { countries: ['GB'], title: 'Engineer' }, { profile });
  assert.match(JSON.stringify(plan), /British citizen/);
  assert.doesNotMatch(JSON.stringify(plan), /Open work permit/);
});
```

Then widen `PLACEY` in `quality.mjs:53` with the UK regions and cities from Task 4, so the ATS placeholder
check does not pass a UK address through as unrecognised text:

`quality.mjs` has no `looksPlacey`; `PLACEY` is internal and reached through **`lineNotes(text)`**
(exported at `:11`), so assert through that (ledger R4):

```js
test('a UK address in the header is caught like a Canadian one', () => {
  assert.ok(lineNotes('Manchester, Greater Manchester').length > 0);
});
```

- [ ] **Step 5: Run the suite**

Run: `cd b3spoken && npm test`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add b3spoken/src/helper/tailor b3spoken/src/helper/resume/quality.mjs b3spoken/test/match.test.mjs b3spoken/test/quality.test.mjs
git commit -m "feat: score and tailor by the rules of the job's own country"
```

---

### Task 8: The scan writes one pool per country

Review Focus #2 lives here: `pool.json.gz` keeps its name, keeps being Canada, and keeps carrying `canada: true`, so an installed 0.1.22 helper is untouched.

**Files:**
- Modify: `b3spoken/src/scan/daily.mjs:105-135` (the write, the step summary, the small-pool guard)
- Modify: `b3spoken/src/scan/describe.mjs:13` (the budget), `:172` (the sort), `:206` (carry-forward)
- Modify: `.github/workflows/b3spoken-daily.yml:64` (the upload list)
- Test: `b3spoken/test/daily.test.mjs`, `b3spoken/test/describe.test.mjs`

**Interfaces:**
- Consumes: `COUNTRIES` from Task 2, `country` on each record from Tasks 2–3.
- Produces:
  - `poolFiles` is **imported from `src/scan/country.mjs`** (Task 2), not defined here — the helper consumes it too and must not import the scan pipeline (ledger R3).
  - A job is written into **every** country in its `countries` list, so a job open in two countries is in both pools (ledger R1).
  - **Ledger R17:** `canada` in the CA pool is set from `countries.includes('CA')` **at write time**, never inherited from the record. A deduped record carries `canada` through from its best copy, so after a shared-URL merge it can be `false` while `countries` includes `'CA'` — and that boolean is what every installed 0.1.22 helper reads. Test a record with `countries: ['CA']` and `canada: false` and assert the written pool says `canada: true`.
  - `report.json` gains `countsByCountry` — `{ CA: 11381, GB: 42 }` — because the guard below needs yesterday's figure and `report.json` carries no counts today (ledger R5).
  - Each meta keeps today's exact shape — `version: 1`, `country`, `count`, `bytes`, `sha256`, plus the counts — so `checkPool` is unchanged.
  - The CA pool's job records carry both `country: 'CA'` and `canada: true`.
  - `describeMissing(pool, previous, misses, opts)` takes `perCountry: true` and allocates the budget in proportion to each country's share of the to-do list, with a floor of 200 per country.

- [ ] **Step 1: Write the failing tests**

```js
test('a written CA pool still satisfies an 0.1.22 helper', () => {
  // write a pool with one CA job, read it back through checkPool, assert canada === true
});
test('a job with no country is in no pool', () => { /* 1 CA + 1 empty -> CA count 1, no third file */ });
test('a job in two countries is in both pools', () => { /* countries: ['CA','GB'] -> appears in each */ });
test('a thin country does not stop the others publishing', () => {
  // 5000 CA jobs + 3 GB jobs -> CA published, GB published with a warning, exit code 0
});
test('a country that loses most of yesterday’s jobs fails the run', () => {
  // countsByCountry from yesterday { CA: 5000 }, today 40 -> non-zero exit
});
test('a country seen for the first time has no baseline and does not fail the run', () => {
  // no countsByCountry entry for GB, today 3 -> publishes, exit 0
});
test('the description budget is shared, not taken', () => {
  // 4000 CA + 4000 GB to-do, cap 3000 -> each country gets at least 200 and roughly half
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd b3spoken && node --test test/daily.test.mjs test/describe.test.mjs`
Expected: FAIL — `poolFiles` does not exist and the write is single-file.

- [ ] **Step 3: Split the write, the guard and the budget**

Group the pool by country — a job with two countries goes into both groups, a job with none into neither — and write one pool and one meta per country through `poolFiles`, imported from `country.mjs`. Keep the step summary, but one line per country.
Replace `if (pool.length < 100) exit(1)` with a per-country check: publish every country that has jobs; exit non-zero only when a country whose `countsByCountry` entry in yesterday's report had jobs has lost more than half of them, which is the failure the original guard was built for. A country with no entry yesterday has no baseline and never fails the run; Canada keeps the absolute floor of 100 as well, so the first run after this change is still guarded (ledger R5). Write `countsByCountry` for tomorrow.
In `describe.mjs`, keep `previousDescriptions` fetching `pool.json.gz` by name — that still works and is still the whole time budget — and add a second fetch per extra country through `poolFiles`. Change the newest-first truncation to allocate per country first, then sort within each.

- [ ] **Step 4: Update the workflow's upload list**

In `.github/workflows/b3spoken-daily.yml:64`, upload `pool/*.json.gz pool/pool-meta*.json pool/report.json` instead of the three fixed names. Upload each country's meta *after* its pool, so the window in which a refreshing helper sees a meta ahead of its pool stays as small as it is today.

- [ ] **Step 5: Run the suite and a real scan**

Run: `cd b3spoken && npm test`
Then a bounded live run: `node src/scan/daily.mjs --limit 20 --out /tmp/pooltest` and confirm the files, the counts per country, and that `checkPool` accepts each pair.
Expected: PASS, and `pool.json.gz` present with `canada: true` on its jobs.

- [ ] **Step 6: Commit**

```bash
git add b3spoken/src/scan/daily.mjs b3spoken/src/scan/describe.mjs .github/workflows/b3spoken-daily.yml b3spoken/test/daily.test.mjs b3spoken/test/describe.test.mjs
git commit -m "feat: publish one job pool per country, keeping pool.json.gz as Canada"
```

---

### Task 9: The helper downloads and filters the countries it is set to

**Files:**
- Modify: `b3spoken/src/helper/pool.mjs` (`updatePool`, `loadPool`)
- Modify: `b3spoken/src/helper/main.mjs:188,195` — the only caller of both, and both signatures change (ledger R6)
- Modify: `b3spoken/src/helper/jobs.mjs` (`inProvince` → `inRegion`, `canadaFirst` → `homeFirst`, `queryJobs`, the Job Bank filter at `:20`)
- Modify: `b3spoken/src/helper/server.mjs:65-66` (the filter query)
- Test: `b3spoken/test/pool.test.mjs`, `b3spoken/test/jobs.test.mjs`

**Interfaces:**
- Consumes: `poolFiles` from Task 8, `regionsOf` from Task 4, `countryIn` from Task 6.
- Produces:
  - `updatePool(dir, { countries, ... })` fetches and verifies one pool per code, each exactly as now, and returns `{ updated, metas }` keyed by code. A failure in one country leaves that country's last good copy and does not abort the others.
  - `loadPool(dir, countries)` returns `{ metas, jobs }` with jobs from every picked country concatenated.
  - `inRegion(job, country, code)` replaces `inProvince`. **It returns `false` when `job.countries` does not include `country`** — the fix for Review Focus #4, where today's "found nothing, so maybe" answer would let GB jobs through a CA filter.
  - `homeFirst(places, countries, remote)` replaces `canadaFirst`, putting the person's own countries' places first in the order they picked them.
  - `queryJobs(jobs, { country, region, ... })` — `country` replaces nothing and `region` replaces `province`.

- [ ] **Step 1: Write the failing tests**

```js
test('a GB job never passes a CA region filter', () => {
  assert.equal(inRegion({ countries: ['GB'], location: 'London, UK' }, 'CA', 'ON'), false);
});
test('a CA job with no province still passes its own CA filter', () => {
  assert.equal(inRegion({ countries: ['CA'], location: 'Canada Off-Site' }, 'CA', 'ON'), true);
});
test('a job in both countries passes either country’s filter', () => {
  const j = { countries: ['CA', 'GB'], location: 'Remote (Canada, UK)' };
  assert.equal(inRegion(j, 'CA', 'ON'), true);
  assert.equal(inRegion(j, 'GB', 'LDN'), true);
});
test('a helper set to one country fetches one pool', async () => {
  // get() stub records URLs; countries: ['CA'] -> pool-meta.json + pool.json.gz only
});
test('one country failing leaves the other intact', async () => {
  // GB meta 404s -> CA still updated, result reports GB unchanged, no throw
});
test('a job with no country reaches no board', () => {
  assert.equal(queryJobs([{ id: 'x', countries: [], ... }], { country: 'CA' }).total, 0);
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd b3spoken && node --test test/pool.test.mjs test/jobs.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Implement the per-country download and filters**

In `pool.mjs`, loop the picked countries through the existing single-country logic — the per-file verification, the `have`/`meta.sha256` shortcut and `checkPool` all stay byte-for-byte as they are. Catch per country so one failure is reported, not fatal.
In `jobs.mjs`, write `inRegion` as described, keep the "no region found means maybe" rule *within* a matching country, and change the Job Bank fetch at `:20` to run only when `'CA'` is among the picked countries.
In `server.mjs:65`, accept and pass `country` and `region`. In `main.mjs:188,195`, pass the profile's picked
country codes to `updatePool` and `loadPool`, and surface a single country's download failure in
`state.problems` without failing the refresh.

- [ ] **Step 4: Run the suite**

Run: `cd b3spoken && npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add b3spoken/src/helper/pool.mjs b3spoken/src/helper/jobs.mjs b3spoken/src/helper/server.mjs b3spoken/src/helper/main.mjs b3spoken/test/pool.test.mjs b3spoken/test/jobs.test.mjs
git commit -m "feat: download and filter only the countries the helper is set to"
```

---

### Task 10: Setup and board — picking countries

**Files:**
- Modify: `b3spoken/src/helper/public/setup.html:57-61`, `b3spoken/src/helper/public/setup.js:397-401`
- Modify: `b3spoken/src/helper/public/app.js:997` (`DEFAULTS`), `:1434-1441`, `:1517-1518`
- Modify: `b3spoken/src/helper/main.mjs` (the pay prefill at `:646`), `b3spoken/src/helper/importkit.mjs:30-78`
- Test: `b3spoken/test/setup-ui-check.mjs` (extend the existing browser check), `b3spoken/test/importkit.test.mjs`

**Interfaces:**
- Consumes: everything above.
- Produces: setup shows a country picker; choosing a country reveals that country's own mode, regions, pay floor and goal with its currency, and its own work-authorisation list. The board gains a country filter that lists only the picked countries and disappears when there is one.

- [ ] **Step 1: Write the failing browser check**

Extend the existing real-Chromium check: pick two countries, set different modes and floors, save, reload, and assert both entries survive with their own values; then assert the board's country filter lists exactly those two and that switching it changes the region filter's options.

- [ ] **Step 2: Run it and watch it fail**

Run: `cd b3spoken && node test/setup-ui-check.mjs`
Expected: FAIL — there is no country picker.

- [ ] **Step 3: Build the picker and the board filter**

Follow the existing setup page's markup and save path exactly; the per-country block is the current province/remote/pay/auth group repeated per picked country, with its labels and its currency from the country. `DEFAULTS` in `app.js:997` gains `country` and loses `province`, since the board diffs filter state against it.
In `main.mjs:646`, prefill the pay answer from the country of the job the question belongs to.
In `importkit.mjs`, map the old board's config into one `'CA'` entry and stamp imported jobs `countries: ['CA']` rather than `canada: true`.

- [ ] **Step 4: Run the checks**

Run: `cd b3spoken && npm test && node test/setup-ui-check.mjs && node scripts/questions-ui-check.mjs`
Expected: PASS all three. The questions check is in the list because `main.mjs` changed.

- [ ] **Step 5: Commit**

```bash
git add b3spoken/src/helper/public b3spoken/src/helper/main.mjs b3spoken/src/helper/importkit.mjs b3spoken/test
git commit -m "feat: pick countries in setup, and filter the board by country"
```

---

### Task 11: Discovery finds employers in every picked country

Without this the UK board is empty, because discovery keeps a candidate board only when it has Canadian jobs.

**Files:**
- Modify: `b3spoken/src/scan/discover.mjs:90,98`
- Modify: `b3spoken/catalog/seeds.json` (add UK seeds, and a `country` on every seed)
- Modify: `b3spoken/catalog/employers.json` (add `country` to each of the 324 entries)
- Test: `b3spoken/test/discover.test.mjs`

**Interfaces:**
- Consumes: `countriesOf` from Task 2.
- Produces: `discover(seeds, opts)` keeps a board when it has jobs in **any** of `opts.countries` (default: all of `COUNTRIES`), and records which. A seed carries `country`, and an employer entry carries `country`; `canadaOnly` becomes `homeCountry: 'CA'`, meaning a bare city on that employer's board is that country unless the location names another.

- [ ] **Step 1: Write the failing test**

```js
test('a UK-only employer board is kept', async () => {
  // a stub board returning only London, UK jobs -> discover keeps it with country 'GB'
});
test('a board with no jobs in any picked country is still rejected', async () => {
  // only Austin, TX jobs -> rejected, remembered as none
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd b3spoken && node --test test/discover.test.mjs`
Expected: FAIL — the UK board is rejected by `j.canada`.

- [ ] **Step 3: Replace the Canadian gate and seed the UK**

Change both `some(j => j.canada)` tests to `some(j => (j.countries || []).some(c => countries.includes(c)))`. Rename `canadaOnly` to `homeCountry` across `employers.json`, `scan.mjs:23` and its tests, keeping the same behaviour for the 20 entries that have it.
**Added by ledger R10 — restore two jobs the country rule costs.** An ambiguous bare-city location must
resolve to the employer's own home country where one is known. That is what `canadaOnly` already means
("the employer only hires in Canada, so a bare city name is still Canada unless it names another country"), and
you are renaming it to `homeCountry` anyway: extend it so a job whose `countries` came back empty takes
`[homeCountry]` when the location names no other country. Then add `homeCountry: 'CA'` to **CAE** and
**PwC Canada** in `employers.json`. Ruling R10 measured the cost of not doing this: exactly two live jobs, both
genuinely Canadian, have the location `"Halifax"` and nothing else, and the positive-evidence rule drops them.
Test both: a bare-city job at a `homeCountry: 'CA'` employer is CA; the same location at an employer with no
`homeCountry` stays empty; and `"Halifax, West Yorkshire"` at a `homeCountry: 'CA'` employer is **not** CA,
because the location does name another country's county.

**Added by ledger R12 — wire the UK city list in.** `country.mjs` is a leaf module with no imports, so pass
Task 4's `CITIES_GB` into `countriesOf` as an argument or a registration call rather than importing
`places-gb.mjs` from the scan. Measure and report how many UK postings reach the pool with no country before and
after. A bare "Edinburgh" should be GB once this lands.

Tag the remembered boards too. The real employer surface is not the 324 in `employers.json`: the published
`report.json` carries ~1,643 `knownBoards` and ~355 `discovered`, none with a country. An untagged remembered
board counts as "country unknown" and is scanned for every picked country, with each job's own `country`
deciding where it lands — that is already correct behaviour and needs no migration, so record the ruling
rather than rewriting the memory.

Add UK seeds to `seeds.json`: employers that hire in the UK and publish on a hiring system this build already reads. Keep to the same `{name, domain, sector}` shape plus `country`. Aim for a few hundred; `DISCOVER_PER_DAY = 200` means the queue clears in days, and a seed that is never found is retried every 14 days forever, so prefer fewer good seeds to many speculative ones.

- [ ] **Step 4: Run the suite and a bounded discovery run**

Run: `cd b3spoken && npm test`
Then: `node src/scan/daily.mjs --limit 30 --out /tmp/pooltest2` and report how many GB employers discovery found and how many GB jobs reached the pool. That number is what tells the owner whether approach C's "thin but self-improving" promise is holding.

- [ ] **Step 5: Commit**

```bash
git add b3spoken/src/scan/discover.mjs b3spoken/src/scan/scan.mjs b3spoken/catalog b3spoken/test
git commit -m "feat: discovery finds employers in every picked country, with UK seeds"
```

---

### Task 12: Close the branch

- [ ] **Step 1:** Run all three checks one last time: `cd b3spoken && npm test`, `node b3spoken/scripts/public-build-check.mjs`, `node b3spoken/scripts/docs-privacy-check.mjs`.
- [ ] **Step 2:** Update `docs/STATE.md`, `docs/DECISIONS.md` (the country rule, the `pool.json.gz`-stays-CA decision, the split-per-country ruling and what each costs if wrong) and a `docs/work/` page with its ledger.
- [ ] **Step 3:** Measure and report: jobs per country, jobs in more than one country, jobs with no country, pool sizes, and the scan's wall time against the 120-minute budget.
- [ ] **Step 4:** Use `superpowers:requesting-code-review` for a whole-branch review on the most capable model.
- [ ] **Step 5:** Stop. The owner pushes, opens any pull request, cherry-picks to the private branch and cuts the release. Do none of those.
