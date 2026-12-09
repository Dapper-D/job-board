# Decisions

Every ruling made on the owner's behalf, newest first, with what it costs if it was wrong.

Read this before re-deciding something. A decision already made and recorded here does not get re-litigated by
the next session; a decision that turns out to have been wrong is findable, with the reason it was made and the
price of being wrong already written down.

A ruling is a decision about a conflict — the plan said one thing and the code or the spec said another, or
nobody had decided and something had to be. It is not a note about a polish job declined; those live in the
ledger of the run that declined them.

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
