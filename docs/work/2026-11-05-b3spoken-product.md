# B3spoken, before there was a record

**Status:** live. Public build released from `main`; see [`../STATE.md`](../STATE.md) for current versions.

**This page is reconstructed, not contemporaneous.** Most of B3spoken was built before any design or plan was
committed to this repository. What follows is assembled from the working notes in the private claude.ai project
and from `git log`. Where a decision's reasoning was never written down anywhere, this page says so rather than
inventing one.

The fuller notes are in the project, not here: `claude/B3spoken plan status.md`,
`claude/B3spoken coverage audit 2026-11-09.md`, `claude/B3spoken sandbox bug hunt 2026-11-10.md`,
`claude/B3spoken friend review 2026-11-24.md`, `claude/B3spoken audit - five agents 2026-11-25.md`.

## The parts

**The daily shared scan** (`b3spoken/src/scan/`, GitHub Actions). Reads about 35 hiring systems and publishes the
result as the `job-pool` release, which every installed helper downloads. Discovery finds the hiring system for a
few hundred listed employers a day. A job found on a job site is kept only when the employer's own board carries
the same job — that is the rule that keeps fraudulent postings out, and it is why LinkedIn, Indeed and Glassdoor
are never scraped. Postings with no date get a "first seen" date. From 2026-11-10 the scan also fetches the
descriptions that Workday, SuccessFactors and others leave out of their list endpoints.

**The board** (`b3spoken/src/helper/public/`). Tabs with counts that match their lists, a 24h / 2 / 3 / 7 / 14-day
window with 3 days as the default, and jobs nobody applied to age out after 14 days. Pagination at 20 a page was
added 2026-11-26. The province is inferred from city names as well as from the posting's own field.

**Scoring** (`b3spoken/src/helper/roles.mjs` and around it). Every score carries its reasons. Hard stops for the
pay floor, sponsorship, citizenship requirements, industries he avoids, French-language requirements, and
postings that read as scams or as AI traps. Level fit: senior titles need 3+ years, staff and director titles 7+,
and no co-op postings for someone with 4+ years.

**Documents** (`b3spoken/src/helper/tailor/`, `resume/`). A one-page tailored resume and a cover letter, ATS-safe,
with the PDF metadata carrying his name and nothing about how it was made. Every bullet traces back to a line in
his own resume library; the library gives each line an ID, and a line he has flagged is never used. The reader
handles Word, PDF — including two-column layouts and B3spoken's own output — pasted text, and French resumes.

**Release and update** (`b3spoken/src/helper/updater.mjs`, `.github/workflows/`). Windows installer, Mac zip,
Linux tarball, source install, and signed updates with an Update now button. The signing key is the owner's
alone. The old Job Hunt Kit migrates itself into B3spoken.

## What was reviewed, and what it found

Twelve invented people were run through the real code in a sandbox on 2026-11-10; the fixes merged as PRs #9–#11.
A friend reviewed it on 2026-11-24, and five agents audited it on 2026-11-25 from different angles — board critic,
ATS parser, recruiter screen, matching audit, security audit. The most consequential finding was that
"Cybersecurity" written on a resume was not being counted as security experience, which was silently costing him
matches.

## The two branches

`main` is the public build. `private-job-city-address` is the build he and a friend install: its own data folder,
port, installer and release tags, plus one feature the public build must never get. It is never merged into main —
it was once, in PR #23, which turned the public app into the private one for everyone who downloaded it, and was
reverted in `eb4918a`. `b3spoken/scripts/public-build-check.mjs` now runs on main and on every PR into it so that
cannot happen quietly again. That branch's own `CLAUDE.md` describes what it adds.

## Known limits, carried forward

- Around a thousand postings say only "Canada" or "N Locations" and so have no province.
- Google's and CSOD's job pages carry no posting text, so those jobs stay title-only.
- Every helper downloads the whole pool daily. If the pool outgrows that, it needs either a match service or a
  pool without descriptions. Neither is built.
