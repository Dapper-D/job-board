# The work

One page per piece of work: what it is, where it stands, and links to its design, plan and record. Newest first.

For what is live right now, see [`../STATE.md`](../STATE.md). For decisions already made, see
[`../DECISIONS.md`](../DECISIONS.md) — read it before re-deciding something.

| Started | What | Status |
|---|---|---|
| 2026-12-20 | [Choosing a country from the board](2026-12-20-board-country-picker.md) | built on `board-country-picker`, not pushed |
| 2026-12-14 | [Workday per-country pass](2026-12-14-workday-uk.md) | built and measured on `workday-uk`, waiting to merge |
| 2026-12-11 | [Countries: the UK first](2026-12-11-countries-uk.md) | built on `countries-uk`, not pushed |
| 2026-12-08 | [The questions box](2026-12-08-questions-box.md) | built on the private branch |
| 2026-12-08 | [Folder-based working record](2026-12-08-folder-based-workflow.md) | done |
| 2026-11-26 | [Apply assistant, slice 1](2026-11-26-apply-assistant.md) | removed 2026-12-09; its honesty checks live on in the questions box |
| 2026-11-26 | [Using the whole page, and showing the whole portfolio](2026-11-26-resume-page-fill.md) | shipped |
| 2026-11-05 | [B3spoken, before there was a record](2026-11-05-b3spoken-product.md) | live (reconstructed) |

## What belongs here

A page per piece of work, named `YYYY-MM-DD-<topic>.md` for the day it started. It says what the thing is in a
few sentences, where it stands, what is known to be unverified, and links to the spec, the plan and the record.

The record under `records/<same name>/` is the working paper trail — the ledger of rulings, task briefs,
implementation reports, review reports. It is copied there when a plan finishes, because until then it lives in a
git-ignored scratch directory that a cleanup would delete. Review diffs are not kept: `git diff` reconstructs them.

Nothing personal goes in any of this. Every branch of this repository is public.
