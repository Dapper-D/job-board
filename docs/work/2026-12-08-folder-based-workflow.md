# Folder-based working record

**Status:** in progress.

The work used to live inside the agent runs that did it. `docs/superpowers/` held two files; the scan, the resume
tailoring engine, the page-fill work, the private build and pagination had no committed design or plan at all.
Slice 1's whole paper trail — 13 briefs, 13 reports, 5 review reports and a ledger of every ruling made without
the owner — was sitting in a git-ignored scratch directory a cleanup would have deleted.

This puts it in the repo: a page per piece of work, its record beside it, the standing rules in `CLAUDE.md` where
every session picks them up, and a check that none of it carries anything personal.

- Design: [`../superpowers/specs/2026-12-08-folder-based-workflow-design.md`](../superpowers/specs/2026-12-08-folder-based-workflow-design.md)
- Plan: [`../superpowers/plans/2026-12-08-folder-based-workflow.md`](../superpowers/plans/2026-12-08-folder-based-workflow.md)
- Record: kept in the plan workspace until the run finishes, then copied to `records/2026-12-08-folder-based-workflow/`.

## What it changed

- `CLAUDE.md` on `main`, and a copy on `private-job-city-address` with one added section for the private build.
  The standing rules used to live only in the project description, so every fresh agent started without them.
- `b3spoken/scripts/docs-privacy-check.mjs`, wired into the public-build workflow: four patterns — a phone shape,
  an email outside the project's own domains, a street address, immigration wording — over every markdown file
  anyone can read. It never prints what it matched, because it runs in a public log.
- `docs/work/`, `docs/STATE.md`, `docs/DECISIONS.md`.

## What it deliberately did not change

B3spoken itself. The owner was explicit about that: no watched folders, no new product behaviour. This is about
how the work is recorded, not what the software does.
