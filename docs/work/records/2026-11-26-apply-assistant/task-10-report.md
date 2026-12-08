# Task 10 report: the board

Commit: fea3818

## Design decisions
- The panel is one element that sits in the job's card directly under the button row (same hairline as the row), and falls back to just above the list if that job is not on the page. It is the only place the session shows.
- The board needs to know which jobs Apply can drive, so GET /api/jobs (and POST /api/paste) now add `canApply`, using the same adapter test startApply makes. Only those cards intercept the click; every other card is untouched, a plain new-tab link.
- Not yet: marks nothing, panel stays in review with a note. "I'm not submitting this one" ends the session (continue) and marks nothing. Yes: PUT /api/tracker/:id (via the card's own status select, so badge, counts and leaving the tab are the existing code), then continue to release the session.
- Poll: status() draws the panel; while a session is live it re-polls every 1.5s. A poll that changed nothing redraws nothing, so focus is not lost. Focus moves to the panel title on start and when the session enters blocked/review/failed (not if the person is elsewhere on the page); returns to the Apply link when the panel goes.
- Sources shown as words: Drafted for you / Written by you / Your saved answer / Your file. Everything is rendered with textContent; no why/reason/answer goes into a URL, title or log. No answer input was added (not required).
- Tokens only; one new rule uses calc of existing spacing tokens for scroll-margin under the sticky header (four lines tall on a phone).

## Evidence
- Failing first: run before implementation: 4 ok lines for the no-adapter job, then TimeoutError waiting for .applypanel.
- Browser check (real helper + fake DevTools endpoint, Playwright): `node scripts/apply-ui-check.mjs --shots <dir>` output:
```
ok   no-adapter job keeps its plain link
ok   no-adapter job opens the posting in a new tab
ok   no apply session was requested for it
ok   and no panel shows on it
ok   Apply shows the panel on the card
ok   Apply posted to the apply route
ok   blocked state shows the prompt
ok   blocked state offers Cancel
ok   review says to read the form in Chrome and submit it yourself
ok   lists every filled box (6)
ok   shows the text that went into each box
ok   says where each one came from
ok   lists what was left for the person, with the reason
     flagged: "Preferred First Name\nThe session could not work out what this box wants, so it left it alone."
ok   a flagged box carries its why
ok   asks "Did you submit it?"
ok   there is no Submit button on the board
ok   keyboard focus is inside the panel
ok   "Not yet" marks nothing
ok   and the review panel stays
ok   "Yes" marks the job applied
ok   through the existing tracker route
ok   and the session is released
ok   Cancel goes back to idle and the panel goes
ok   focus goes back to the Apply link
ok   no sideways scroll at phone width
ok   no sideways scroll in review either

all checks passed
```
- Suite: `node --test "test/*.test.mjs"` 592 pass, 0 fail (591 + one new test for canApply).
- Screenshots: /tmp/claude-0/-home-claude-job-board/31d9743d-1d54-55bf-856a-d49b92e453ae/scratchpad/shots/{blocked,review,phone-dark-blocked,phone-dark-review}.png

## Concerns
- Server change outside the brief's file list (server.mjs, canApply) and a test in test/helper.test.mjs.
- The check needs Playwright (global install or PLAYWRIGHT_PATH); the repo has no node_modules.
- Pre-existing: filled "Your saved answer" is shown for stored values; a drafted free-text box was not exercised in the browser check (fixture has none filled by draft).

## Fix round (commit a3bcdfe)
- markApplied: with a card on the page it only sets the select and dispatches change (one tracker save, follow-up kept), then waits for the tracker to show applied before releasing the session; the explicit PUT remains only when there is no card. Check now asserts one PUT and a follow-up date.
- Drafted label exercised: check supplies deps.ask; sources seen: Your file x2, Your saved answer x4, Drafted for you.
- Paste path tested (canApply on /api/paste job).
- Button failures replace one .ap-err instead of stacking; startApply resets panel state only after a successful 202.
- Opening note now says how many boxes were filled and how many are left for you.
- Suite 592 pass; browser check all checks passed.
