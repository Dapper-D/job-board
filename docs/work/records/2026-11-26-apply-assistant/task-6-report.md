# Task 6 report: Starting Chrome

Status: DONE_WITH_CONCERNS. Files: b3spoken/src/helper/apply/chrome.mjs (new), b3spoken/test/apply-chrome.test.mjs (new, 12 tests), b3spoken/src/helper/apply/cdp.mjs (refactor), plan "Needs a Windows run" list (one line added).

## Design
- cdp.mjs: split connect() into WebSocket setup plus `connectTransport(t)`, where t = {send(text), close(), onmessage, onclose}. connect() now builds a WebSocket transport and calls it. The pipe uses the same function, so the allowlist, key/mouse refusals and no-submit guard are one code path, not copied. Existing 21 cdp tests still pass unchanged.
- chrome.mjs: findChrome(env, platform, exists), chromeArgs(profileDir, {pipe}), startChrome(dir, {spawn, env, platform, connect, fs, handshakeMs, portWaitMs}) -> {transport: "pipe"|"port", conn, kill()}. Profile = join(dir || dataDir(), "chrome-profile") via ensureDir. Pipe first (stdio ['ignore','ignore','ignore','pipe','pipe']), Browser.getVersion handshake, 5 s; on no answer, early exit or spawn refusing the descriptors, kill and fall back to --remote-debugging-port=0, read DevToolsActivePort from the profile, cdp.connect({port}).
- Failures carry err.code: chrome-not-installed (nothing found, or ENOENT sync or async), chrome-did-not-start (exits early or never answers on either transport), profile-in-use (process exits early while lockfile/SingletonLock exists in the profile; no port retry). Messages contain no path.

## TDD
RED: `node --test test/apply-chrome.test.mjs` -> ERR_MODULE_NOT_FOUND: Cannot find module '.../apply/chrome.mjs' (# pass 0, # fail 1).
GREEN: same command -> # pass 12, # fail 0 (one test-side bug fixed first: findChrome stops at first hit, so the LOCALAPPDATA probe needed its own assertion).
Mutation checks: adding '--headless' to the args -> 1 test fails; changing the profile folder name -> 4 fail.
Full suite `npm test` in b3spoken: tests 485, pass 485, fail 0, cancelled 0 (473 + 12). No hangs.

## What was verified, and on what
Linux only, with a fake spawn and fake child (EventEmitter plus PassThrough streams standing in for fds 3 and 4), a fake fs and an injected connect. Verified: the pipe handshake, the guards applying over the pipe transport (an off-allowlist method is refused), fallback to port, the three error codes, ENOENT sync and async, no retry when in use, kill behaviour, args.
NOT verified: any real Chrome; real inherited fd 3/4 from a Node child on Windows or from a SEA exe; whether Chrome actually answers on the pipe; real lockfile semantics. I do not claim the pipe works.

## Concerns
1. The brief says newline-delimited JSON; as I understand Chrome's pipe it is NUL-terminated. The writer sends NUL; the reader accepts NUL or newline. Added to the Windows checklist. Unconfirmed against a real Chrome.
2. cdp.mjs (Task 5) was modified (transport split). Behaviour unchanged, tests green, but the reviewer should look at it.
3. profile-in-use heuristic relies on lock files; a stale lock after a crash plus a quick exit could misreport as in-use rather than did-not-start.
4. Chrome's --no-first-run and --no-default-browser-check are added beyond the brief (stop first-run dialogs hiding the window).

## Fix section (after review)
- Chunked UTF-8: pipe reader now uses a StringDecoder; test splits a 3-byte character across two chunk writes and asserts the AX-tree name arrives intact. Mutation (back to String(d)): test fails.
- profile-in-use on Mac/Linux: SingletonLock probed with lstat (fs.lexists, injectable); test uses a dangling lock that exists() misses. Mutation back to exists(): test fails. Heuristic documented in a comment.
- Pipe guard tests added: mouse, Enter/Space key, key(), non-web navigate, and click() on a Submit button, all over the pipe, asserting nothing reached the browser.
- Trust boundary comment added on connectTransport. Dead test branch removed.
- Covering tests: apply-chrome 14/14; full suite 487 tests, 487 pass, 0 fail. Still Linux with fakes only; real pipe unverified.
