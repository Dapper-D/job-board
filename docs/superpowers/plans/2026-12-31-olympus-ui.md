# Olympus UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the board a dashboard, a navigation rail and a classical visual identity, without losing a single
capability it has today.

**Architecture:** One page, one hash router. `index.html` gains a rail, a top bar, a dashboard and one container
per view; `app.js` gains a router that shows exactly one container at a time and leaves every existing render
function in place. A second stylesheet carries the identity. No framework, no new runtime dependency.

**Tech Stack:** Hand-written ES modules in the browser, no build step. Node's own test runner for the suite.
Playwright for the dev-only browser checks (never in CI).

**Spec:** `docs/superpowers/specs/2026-12-31-olympus-ui-design.md` — read it before Task 1. It carries the four
questions the owner has not answered and the rulings already made; this plan implements the working answers.

## Global Constraints

- **No npm runtime dependencies.** Runtime code imports `node:*` and relative paths only. No router library, no
  icon package, no CSS framework.
- **Every served file goes in BOTH registries:** `STATIC` in `src/helper/server.mjs` and `ASSET_FILES` in
  `src/helper/assets.mjs`. `test/assets.test.mjs` checks one direction only; check the other by hand.
- **No image files.** Column, meander, laurels, emblem, icons and job plates are CSS or inline SVG.
- **The CSP is `style-src 'self'` with no `unsafe-inline`.** An inline `style="..."` attribute is silently
  dropped. Computed values use `el.style.setProperty` or SVG presentation attributes.
- **Never present `match.score` (out of 100) and `review.fitScore` (out of 10) as the same number.** No
  conversion between the two scales, in either direction, anywhere.
- **No capability is removed.** Every button, panel and entry point that exists in `card()` today still works
  from the card after this plan.
- **Accessibility floor:** visible `:focus-visible` on every control; no body text below 4.5:1; every control
  keeps an accessible name; `prefers-reduced-motion` honoured; no horizontal page scroll at 400px.
- **Tests before UI.** Task 1 lands the browser check and every later task extends it in the same commit as its
  code.
- Checks before any commit: `cd b3spoken && npm test`, then `node b3spoken/scripts/public-build-check.mjs`, then
  `node b3spoken/scripts/docs-privacy-check.mjs`.

## Review Focus

Five things the spec implies, that a person will hit, and that no task's main body would otherwise test. Each
has its pinning test named in the task that owns the code.

1. **A job carrying no score at all** — no `match.score` and no `review.fitScore`. It must render *no ring*, not
   a ring filled to zero and not "0". (Task 8)
2. **An empty board** — a fresh install, or filters that match nothing. The dashboard's four figures must read
   as zero or be omitted; Avg Fit Score must never render `NaN` from dividing by no reviewed jobs. (Task 7)
3. **An unknown hash route** — a typo, or a bookmark from a later version. It must fall back to the dashboard,
   not leave every container hidden and the page blank. (Task 5)
4. **A very long job title or employer name** — in the dashboard's compact row and in the rail at 400px. It must
   wrap or ellipsize, and must not force horizontal page scroll. (Task 7)
5. **A picker with nothing to pick** — nothing tracked and nothing scored. The page must say so in words, not
   render an empty control the person can click into. (Task 9)

---

### Task 1: The board browser check, on a seeded pool

The protection for everything after this. It asserts the board **as it is today**, so every later task has a
baseline that must keep passing.

**Files:**
- Create: `b3spoken/scripts/lib/ui-harness.mjs`
- Create: `b3spoken/scripts/board-ui-check.mjs`
- Modify: `b3spoken/scripts/setup-ui-check.mjs` (switch to the harness; its assertions are unchanged)

**Interfaces:**
- Consumes: `createApp` from `src/helper/main.mjs`, `createServer` from `src/helper/server.mjs`, `makeJob` from
  `src/scan/job.mjs`.
- Produces: `startHarness({ jobs = [], deps = {}, viewport } ) -> { app, base, dir, page, browser, ok, done }`
  from `scripts/lib/ui-harness.mjs`. `ok(cond, msg)` logs `ok  `/`FAIL` and counts failures; `done()` closes the
  browser and server and exits non-zero if any failed.

**Ruling recorded here:** the board check is a **new script**, not an extension of `setup-ui-check.mjs`. That
script exists to drive `/setup`; a two-in-one script that takes twice as long is a script that stops being run.
The shared bootstrap is extracted so there is one copy, and `setup-ui-check.mjs` moves onto it in this same task
so the extraction is proven by the check that already worked.

**The seeding pattern already exists** — copy it from `test/helper.test.mjs` lines 77-82: build `{ gz, meta }`
with gzip + SHA-256 over `{ version: 1, jobs }`, write `pool.json.gz` and `pool-meta.json` into the temp dir,
`createApp(dir, { offline: true })`, then `await app.refresh()`. `offline: true` skips the download; `refresh()`
loads what is on disk.

- [ ] **Step 1: Write `scripts/lib/ui-harness.mjs`**

Exports `startHarness` with the signature above. It makes a temp dir, writes the seeded pool when `jobs` is
non-empty, creates the app with `{ offline: true, log: () => {}, deps: { detect: async () => ({}), ...deps } }`,
calls `app.refresh()`, starts `createServer(app, { token: 'tok' })` on port 0, resolves Playwright via
`process.env.PLAYWRIGHT_PATH || join(execSync('npm root -g'), 'playwright')` exactly as `setup-ui-check.mjs`
does today, and opens one page with `pageerror` and `console` error listeners that increment the failure count.

- [ ] **Step 2: Point `setup-ui-check.mjs` at the harness and run it**

Run: `node b3spoken/scripts/setup-ui-check.mjs`
Expected: every line it printed before still prints `ok`, and the final count is unchanged.

- [ ] **Step 3: Write `scripts/board-ui-check.mjs` against today's board**

Seed twelve jobs via `makeJob` — a spread of Canadian and British locations, one remote, one with no posting
date, two with a tracked status set through `app` so the Applied tab is not empty. Assert, on `/`:
the list renders twelve rows; `#count` reports twelve; typing in `#q` narrows it; clicking the Applied tab
changes the rows and hides the board's own filters while leaving `#q` and `#sort` visible; the Follow-ups tab
loads; every button inside the first card is present by accessible name (Make, Prep, Contacts, Review, Writing
help, Answers, Track); no page error fired; no horizontal scroll at 400px.

- [ ] **Step 4: Run it and confirm it passes on the unchanged board**

Run: `node b3spoken/scripts/board-ui-check.mjs`
Expected: all `ok`, exit 0. A FAIL here is a defect in the check, not in the board — the board is untouched.

- [ ] **Step 5: Run the suite and the two guards**

Run: `cd b3spoken && npm test` → 672 pass. Then `node b3spoken/scripts/public-build-check.mjs` and
`node b3spoken/scripts/docs-privacy-check.mjs`.

- [ ] **Step 6: Commit**

```bash
git add b3spoken/scripts/lib/ui-harness.mjs b3spoken/scripts/board-ui-check.mjs b3spoken/scripts/setup-ui-check.mjs
git commit -m "add a dev browser check for the board, on a seeded job pool"
```

---

### Task 2: The stylesheet, and both registries

Small, and deliberately its own task: a file served but unregistered 404s in the built executable, and a file
registered but unserved passes `test/assets.test.mjs`. This is the gap that nearly shipped a broken setup page.

**Files:**
- Create: `b3spoken/src/helper/public/olympus.css`
- Modify: `b3spoken/src/helper/server.mjs` (`STATIC`), `b3spoken/src/helper/assets.mjs` (`ASSET_FILES`),
  `b3spoken/src/helper/public/index.html`, `b3spoken/src/helper/public/setup.html`
- Test: `b3spoken/test/assets.test.mjs`

**Interfaces:**
- Produces: the custom-property palette every later task styles against — background, panel, ink, muted, line,
  gold, gold-dim, ok, warn, bad — defined on `:root`, plus `--rail-w`. Later tasks add rules to this file and
  never redefine these.

- [ ] **Step 1: Write the failing test**

In `test/assets.test.mjs`, add `every STATIC route has a file in ASSET_FILES` — the direction the suite does not
check today. It maps each `STATIC` key to `src/helper/public/<basename>` and asserts membership in `ASSET_FILES`.

- [ ] **Step 2: Run it and watch it fail**

Run: `cd b3spoken && npm test -- --test-name-pattern "STATIC route"`
Expected: FAIL — `/olympus.css` is not yet in either registry, once Step 3 adds it to `STATIC` only. Run it
again after adding the `STATIC` entry alone to see the test do its job, then complete the registration.

- [ ] **Step 3: Add the file and register it in both places**

`olympus.css` carries only the palette tokens and a `@media (prefers-reduced-motion: reduce)` guard at this
stage — no layout. Add `'/olympus.css': 'text/css; charset=utf-8'` to `STATIC`, add
`'src/helper/public/olympus.css'` to `ASSET_FILES`, and link it with `<link rel="stylesheet" href="/olympus.css">`
**after** `/app.css` in both `index.html` and `setup.html`. Never reached by `@import`, which neither the assets
test nor the CSP would tolerate.

- [ ] **Step 4: Run the suite and the board check**

Run: `cd b3spoken && npm test` then `node b3spoken/scripts/board-ui-check.mjs`
Expected: all pass; the board looks exactly as before, because the file carries no layout yet.

- [ ] **Step 5: Commit**

```bash
git add b3spoken/src/helper/public/olympus.css b3spoken/src/helper/server.mjs b3spoken/src/helper/assets.mjs b3spoken/src/helper/public/index.html b3spoken/src/helper/public/setup.html b3spoken/test/assets.test.mjs
git commit -m "add the Olympus stylesheet and check both asset registries"
```

---

### Task 3: Split `card()` into a header and a body

A pure refactor. The dashboard needs a compact job row; `card()` today returns an `li.job` carrying seven
buttons and five panels, and rendering that on the dashboard would put a full card there.

**Files:**
- Modify: `b3spoken/src/helper/public/app.js`
- Test: `b3spoken/scripts/board-ui-check.mjs`

**Interfaces:**
- Produces: `cardHead(j) -> HTMLElement` — the title, employer, location, pay, posted-at, score column and
  apply link, with no buttons and no panels. `card(j) -> HTMLLIElement` keeps its exact signature and return
  type and now calls `cardHead` for its top half. Later tasks call `cardHead` and never `card` for compact rows.

- [ ] **Step 1: Extend the board check first**

Add to `scripts/board-ui-check.mjs`: the first card still shows title, employer, location and its apply link,
and still carries all seven buttons. This is the assertion that catches a refactor that drops something.

- [ ] **Step 2: Run it against the unchanged board**

Run: `node b3spoken/scripts/board-ui-check.mjs`
Expected: PASS — the assertions describe today's card, so they pass before the refactor and must pass after.

- [ ] **Step 3: Extract `cardHead(j)` in `app.js`**

Move the markup above the button row out of `card()` into `cardHead`, and have `card()` append its result. No
behaviour changes, no element loses a class, an id or an accessible name. Nothing else in `card()` is
restructured — the split is for the dashboard, not a licence to tidy.

- [ ] **Step 4: Run the check and the suite**

Run: `node b3spoken/scripts/board-ui-check.mjs` then `cd b3spoken && npm test`
Expected: both pass unchanged.

- [ ] **Step 5: Commit**

```bash
git add b3spoken/src/helper/public/app.js b3spoken/scripts/board-ui-check.mjs
git commit -m "split the job card into a header and a body"
```

---

### Task 4: Lift the panel fetches out of the card handlers

`drawPrep(box, p)` takes the prep payload, not a job; `drawContacts(box, j, r, again)` takes a loaded response
and a reload callback closed over the card's own button. The `POST` calls, their error paths and the button
label states live inside `card()`'s click handlers. Task 9's pages need the same fetches, and duplicating an
error path is how two error paths drift.

**Files:**
- Modify: `b3spoken/src/helper/public/app.js`
- Test: `b3spoken/scripts/board-ui-check.mjs`

**Interfaces:**
- Produces:
  - `loadPrep(jobId, box, btn) -> Promise<void>` — POSTs `/api/jobs/:id/prep`, drives `btn`'s disabled state and
    label, renders through `drawPrep(box, payload)`, and writes the failure into `box` on error.
  - `loadContactsFor(j, box, btn, { again = false }) -> Promise<void>` — the same shape for contacts, passing
    itself as `drawContacts`'s fourth argument.
  - `cardFiles` becomes `Map<string, Set<fn>>`. `watchFiles(jobId, fn) -> () => void` adds a callback and
    returns its remover; `showReadyDocs()` calls every callback in each job's set.
- `drawPrep` and `drawContacts` keep their current signatures and bodies. Only the callers change.

- [ ] **Step 1: Extend the board check first**

Assert: clicking Prep on a card renders the prep panel and the button returns to its resting label; clicking
Contacts renders the contacts panel; and — the collision this fixes — with a prep panel open, a list refresh
(`#refresh`) leaves the open panel's download callback still registered, so a document finished afterwards
still appears without a reload.

- [ ] **Step 2: Run it and watch the third assertion fail**

Run: `node b3spoken/scripts/board-ui-check.mjs`
Expected: the first two pass; the refresh assertion FAILS, because `load()` calls `cardFiles.clear()`.

- [ ] **Step 3: Implement the three functions above**

Replace the fetch bodies inside the Prep and Contacts click handlers with calls to `loadPrep` and
`loadContactsFor`. Change `cardFiles` to hold a `Set` per job id, add `watchFiles`, and have `load()` clear only
the entries belonging to cards it is about to replace, not the whole map.

- [ ] **Step 4: Run the check and the suite**

Run: `node b3spoken/scripts/board-ui-check.mjs` then `cd b3spoken && npm test`
Expected: all three assertions pass; suite unchanged.

- [ ] **Step 5: Commit**

```bash
git add b3spoken/src/helper/public/app.js b3spoken/scripts/board-ui-check.mjs
git commit -m "lift the prep and contacts fetches out of the card handlers"
```

---

### Task 5: The hash router and the view containers

**Files:**
- Modify: `b3spoken/src/helper/public/index.html`, `b3spoken/src/helper/public/app.js`,
  `b3spoken/src/helper/public/app.css`
- Test: `b3spoken/scripts/board-ui-check.mjs`, `b3spoken/test/panel-copy.test.mjs`

**Interfaces:**
- Produces: `ROUTES` — an ordered array of `{ hash, label, group }` for `#dashboard`, `#matches`, `#tracked`,
  `#followups`, `#docs`, `#prep`, `#contacts`, `#settings`; `show(hash) -> void`, which hides every
  `.view` and unhides the one whose id matches, falling back to `#dashboard` for anything unrecognised;
  `currentRoute() -> string`.
- The existing `view` variable keeps its meaning — the API's tracked view — and is set by the Tracked page's own
  control, not by the router. `#matches` sets it to `""`, `#followups` to `"due"`.

- Produces: **the shared board surface.** `#matches`, `#tracked` and `#followups` all render into the one
  `#list`, with one `#count`, `#pager`, `#skel` and filter row between them, so they cannot each own a copy.
  Those elements are direct children of `<main>`, outside every `.view`, and a `no-board` class on `<main>`
  hides the whole surface on the five routes that are not list routes. Visibility therefore has two
  mechanisms — `hidden` on the views, `no-board` on `<main>` — and later tasks must use both. `BOARD_ROUTES`
  names the routes that show the surface.

**This supersedes the earlier draft of this task, which said to wrap the filters, list and pager inside
`#matches`.** That was self-contradictory: the same task requires `#pager`, `#count` and `#skel` to stay
outside every view, and gives Tracked and Follow-Ups their own containers without saying how they render a
list they share. The shared surface is the only arrangement that satisfies the accessibility constraint, and
"one view at a time" still holds — eight `.view` sections, exactly one unhidden.

**What must not regress:** `#skel` and `#count` stay **outside** every `.view` container. `drawSkeletons` writes
into `#skel` and the pager and the "Moved to Applied" announcement write into and `focus()` `#count`; inside a
hidden view they would announce to nobody.

- [ ] **Step 1: Extend the board check first**

Assert: the default route shows exactly one view; `location.hash = '#tracked'` shows Tracked and hides Job
Matches; going back to `#matches` keeps the text typed in `#q`; **`#nonsense` falls back to the dashboard and
leaves no page blank** (Review Focus 3); `#skel` and `#count` are not inside any `[hidden]` ancestor.

- [ ] **Step 2: Run it and watch it fail**

Run: `node b3spoken/scripts/board-ui-check.mjs`
Expected: FAIL — there are no `.view` containers yet.

- [ ] **Step 3: Add the containers to `index.html`**

Wrap today's filters, list and pager in `<section id="matches" class="view">`. Add `<section class="view"
hidden>` containers for the other seven ids. Move the `.tabs` nav inside `#tracked`. Leave `#skel`, `#count`,
`#pager`, `#health`, `#problems` and the paste box where the comments in `app.js` say they belong.

`#settings` is not left empty: it carries the "Edit setup" link that is in the header today, the Job Bank
keywords box (`.keywords`, moved here from the board), and the Check for updates and Health check buttons.
Those four controls move out of the header, which the top bar replaces. Moving them is not removing them —
the board check asserts each still works from its new home.

- [ ] **Step 4: Implement `ROUTES`, `show` and `currentRoute` in `app.js`**

`init()` calls `show(location.hash)` after its existing setup and binds `hashchange`. The `.tabs` handler keeps
its current body — it still sets `view`, redraws skeletons and manages the filter row's visibility — and gains
nothing from the router.

- [ ] **Step 5: Run the check and the suite**

Run: `node b3spoken/scripts/board-ui-check.mjs` then `cd b3spoken && npm test`
Expected: all pass. Every earlier assertion about the list and the tabs still passes, because the markup moved
but did not change.

- [ ] **Step 6: Commit**

```bash
git add b3spoken/src/helper/public/index.html b3spoken/src/helper/public/app.js b3spoken/scripts/board-ui-check.mjs b3spoken/test/panel-copy.test.mjs
git commit -m "add a hash router and one container per view"
```

---

### Task 6: The navigation rail

**Files:**
- Modify: `b3spoken/src/helper/public/index.html`, `b3spoken/src/helper/public/app.js`,
  `b3spoken/src/helper/public/olympus.css`, `b3spoken/src/helper/public/app.css`
- Test: `b3spoken/scripts/board-ui-check.mjs`

**Interfaces:**
- Consumes: `ROUTES` and `currentRoute()` from Task 5.
- Produces: `drawRail() -> void`, which renders the rail from `ROUTES` into `#rail` and marks the current item
  with `aria-current="page"`. The router calls it on every route change.

The three groups are the `group` field on `ROUTES`: the job flow, then documents and preparation, then
settings. Items are `<a href="#...">` with text, never an icon alone.

**Three things carried into this task from earlier reviews:**

1. **The rail is what makes Settings reachable.** Task 5 moved Edit setup, the keywords box, Check for updates
   and Health check out of the header into `#settings`, and left a temporary `<a href="#settings">` in the
   header to bridge the gap. Delete that temporary link in this task — the rail replaces it. Two details:
   revert `app.css`'s `.setup-link, #settingsLink` selector to `.setup-link` when the link goes, or it is left
   as a dead selector; and the board check finds Settings by accessible name rather than by selector, so a rail
   `<a>` reading "Settings" matches it — but leaving the temporary link beside the rail makes two matches and
   Playwright's strict mode will fail on it.
2. **Set `color-scheme: dark`** when the Olympus tokens are first applied to anything. `olympus.css` defines a
   dark palette with no `color-scheme`, and `app.css` sets it only inside its own dark media query, so native
   controls — selects, scrollbars — stay light on a dark page for anyone whose system is in light mode.
3. **Assert that all seven tracked tabs exist** before the rail changes navigation. Task 1's check covers only
   the Applied tab; the badges, `#dueCount` and the Interview, Offer, Rejected and Not interested tabs are
   unasserted, so the rail could displace one without anything noticing.

- [ ] **Step 1: Extend the board check first**

Assert: the rail lists all eight sections by accessible name; clicking Interview Prep moves to `#prep`; the
current item carries `aria-current="page"`; at 880px wide the rail is a horizontal scroller and the page has no
horizontal scroll; at 400px still no horizontal page scroll (Review Focus 4 shares this assertion).

- [ ] **Step 2: Run it and watch it fail**

Run: `node b3spoken/scripts/board-ui-check.mjs`
Expected: FAIL — no `#rail`.

- [ ] **Step 3: Add `<nav id="rail">` to `index.html` and implement `drawRail()`**

- [ ] **Step 4: Style the rail in `olympus.css`**

A two-column grid on `body` at `--rail-w` wide, collapsing to a single column with a horizontal scroller below
900px. `app.css` has no rail and no 900px query today — its only width queries are at 560px — so this is written
from scratch and must leave those 560px rules working underneath it.

- [ ] **Step 5: Run the check and the suite**

Run: `node b3spoken/scripts/board-ui-check.mjs` then `cd b3spoken && npm test`

- [ ] **Step 6: Commit**

```bash
git add b3spoken/src/helper/public/index.html b3spoken/src/helper/public/app.js b3spoken/src/helper/public/olympus.css b3spoken/scripts/board-ui-check.mjs
git commit -m "add the navigation rail"
```

---

### Task 7: The dashboard

**Files:**
- Modify: `b3spoken/src/helper/public/index.html`, `b3spoken/src/helper/public/app.js`,
  `b3spoken/src/helper/public/olympus.css`
- Test: `b3spoken/scripts/board-ui-check.mjs`, `b3spoken/test/panel-copy.test.mjs`

**Interfaces:**
- Consumes: `cardHead(j)` from Task 3; `show` from Task 5.
- Produces: `drawDashboard(r) -> void`, taking the `GET /api/jobs` response for the untracked view and
  rendering the four figures plus the top four matches as `cardHead` rows with a "View All" to `#matches`.

**The two populations.** `total` is filtered; `counts` is `viewCounts(app.jobs())` over the whole pool and
ignores the filters. Matched Jobs uses `total`. Applications uses `counts.applied` and Follow-Ups uses
`counts.due`, and **both carry the words "all countries" beneath them**, because with a country filter on they
are counting jobs the person is not looking at. This is the owner's open question 1; the label is the working
answer, not the final one.

**Avg Fit Score** averages `review.fitScore` only, over the jobs in the response that carry one, shown out of
10. It is omitted entirely when none do. It never touches `match.score`.

- [ ] **Step 1: Extend the board check first**

Assert: the dashboard shows four figures; Matched Jobs equals `total` from the API and falls when a country
filter is applied while Applications does not; the dashboard lists four rows and each is a header row with no
Make or Prep button; "View All" moves to `#matches`. Then, with a pool seeded so that **no job carries a
review**: the Avg Fit tile is absent and no figure reads `NaN` (Review Focus 2). With a pool seeded empty:
every figure reads zero and the page is not blank. With one job titled 140 characters long: no horizontal page
scroll at 400px (Review Focus 4).

- [ ] **Step 2: Run it and watch it fail**

Run: `node b3spoken/scripts/board-ui-check.mjs`
Expected: FAIL — `#dashboard` is empty.

- [ ] **Step 3: Implement `drawDashboard(r)` and call it from `load()`**

`load()` already has the response in hand; it calls `drawDashboard(r)` when the untracked view is loaded. No
new endpoint and no second request.

**Two preconditions this task must handle, both found in Task 5's review:**

1. **Remove `#dashboard` from `BOARD_ROUTES`.** Task 5 left it there so the default route was not blank, which
   means the dashboard currently shows the raw job list. Removing it is this task's job. The default-route
   assertions that test *list* behaviour — "the board loads at 400px" among them — then need navigation to
   `#matches` added. That is a navigation change only: do not alter any of their conditions.
2. **The figures must draw even when the session does not open on a list route.** Once `#dashboard` leaves
   `BOARD_ROUTES`, `show()` returns early without loading, so a person who opens on `#tracked` or
   `#followups` — where `view` is not `""` — never produces an untracked response, and the dashboard's figures
   never draw at all. Fetch what the dashboard needs when the dashboard is shown, rather than relying on a
   list load having happened to have run.

- [ ] **Step 4: Style the figure tiles and the compact rows**

- [ ] **Step 5: Run the check and the suite**

Run: `node b3spoken/scripts/board-ui-check.mjs` then `cd b3spoken && npm test`

- [ ] **Step 6: Commit**

```bash
git add b3spoken/src/helper/public/index.html b3spoken/src/helper/public/app.js b3spoken/src/helper/public/olympus.css b3spoken/scripts/board-ui-check.mjs b3spoken/test/panel-copy.test.mjs
git commit -m "add the dashboard"
```

---

### Task 8: The fit ring

**Files:**
- Modify: `b3spoken/src/helper/public/app.js`, `b3spoken/src/helper/public/olympus.css`,
  `b3spoken/src/helper/public/index.html` ("What the labels mean")
- Test: `b3spoken/scripts/board-ui-check.mjs`, `b3spoken/test/panel-copy.test.mjs`

**Interfaces:**
- Produces: `fitRing(j) -> HTMLElement | null` — inline SVG. Returns `null` when the job carries neither
  `match.score` nor `review.fitScore`. `cardHead` calls it.

Three cases, and the two scales never meet:
- `review.fitScore` present: ring fills to `fitScore / 10`, centre reads `N/10`.
- else `match.score` present: ring fills to `score / 100`, centre reads the number, label underneath.
- else: `null`, and the score column renders empty.

**The ring does not swallow the other two figures.** A reviewed job renders `${call} · tech X/10 · fit Y/10`
today. The tech score and the call stay as text beside the ring; the Strong/Good/Stretch label keeps its colour
and sits with it.

The fill is set with `el.style.setProperty` or an SVG attribute. An inline `style` attribute is dropped by the
CSP.

- [ ] **Step 1: Extend the board check first**

Assert, on a seeded pool carrying one reviewed job, one scored-only job and **one job with neither**: the
reviewed job's ring reads out of 10 and its tech score and call are still on the row; the scored-only job's ring
reads out of 100; **the third job has no ring element at all and renders no "0"** (Review Focus 1); the ring's
fill is actually applied, which proves the CSP point.

- [ ] **Step 2: Run it and watch it fail**

Run: `node b3spoken/scripts/board-ui-check.mjs`
Expected: FAIL — no ring.

- [ ] **Step 3: Implement `fitRing(j)` and call it from `cardHead`**

- [ ] **Step 4: Add the ring's line to "What the labels mean"**

One sentence, pinned in `test/panel-copy.test.mjs` the way the existing copy is.

- [ ] **Step 5: Run the check and the suite**

Run: `node b3spoken/scripts/board-ui-check.mjs` then `cd b3spoken && npm test`

- [ ] **Step 6: Commit**

```bash
git add b3spoken/src/helper/public/app.js b3spoken/src/helper/public/olympus.css b3spoken/src/helper/public/index.html b3spoken/scripts/board-ui-check.mjs b3spoken/test/panel-copy.test.mjs
git commit -m "replace the score badge with a fit ring"
```

---

### Task 9: The document, prep and contacts pages

**Files:**
- Modify: `b3spoken/src/helper/public/index.html`, `b3spoken/src/helper/public/app.js`,
  `b3spoken/src/helper/public/olympus.css`
- Test: `b3spoken/scripts/board-ui-check.mjs`, `b3spoken/test/panel-copy.test.mjs`

**Interfaces:**
- Consumes: `loadPrep`, `loadContactsFor`, `watchFiles` from Task 4; `showFiles` and `drawDrafts` as they are.
- Produces: `drawPicker(box, onPick) -> Promise<void>` — lists the person's tracked jobs first, then the
  highest-scoring untracked ones, and calls `onPick(job)` on a choice. Each of the three pages renders a picker
  and then its feature below.

`#docs` carries **all three** of the card's document pieces — the Make button, `showFiles`, and `drawDrafts`
("Writing help") — because someone who came here to deal with documents should not have to go back to the list
to find the drafts. This is the owner's open question 3.

**The card entry points stay.** Nothing moves out of the card; these pages are a second way in.

- [ ] **Step 1: Extend the board check first**

Assert: each of `#docs`, `#prep` and `#contacts` renders a picker; picking a job on `#prep` renders the prep
panel; picking one on `#docs` shows the Make button and the Writing help section; **with a pool seeded so
nothing is tracked and nothing scored, the picker says so in words and renders no empty control** (Review Focus
5); and every card entry point still works from the list afterwards.

- [ ] **Step 2: Run it and watch it fail**

Run: `node b3spoken/scripts/board-ui-check.mjs`
Expected: FAIL — the three containers are empty.

- [ ] **Step 3: Implement `drawPicker` and the three pages**

- [ ] **Step 4: Run the check and the suite**

Run: `node b3spoken/scripts/board-ui-check.mjs` then `cd b3spoken && npm test`

- [ ] **Step 5: Commit**

```bash
git add b3spoken/src/helper/public/index.html b3spoken/src/helper/public/app.js b3spoken/src/helper/public/olympus.css b3spoken/scripts/board-ui-check.mjs b3spoken/test/panel-copy.test.mjs
git commit -m "add the documents, prep and contacts pages"
```

---

### Task 10: The visual identity

The look the owner approved. Everything before this was structure; this is the part he will judge.

**Files:**
- Modify: `b3spoken/src/helper/public/olympus.css`, `b3spoken/src/helper/public/index.html`
- Test: `b3spoken/scripts/board-ui-check.mjs`

**Interfaces:**
- Consumes: the palette tokens from Task 2.

The column, the meander border, the laurels and the employer crest are CSS gradients and inline SVG — no image
files, and nothing fetched at runtime. The crest is the employer's initial on aged marble; it must never read as
a photograph of that employer's premises, because no such photograph exists.

**Three things from the mockup do not ship:** its invented fit percentages, the repeated temple plate on every
row, and the A/B switch.

- [ ] **Step 1: Extend the board check with the contrast floor**

Assert via `getComputedStyle`: body text, the rail's items and the Apply button are each at or above 4.5:1
against their own background. The December audit found an Apply button at 2.49:1; that is what this assertion
exists to stop recurring.

- [ ] **Step 2: Run it and watch the contrast assertions fail or pass against the current palette**

Run: `node b3spoken/scripts/board-ui-check.mjs`
Expected: a clear pass/fail per element, with the measured ratio printed so a borderline value is visible.

- [ ] **Step 3: Write the identity rules in `olympus.css`**

The spec's "Where the mockup is not the specification" section and the approved mockup together carry the
detail. Build the column, meander and laurels as gradients and inline SVG, against the Task 2 palette tokens.
Where the mockup and the spec disagree, the spec wins.

- [ ] **Step 4: Run the check, the suite and both guards**

Run: `node b3spoken/scripts/board-ui-check.mjs`, `node b3spoken/scripts/setup-ui-check.mjs`,
`cd b3spoken && npm test`, `node b3spoken/scripts/public-build-check.mjs`,
`node b3spoken/scripts/docs-privacy-check.mjs`
Expected: all pass.

- [ ] **Step 5: Screenshot the dashboard, Job Matches and one feature page at 1280px and 400px**

`--shots` is already supported by the harness pattern. These go to the owner, not into the repository.

- [ ] **Step 6: Commit**

```bash
git add b3spoken/src/helper/public/olympus.css b3spoken/src/helper/public/index.html b3spoken/scripts/board-ui-check.mjs
git commit -m "add the Olympus visual identity"
```
