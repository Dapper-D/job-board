# Folder-based working record — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the working record out of the agent runs that produced it and into committed folders, so the next session finds it by reading the repo instead of being told.

**Architecture:** Nothing is restructured. The superpowers skills keep writing to `docs/superpowers/specs/` and `plans/`. Added beside them: `CLAUDE.md` (standing rules, read automatically), `docs/STATE.md`, `docs/DECISIONS.md`, and `docs/work/` — one index page per piece of work pointing at its spec, plan and record, with the record itself under `docs/work/records/`. One new check script enforces the anti-goal: nothing personal and nothing private-build reaches these public files.

**Tech Stack:** Node 22 (the repo's own, no npm deps), `node:test`, markdown, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-08-folder-based-workflow-design.md`

## Global Constraints

- `main` is public. Nothing committed to it may contain the owner's home address, phone number, personal email, or study-permit information.
- The job-city address fallback is private-branch only. Prose may describe that it exists; `main` must not carry its code or a `CLAUDE.md` instruction to use it.
- No npm runtime dependencies. New scripts import `node:*` only, matching `b3spoken/scripts/public-build-check.mjs`.
- `b3spoken/scripts/public-build-check.mjs` and `.github/workflows/public-build.yml` must keep passing unchanged on `main`. Do not weaken them.
- Commit after each task. Do not push, open a PR, or merge: the owner asks for those explicitly.
- Every file written here is prose the owner reads. Plain words, no process jargon, no "leverage"/"utilise".

## Review Focus

1. A docs file that names or quotes `addressFor` must not be flagged at all: this plan's own test fixture contains that string, and so does the design doc's prose. The private build's CODE reaching main is already `public-build-check.mjs`'s job, over the real source files; this check is about the owner's personal details in markdown and nothing else. Task 1.
2. A markdown file containing `noreply@anthropic.com` or a GitHub URL must not be flagged as a personal email. Task 1.
3. The check must still pass when run in CI where the owner's `config.json` does not exist — a missing private file means skip that comparison, not fail and not silently pass everything. Task 1.
4. `CLAUDE.md` on the private branch must differ from main's by the address-fallback section and nothing else, so a future merge conflict is one hunk and legible. Task 2.
5. A record page for earlier work whose reasoning is genuinely lost must say so in words; no task may produce an invented rationale. Task 6.

---

### Task 1: The privacy check for docs

The anti-goal first, so it guards every later task's commits.

**Files:**
- Create: `b3spoken/scripts/docs-privacy-check.mjs`
- Create: `b3spoken/test/docs-privacy.test.mjs`
- Modify: `.github/workflows/public-build.yml` (add a step running the new script)

**Interfaces:**
- Consumes: nothing.
- Produces: `export function findLeaks(files)` where `files` is `Array<{path: string, text: string}>`, returning `Array<{path: string, why: string}>`. Later tasks do not import it; the CLI entry runs it over the repo's markdown.

- [ ] **Step 1: Write the failing tests**

```js
import { test } from "node:test";
import assert from "node:assert";
import { findLeaks } from "../scripts/docs-privacy-check.mjs";

const leaks = (text, path = "docs/x.md") => findLeaks([{ path, text }]);

test("a phone-shaped number is a leak", () => {
  for (const t of ["Call me on 604-555-0142.", "phone: 604 555 0142", "(604) 555-0142"])
    assert.equal(leaks(t).length, 1, t);
});

test("a personal email is a leak but the repo's own addresses are not", () => {
  assert.equal(leaks("write to dapo.omoworare@gmail.com").length, 1);
  for (const t of ["Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>", "https://github.com/Dapper-D/job-board", "support@example.com"])
    assert.equal(leaks(t).length, 0, t);
});

test("a street address is a leak", () => {
  assert.equal(leaks("1234 Kingsway Avenue, Burnaby BC").length, 1);
});

test("study-permit wording is a leak", () => {
  for (const t of ["my study permit expires", "Study Permit holder"]) assert.equal(leaks(t).length, 1, t);
});

test("the address fallback is never a leak here — public-build-check owns that", () => {
  for (const t of ["The private build adds a job-city address fallback.", "export function addressFor(lines, job, cities) {"])
    assert.equal(leaks(t).length, 0, t);
});

test("a work-type word in ordinary prose is not an address", () => {
  for (const t of ["Slice 1 took 13 tasks.", "Task 4 covers the draft check.", "port 4747"])
    assert.equal(leaks(t).length, 0, t);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd b3spoken && node --test test/docs-privacy.test.mjs`
Expected: FAIL — cannot find module `../scripts/docs-privacy-check.mjs`.

- [ ] **Step 3: Implement `findLeaks(files)` in `b3spoken/scripts/docs-privacy-check.mjs`**

Four patterns, each carrying its own `why` in plain words: a North-American phone shape; an email whose domain is not on a small allowlist (`anthropic.com`, `github.com`, `example.com`); a street address (a number of 1-5 digits followed by a capitalised word and a street-type word — Street, St, Avenue, Ave, Road, Rd, Drive, Dr, Way, Boulevard, Blvd, Crescent, Cres, Place, Pl, Court, Ct, Lane); and `study permit`, case-insensitive.

Nothing about the private build is checked here. `public-build-check.mjs` already guards that, over the real source files, which is where it matters; adding it here would only flag the specs and plans that legitimately discuss the feature.

Each `why` names the file and which pattern matched — never the matched text. This script's output goes to a public CI log, so printing the leak would publish it.

- [ ] **Step 4: Add the CLI entry in the same file**

When run directly, read every `*.md` under `docs/`, plus `CLAUDE.md`, `README.md`, `CONTRIBUTING.md`, `SECURITY.md` if present, and exit 1 listing each leak, or print `OK no personal details in the public docs` and exit 0. If `config.json` exists in the repo root (it is gitignored, so only on the owner's machine), also treat each of its contact values as a literal to search for; if it is absent, print one line saying that comparison was skipped. Step 6 checks that line appears, so an absent private file can never look like a clean pass.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `cd b3spoken && node --test test/docs-privacy.test.mjs`
Expected: PASS, 6 tests.

- [ ] **Step 6: Run it over the repo as it stands**

Run: `node b3spoken/scripts/docs-privacy-check.mjs`
Expected: exit 0, and the output includes the line saying the `config.json` comparison was skipped (it is gitignored, so it is absent in this sandbox and in CI). The committed design doc and this plan both name the address fallback and must pass. If either fails, the pattern is wrong — fix the pattern, not the doc.

- [ ] **Step 7: Run the whole suite and the existing public-build check**

Run: `cd b3spoken && npm test` then `node scripts/public-build-check.mjs`
Expected: all tests pass; `OK this is the public build`.

- [ ] **Step 8: Add the step to `.github/workflows/public-build.yml`**

A second `- run:` after the existing one, so a pull request into `main` fails on a leak.

- [ ] **Step 9: Commit**

```bash
git add b3spoken/scripts/docs-privacy-check.mjs b3spoken/test/docs-privacy.test.mjs .github/workflows/public-build.yml
git commit -m "Docs: a check that nothing personal reaches the public files"
```

---

### Task 2: CLAUDE.md

**Files:**
- Create: `CLAUDE.md` (on `main`)
- Create: `CLAUDE.md` on `private-job-city-address` (one added section)

**Interfaces:**
- Consumes: Task 1's check, which this file must pass.
- Produces: nothing in code. Later tasks reference it by path only.

- [ ] **Step 1: Write `CLAUDE.md` on `main`**

Sections, in this order: what this repo is and the two-branch split (what each branch is, that the private one is never merged into main, that shared fixes travel main → private); the standing rules copied from the Global Constraints of the design doc verbatim in intent — never state anything untrue about the owner, never get around a CAPTCHA or bot check, never scrape LinkedIn/Indeed/Glassdoor, the release signing key never passes through Claude, never approve a release or merge a PR, commit and push only when asked, PRs only when asked, the owner submits every application himself and there is no apply-all button, his study-permit information stays out of public files; the resume rules (ATS-passable, no metadata showing AI authorship, rearrange bullets for transferable skills, never invent a skill or a number, target $100k/yr with a $35/hr floor, remote or otherwise); how to find things (`docs/work/` for the record, `docs/STATE.md` for what is live, `docs/DECISIONS.md` for past rulings); and how to run the checks (`npm test`, `public-build-check.mjs`, `docs-privacy-check.mjs`).

No address-fallback instruction on this branch.

- [ ] **Step 2: Verify it passes the privacy check**

Run: `node b3spoken/scripts/docs-privacy-check.mjs`
Expected: exit 0. The study-permit rule must be phrased so the file does not trip its own check — write it as "keep his immigration paperwork out of public files" rather than quoting the flagged phrase, and add a test to `docs-privacy.test.mjs` pinning that this file passes.

- [ ] **Step 3: Commit on main**

```bash
git add CLAUDE.md b3spoken/test/docs-privacy.test.mjs
git commit -m "CLAUDE.md: the standing rules, where every session can find them"
```

- [ ] **Step 4: Add the private branch's copy**

On `private-job-city-address`: `git checkout private-job-city-address`, cherry-pick or copy main's `CLAUDE.md`, append one section — that this branch is the private build, its folder/port/installer/tags, and that the resume's address line falls back to the employer's city — then commit. Verify with `diff` against main's copy that the two differ by that section alone.

- [ ] **Step 5: Verify and return to main**

Run: `git diff main:CLAUDE.md private-job-city-address:CLAUDE.md`
Expected: one added hunk, nothing removed or changed. Then `git checkout main`.

---

### Task 3: docs/work/ and slice 1's record

**Files:**
- Create: `docs/work/README.md`, `docs/work/2026-11-26-apply-assistant.md`
- Create: `docs/work/records/2026-11-26-apply-assistant/` — `ledger.md` and the 13 briefs, 13 reports and 5 review reports copied from `/home/claude/apply/.superpowers/sdd/2026-11-26-apply-assistant-slice-1/`
- Modify: `.gitignore`

- [ ] **Step 1: Add `.superpowers/` and `*.diff` to `.gitignore`**

Under a comment saying the review diffs are reconstructible with `git diff` and the text records are what is kept.

- [ ] **Step 2: Copy the text records in**

`progress.md` becomes `ledger.md`. The `task-*-brief.md` and `task-*-report.md` files keep their names. The `.diff` files are not copied. `final-fix-report.md` goes in as `review-final-fix.md`.

- [ ] **Step 3: Write `docs/work/2026-11-26-apply-assistant.md`**

One page: what the apply assistant is in three sentences; its status (built, reviewed, pushed as `apply-assistant-slice-1`, not merged, waiting on one real Windows run); links to the spec, the plan, and `records/`; the list of what no sandbox can verify, copied from the project doc `claude/Apply assistant slice 1 - finished unpushed.md`.

- [ ] **Step 4: Write `docs/work/README.md`**

A table, newest first: date, what it was, status, link. One row for the apply assistant; the rows for earlier work are added in Task 6.

- [ ] **Step 5: Verify**

Run: `node b3spoken/scripts/docs-privacy-check.mjs` and `git status --short`
Expected: exit 0; no `.diff` file staged.

- [ ] **Step 6: Commit**

```bash
git add .gitignore docs/work
git commit -m "docs/work: slice 1's record, out of the sandbox and into the repo"
```

---

### Task 4: docs/DECISIONS.md

**Files:**
- Create: `docs/DECISIONS.md`

- [ ] **Step 1: Write it from the ledger**

Every line containing `Ruling:` in `docs/work/records/2026-11-26-apply-assistant/ledger.md` (14 of them), newest first, each one line: the date, the decision in plain words, and what it costs if wrong. Where the ledger's line does not state a cost, say that no cost was recorded rather than inventing one. Head the file with one sentence on what it is for: a decision already made does not get re-litigated by the next session, and a decision that was wrong is findable.

- [ ] **Step 2: Verify**

Run: `node b3spoken/scripts/docs-privacy-check.mjs`; count the entries against `grep -c "Ruling:" docs/work/records/2026-11-26-apply-assistant/ledger.md`
Expected: exit 0; the counts agree.

- [ ] **Step 3: Commit**

```bash
git add docs/DECISIONS.md
git commit -m "docs/DECISIONS.md: every ruling so far, and what each costs if wrong"
```

---

### Task 5: docs/STATE.md

**Files:**
- Create: `docs/STATE.md`

- [ ] **Step 1: Write it**

Four sections, each a short list: **Live** (what is shipped and running — the daily scan and the job-pool release, the public build on main, the private build on its branch); **In flight** (the apply assistant branch, pushed, unmerged); **Blocked on the owner** (the Windows run and what specifically to check, from the apply-assistant page); **Standing gaps** (the earlier work with no committed design, and anything Task 6 could not reconstruct). End with a line saying this file is rewritten whenever one of those moves, and that it is state, not rules — rules are in `CLAUDE.md`.

- [ ] **Step 2: Verify and commit**

Run: `node b3spoken/scripts/docs-privacy-check.mjs`

```bash
git add docs/STATE.md
git commit -m "docs/STATE.md: what is live, what is in flight, what is waiting on him"
```

---

### Task 6: Records for the earlier work

**Files:**
- Create: one `docs/work/<date>-<topic>.md` per piece of earlier work
- Modify: `docs/work/README.md` (add the rows), `docs/STATE.md` (fill Standing gaps)

- [ ] **Step 1: Read what survives**

The project docs `claude/B3spoken plan status.md`, `claude/B3spoken coverage audit 2026-11-09.md`, `claude/B3spoken sandbox bug hunt 2026-11-10.md`, `claude/B3spoken friend review 2026-11-24.md`, `claude/B3spoken audit - five agents 2026-11-25.md`, read with `project_read`; and `git log` on the branches those dates touch.

- [ ] **Step 2: Write one page per piece of work**

Candidates, to be confirmed against what step 1 finds: the daily scan and job pool; the resume tailoring engine; the page-fill and project-diversity work; the private build and its address fallback (described, with its code staying on the private branch); board pagination; the release and update path. Each page: what it is, status, what is known about why it was built that way, and links to the commits. Where the reasoning is lost, the page says "the reasoning for this was not recorded" — it does not reconstruct a plausible one.

- [ ] **Step 3: Verify**

Run: `node b3spoken/scripts/docs-privacy-check.mjs`; check every row in `docs/work/README.md` resolves to a file that exists.
Expected: exit 0; no broken links.

- [ ] **Step 4: Commit**

```bash
git add docs/work docs/STATE.md
git commit -m "docs/work: records for the work that predates the record"
```

---

### Task 7: The owner's documents in the claude.ai project

No repo change. The 51 project docs stay in the project, because `main` is public and they carry his contact details.

- [ ] **Step 1: List what is there**

`project_info` for the full list, including the one truncated from the session's context.

- [ ] **Step 2: Write an index doc in the project**

`claude/Documents index.md`, written with `project_write`: the current resume and cover-letter template named explicitly at the top (so no future session guesses), then a table of every tailored pair by company and date, then the audits and status notes. Note which template each tailored pair came from where that is determinable.

- [ ] **Step 3: Rename only where it is safe**

Prefer leaving filenames alone. Rename only to fix a name that actively misleads — the three near-identical `Resume_Security Analyst` / `Resume_Security_Analyst` variants, if step 1 confirms they differ. Note any rename in the index.

- [ ] **Step 4: Verify**

`project_read` the index; confirm every path in it resolves.

---

### Task 8: Prune the dead branches

- [ ] **Step 1: Confirm each is merged or dead**

For each of `fix/scan-dates-salary-northbeam`, `ci/earlier-job-pool-scan`, `migrate/kit-to-b3spoken`, `prep/main-only`, `sandbox-fixes`, `sandbox-round2`, `board-counts`, `fix-release-handoff`, `release-mac-optional`, `release-latest`, `sandbox-e2e`, `docs-ready`: run `git log --oneline main..<branch>` and record what is on it that main does not have.

- [ ] **Step 2: Report before deleting**

Any branch carrying commits main does not have is NOT deleted. List those for the owner instead and stop on them.

- [ ] **Step 3: Delete the ones that are fully merged**

`git branch -d <branch>` — the safe flag, which refuses an unmerged branch. Never `-D`. Local only: the remote branches are not touched, because deleting a remote branch is a push.

- [ ] **Step 4: Record it**

Add a line to `docs/STATE.md` naming the branches deleted and any kept, then commit.

---

## Notes for whoever executes this

- Task 1 must land before Tasks 2-6, because it is what checks their output.
- Tasks 2-6 are sequential: each verifies with the check from Task 1 and 3-6 build on `docs/work/`.
- Task 7 touches the claude.ai project only and can run at any point.
- Task 8 is independent and may be rejected on its own.
- Nothing in this plan pushes. The owner asks for a push explicitly.
