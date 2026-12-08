# Folder-based working record — design

Date: 2026-12-08
Status: approved by the owner (2026-12-08)
Size: a small change with several parts. No product code changes.

## Intent and why

Today the work lives inside the agent runs that did it. `docs/superpowers/` holds exactly two
files — the apply assistant's spec and plan. The scan, the resume tailoring engine, the page-fill
work, the private build, the address fallback and pagination have no committed design or plan
anywhere; they were built in sessions and the reasoning evaporated with them. Slice 1's entire
paper trail — 13 task briefs, 13 implementation reports, 5 review reports and a 144-line ledger
holding every ruling made without the owner — is sitting in an uncommitted worktree folder that a
sandbox cleanup would delete.

The owner's words: make the flow folder-based, not only agent-based, "to be better able to utilise
everything we have". The work exists. It is not findable, not durable, and not reachable by the
next agent.

## Goals

1. Every piece of work has one page you can find it from, and its record survives the session.
2. Standing rules reach every session and every subagent without being retyped into each brief.
3. The owner's 51 project documents are organized well enough that the current template is
   obvious rather than guessed at.
4. Resuming costs no summary: one file says what is live, what is blocked on the owner, what is
   in flight.

## Non-goals

- No change to B3spoken itself. The owner was explicit: "i doint wanna change the product itself."
  No watched folders, no new product behaviour.
- Not a rewrite of history. Earlier work gets a record reconstructed from what survives in the
  project docs; it does not get a retrospective design doc pretending to have been written then.

## Anti-goals (this is a failure even if it technically works)

- Any of the owner's personal contact details (home address, phone, email) landing in the public
  repo.
- The private build's job-city address fallback appearing anywhere on `main`.
- A structure so elaborate that the next session does not keep it up. If the record is a chore it
  will rot, and a rotted record is worse than none because it misleads.

## Constraints

- `main` is public on GitHub. `docs/` is world-readable.
- The address fallback is private-branch only, and a CI guard (`b3spoken/scripts/public-build-check.mjs`)
  already exists to keep the private build's identity off `main`. Nothing here may weaken it.
- The superpowers skills write to `docs/superpowers/specs/` and `docs/superpowers/plans/` by
  default. Fighting those defaults is how this decays.
- The owner's standing constraints, which the new `CLAUDE.md` must carry verbatim in intent:
  never state anything untrue about him; never get around a CAPTCHA or bot check; never scrape
  LinkedIn, Indeed or Glassdoor; the release signing key never passes through Claude; never
  approve a release or merge a PR; commit and push only when asked; PRs only when asked; he
  submits every application himself and there is no apply-all button; keep his study-permit
  information out of public files.

## Approaches considered

**Option 1 — one folder per piece of work holding everything.**
`docs/work/<date>-<topic>/{design,plan,ledger}.md` + `reviews/`. Cleanest to read: everything
about one piece of work in one directory. Rejected because the superpowers skills write specs and
plans elsewhere, so every run would end with a move, and a step that must be remembered every time
is a step that eventually is not.

**Option 2 — leave the tooling's paths alone, add an index page per piece of work. CHOSEN.**
Nothing fights the defaults; `docs/work/` is still the single entry point. Costs one hop from the
index page to the spec. The owner picked this.

**Option 3 — mirror the record into the claude.ai project, repo stays code-only.** Rejected by the
owner: he wants everything except the address fallback on `main`, where `git log` reaches it.

## What gets built

```
CLAUDE.md                                    standing rules; read automatically by every session
docs/STATE.md                                what is live, blocked, in flight
docs/DECISIONS.md                            every ruling, newest first, one line + cost if wrong
docs/work/README.md                          index of every piece of work, newest first
docs/work/<date>-<topic>.md                  one page per piece of work: what, status, links
docs/work/records/<date>-<topic>/            ledger.md, task briefs, reports, review reports
docs/superpowers/specs/, plans/              unchanged
```

Decided with the owner:

- `CLAUDE.md` on `main` carries the standing rules. The private branch's copy, and only it, adds
  the address fallback.
- The owner's resumes and cover letters stay in the claude.ai project, organized there by kind and
  company. They are not copied into the repo, because `main` is public and they carry his home
  address, phone and email. The owner was told this overrides his "everything on main" and agreed.
- `STATE.md` is separate from `CLAUDE.md` on purpose: rules stay stable, state churns, and mixing
  them means the rules get rewritten every time the state moves.
- Slice 1's 1.3 MB of review `.diff` files are gitignored, not committed — they are reconstructible
  with `git diff`. The briefs, reports and ledger are text and are committed.
- The 11 branches untouched since 2026-11-09..13 are deleted: `fix/scan-dates-salary-northbeam`,
  `ci/earlier-job-pool-scan`, `migrate/kit-to-b3spoken`, `prep/main-only`, `sandbox-fixes`,
  `sandbox-round2`, `board-counts`, `fix-release-handoff`, `release-mac-optional`, `release-latest`,
  `sandbox-e2e`. `docs-ready` is checked before deleting rather than assumed dead.

## Left to the builder

- The exact headings inside each file, so long as `DECISIONS.md` keeps one ruling per line with its
  cost if wrong, which is the form that made the slice 1 ledger useful.
- How much of the earlier work (scan, tailor engine, page fill, private build, pagination) gets a
  reconstructed record page. Reconstruct from the project docs that survive; where a decision's
  reasoning is genuinely lost, say so on the page rather than inventing it.
- Whether the project-doc reorganization renames files or only adds an index. Prefer the smaller
  change if renaming risks breaking a path something else depends on.
