# Task 6b report: navigation allowlist

Files: b3spoken/src/helper/apply/allowed.mjs, b3spoken/test/apply-allowed.test.mjs.

API: allowedNavigation(url, {posting, adapterHosts, hops, frame}) -> true | {refused: true, why}. hops = position in redirect chain (0 direct, 1 first redirect). hops===1 lets a top document land anywhere public; frame:true never gets the hop. why is fixed text, never echoes the URL.

Decisions (brief did not say; I could not ask):
- Known hiring-system list lives in allowed.mjs (HIRING_SYSTEMS), mirroring src/scan/sources and the ATS regex in contacts.mjs; google.com/apple.com/amazon.jobs/aggregators excluded.
- No PSL in Node: embedded small strict list (shared-hosting suffixes like github.io, country second levels incl. com.ng, plus a generic co.xx rule).
- Refused always: non-http(s), userinfo, blocked IPs in any spelling, all bare IPs, localhost/.local/.internal/.lan/.home/.arpa etc, single-label hosts, hosts that are a bare public suffix.
- isBlockedIp copied verbatim; test compares against scan/http.mjs over 80 addresses.

TDD
RED: `node --test test/apply-allowed.test.mjs` -> ERR_MODULE_NOT_FOUND allowed.mjs, 1 fail, 0 pass.
Iteration: 17/19 pass first run (my own .test TLD over-refusal; a too-broad import scan in the test) both fixed.
GREEN: `node --test test/apply-allowed.test.mjs` -> tests 20, pass 20, fail 0.
Full suite: first run 507 tests, 506 pass, 1 fail (apply-cdp static pin: a comment in allowed.mjs named the scan http module path); reworded comment; `npm test` -> tests 507, pass 507, fail 0. (Baseline 487 + 20 new.)

Self-review attacks pinned: lookalikes, userinfo, backslash, Cyrillic homograph, ideographic dot, uppercase, trailing dot(s), %2e, %00, zero-width, fragment/query tricks, octal/hex/integer/fullwidth/circled-digit IPv4, IPv6-mapped, 0, shared-hosting suffixes.

Concerns: (1) DNS rebinding / public names resolving to private addresses (e.g. 127.0.0.1.nip.io at hop 1) are not caught by string rules; Task 8 needs a Chrome-side defence (e.g. host-resolver rules) or accept. (2) Shared ATS domains (myworkdayjobs.com) allow every tenant, per design. (3) Embedded suffix list is not the full PSL.

## Fix section (review follow-up)
- Allowlist narrowed: HIRING_SYSTEMS now only tenant-career domains; ATS-shaped hosts on bigger domains moved to HIRING_HOSTS regexes (oraclecloud: <tenant>.fa.<region>.oraclecloud.com only; ats.rippling.com; recruiting*.ultipro.com; <tenant>.csod.com; *.jobs.personio.{com,de}; career*/jobs*.successfactors). Dropped workday.com, ukg.com, jazz.co, neogov.com, bare oraclecloud.com/rippling.com/csod.com wildcard.
- Known-limit comment now says Task 8 owns the resolved remoteIPAddress check.
- Suffix list: eu.org, pythonanywhere (+eu.), blogspot country twins, AWS region/s3 forms, US k12/pvt/locality names, plus other storage hosts.
- Hiring set precomputed at load; removed index-arg .map; removed dead single-label/home.arpa checks.
- Tests added: shape-based ATS (allowed and refused), suffix cases, hops '1'/NaN/Infinity/null/{}.
- Result: apply-allowed 23/23; `npm test` tests 510, pass 510, fail 0 (see run output).
