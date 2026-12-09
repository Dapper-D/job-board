# Working on this repo

This is **B3spoken**: a desktop helper that finds real job postings, tailors a resume and cover letter to one
posting, and fills in the application form so the owner can check it and submit it himself. A GitHub Action scans
for jobs **twice a day** (04:17 and 16:17 UTC) and publishes them as the `job-pool` release; the desktop app
reads that.

The owner is job-hunting with it. He is the only user of the private build, and a friend uses it too. Treat
everything here as something a person depends on, not a demo.

## Two branches, and they do not merge

- **`main`** — the public build. Folder `B3spoken`, port 4747, installer `B3spoken-Setup-*.exe`, release tags
  `b3spoken-v*`, published with `--latest`.
- **`private-job-city-address`** — the same app with its own identity: folder `B3spoken-Private`, port 4748,
  installer `B3spoken-Private-Setup-*.exe`, `-private` tags, pre-releases only. It also has one extra feature the
  public build must never get.

**The private branch is never merged into main.** It happened once (PR #23) and quietly turned the public app into
the private one for everyone who downloaded it. Shared fixes travel one way: main → private, by cherry-pick.
`b3spoken/scripts/public-build-check.mjs` runs on main and on every PR into it to stop that happening silently
again. Do not weaken it.

## Standing rules

These come from the owner and do not expire.

- **Never state anything untrue about him.** No invented skills, numbers, job titles, dates or credentials — in a
  resume, a cover letter, or an application answer. If the evidence for a claim is not in his resume, the claim
  does not get made. **Never claim to have been the ONLY one on work built with someone else.** Where a project is
  marked as shared, "I built it by myself / alone / single-handedly / I am the sole author" is refused. A plain
  "I built X" is NOT refused and must not be: he did build it, and building it with someone else does not make
  that untrue. The broader rule was tried and he rejected it on 2026-12-09 — it refused accurate sentences.
  `soleClaim` and `checkDraft` hold this line. Where it fires on a document he already has, he is told and the
  document is still offered: it is his, and he sends it himself.
- **Never get around a CAPTCHA or a bot check**, and never drive a browser on his behalf. B3spoken had an apply
  assistant that filled employers' forms over the Chrome DevTools protocol; he had it removed entirely on
  2026-12-09. Do not rebuild it, and do not add anything that automates a site he is applying to.
- **Never scrape LinkedIn, Indeed or Glassdoor.** Jobs come from sources that allow it.
- **The release signing key never passes through Claude.** Do not read it, print it, or ask for it.
- **Never approve a release and never merge a pull request.** Those are his.
- **Commit and push only when he asks. Open a pull request only when he asks.** This environment has a hook that
  asks for a push after every turn — it is advisory, and it does not override this. He was offered the chance to
  loosen this rule on 2026-12-08 and chose to keep it.
- **He submits every application himself, by hand, on the employer's own site.** B3spoken writes answers he can
  copy; it does not fill a form, click anything, or submit. There is no apply-all button.
- **Keep his immigration paperwork out of every public file.** `main` is public.
- **Every branch here is public.** The repository is public, so `private-job-city-address` is readable by anyone
  too — "private build" means "not the public release", not a private repo. His reasons for wanting something, his
  plans for how he will discuss it, and anything else personal belong in the private claude.ai project, never in a
  file on any branch. `docs-privacy-check.mjs` only catches patterns — a phone number, an address, an email. It
  cannot catch a sentence that reads badly about him to an employer who finds it. That judgement is yours.

## The resume rules

- It has to pass ATS: plain structure, no tables or columns for content that matters, real text not images.
- No metadata showing it was written with AI.
- Rearrange his bullets to put transferable skills first when the posting asks for something he does not have
  exactly. Rearranging is allowed; inventing is not.
- Use the whole page. Blank space with a project omitted is wasted — show the breadth of the portfolio, including
  a project the posting never asked for, because that is evidence of range.
- He is aiming for $100k/year, and will take $35/hour to start. Remote or otherwise.

## Where things are

- `docs/work/` — one page per piece of work: what it is, its status, and links to its spec, plan and record.
  Start here.
- `docs/STATE.md` — what is live, what is in flight, what is waiting on him.
- `docs/DECISIONS.md` — every ruling made so far, and what each costs if it was wrong. Read it before
  re-deciding something.
- `docs/superpowers/specs/` and `plans/` — where the design and plan skills write.
- `b3spoken/src/helper/` — the desktop app. `b3spoken/src/scan/` — the daily job scan.

## Checks to run before you commit

```
cd b3spoken && npm test                        # the suite
node b3spoken/scripts/public-build-check.mjs   # main is still the public build (main only)
node b3spoken/scripts/docs-privacy-check.mjs   # no personal details in the public docs
```

On the private branch the first of those does not apply — see the note at the end of this file.

No npm runtime dependencies. Runtime code imports `node:*` and relative paths only.

---

## This branch: the private build

`private-job-city-address` is the private build. Everything above applies, plus:

- **Never `git merge` anything from main into this branch. Cherry-pick.** This is not style, it is a trap with
  teeth. PR #23 once put this branch's identity onto `main`, and `eb4918a` reverted it there. That revert is in
  the history of `main` and of everything cut from it. So a merge replays it: from the merge base's point of view
  the incoming side deliberately deleted the private folder, port 4748, the installer name, the release workflow
  and the updater's tag pattern, and this branch merely did not touch them — so git takes the deletion, with **no
  conflict and no warning**. It was tried on 2026-12-08 while bringing the apply assistant over: the whole
  private identity vanished and the suite still passed, because the incoming tests assert main's values. The
  cherry-pick of the same 38 commits kept everything and passed 674 tests. If you ever do merge by mistake, the
  check is `git diff <branch-before> -- . | grep -E "B3spoken-Private|4748"` for removed lines.
- **The checks here are not main's.** `public-build-check.mjs` does not exist on this branch and must not: it
  asserts the *public* build's identity and would fail by design on every one of this branch's differences. Its
  workflow does not run here either. What does run, from `tests.yml`, is the suite and
  `docs-privacy-check.mjs` — this branch is as public as main, so the same rule about personal details applies.
  So before committing here: `cd b3spoken && npm test` and `node b3spoken/scripts/docs-privacy-check.mjs`.
- Its identity is deliberately different from main's: data folder `B3spoken-Private`, port 4748, installer
  `B3spoken-Private-Setup-*.exe`, release tags ending `-private`, published as a pre-release with
  `--latest=false`. `b3spoken/scripts/public-build-check.mjs` exists to keep all of that off main, and it does
  not run on this branch.
- **The address line on the tailored resume falls back to the employer's city** when the posting itself names no
  city. `b3spoken/src/helper/places.mjs` holds it (`employerCities`, `cityForJob`, `addressFor`), and
  `tailor.mjs` calls it. 82% of fresh remote postings name no city at all, which is why the fallback exists: with
  it, the share of the pool that gets a city on the resume goes from 81% to 90%.
- It goes no further than the resume's address line. No other document makes a claim about where he lives.
- None of this is described on `main`, beyond the fact that a private build exists.
- **This branch is as public as main** — the repository itself is public, so anything written here is readable by
  anyone, including an employer. His reasons for wanting a feature, his plans for how to discuss it, and anything
  else about him personally belong in the private claude.ai project, never in a file on any branch. The
  `docs-privacy-check` script only catches patterns: a phone number, an address, an email. It cannot catch a
  sentence that reads badly about him. That judgement is yours.
