# Decisions

Every ruling made on the owner's behalf, newest first, with what it costs if it was wrong.

Read this before re-deciding something. A decision already made and recorded here does not get re-litigated by
the next session; a decision that turns out to have been wrong is findable, with the reason it was made and the
price of being wrong already written down.

A ruling is a decision about a conflict — the plan said one thing and the code or the spec said another, or
nobody had decided and something had to be. It is not a note about a polish job declined; those live in the
ledger of the run that declined them.

---

## 2026-12-20 — The board can no longer look at one country without removing it

From [`work/2026-12-20-board-country-picker.md`](work/2026-12-20-board-country-picker.md).

- **The country chips replaced the country filter, and nothing replaced it as a view.** Before, a dropdown in
  the filter row let a person look at one country while both pools kept downloading and scoring; flipping back
  was instant and changed nothing. A native `<select>` cannot carry a remove button per option, so the chips
  took its place. The x on a chip is not the same thing: it edits the profile, stops that country's pool being
  downloaded, drops its jobs from the merge and kicks a full refresh and re-score. The region dropdowns cannot
  substitute, because a country's dropdown offers "anywhere in it" or one of its regions and has no "none of
  these". So there is now no way to hide one country's jobs short of removing the country. **Raised with the
  owner on 2026-12-20 and accepted**: he would rather see both countries than carry a second control, and the
  answers are kept either way. *If wrong:* he wants to narrow to one country, finds the x is the only way, and
  pays a refresh each direction. The fix, if it ever bites, is the chip doing double duty - the label dims that
  country out of view, the x still removes it - which is a round of design, not a patch.

## 2026-12-15 — The unfiltered pass stays, priced

From [`work/2026-12-14-workday-uk.md`](work/2026-12-14-workday-uk.md), measured by the 2026-12-15 run of `Measure Workday per-country pass`.

- **A board that offers no filter for a requested country still gets the whole-board pass.** The alternative
  considered was to run it only where the board offers no Canadian filter either, which is what the source did
  before the per-country work. Measured: keeping it costs 172 extra pages, which is 59 seconds of wall time
  because pages go out four-wide across different hosts, and it finds 26 UK jobs on six boards that advertise no
  UK filter at all (Mastercard 11, Arctic Wolf 10, Nike 2, and one each at Walmart Canada, Plusgrade and Clio).
  A minute a scan for 26 real postings. The expensive half of that pass - a per-job lookup for every
  multi-location job - is already skipped on any board whose Canadian filter answered, and the measurement
  confirms it at zero. *If wrong:* a minute of the scan's two-hour budget is spent on 26 jobs that a UK job site
  would have carried anyway, and the narrowing above recovers it in one line.
- **The 2,000-page ceiling is not binding and does not move.** No board's job total exceeds 2,000, including the
  three previously recorded as truncated; that record came from a detector that flagged a board at the last page
  it could request rather than one actually cut off. *If wrong:* a board grows past 2,000 and loses its tail
  silently, which the measurement's ceiling line catches on the next run.

---

## 2026-12-14 — Workday per-country pass

From [`work/2026-12-14-workday-uk.md`](work/2026-12-14-workday-uk.md).

- **One paged pass per country the board offers a filter for (approach B), not one unfiltered pass plus a detail
  lookup on every multi-location job (A').** Page 0 carries the whole facet list, so finding out which countries a
  board offers costs nothing. Measured on a probe before the design: B costs about 40 extra pages (40 seconds at
  one request a second) and strands no job; A' costs about 182 seconds of lookups, leaves 36 jobs with no country,
  and spends its 150-lookup cap on the wrong board. Those are probe numbers; the measurement workflow in the work
  page re-checks them on the built code. *If wrong:* the source goes back to one pass per board and a
  multi-location job's country is recovered by opening it, at about four and a half times the time (182 seconds
  against 40) and with jobs silently unplaced.
- **One requisition returned under two countries' filters is one job carrying both countries.** Passes are merged
  by job id and the countries unioned; the first copy keeps every other field. The scan keeps only the first
  record per id, so without the merge the second country would be lost without a sign. *If wrong:* a job posted in
  two countries appears on one country's board only.
- **A pass's country is added to what the location text says, never substituted for it.** The filter is the hiring
  system's own statement, so a job under it is in that country even when it reads "3 Locations"; but a job under
  the filter whose text also names another country keeps both. *If wrong:* a multi-country job loses a country.
- **A country with no filter on a board gets no pass of its own and no guess.** The unfiltered pass runs only when a
  requested country has no filter, and it keeps today's capped per-job lookups. *If wrong:* a board with no filter
  for a country contributes nothing for it, or the unfiltered pass costs more wall time than the measurement
  allows and is dropped.
- **A filtered answer is the board's own word on where a job is _not_.** `fetchJobs` reports the countries it got a
  filtered answer for, and the scan then refuses to give a job with no country of its own the employer's home
  country for one of those. The filtered pass returned every job in that country, so a job it did not return is not
  there, whatever its "7 Locations" says. Without this, the unfiltered pass on a board with a Canadian filter and no
  UK one put every uncategorised job on a Canadian employer's global board onto the Canadian board. *If wrong:* a
  multi-location job at a Canadian employer whose own filtered pass somehow missed it reaches no board instead of
  the Canadian one - the recoverable error, not the unrecoverable one. A country whose pass **failed** is treated the
  same way: nothing is known about it that run, which is not a licence to guess.
- **The capped per-job lookups are spent only where they can gain a job.** They resolve a location and ask whether
  it is Canadian, so Canada is the only country they can ever add: they are skipped altogether on a board whose
  Canadian pass answered, and skipped per job for a job a filtered pass already returned (that copy wins the merge).
  Up to 150 lookups at half a second each, on roughly 37 boards, for no job at all. *If wrong:* a board loses the
  recovery path it needs, which the measurement's per-board detail counts would show as zero where it expected
  some.
- **A country with no entry in the facet vocabulary is skipped and said once, not scanned for.** Adding a code to
  `COUNTRIES` without labels in `FACET_LABELS` would otherwise match no filter anywhere and so put all 55 Workday
  boards on the unfiltered path - hours of added work out of a one-line edit in another file. *If wrong:* a new
  country is silently absent from Workday until someone reads the warning, which is the recoverable half.
- **A pasted link is checked against the filtered passes first, and the whole board only if it misses.** The check
  has one URL to match. Asking for the filtered passes alone costs seconds; the whole-board pass behind them costs
  up to three minutes on a board with no filter for a country he picked. Dropping that pass outright was refused:
  a real UK posting on one of the ~37 boards with no UK filter would be reported as not on the employer's live job
  list. *If wrong:* a missed posting costs one extra filtered pass before the whole-board pass runs anyway.
- **A failed pass is reported, not fatal.** The passes that answered are kept, and the board's list carries
  `partial = [{ country, error }]`, which reaches `report.json`. Only every pass failing throws, as before. *If
  wrong:* a short board count is mistaken for a quiet board.
- **The paging ceiling stays at 2,000 jobs per pass for now.** Three boards (Accenture, Nvidia, Walmart Canada) are
  already truncated by it. A faceted pass pages on its own total, so a country's pass is unaffected by an
  unfiltered board sitting at the ceiling. The ceiling moves only after the measurement. *If wrong:* a faceted
  pass over 2,000 jobs is truncated and the board's count is short.
- **The measurement is built but has not been run.** The sandbox cannot reach `*.myworkdayjobs.com`, and running it
  needs the branch on GitHub. It is a manual-only workflow. *If wrong:* the expectations above (636 UK jobs, about
  40 extra pages) are probe figures taken as fact until it runs.

## 2026-12-11 — Countries (the UK first)

From [`work/records/2026-12-11-countries-uk/ledger.md`](work/records/2026-12-11-countries-uk/ledger.md).

- **A job carries a list of countries, not one.** On the live pool, 103 jobs name both Canada and the UK
  ("Remote (Canada, United Kingdom, United States)" and the like). A single-valued field has to turn two
  countries into none, which would drop every one of them from both boards. The list is sorted, possibly empty,
  and empty means nobody's board. *If wrong:* the field is an array everywhere instead of a scalar, and a
  genuinely two-country posting shows on two boards.
- **`pool.json.gz` keeps its name, keeps being Canada, and keeps carrying `canada: true`.** Installed 0.1.21 and
  0.1.22 copies read that exact file and need no change. The scan's own description carry-forward fetches that
  same URL, and the carry-forward is the whole time budget: 4,889 of 5,171 descriptions on the 2026-12-10 run
  were reused rather than re-read. `canada` is derived from the country list when the pool is written, never
  inherited from a record. The UK pool is `pool-GB.json.gz`. *If wrong:* a renamed file strands every installed
  helper on a stale board and starves the descriptions of the scan's budget.
- **`places.mjs` is not moved or renamed.** `public-build-check.mjs` names it by path and fails if it is
  missing, and the private build's one extra feature lives inside it. UK place data is a sibling file,
  `places-gb.mjs`, and the two skip lists for foreign places are separate: the Canadian lookup skips the UK and
  the UK lookup skips Canada and the US, because one shared list would make a UK county skip itself. *If wrong:*
  a moved file trips the check that guards the public build, or a shared list leaves UK jobs with no region.
- **Pay floor and goal are per country, typed in, with no currency conversion.** Each country entry has its own
  floor, goal and currency. A figure is only compared with a floor in its own currency, and prints with its own
  symbol. *If wrong:* a person with two countries types two numbers instead of one converted figure.
- **A job is given a country only on positive evidence.** A bare ambiguous city name (a Halifax, a Richmond, a
  Manchester) assigns none, and a job with none appears on no board. Invisible is recoverable; filed under the
  wrong country gets a wrong pay floor and a wrong work-authorisation rule applied silently, which is not.
  Every rule checks an explicit country name first, then vetoes a foreign place, then falls back to weaker
  evidence; a rule added later must keep that order. *If wrong:* some real jobs are missing until the evidence
  list grows.
- **Bare "London" stays invisible, and that is final for now.** Measured: 66 of the 103 country-less UK
  postings in a bounded run, about 6% of UK postings. The recovery considered was marking UK employers'
  `homeCountry` as `GB`. Rejected, because the home-country veto does not catch bare `Chicago`, `Austin`,
  `Paris`, `Dublin`, `Sydney`, `Remote - US` or `Remote - EMEA`, so a UK employer posting in Chicago would land
  on the UK board. A narrower rule, "bare London is `GB` only where the employer's own country is `GB`", is the
  right shape if it is ever wanted. *If wrong:* about 6% of UK postings stay invisible.
- **The board's country filter comes from the profile, never from the board's own saved view filter.** The
  saved filter is what the person last narrowed the view to; it is not a statement about where they will work.
  Documents are prepared, and reviews queued, for every job in the profile's countries whatever the view shows.
  Setup writes the profile and nothing else; the view starts unfiltered and its default is never written back as
  a profile fact. *If wrong:* narrowing the view could stop documents being prepared for jobs outside it.
- **Two separate postings of one role in different countries stay two jobs; one posting spanning two countries
  stays one.** Dedupe keys on the country list, so "Account Executive (Toronto)" and "Account Executive
  (London)" are two records, while one posting naming both lands in both pools as one job. *If wrong:* a
  two-country posting shows on two boards, and a pair of near-identical postings is counted twice.
- **On a job in two of a person's countries, documents print nothing about work authorisation.** The resume
  line and the prompts use a country's rules only when the job is in exactly one of the person's countries;
  pay is judged separately, per currency. Fewest-stops survives only for the work-authorisation, clearance and
  region stops. *If wrong:* weaker output on those jobs, never a wrong statement.
- **A country's guard thresholds are separate constants.** "Lost half of yesterday's jobs" applies only when
  yesterday's count was at least 100, below that it warns, and Canada's absolute floor is unconditional, so a
  small new country can wobble without stopping Canada's publish. *If wrong:* a collapsed small country
  publishes with a warning only.

---

## 2026-12-08 — Folder-based working record

- **Executed directly on `main` rather than in a worktree on a feature branch.** The design and the plan both put
  these files on main and the owner approved both. *If wrong:* documentation commits on main that have to be
  reverted rather than abandoned with a branch.
- **Kept the owner's "push only when asked" rule over this environment's stop hook,** which asks for a push after
  every turn. He was offered three looser options on 2026-12-08 and chose to keep the rule. *If wrong:* his remote
  sits behind local main until he asks.
- **The privacy check reads markdown only.** Test fixtures and code in `.mjs` are exempt, because invented
  fixtures are the normal case there. *If wrong:* a real personal detail hard-coded into a test file is not
  caught.
- **The plan's own test fixtures were moved out of its prose into the test file.** An invented phone number and
  street address written into the plan tripped the check the plan specifies — correctly, because a plan in `docs/`
  is as public as the files it protects. *If wrong:* that step reads less literally and a future executor opens
  the test file for the exact values.
- **The owner's own reasoning is not written into any file on any branch.** The repository is public, so
  `private-job-city-address` is readable by anyone too. A sentence recording why he wanted the address fallback and
  how he planned to discuss it was removed before it was committed; the mechanical description of the feature
  stayed, because its code is already on that public branch. His reasoning lives in the private claude.ai
  project. *If wrong:* nothing lost.
- **The privacy check does not attempt to catch a sentence that reads badly about him,** only patterns. Both
  copies of `CLAUDE.md` say so, and say that judgement belongs to whoever is writing. *If wrong:* a future session
  trusts a green check and commits something embarrassing about him to a public file.
- **The two newer CI checks detect; they do not gate.** `main` *is* protected — by a repository **ruleset**
  named "Protect main", not by classic branch protection, which is why
  `gh api repos/Dapper-D/job-board/branches/main/protection` returns 404 and an earlier version of this entry
  wrongly said the branch was unprotected. The ruleset requires three status checks, and all three are the test
  suite: `test (ubuntu-latest)`, `test (windows-latest)`, `test (macos-latest)`. Neither
  `public-build-check` nor `docs-privacy-check` is among them, so both run and report but neither can block a
  merge — and PR #23, the incident that motivated `public-build-check.mjs`, was a merge. Adding those two
  contexts to the existing ruleset is his to do and would close it. *If wrong:* a leak or a private-build merge is
  noticed rather than prevented.
- **The collaborator's first name was replaced with "a collaborator" in the copied records,** where it sat beside
  a sentence about authorship. The code uses no name. *If wrong:* the records read slightly more abstractly about
  which honest sentence the check refuses.

## 2026-12-09 — The questions box

- **`checkDraft` has no credential, job-title or seniority check, and that is the largest known gap in the
  honesty machinery.** "I am a certified AWS Solutions Architect and hold a CISSP", "I led a team of eight
  engineers at my last company" — both pass every check and are shown as drafted answers. `checkDraft` catches a
  placeholder, another company's name, an unsupported duration and a sole claim on a shared project; it does not
  catch an invented qualification. Not fixed with the questions box because it is a change to the checker the
  whole apply feature shares and needs its own design: a naive certification regex would start refusing honest
  sentences. Mitigated by the box's copy, which now says answers are *checked against* his resume rather than
  drawn from it, and says to read each one. *If wrong:* an invented credential reaches an application he did not
  read carefully — the one failure mode his standing rule exists to prevent.
- **The review no longer drafts application answers at all.** That path invented the questions from the posting
  and ran none of them through `checkDraft` or `soleClaim`, so it could hand him a sole-credit claim on a jointly
  built project to paste into a form. *If wrong:* nothing — the questions box answers the form's real questions
  and checks each one.
- **Five identifier keys may fill from the store on a loose match, but only when the question is the ask.** The
  first version keyed on the key alone, and "Describe your experience with GitHub Actions." came back as his
  GitHub URL. `FLOOR` still governs everything else, so the hourly/yearly pay hazard is untouched. *If wrong:* a
  question phrased as a bare request for something he has stored is answered from the store.
- **A sole claim split across two sentences still escapes `soleClaim`**, which needs the project name and the
  ownership verb in one sentence. Unchanged from before this work; widening it needs cross-sentence tracking that
  would start refusing honest prose. *If wrong:* unchanged — this is the paraphrase gap already recorded above.

## 2026-12-08 — Apply assistant onto the private build

- **A merge from a main-based branch into `private-job-city-address` silently deletes the private identity.**
  PR #23 put that identity on `main` and `eb4918a` reverted it there, so the revert sits in the history of `main`
  and of everything cut from it. A merge replays it: git sees the incoming side as having deliberately deleted
  the private folder, port 4748, the installer name, the release workflow and the updater's tag pattern, and the
  private branch as not having touched them — so it takes the deletion, with no conflict. The suite still passes,
  because the incoming tests assert main's values. Verified on 2026-12-08 by trying it; the cherry-pick of the
  same 38 commits kept everything and passed 674 tests. This is why the rule is cherry-pick, and the private
  branch's `CLAUDE.md` now carries the reason rather than just the rule. *If wrong:* nothing — the trap is
  reproducible and was reproduced.
- **Main's apply plan and spec are not carried onto the private branch.** The record lives on `main`; the private
  branch stays code plus its own `CLAUDE.md`. *If wrong:* someone reading that branch alone has no design doc,
  and has to look at main.

## 2026-11-26 — Apply assistant, slice 1

From [`work/records/2026-11-26-apply-assistant/ledger.md`](work/records/2026-11-26-apply-assistant/ledger.md).

- **Three remaining re-review findings accepted rather than fixed:** a yearly pay figure can land in a label like
  "Minimum salary" sitting under an hourly heading; the `reformatted` tolerance accepts a read-back that contains
  the typed value; `chromeFound` defaults to present when the method is absent, reachable only from a stub. All
  three surface in the panel he reads before submitting. *If wrong:* a wrong pay number or a mangled value reaches
  a box he has to correct in Chrome himself.
- **The paraphrase gap in the sole-claim check stays open.** A claim that renames the project ("my vulnerability
  scanner") is not caught; closing it needs fuzzy project matching, which would start refusing honest sentences.
  *If wrong:* a shared project referred to by another name could be claimed without its qualifier. The setup copy
  and the review panel both say so.
- **The `shared` flag lives in its own `shared-projects.json`,** keyed by project name, not on `library.json`,
  because the library is rewritten whenever the resume is re-read. *If wrong:* the honesty check goes inert
  without anything saying so — which is why a reviewer traced it on the production path.
- **An unsupported job returns 422; 409 is for a live session or a refresh in progress.** The no-session
  `POST /api/apply/answer` write path was removed.
- **SmartRecruiters and company-embedded Greenhouse get a null `startUrl`** — the session does not start and Apply
  behaves as it did before. Their form URL cannot be derived, and reaching it would need a click the no-submit
  guard forbids. *If wrong:* those postings are never driveable.
- **ATS hosts are allowlisted per tenant, not per registrable domain.** `oraclecloud.com` as a whole domain
  allowed Oracle object storage, which can serve attacker HTML; `workday.com`, `ukg.com`, `jazz.co`, `neogov.com`
  and bare `rippling.com`/`csod.com` were similarly broad. *If wrong:* a legitimate ATS host shape nobody
  anticipated is refused and the session stops with a clear reason.
- **Chrome's `--remote-debugging-pipe` is NUL-framed, not newline-delimited.** My own task brief said otherwise
  and was wrong; both the implementer and the reviewer corrected it against Puppeteer's behaviour. Still
  unverified against real Chrome. *If wrong:* the pipe transport does not work on Windows and falls back to an
  open port.
- **`type()` passes line breaks through `Input.insertText` unchanged.** Free-text answers are multi-line, and
  `insertText` synthesises no key events, so a newline cannot submit. *If wrong:* nothing found.
- **The no-submit promise covers three routes, not one:** a mouse event, an Enter/Return/Space key event or a
  non-empty `commands` field, and a `Page.navigate` to a non-http(s) scheme. All three are refused by the public
  `send`; the raw sender is private to the connect closure. *If wrong:* a Space-activated checkbox or custom
  combobox has to be clicked by him rather than keyed.
- **The shared-project check reads an explicit `shared: true`** and was inert until Task 11 populated it. An
  unqualified sole-authorship sentence about a shared project is the failure mode this tool is most likely to
  produce and least likely to notice, because it reads as ordinary resume prose.
- **`classify` has a fourth class, `factual`** — salary, hourly rate, start date, notice, relocation, on-site
  days, travel, vehicle, relatives, accommodation, licence — never drafted by the AI; filled from the stored
  answer or paused on. `checkDraft` has no resume evidence to test an invented start date against. *If wrong:*
  more pauses than strictly needed.
- **The three form fixtures (Greenhouse, Ashby, Lever) are provisional,** written from memory because the sandbox
  cannot reach those sites. *If wrong:* the adapter tests pass against a form that differs from the real one,
  caught on the first real run.
- **A full name is matchable but never stored,** derived from first + last at fill time. Lever and Ashby ask only
  "Full name", so without it the most basic field is unfillable on two of three boards. *If wrong:* one more
  indirection in the filler.
- **Implementers worked in a separate worktree on the feature branch, never on main,** and nothing was pushed
  until the owner said so.
- **The click guard lives in the transport, not the caller.** `cdp.mjs` checks `isSubmit` before any
  `Input.dispatchMouseEvent`, so a caller cannot forget it. *If wrong:* the guard sits one layer above where the
  spec intends and a future caller could bypass it.
- **A test may import `src/scan/http.mjs`;** the no-import constraint binds shipped code under
  `src/helper/apply/`, not tests. *If wrong:* nothing at runtime; the test would need its own fixture list.
