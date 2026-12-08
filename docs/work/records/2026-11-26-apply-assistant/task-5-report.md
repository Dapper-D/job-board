# Task 5 report: DevTools transport

Files: b3spoken/src/helper/apply/cdp.mjs, b3spoken/test/apply-cdp.test.mjs, b3spoken/test/helpers/fake-cdp.mjs

## RED
`node --test test/apply-cdp.test.mjs` -> fail 1: ERR_MODULE_NOT_FOUND cannot find src/helper/apply/cdp.mjs.

## GREEN
`node --test test/apply-cdp.test.mjs` -> tests 11, pass 11, fail 0.

## Mutation checks (restored after)
- Removing `isSubmit(el)` from click: 2 tests fail (submit-control test, malformed-element test).
- Adding a method to METHODS: 1 fails (allowlist pin).

## Full suite
`npm test` from b3spoken/: tests 463, pass 463, fail 0 (452 before + 11 new).

## Notes
- Fake: node:http serves /json/version and handles the `upgrade` event itself (sha1 accept key, masked-frame parser, text frames back). stop() destroys sockets then closes the server; no hang.
- click: exported `click(conn, nodeId, el)` (a module-level function has no connection, so conn is explicit) plus `conn.click(nodeId, el)` delegating to it. Order: isSubmit, scrollIntoViewIfNeeded, getBoxModel, mousePressed, mouseReleased at the quad centre.
- Allowlist uses Set membership, so 'toString' / '__proto__' are refused. send returns a rejected promise (not a sync throw) so callers handle it uniformly.
- cdp.mjs avoids writing the forbidden method names even in comments, since the static pin scans it.
- Static pin reads src/helper/apply/ recursively and asserts the directory is non-empty (cdp.mjs present, >=6 files).

## Fix round (review)
- Private `raw` sender inside connect(); public `send` refuses Input.dispatchMouseEvent and any Enter key event (key/code/Return/NumpadEnter/vk 13/CR-LF text) with the allowlist error. METHODS unchanged. `conn.click(nodeId)`, `conn.type(text)` (refuses line breaks), `conn.key(params)` (refuses Enter) use `raw`. Exported `click` removed.
- click derives the element itself: DOM.describeNode (tag, attributes; type resolved by HTML rules: untyped/unknown <button> and input type=image are submit) + AX tree name by backendNodeId; caller's `el` ignored; unreadable control fails closed.
- Fake cleanup: withFake wraps from startFakeCdp, stop() unconditional; close test uses try/finally.
- Timeouts: per-request (requestTimeoutMs, default 15s, frees pending), open timeout, close bounded to 2s.
- Sessions: `conn.attach(targetId)` (flatten), sessionId at top level on every non-Target message; events from other sessions ignored.
- Also: pending registered with catch on sync send throw; listener calls try/catch; webSocketDebuggerUrl must be ws: on same host and port; static pin now "cdp.mjs present and non-empty"; header warns about forbidden names.
- Tests: apply-cdp 18/18. Mutations: allowing the mouse method in send fails; click skipping isSubmit fails. Full suite results below in handback.

## Fix round 2
- type() no longer refuses line breaks: Input.insertText inserts text and synthesises no key event, so multi-line textarea answers pass unchanged. Enter refusal stays on the key-event route only (send and key). New test: a two-line string is inserted intact and no Input.dispatchKeyEvent was recorded. The Enter test no longer asserts type() rejects.
- Kept as ruled: DOM type derived from the attribute by HTML rules; click fails closed when the control is not in the AX tree.
- apply-cdp 19/19; npm test 471/471.

## Fix round 3
- Key events: isActivationKey refuses Enter/Return, Space/Spacebar (key, code, text, vk 32) and any non-empty `commands`, in send() and key(). Page.navigate refused in send() unless http: or https: (tests: javascript:, data:, file:, relative, empty, undefined). click fails closed when describeNode gives no backendNodeId. Header corrected (type() inserts text only).
- apply-cdp 21/21; npm test 473/473. Deferred per coordinator: coordinate-click target, loopback on host option, open/close timeout tests.
