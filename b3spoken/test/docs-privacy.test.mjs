// main is public. Nothing committed to it may carry the owner's home address, phone number, personal email or
// immigration paperwork. public-build-check.mjs guards the private BUILD's identity over the real source files;
// this guards the owner's personal details across the markdown anyone can read on GitHub.
import { test } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { findLeaks } from "../scripts/docs-privacy-check.mjs";

const leaks = (text, path = "docs/x.md") => findLeaks([{ path, text }]);

test("a phone-shaped number is a leak", () => {
  for (const t of ["Call me on 604-555-0142.", "phone: 604 555 0142", "(604) 555-0142"])
    assert.equal(leaks(t).length, 1, t);
});

test("a personal email is a leak but the repo's own addresses are not", () => {
  assert.equal(leaks("write to dapo.omoworare@gmail.com").length, 1);
  for (const t of ["Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>", "https://github.com/Dapper-D/job-board", "support@example.com"])
    assert.equal(leaks(t).length, 0, t);
});

test("a street address is a leak", () => {
  assert.equal(leaks("1234 Kingsway Avenue, Burnaby BC").length, 1);
});

test("study-permit wording is a leak", () => {
  for (const t of ["my study permit expires", "Study Permit holder"]) assert.equal(leaks(t).length, 1, t);
});

test("the address fallback is never a leak here — public-build-check owns that", () => {
  for (const t of ["The private build adds a job-city address fallback.", "export function addressFor(lines, job, cities) {"])
    assert.equal(leaks(t).length, 0, t);
});

test("a work-type word in ordinary prose is not an address", () => {
  for (const t of ["Slice 1 took 13 tasks.", "Task 4 covers the draft check.", "port 4747"])
    assert.equal(leaks(t).length, 0, t);
});

test("the shipped CLAUDE.md passes its own check", () => {
  // CLAUDE.md has to state the rule about the owner's immigration paperwork without quoting the phrase this
  // check looks for. If that wording drifts back, this fails rather than the CI log publishing it.
  const root = new URL("../../", import.meta.url);
  const text = readFileSync(new URL("CLAUDE.md", root), "utf8");
  assert.deepEqual(findLeaks([{ path: "CLAUDE.md", text }]), []);
});
