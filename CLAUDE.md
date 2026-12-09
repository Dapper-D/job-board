# Working on this repo

This is **B3spoken**: a desktop helper that finds real job postings, tailors a resume and cover letter to one
posting, and answers the questions an application asks so he can check each answer and paste it himself. A GitHub Action scans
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
node b3spoken/scripts/public-build-check.mjs   # main is still the public build
node b3spoken/scripts/docs-privacy-check.mjs   # no personal details in the public docs
```

No npm runtime dependencies. Runtime code imports `node:*` and relative paths only.
