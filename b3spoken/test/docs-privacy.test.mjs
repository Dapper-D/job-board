// main is public. Nothing committed to it may carry the owner's home address, phone number, personal email or
// immigration paperwork. public-build-check.mjs guards the private BUILD's identity over the real source files;
// this guards the owner's personal details across the markdown anyone can read on GitHub.
import { test } from "node:test";
import assert from "node:assert";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { findLeaks, markdownFiles, ownLiterals } from "../scripts/docs-privacy-check.mjs";

const leaks = (text, path = "docs/x.md") => findLeaks([{ path, text }]);

test("a phone-shaped number is a leak", () => {
  for (const t of ["Call me on 604-555-0142.", "phone: 604 555 0142", "(604) 555-0142"])
    assert.equal(leaks(t).length, 1, t);
});

test("a personal email is a leak but the repo's own addresses are not", () => {
  assert.equal(leaks("write to someone@notareal.invalid").length, 1);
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

// ---- final review: the check missed the formats that would actually leak ----

test("a numbered street name is an address too", () => {
  // The first pattern wanted a capitalised WORD for the street name. Numbered streets are the common form in
  // much of the Lower Mainland, so the shape that would really leak went straight through.
  for (const t of ["98765 200 St, Langley, BC", "98765 200 Street, Langley BC", "98765 200th St, Langley BC",
                   "Unit 3 - 98765 200 St, Langley, BC", "98765 200 St., Langley, BC"])
    assert.equal(leaks(t).length, 1, t);
});

test("a street name in lower case or capitals is an address too", () => {
  for (const t of ["98765 kingsway avenue, langley bc", "98765 KINGSWAY AVENUE, LANGLEY BC"])
    assert.equal(leaks(t).length, 1, t);
});

test("street types beyond the first list count", () => {
  for (const t of ["98765 Fraser Highway", "98765 Oak Terrace", "98765 Elm Mews", "98765 Oak Close",
                   "98765 Oak Gate", "98765 Oak Circle", "98765 Oak Trail", "98765 Oak Parkway"])
    assert.equal(leaks(t).length, 1, t);
});

test("a Canadian postal code is a leak on its own", () => {
  for (const t of ["V3T 0A1", "v3t0a1"]) assert.equal(leaks(t).length, 1, t);
  // A hex colour has the same shape. DESIGN.md is full of them, and F,D,I,O,Q,U are not legal in a postal code.
  for (const t of ["B3spoken v0.1.19", "AB 12 CD", 'canvas: "#f7f7f5"', "#d4d4d8", "#f0f0f0"])
    assert.equal(leaks(t).length, 0, t);
});

test("phone numbers in the formats a real resume uses", () => {
  for (const t of ["6045550142", "0803 123 4567", "0803-123-4567", "+44 7911 123456", "604/555/0142",
                   "604\u2011555\u20110142", "604\u2013555\u20130142", "[call](tel:+16045550142)"])
    assert.equal(leaks(t).length, 1, t);
});

test("a statement about someone's immigration status is a leak; a vocabulary list is not", () => {
  // The risk is a document stating HIS situation, which always carries an attribution. The bare terms are also
  // the names of question categories the apply assistant pauses on, and its own records list them legitimately.
  for (const t of ["his study-permit expiry", "my PGWP", "he is on a work permit", "I am a permanent resident",
                   "the owner's visa status", "holds a study permit"])
    assert.equal(leaks(t).length, 1, t);
  for (const t of ["ATTEST gains permission to work, permanent resident, residency status, work auth",
                   "work authorization questions always pause", "a study permit question is an attestation"])
    assert.equal(leaks(t).length, 0, t);
});

test("a package version is not an email address", () => {
  for (const t of ["electron-builder@25.1.8", "@babel/core@7.24.0", "node@sha256.abc123def", "see @Dapper-D"])
    assert.equal(leaks(t).length, 0, t);
});

test("a github co-author trailer is not a personal email", () => {
  assert.equal(leaks("Co-Authored-By: someone <12345+someone@users.noreply.github.com>").length, 0);
});

test("commit ranges, versions, ports and IPs are not personal details", () => {
  for (const t of ["97be279..d64b2ab", "0.1.19", "port 4747", "127.0.0.1", "2026-11-26", "lines 42-46"])
    assert.equal(leaks(t).length, 0, t);
});

test("every markdown file in the repo is scanned, whatever its case or folder", () => {
  const root = mkdtempSync(join(tmpdir(), "privacy-"));
  for (const p of ["docs/work/records/deep", "b3spoken", "node_modules/pkg", ".superpowers/sdd", "dist"])
    mkdirSync(join(root, p), { recursive: true });
  const want = ["README.md", "docs/a.md", "docs/B.MD", "docs/c.markdown", "docs/work/records/deep/d.md",
                "b3spoken/CHANGELOG.md", "NOTES.md"];
  const skip = ["docs/e.txt", "docs/f.html", "node_modules/pkg/g.md", ".superpowers/sdd/h.md", "dist/i.md"];
  for (const f of [...want, ...skip]) writeFileSync(join(root, f), "x");
  // Windows gives back backslashes. Use the platform separator rather than a literal, which is how this test
  // passed on Linux and failed on Windows the first time.
  const got = markdownFiles(root).map((f) => f.path.split(sep).join("/")).sort();
  assert.deepEqual(got, [...want].sort());
});

test("the owner's config is read for contact values only, and an unreadable one is a skip not a pass", () => {
  const root = mkdtempSync(join(tmpdir(), "privacy-cfg-"));
  assert.equal(ownLiterals(root), null, "absent config is a skip");

  // A real Job Hunt Kit config has no contact or profile key. Walking the whole file turned "Canada" and
  // "Software Developer" into search literals, which flagged a dozen innocent files on his own machine.
  writeFileSync(join(root, "config.json"), JSON.stringify({
    name: "A Person", city: "Langley", region: "Canada", roles: ["Software Developer"],
    email: "someone@notareal.invalid", phone: "604-555-0142", floor: 35,
  }));
  const lits = ownLiterals(root);
  assert.ok(lits.includes("someone@notareal.invalid"), "email is a contact value");
  assert.ok(lits.includes("604-555-0142"), "phone is a contact value");
  for (const not of ["Canada", "Software Developer", "Langley"])
    assert.ok(!lits.includes(not), `${not} is not a contact value`);

  writeFileSync(join(root, "config.json"), "{ this is not json");
  assert.equal(ownLiterals(root), null, "an unreadable config is a skip, not a silent clean pass");
});

test("a street-type word used as an ordinary noun is not an address", () => {
  // Found by the check itself, on its own ledger: "8 more street types" is a number, a word and "street".
  // A real address ends its street type at punctuation, a line end, or a capitalised city - not a lowercase noun.
  for (const t of ["8 more street types", "3 new road names", "2 other way markers", "12 drive letters"])
    assert.equal(leaks(t).length, 0, t);
});
