# Olympus: a dashboard, a navigation rail, and a visual identity

Design spec. Status: draft for approval.

## What this is

B3spoken's board opens straight onto a filter row and a flat list of job cards, with every feature the app has
reached from inside a card. This replaces that shell with a left navigation rail, a dashboard home, and a
classical dark-and-gold visual identity, without changing what any feature does.

The owner approved the look from a working mockup. The mockup is the visual reference for this work; it is a
throwaway page, not code to lift.

## Why

Two separate reasons, and they want different things:

1. **Features are hidden.** Interview prep, document generation and contacts all work, and all of them live
   inside a job card, so nothing in the interface says they exist. Giving them places in a rail makes the app's
   own capabilities discoverable.
2. **There is no overview.** The board answers "what is on the list" and never "how is the search going". The
   dashboard answers the second question from numbers the app already computes.

The visual identity is the owner's call and needs no further justification here.

## Goals

- A left rail with every section the app offers, so no feature is reachable only from inside a card.
- A dashboard home: a greeting, four summary figures, and the highest-scoring matches.
- Fit scores shown as rings rather than text badges.
- One visual language across the board and setup.
- Every current feature still reachable and still behaving as it does today.

## Non-goals

- No change to the scan, the pool, matching, scoring, document generation, tracking or any network behaviour.
- No change to the HTTP API. If a view needs data the API does not serve, that is a finding to raise, not a
  licence to add an endpoint without discussion.
- No new runtime dependencies. The repository has none and the single-file build depends on that.
- No redesign of the setup pages' structure. They adopt the palette and components only.

## Anti-goals

Things that would make this a failure even if it shipped and looked right:

- **A feature that works today stops working, or quietly loses a capability.** The card panels are the risk:
  they are being given a second home, not rewritten.
- **A regression nobody notices.** The UI has almost no automated coverage. A silent break here is the same
  class of failure as the four scan bugs found in December, and the same remedy applies: a check that would
  have caught it, written before the change.
- **Binary assets in the build.** Every served file must be registered in `ASSET_FILES`; an unregistered one
  breaks the packaged executable while working perfectly in development. This has nearly shipped once.
- **A rail that is decoration.** If the nav items scroll the page rather than going somewhere, the shell is a
  costume over the old board.

## Constraints

| Constraint | Consequence for this work |
|---|---|
| No npm runtime dependencies | No framework, no router library, no icon package. Hand-written, or nothing. |
| Single-file executable | Every new served file goes in `STATIC` **and** `ASSET_FILES`. `test/assets.test.mjs` catches only files linked by `src`/`href` from the two HTML pages, so new CSS is linked with `<link>` and never reached by `@import` or `fetch`. |
| No image files | The column, laurels, meander, temple emblem, icons and job plates are all CSS or inline SVG. |
| Runs on the person's own machine | No telemetry, no fonts or assets fetched at runtime beyond what ships. |
| Browser code has no DOM test runner | Coverage is source-text pinning plus `scripts/setup-ui-check.mjs`, a dev-only Playwright script. |

## Approaches considered

**A — One page, client-side views. Chosen.** `index.html` gains the rail, the top bar and the dashboard;
`app.js` gains a hash router that shows one view at a time. The existing render functions keep their
signatures and their place; what moves is the fetch-and-error wrapper around them, which today lives inside
`card()`'s click handlers (see "What this costs inside `app.js`"). No new files, no new dependencies, and filter state and scroll position survive
moving between views.

**B — A page per view, like `/setup`.** The server already serves `setup.html` as its own route, so each
section could be a real page. Rejected: it duplicates the shell seven times, resets in-page state on every
navigation, and adds seven HTML files and seven scripts that must each be registered in `STATIC` and
`ASSET_FILES` — the exact gap that nearly shipped a broken setup screen.

**C — A UI framework.** Rejected by the no-runtime-dependencies rule.

The owner saw A and B demonstrated side by side in the mockup, where a switch makes navigation discard filter
state the way B would, and chose A.

## The views

Eight sections in the rail, in three groups.

### Group 1 — the job flow

**Dashboard** (`#dashboard`, the default). Greeting, four figures, then the top four matches as rows, with a
"View All" to Job Matches.

The four figures, and where each comes from:

| Figure | Source |
|---|---|
| Matched Jobs | `total` from `GET /api/jobs` for the untracked view, under the person's current filters |
| Applications | `counts.applied` from the same response — see the warning below |
| Follow-Ups | `counts.due` from the same response — see the warning below |
| Avg Fit Score | mean of the fit figure (below) over the jobs in the current response, rounded; omitted entirely when no job in the response carries a score |

Three of the four already exist in one API call. The fourth is computed client-side from jobs already
fetched. No new endpoint.

**The figures are two different populations, and the dashboard must not pretend otherwise.** In
`server.mjs` the response is `{ ...queryJobs(...), counts: viewCounts(app.jobs()) }`: `total` is filtered,
`counts` is computed over *every* job in the pool and ignores the filters entirely. So with "United Kingdom"
selected, Matched Jobs falls to the UK count while Applications and Follow-Ups keep counting Canadian jobs.
Until the owner rules otherwise (open question 1), the two whole-pool figures are labelled as such — "all
countries" beneath them — rather than silently reading as filtered.

**Avg Fit Score is narrower than it sounds.** It can only average `review.fitScore`, which exists only for
jobs an AI has reviewed, and only over the 20 jobs in the current page — not the whole result set. It is
labelled out of 10, over reviewed jobs, or omitted. It is never computed across `match.score` and
`review.fitScore` together: see the fit ring below.

**Job Matches** (`#matches`). The board exactly as it is today: the filter row, the list, paging. This view
owns the existing `load()` path unchanged.

**Tracked** (`#tracked`). The Applied, Interview, Offer and Rejected views, reachable from one place. The
status tabs become a control within this view rather than the app's primary navigation.

**Follow-Ups** (`#followups`). Today's `due` view.

### Group 2 — the document and preparation features

These three exist and are reached from inside a job card. They each gain a page that asks which job first.

**Resume & Cover Letter** (`#docs`), **Interview Prep** (`#prep`), **Contacts** (`#contacts`).

Each page is: a job picker, then the feature's panel rendered for the chosen job. The picker lists the
person's tracked jobs first, then the highest-scoring untracked ones. The panels are the same code the card
renders; they are not reimplemented.

**What this costs inside `app.js`.** Two of the three are a function call; the third is not:

- **Interview Prep** renders through `drawPrep(box, p)`, which takes the prep *payload*, not a job. The
  `POST /api/jobs/:id/prep` call, its error path and the button's label states live in the card's click
  handler. The page needs that fetch, so it is lifted into one function both callers use.
- **Contacts** renders through `drawContacts(box, j, r, again)`, where `again` is `loadContacts` closed over
  the card's own button and box. The page passes its own pair. Same lift.
- **Resume & Cover Letter has no single panel to move.** The card's documents feature is three pieces: the
  Make button's handler, `showFiles(box, jobId, d)`, and `drawDrafts(box, j)` behind a separate "Writing
  help" button. `#docs` is the Make button plus `showFiles` plus `drawDrafts`, assembled on the page — new
  glue, not a relocation (open question 3).
- `cardFiles` is a `Map` of job id to **one** callback, and `load()` clears it. A job open on `#docs` while
  the same job sits in the list would overwrite the other's callback, and a list refresh would drop both. It
  becomes id → `Set`, and the router does not clear entries for a view that is merely hidden.

**The card entry points stay.** Nothing is moved out of the card. A person who works from the list keeps
working from the list; the pages are a second way in, for someone who knows what they want to do before they
know which job they want to do it to.

### Group 3

**Settings** (`#settings`). Links to the existing setup pages. No new behaviour.

## The fit ring

The ring replaces the score badge on a job row. What it shows depends on what the job carries, and the two
are different scales:

- **With no AI connected:** `job.match.score`, which is out of 100. The ring fills to that percentage and the
  centre reads the number with the label underneath.
- **With an AI connected:** `job.review.fitScore`, which is out of 10. It is shown out of 10, not multiplied
  into a percentage — these are different judgements on different scales and presenting one as the other
  would misrepresent both. The ring fills to `fitScore / 10`.
- **With neither:** no ring. The row's score column is empty. A job with no score must not render as zero.

The existing `.score` label (Strong / Good / Stretch) keeps its meaning and its colour and sits with the ring.
"What the labels mean" stays, and gains a line explaining the ring.

**The ring must not swallow the other two figures.** A reviewed job renders `${call} · tech X/10 · fit Y/10`
today. A ring showing fit alone would delete the tech score and the recommendation — exactly the "quietly
loses a capability" failure this redesign is meant to avoid. The tech score and the call stay as text beside
the ring.

## Where the mockup is not the specification

The mockup was built to settle the look, and three things in it must not be copied:

1. **Invented fit percentages.** The mockup derives them from the job title so the rings have something to
   draw. Real scores come from the matching code.
2. **The job plate.** Every row in the mockup carries the same temple illustration. It does not ship: the owner
   ruled on 2026-12-31 for the employer's initial on a marble crest instead, so the plate says which employer
   the row belongs to. It must never look like a photograph of that employer's premises, because no such
   photograph exists.
3. **The A/B switch.** Demonstration scaffolding. It does not ship.

## Accessibility and behaviour that must survive

- Visible `:focus-visible` on every control, and a focus order that follows the visual order.
- The `prefers-reduced-motion` guard.
- Contrast: the palette is dark with gold accents, and gold on dark navy needs checking at small sizes.
  Nothing below 4.5:1 for body text. The December audit found an Apply button at 2.49:1; that must not recur.
- Every control keeps its accessible name. The rail's items are buttons with text, not icons alone.
- No horizontal page scroll at 400px. The rail collapses to a horizontal scroller below 900px. `app.css`
  has no rail and no 900px breakpoint today — its only width queries are at 560px — so this is written from
  scratch, and the existing 560px rules must keep working underneath it.
- **Inline `style` attributes do not work here.** The CSP is `style-src 'self'` with no `unsafe-inline`, so
  `style="--fill:73%"` in markup is silently dropped. Ring fills and any computed value are set with
  `el.style.setProperty` (as `app.js` already does) or as SVG presentation attributes.
- `drawSkeletons` writes into `#skel`, and the pager and the "Moved to Applied" announcement write into and
  focus `#count`. If those end up inside a hidden view, refresh feedback and that announcement go nowhere.
  They stay outside the view containers, or the router shows their view before writing to them.
- Status regions keep `aria-live` where they have it.

## Testing, and why it comes first

The suite has 672 tests and almost none of them touch the UI. The protection for this work is:

- **`test/assets.test.mjs`** asserts that every key in `STATIC` and every `src`/`href` in both HTML pages
  appears in `ASSET_FILES`. It does **not** see a file reached by `@import` or by `fetch`, and it does not
  check the reverse direction, so a file registered in `ASSET_FILES` but missing from `STATIC` passes the
  test and 404s in the app. New CSS is linked with `<link>` from both pages, and both registries are checked
  by hand in the task that adds a file.
- **`scripts/setup-ui-check.mjs`** drives the real helper in Playwright. It currently covers setup and the
  country picker. It must be extended to cover the new shell **before** the shell is built: that the rail
  renders every section, that the router shows one view at a time, that the dashboard's figures match the API
  response, that each picker view finds a job and renders its panel, and that every card entry point still
  works.

  **This is real work, not a one-line extension.** The script today starts `createApp(dir, { offline: true })`
  on an empty temp folder: there is no job pool, and `offline` skips the scan that would fill one. Every
  assertion above needs a seeded pool written into that folder, plus stubs for the deps the prep and contacts
  calls reach (`ask`, `findContacts`), the way the script already stubs `detect`. That seeding is the first
  task's main body.
- **`test/panel-copy.test.mjs`** pins UI source text. New copy should be pinned the same way.

The first task is the browser check. A diff of this size with no assertions in front of it is how a silent
regression ships.

## Left to the builder

- The hash route names, beyond matching the section names above.
- How the job picker is populated and ordered in detail, within "tracked first, then best-scoring".
- Whether the status tabs inside Tracked are tabs, a select, or chips.
- The internal structure of the dashboard's row component. It must not duplicate the job row's markup, and
  it must not render a full card: `card()` returns an `li.job` carrying seven buttons and five panels. So
  `card()` is split into a header part and a body part, and the dashboard renders the header alone. That
  split is expected, and is not a licence to restructure anything else in `card()`.
- Where the new CSS lives: one stylesheet or a second file. If a second, it must be registered in both
  `STATIC` and `ASSET_FILES`.

## Open questions for the owner

Four, from the builder review. Each one changes what gets built, not how it looks. Each has a working answer
so the build is not blocked; say the word and it changes.

**1. Should the dashboard's Applications and Follow-Ups respect the filters?** They cannot today: the API
returns them over the whole pool while Matched Jobs is filtered, so picking "United Kingdom" drops Matched
Jobs to the UK figure while the other two keep counting Canada. *Working answer:* leave the counts as they
are and label the two whole-pool figures "all countries", so the dashboard is honest about what it is
counting. Making them follow the filters is a server change — `viewCounts` over the filtered set — and worth
doing, but it is a separate task, not part of the shell.

**2. What should Avg Fit Score be?** The honest version of it is thin: it can only average `review.fitScore`,
which exists only for jobs an AI has reviewed, and only across the 20 jobs on the current page. With no AI
connected the tile is empty. *Working answer:* show it out of 10 over reviewed jobs on the page, labelled as
such, and omit the tile entirely when nothing on the page is reviewed. If a fourth figure that is always
present matters more, "Jobs rated Strong" is available from the same response and costs nothing.

**3. What belongs on the Resume & Cover Letter page?** There is no single documents panel in the card to move
— there are two separate things: the Make button with the file list it produces, and "Writing help" (the
drafts view) behind its own button. *Working answer:* the page carries both, since someone who came to the
page to deal with documents should not have to go back to the list to find the drafts. It means new glue
code, which is why it is worth your ruling rather than mine.

**4. Does every job row keep the same temple plate?** **Answered 2026-12-31: the employer's initial on a marble
crest.** One temple repeated down 45 rows reads as wallpaper; a per-employer crest carries information. It must
never read as a photograph of that employer's premises, because no such photograph exists.

## Rulings made in the builder review

Recorded so they are visible, not buried. These were mine to make:

- The fetch-and-error logic inside `card()`'s prep and contacts handlers is lifted into one function the card
  and the page both call. The render functions themselves keep their signatures.
- `cardFiles` becomes id → `Set` of callbacks, and a hidden view's entries are not cleared by `load()`.
- `card()` is split into a header part and a body part so the dashboard can render rows without the card's
  seven buttons. Nothing else in `card()` is restructured.
- Computed values are set with `el.style.setProperty`, never an inline `style` attribute, because the CSP
  forbids the latter.
- `#skel` and `#count` stay outside the view containers so refresh feedback and the "Moved to Applied"
  announcement still reach the person.
- New CSS is one additional stylesheet, linked with `<link>` from both pages, registered in `STATIC` and
  `ASSET_FILES`, and verified by hand in the task that adds it.
