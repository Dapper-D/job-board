# Using the whole page, and showing the whole portfolio

**Status:** shipped on `main` (`b3spoken/src/helper/tailor/tailor.mjs`).

**This page is reconstructed.** The work was done before the record existed; the reasoning below is the owner's
own, from the conversation that prompted it, and it is written down because a future session could plausibly undo
it as "padding".

## What was wrong

A tailored resume was leaving up to 2.9 inches of a one-page layout blank while projects that would have fitted
were omitted, and jobs in the experience section were being cut to a single bullet each while space remained. The
owner's words: *"Why is there space being left unused? That's wasted potential right there."*

## What he decided, and why it is not padding

A council of agents reviewed the change and argued that adding a project the posting did not ask for was padding.
He overruled that, and the reason is the thing worth keeping:

> *"A sixth project the posting never asked for is not just nothing, it's proof of diversified portfolio. Because
> if it's a web development major kind of job, and I've got web development and security, and you're only choosing
> the web development, it's not showing flexibility. You need to make sure they can see all the big pictures."*

So the rule is: the most relevant projects come first, and the remaining space goes to projects that show range
rather than more of the same. `diversify()` exists for exactly this — the second slot is filled by the strongest
project that is *not* similar to the first, rather than by the next-best match.

## What it does now

Projects grow from 3 to at most 6 as space allows, and bullets from 2 to 3, with 4 on the top entry. When every
project is already shown and space remains, the experience entries get their second bullets back instead of the
page ending early.

**Content is spent before type size, never the other way round.** The fill pass adds the strongest thing still in
hand until nothing more fits. Only then, if a strip of page is still empty, does `GROW_SIZES` set the whole thing
in *larger* type — 12, 11.5 or 11pt — so a short library does not look like a draft. The type never shrinks to
make room for content; the shrink ladder (`10.5, 9.5`) belongs to the layout search, which is a different thing.
Getting this backwards would change what his resume looks like, so: `tailor.mjs:312` for the grow sizes,
`:449-459` for the pass that applies them, `:391` for the shrink ladder.

Measured on real tailoring runs: 2.9in blank became 0.3in with all six projects shown; 1.2in blank with every job
on one bullet became 0.25in with second bullets kept; a mixed web-and-security portfolio against a web posting
went from 3 projects shown to 5.

## The line this does not cross

Rearranging and including more of his real work is allowed. Inventing is not — see the standing rules in
[`../../CLAUDE.md`](../../CLAUDE.md). Nothing here adds a project, a bullet or a number that is not already in his
resume library.
