### Task 5: The DevTools transport

**Files:**
- Create: `b3spoken/src/helper/apply/cdp.mjs`
- Create: `b3spoken/test/apply-cdp.test.mjs`
- Create: `b3spoken/test/helpers/fake-cdp.mjs` (a `node:http` + `WebSocketServer`-free fake: serves `/json/version`, accepts a WebSocket upgrade with `node:http`'s own upgrade event, replies to method calls from a script, and records what it was asked)

**Interfaces:**
- Produces: `METHODS` (frozen allowlist); `connect({port}) -> {send(method, params), on(event, fn), close()}`; `send` throws `Error("method not on the allowlist")` for anything outside `METHODS`.
- `METHODS` is exactly: `DOM.getDocument`, `DOM.querySelector`, `DOM.querySelectorAll`, `DOM.describeNode`, `DOM.getBoxModel`, `DOM.focus`, `DOM.setFileInputFiles`, `DOM.scrollIntoViewIfNeeded`, `Input.insertText`, `Input.dispatchKeyEvent`, `Input.dispatchMouseEvent`, `Page.enable`, `Page.navigate`, `Page.getFrameTree`, `Network.enable`, `Accessibility.enable`, `Accessibility.getFullAXTree`, `Target.getTargets`, `Target.attachToTarget`.

- [ ] **Step 1: Write the failing test.** Against the fake: `connect` resolves and `send("DOM.getDocument")` returns the fake's reply; `send("Runtime.evaluate", …)` throws before anything reaches the socket (assert the fake recorded no such call); a reply carrying an `error` rejects with its message; `close()` ends the socket. Plus the static assertion: read every file under `src/helper/apply/`, assert none contains `Runtime.evaluate`, `Runtime.callFunctionOn`, or an import of `src/scan/http.mjs`, and assert the exported `METHODS` array equals the list above verbatim.
- [ ] **Step 2: Run it and watch it fail.**
- [ ] **Step 3: Implement `cdp.mjs`** using Node 22's global `WebSocket`: fetch `/json/version` for `webSocketDebuggerUrl`, connect, correlate replies by incrementing id, surface events through `on`. Keep the pipe transport out of this task — it lands in Task 6 behind the same interface.
- [ ] **Step 4: Run it and watch it pass.**
- [ ] **Step 5: Commit.** `git commit -m "Apply: an allowlisted DevTools transport, with no way to run page script"`

---

