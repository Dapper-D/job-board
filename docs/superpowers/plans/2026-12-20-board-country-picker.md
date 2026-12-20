# Choosing a country from the board — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put the country choice in the board's own filter row — chips with a remove button, setup's own country block inline the first time a country is added, one region dropdown per active country — so a person on a one-country profile can turn the UK on without leaving the board.

**Architecture:** `setup.js`'s country-block functions move into a shared browser script both pages load, the way `roles.js` is already shared. The board renders that block inline and saves through `PUT /api/profile`. The profile gains a second list holding countries that are switched off, so removing one keeps its answers. `boardCountry()` and the single region `<select>` are replaced by one dropdown per country and the per-country region map `queryJobs` already accepts.

**Tech Stack:** Node 22 ESM for the helper, plain `<script defer>` browser files (no modules, no bundler), `node:test` + `node:assert/strict`. No npm runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-12-19-board-country-picker-design.md`

## Global Constraints

- No npm runtime dependencies. Runtime code imports `node:*` and relative paths only.
- The browser files are plain `<script defer>` scripts, not modules. They share code the way `public/roles.js` does: an IIFE assigning one object to `window`.
- The page CSP is `script-src 'self'`, so a new browser file must be added to `STATIC` in `server.mjs` **and** to both `public/index.html` and `public/setup.html`.
- Every branch of this repository is public. No personal detail in any committed file, including fixtures and tests — no real pay figures presented as the owner's, no work-authorisation status, no address, phone or personal email.
- Country codes are ISO 3166-1 alpha-2, uppercase: `'CA'`, `'GB'`.
- **No currency conversion** (`DECISIONS.md`, 2026-12-11). Pay floor and goal are per country, typed in, compared only against a figure in their own currency.
- Nothing that reads a country changes meaning: `countryIn`, `boardFilterOf`, `rulesFor`, the pool download and the Job Bank check keep reading `profile.countries`, which still means "the countries I am searching".
- The existing suite stays green. It is at 634 pass / 0 fail on `main` at the time of writing.
- Run before any commit: `cd b3spoken && npm test`, `node b3spoken/scripts/public-build-check.mjs`, `node b3spoken/scripts/docs-privacy-check.mjs`.
- Commit after each task. **Do not push and do not open a pull request** — the owner does both himself.

## How the browser code is tested here

There is no DOM test runner in this project and none may be added (no npm dependencies). The existing idiom, which this plan follows:

- **Server-side behaviour** (`profile.mjs`, `main.mjs`) gets real `node:test` tests.
- **Browser scripts** are pinned as source text, the way `test/panel-copy.test.mjs` already pins the questions box and the setup page: read the file, assert the wording and the structural markers a reader depends on.
- **End to end**, a dev-only Playwright script drives the real pages, the way `scripts/setup-ui-check.mjs` and `scripts/questions-ui-check.mjs` do. It is never run in CI and never imported by shipped code.

A task's "failing test" is therefore a source-text assertion where the code is browser-side. That is weaker than a unit test and the plan says so rather than pretending otherwise; Task 7 is what actually exercises the flow.

## Review Focus

Five failure modes the spec implies that no happy path exercises. Each has its test named in the task that owns it.

1. **A code in both lists.** A profile whose set-aside list names a country that is also active — a hand-edited file, or a bug in a later change. The active list must win and the country must appear once. (Task 1)
2. **Removing the last country.** The × on the only remaining chip must be refused, not leave a profile with no countries: `cleanProfile` would accept it and the board would have nothing to show. (Task 4)
3. **Re-adding a country that has stored answers.** It must come back with its regions, pay and work authorisation intact and must *not* reopen the block — that is the whole point of keeping them. (Task 4)
4. **An old saved view.** A `settings` written before this change carries `country: 'CA'` and `region: 'ON'`. It must become Ontario on the Canadian dropdown, not be dropped and not be applied to the UK. (Task 5)
5. **Save succeeds, refresh fails.** Offline, or the new country's pool is unreachable. The country stays in the profile, the existing problem line explains it, and the skeleton cards must stop rather than pulse forever. (Task 6)

---

### Task 1: The profile remembers a country that is switched off

**Files:**
- Modify: `b3spoken/src/helper/profile.mjs`
- Test: `b3spoken/test/profile.test.mjs`

**Interfaces:**
- Produces: `cleanProfile(p)` returns `{ ..., countries, setAside }`. `setAside` is an array of the same shape as `countries`, cleaned by the same `cleanCountry`, holding countries the person has switched off. A code appears in one list or the other, never both; `countries` wins. A profile with no `setAside` key reads as `setAside: []`.
- Consumes: nothing new.

Why this task is first: it is the only server-side shape change, every later task reads it, and it is the one piece with a real unit test.

- [ ] **Step 1: Write the failing tests**

```js
test('a profile with no set-aside list reads as an empty one', () => {
  assert.deepEqual(cleanProfile({ countries: [{ code: 'CA' }] }).setAside, []);
});
test('a set-aside country keeps its answers', () => {
  const p = cleanProfile({ countries: [{ code: 'CA' }], setAside: [{ code: 'GB', mode: 'remote', payFloor: 30000, payFloorUnit: 'year', workAuth: 'citizen' }] });
  assert.deepEqual(p.setAside.map(c => c.code), ['GB']);
  assert.equal(p.setAside[0].mode, 'remote');
  assert.equal(p.setAside[0].payFloor, 30000);
  assert.equal(p.setAside[0].workAuth, 'citizen');
});
test('a country in both lists is active, once', () => {
  const p = cleanProfile({ countries: [{ code: 'GB', mode: 'remote' }], setAside: [{ code: 'GB', mode: 'any' }] });
  assert.deepEqual(p.countries.map(c => c.code), ['GB']);
  assert.deepEqual(p.setAside, []);
  assert.equal(p.countries[0].mode, 'remote');
});
test('an unknown code is dropped from the set-aside list too', () => {
  assert.deepEqual(cleanProfile({ countries: [{ code: 'CA' }], setAside: [{ code: 'ZZ' }] }).setAside, []);
});
test('an old profile with no countries key still migrates, with an empty set-aside list', () => {
  const p = cleanProfile({ province: 'BC', remote: 'yes' });
  assert.deepEqual(p.countries.map(c => c.code), ['CA']);
  assert.deepEqual(p.setAside, []);
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd b3spoken && node --test test/profile.test.mjs`
Expected: FAIL — `setAside` is undefined.

- [ ] **Step 3: Add `setAside` to `cleanProfile` in `b3spoken/src/helper/profile.mjs`**

Clean it with the same loop and the same `cleanCountry` the active list uses, then drop any entry whose code is already active. The active list is built first for that reason.

- [ ] **Step 4: Run the suite**

Run: `cd b3spoken && npm test`
Expected: PASS, 0 fail.

- [ ] **Step 5: Commit**

```bash
git add b3spoken/src/helper/profile.mjs b3spoken/test/profile.test.mjs
git commit -m "the profile remembers a country that is switched off"
```

---

### Task 2: The status line can say which country it is fetching

**Files:**
- Modify: `b3spoken/src/helper/pool.mjs`, `b3spoken/src/helper/main.mjs`
- Test: `b3spoken/test/pool.test.mjs`, `b3spoken/test/helper.test.mjs`

**Interfaces:**
- Produces: `updatePool(dir, { countries, release, get, log, onCountry })` — `onCountry(code)` is called before that country's download begins, and defaults to a no-op so every existing caller is unaffected. `app.status()` carries `fetching`, the ISO code of the country whose pool is being downloaded, or `null` when nothing is; `status()` already spreads `...state`, so it is a field on `state`.
- Consumes: nothing.

`updatePool` loops the countries internally and reports nothing until it returns, so without `onCountry` there is no per-country signal to show. Adding the callback is smaller than splitting the call per country, which would scatter its error aggregation.

- [ ] **Step 1: Write the failing test**

Drive `createApp` with an injected `updatePool` that records `app.status().fetching` while it runs, the way the existing helper tests inject deps.

```js
test('status names the country whose pool is downloading, and nothing afterwards', async () => {
  // deps.updatePool records seen = (await app.status()).fetching for each country, then resolves
  assert.ok(seen.includes('GB'));
  assert.equal((await app.status()).fetching, null);
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `cd b3spoken && node --test test/helper.test.mjs`
Expected: FAIL — `fetching` is undefined.

- [ ] **Step 3: Add `onCountry` to `updatePool`, and set `state.fetching` from it in `refresh()`**

Call `onCountry(country)` at the top of `updatePool`'s loop body. Initialise `fetching` beside `refreshing` in `state`, set it from the callback, and clear it in the same `finally` that clears `refreshing` so a thrown error cannot leave it set.

- [ ] **Step 4: Run the suite**

Run: `cd b3spoken && npm test`
Expected: PASS, 0 fail.

- [ ] **Step 5: Commit**

```bash
git add b3spoken/src/helper/main.mjs b3spoken/test/helper.test.mjs
git commit -m "say which country's jobs are being fetched"
```

---

### Task 3: One definition of a country's questions, shared by both pages

**Files:**
- Create: `b3spoken/src/helper/public/country.js`
- Modify: `b3spoken/src/helper/public/setup.js`, `b3spoken/src/helper/public/index.html`, `b3spoken/src/helper/public/setup.html`, `b3spoken/src/helper/server.mjs`
- Test: `b3spoken/test/panel-copy.test.mjs`

**Interfaces:**
- Produces: `window.countryKit = { block, fill, read }` from `public/country.js`, an IIFE in the shape `public/roles.js` uses.
  - `block(meta)` → the `<section class="kit">` element for one country, where `meta` is one entry from `/api/countries` (`{ code, name, currency, auth, regions }`).
  - `fill(entry)` → fills the rendered block for `entry.code` from a profile country entry.
  - `read(code)` → the profile country entry for that code, read back off the page.
  Element ids stay exactly as they are today (`c-<CODE>`, `c-<CODE>-mode`, `c-<CODE>-payFloor`, …) so nothing that already addresses them breaks.
- Consumes: nothing from Tasks 1 or 2.

This task moves code and changes no behaviour. Setup must look and work exactly as it does now.

- [ ] **Step 1: Write the failing tests**

```js
test('the country questions live in one file, loaded by both pages', () => {
  const kit = read('src/helper/public/country.js');
  assert.match(kit, /window\.countryKit\s*=\s*\{/);
  for (const f of ['block', 'fill', 'read']) assert.match(kit, new RegExp(`\\b${f}\\b`), f);
  for (const page of ['index.html', 'setup.html']) assert.match(read(`src/helper/public/${page}`), /src="\/country\.js"/, page);
  assert.match(read('src/helper/server.mjs'), /'\/country\.js'/);
});
test('setup no longer carries its own copy of the country questions', () => {
  const s = read('src/helper/public/setup.js');
  for (const gone of ['function countryBlock', 'const readCountry', 'function fillCountry', 'AUTH_LABEL =', 'AUTH_HINT =']) assert.ok(!s.includes(gone), gone);
});
test('the work-authorisation wording a person reads is unchanged', () => {
  const kit = read('src/helper/public/country.js');
  for (const w of ['Canadian citizen', 'Permanent resident', 'Settled status', 'Skilled Worker visa', 'Will need sponsorship',
                   'Eligible to work in Canada', 'Eligible to work in the UK',
                   'Where for on-site or hybrid (tick none for anywhere)']) assert.ok(kit.includes(w), w);
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd b3spoken && node --test test/panel-copy.test.mjs`
Expected: FAIL — `country.js` does not exist.

- [ ] **Step 3: Move the code**

`countryBlock`, `fillCountry`, `readCountry` and the helpers they need (`el`/`mk`, `select`, `field`, `amount`, `cid`, `csv`, `MODE_LABEL`, `AUTH_LABEL`, `AUTH_HINT`) move into `public/country.js` as an IIFE assigning `window.countryKit`. `setup.js` calls `countryKit.block/fill/read` in their place and keeps everything else — `drawCountries`, `showCountries`, `picked`, the validation — where it is. Add `'/country.js'` to `STATIC` in `server.mjs` with the same media type as the other scripts, and the `<script src="/country.js" defer></script>` line to both pages **before** the page's own script.

- [ ] **Step 4: Run the suite and the setup check**

Run: `cd b3spoken && npm test`
Expected: PASS, 0 fail.
Then, by hand where Playwright is available: `node scripts/setup-ui-check.mjs`
Expected: the setup page still renders its country blocks and saves.

- [ ] **Step 5: Commit**

```bash
git add b3spoken/src/helper/public/country.js b3spoken/src/helper/public/setup.js b3spoken/src/helper/public/index.html b3spoken/src/helper/public/setup.html b3spoken/src/helper/server.mjs b3spoken/test/panel-copy.test.mjs
git commit -m "one definition of a country's questions, shared by both pages"
```

---

### Task 4: Country chips on the board, with add and remove

**Files:**
- Modify: `b3spoken/src/helper/public/app.js`, `b3spoken/src/helper/public/index.html`, `b3spoken/src/helper/public/app.css`
- Test: `b3spoken/test/panel-copy.test.mjs`

**Interfaces:**
- Consumes: `window.countryKit` (Task 3); `profile.setAside` (Task 1).
- Produces: the chips field replacing `<select id="country">` in the filter row. Later tasks read the active codes from the same place the chips do (`profile.countries`), not from the DOM.

Behaviour, from the spec:
- One chip per country in `profile.countries`, each with a remove button; beside them a picker offering every country in `/api/countries` not already active.
- Picking a country **with** an entry in `setAside` moves it back to `countries`, saves, and refreshes. No block.
- Picking a country **without** one renders `countryKit.block(meta)` inline under the filter row. The job list does not change until Save. Cancel removes the block and leaves the profile untouched.
- Save reads a fresh profile (`GET /api/profile`), appends `countryKit.read(code)`, PUTs the whole object, then `POST /api/refresh`.
- The × moves the country from `countries` into `setAside`, saves, and refreshes.
- The × on the only remaining chip is disabled and says why.

- [ ] **Step 1: Write the failing tests**

```js
test('the board has a country chip field, not a country select', () => {
  const html = read('src/helper/public/index.html');
  assert.match(html, /id="countries"/);
  assert.ok(!html.includes('id="country"'));
});
test('a country is never added or removed without the whole profile going back', () => {
  const app = read('src/helper/public/app.js');
  assert.match(app, /api\("\/api\/profile"\)/);            // read fresh before writing
  assert.match(app, /method:\s*"PUT"/);
});
test('the last country cannot be removed, and the board says why', () => {
  const app = read('src/helper/public/app.js');
  assert.match(app, /Your only country|only country/);
});
test('a country with stored answers comes back without asking again', () => {
  const app = read('src/helper/public/app.js');
  assert.match(app, /setAside/);                       // the board knows about the second list
  assert.match(app, /setAside[\s\S]{0,400}countryKit\.block|block[\s\S]{0,400}setAside/);  // and chooses on it
});
// Source text can only pin that the board consults the list. That it actually restores the
// answers and skips the block is Task 7's browser check, which walks exactly that path.
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd b3spoken && node --test test/panel-copy.test.mjs`
Expected: FAIL — `index.html` still has `id="country"`.

- [ ] **Step 3: Build the chips, the picker and the inline block in `app.js`, with their styles in `app.css`**

Replace `drawCountries`'s select rendering with the chips field. **Repoint `boardCountry()` at the chips' active codes** — the only country when there is one, `''` when there are several — keeping its current meaning. It still has three readers until Task 5 deletes it, and removing `#country` from the page without this leaves them reading a null element. The chip styles are this task's only addition to `app.css` (the skeletons are Task 6); put them next to the existing filter rules and use the existing tokens (`--line`, `--card`, `--muted`, `--pill`) so both themes stay in step.

- [ ] **Step 4: Run the suite**

Run: `cd b3spoken && npm test`
Expected: PASS, 0 fail.

- [ ] **Step 5: Commit**

```bash
git add b3spoken/src/helper/public/app.js b3spoken/src/helper/public/index.html b3spoken/src/helper/public/app.css b3spoken/test/panel-copy.test.mjs
git commit -m "country chips on the board, with add and remove"
```

---

### Task 5: One region dropdown per country

**Files:**
- Modify: `b3spoken/src/helper/public/app.js`, `b3spoken/src/helper/public/index.html`
- Test: `b3spoken/test/panel-copy.test.mjs`, `b3spoken/test/jobs.test.mjs`

**Interfaces:**
- Consumes: the chips' active codes (Task 4).
- Produces: the board's query carries `country` as every active code and `region` as a `{ CA: '…', GB: '…' }` map — the shape `queryJobs` already documents. `boardCountry()` is deleted.

- [ ] **Step 1: Write the failing tests**

In `jobs.test.mjs`, pin the union the board now asks for (this exercises existing `queryJobs` behaviour that nothing currently covers):

```js
test('each country keeps its own region, and the board shows the union', () => {
  // Build the four jobs with this file's own `j(...)` helper — read its signature there, do not invent one.
  // Toronto (CA/ON), Vancouver (CA/BC), Manchester (GB), London England (GB):
  const got = queryJobs(jobs, { country: ['CA', 'GB'], region: { CA: 'ON', GB: '' }, now });
  assert.deepEqual(got.jobs.map(x => x.id).sort(), ['london', 'manchester', 'toronto']);
});
```

In `panel-copy.test.mjs`:

```js
test('the board asks for a region per country, not one region', () => {
  const app = read('src/helper/public/app.js');
  assert.ok(!app.includes('boardCountry'));
  assert.match(app, /region:\s*JSON\.stringify|regionsBy|regionMap/);
});
test('an old saved view keeps its region', () => {
  assert.match(read('src/helper/public/app.js'), /settings\.region|cur\.region/);
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd b3spoken && node --test test/jobs.test.mjs test/panel-copy.test.mjs`
Expected: FAIL — `boardCountry` is still present.

- [ ] **Step 3: Draw one region `<select>` per active country and send the map**

`drawRegions` becomes one draw per active country, each defaulting to `Anywhere in <name>`, in the chips' order. `query()` sends every active code and the map. The saved view stores the map; an old view with `country` and `region` migrates to `{ [country]: region }` on read, and one with a country and no region to that country's "anywhere".

- [ ] **Step 4: Run the suite**

Run: `cd b3spoken && npm test`
Expected: PASS, 0 fail.

- [ ] **Step 5: Commit**

```bash
git add b3spoken/src/helper/public/app.js b3spoken/src/helper/public/index.html b3spoken/test/panel-copy.test.mjs b3spoken/test/jobs.test.mjs
git commit -m "one region dropdown per country, and the union of both"
```

---

### Task 6: Skeleton cards while a country's jobs arrive

**Files:**
- Modify: `b3spoken/src/helper/public/app.js`, `b3spoken/src/helper/public/app.css`
- Test: `b3spoken/test/panel-copy.test.mjs`

**Interfaces:**
- Consumes: `status().fetching` (Task 2); the chips' save-then-refresh path (Task 4).

- [ ] **Step 1: Write the failing tests**

```js
test('the wait is drawn in the list area and named in the status line', () => {
  const app = read('src/helper/public/app.js');
  assert.match(app, /skel/);
  assert.match(app, /fetching/);
});
test('the skeletons stop when the refresh stops, however it ends', () => {
  // the same poll that clears "Updating jobs…" clears the skeletons: assert they are cleared where refreshing goes false
  assert.match(read('src/helper/public/app.js'), /refreshing/);
});
test('the skeleton pulse is an animation, so the stylesheet-wide reduced-motion guard turns it off', () => {
  const css = read('src/helper/public/app.css');
  assert.match(css, /\.skel[^}]*\{[^}]*animation/s);                 // it pulses with animation, not a transition
  assert.match(css, /prefers-reduced-motion[^}]*\*[^}]*animation-duration:\s*\.01ms\s*!important/s);
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `cd b3spoken && node --test test/panel-copy.test.mjs`
Expected: FAIL — no `.skel`.

- [ ] **Step 3: Draw the skeletons, and clear them on every exit**

Render them in the job-list area only, so the filter row does not move. Clear them when the poll sees `refreshing` go false — which covers the failure case as well as success, because `refresh()` clears the flag in a `finally`. Put the pulse inside the stylesheet's existing `prefers-reduced-motion` guard.

- [ ] **Step 4: Run the suite**

Run: `cd b3spoken && npm test`
Expected: PASS, 0 fail.

- [ ] **Step 5: Commit**

```bash
git add b3spoken/src/helper/public/app.js b3spoken/src/helper/public/app.css b3spoken/test/panel-copy.test.mjs
git commit -m "skeleton cards while a country's jobs arrive"
```

---

### Task 7: Drive it in a real browser, and write it down

**Files:**
- Create: `b3spoken/scripts/board-country-check.mjs`, `docs/work/2026-12-20-board-country-picker.md`
- Modify: `docs/STATE.md`, `docs/work/README.md`

**Interfaces:** none. This task proves the five tasks above work together, which no source-text test can.

- [ ] **Step 1: Write the browser check**

Follow `scripts/setup-ui-check.mjs`: start the real helper on a temporary data folder with `offline: true`, serve it, drive `/` in Playwright. Dev-only, never imported by shipped code, never run in CI. It should walk: one country → the chips show Canada with a disabled × → add the UK → the block appears and the job count does not move → save → both chips, two region dropdowns → × the UK → one chip again → re-add the UK → **it comes back with its answers and no block** (Review Focus 3).

Two more it must cover, because nothing else does:
- **Review Focus 4:** start the app with a settings file written in the old shape (`country: 'CA'`, `region: 'ON'`) and assert the Canadian dropdown comes up on Ontario and the UK's on anywhere.
- **Review Focus 5:** with the helper offline so the new country's pool cannot be fetched, save the block and assert the country is still in the profile, the problem line appears, and no skeleton card is left on screen.

- [ ] **Step 2: Run it**

Run: `cd b3spoken && node scripts/board-country-check.mjs`
Expected: every line `ok`.

- [ ] **Step 3: Write the work page and update the state**

A `docs/work/` page following the others, linking this plan and the design, plus its row in `docs/work/README.md` and an entry in `docs/STATE.md`. `STATE.md` currently carries "Tell existing users the country picker is there" as a waiting item — this work is the answer to it, so that item goes.

- [ ] **Step 4: Run all three checks**

Run: `cd b3spoken && npm test`, `node b3spoken/scripts/public-build-check.mjs`, `node b3spoken/scripts/docs-privacy-check.mjs`
Expected: all pass.

- [ ] **Step 5: Commit, then stop**

The owner pushes, merges, cherry-picks onto the private branch and cuts the release. Do none of those.

```bash
git add b3spoken/scripts/board-country-check.mjs docs/
git commit -m "drive the country picker in a real browser, and write it down"
```
