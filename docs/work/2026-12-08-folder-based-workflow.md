# Folder-based working record

**Status:** done. Committed on `main`; **not pushed** — he asks for pushes explicitly.

The work used to live inside the agent runs that did it. `docs/superpowers/` held two files; the scan, the resume
tailoring engine, the page-fill work, the private build and pagination had no committed design or plan at all.
Slice 1's whole paper trail — 13 briefs, 13 reports, 5 review reports and a ledger of every ruling made without
the owner — was sitting in a git-ignored scratch directory a cleanup would have deleted.

This puts it in the repo: a page per piece of work, its record beside it, the standing rules in `CLAUDE.md` where
every session picks them up, and a check that none of it carries anything personal.

- Design: [`../superpowers/specs/2026-12-08-folder-based-workflow-design.md`](../superpowers/specs/2026-12-08-folder-based-workflow-design.md)
- Plan: [`../superpowers/plans/2026-12-08-folder-based-workflow.md`](../superpowers/plans/2026-12-08-folder-based-workflow.md)
- Record: [`records/2026-12-08-folder-based-workflow/`](records/2026-12-08-folder-based-workflow/) — the ledger with every ruling, and the two task briefs the run generated.

## What it changed

- `CLAUDE.md` on `main`, and a copy on `private-job-city-address` with one added section for the private build.
  The standing rules used to live only in the project description, so every fresh agent started without them.
- `b3spoken/scripts/docs-privacy-check.mjs`, wired into the public-build workflow: four patterns — a phone shape,
  an email outside the project's own domains, a street address, immigration wording — over every markdown file
  anyone can read. It never prints what it matched, because it runs in a public log.
- `docs/work/`, `docs/STATE.md`, `docs/DECISIONS.md`.

## What the review caught

An independent review on the finished branch returned **did not meet the spec**, and it was right. The one
mechanism that made the anti-goal enforceable — the privacy check — was calibrated on an invented
Vancouver-style address and blind to a numbered street name, which is how most streets in much of the Lower
Mainland are named. It flagged the fixture and would have missed the real thing.

It also caught the worse failure, which was mine: the sole-authorship framing that was deliberately redacted
from the copied records during the run got re-published in `CLAUDE.md` and `DECISIONS.md`, written after the
redaction, and the records still carried it in two places.

Eleven findings in all, each fixed with a test that failed first. The suite went 226 → 237. The full list is in
[the ledger](records/2026-12-08-folder-based-workflow/ledger.md) under "Final review".

**Still open, and his to do:** `main` is protected by a ruleset that requires the test suite on three platforms,
but not `public-build-check` or `docs-privacy-check`. Those two report and cannot block a merge — and the PR that
once turned the public app into the private one was a merge. Adding the two contexts to that ruleset closes it.

The review and I both got this wrong at first: the classic branch-protection API returns 404 for a repository
protected by a ruleset, which reads as "unprotected" unless you go and look at the rulesets.

## What it deliberately did not change

B3spoken itself. The owner was explicit about that: no watched folders, no new product behaviour. This is about
how the work is recorded, not what the software does.
