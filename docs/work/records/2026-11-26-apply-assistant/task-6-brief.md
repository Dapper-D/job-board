### Task 6: Starting Chrome

**Files:**
- Create: `b3spoken/src/helper/apply/chrome.mjs`
- Create: `b3spoken/test/apply-chrome.test.mjs`

**Interfaces:**
- Consumes: `connect` from Task 5.
- Produces: `findChrome(env, platform) -> string | ""` (probes `%ProgramFiles%`, `%ProgramFiles(x86)%`, `%LOCALAPPDATA%\Google\Chrome\Application` on win32; the usual Mac and Linux paths otherwise, in the shape of `findOnPath` in `src/helper/ai.mjs`); `chromeArgs(profileDir, {pipe}) -> string[]`; `startChrome(dir, {spawn, env, platform}) -> {transport, kill()}`.

- [ ] **Step 1: Write the failing test.** `findChrome` returns "" when nothing exists (injected `exists` predicate) and the first hit otherwise; `chromeArgs` contains `--user-data-dir=<profileDir>` and, with `{pipe: true}`, `--remote-debugging-pipe` and no `--remote-debugging-port`; with `{pipe: false}`, `--remote-debugging-port=0`; the args never contain `--headless` and never `--disable-web-security`. **Review Focus 1:** `startChrome` with an injected `spawn` that throws ENOENT rejects with a message naming Chrome, and does not throw an unhandled error.
- [ ] **Step 2: Run it and watch it fail.**
- [ ] **Step 3: Implement `chrome.mjs`.** Profile at `join(dataDir(), "chrome-profile")` via `ensureDir`. Try the pipe transport first (fds 3 and 4, newline-delimited JSON, same interface as Task 5's `connect`), fall back to the port when the pipe handshake does not complete within 5 seconds.
- [ ] **Step 4: Run it and watch it pass.**
- [ ] **Step 5: Commit.** `git commit -m "Apply: find and start Chrome with its own profile"`
- [ ] **Step 6: Mark for Windows.** Add a line to the plan's "Needs a Windows run" list below: the pipe handshake from the built exe.

---

