// main is public, and so is every branch of this repository. Nothing committed here may carry the owner's home
// address, phone number, personal email, or anything about his immigration paperwork.
//
// This does NOT check for the private build's identity. public-build-check.mjs already does that, over the real
// source files, which is where it matters; checking it here would only flag the specs and plans that legitimately
// discuss the feature in prose.
//
// It catches PATTERNS. It cannot judge whether a sentence reads badly about him — that is a human call, and
// CLAUDE.md says so.
//
// Run by .github/workflows/public-build.yml, and by hand: node b3spoken/scripts/docs-privacy-check.mjs
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

// Domains that belong to the project rather than to a person. github.com covers the noreply co-author trailers.
const OURS = [/(^|\.)anthropic\.com$/, /(^|\.)github\.com$/, /(^|\.)example\.(com|org|net)$/];

// Street types, including the ones common around here that a shorter list misses.
const STREET = ["street", "st", "avenue", "ave", "av", "road", "rd", "drive", "dr", "way", "boulevard", "blvd",
  "crescent", "cres", "place", "pl", "court", "ct", "lane", "ln", "highway", "hwy", "terrace", "terr", "mews",
  "close", "gate", "circle", "trail", "parkway", "pkwy", "grove", "ridge", "row", "square", "walk"].join("|");

// A street NAME is a word or a number: "140 St" and "200th St" are the usual form in much of the Lower Mainland,
// and a pattern that insisted on a capitalised word missed exactly the shape that would really leak.
const NAME_TOKEN = "[A-Za-z][A-Za-z'.-]*|\\d{1,4}(?:st|nd|rd|th)?";
const ADDRESS_CANDIDATE = new RegExp(
  `\\b\\d{1,6}\\s*-?\\s*(?:${NAME_TOKEN})(?:\\s+(?:${NAME_TOKEN}))?\\s+(?:${STREET})\\b\\.?`, "gi");

// A real address ends its street type at punctuation, a line end, or a capitalised city — never at a lowercase
// noun. Without this, "8 more street types" reads as an address, which the check found on its own ledger. The
// case test has to live here and not in the pattern: the pattern is case-insensitive, which makes [A-Z] match
// lowercase too.
function addressLeak(body) {
  for (const m of body.matchAll(ADDRESS_CANDIDATE)) {
    const after = body.slice(m.index + m[0].length);
    if (/^\s*$/.test(after)) return true;                    // end of the text
    if (/^\s*[,;:.)\]]/.test(after)) return true;            // punctuation, as in "200 St, Langley"
    if (/^\s*\n/.test(after)) return true;                   // end of the line
    const next = after.match(/^\s+(\S)/);
    if (next && next[1] === next[1].toUpperCase() && /[A-Za-z]/.test(next[1])) return true;  // a capitalised city
  }
  return false;
}

// Phone: 7+ digits with any separators or none, including the en dash and non-breaking hyphen a paste out of a
// .docx produces, and an international prefix. Guarded below so dates, versions and commit ranges do not match.
const PHONE = /(?:\+\d{1,3}[\s.\-‐-―/]*)?(?:\(\d{2,4}\)|\d{3,4})[\s.\-‐-―/]*\d{3,4}[\s.\-‐-―/]*\d{3,4}\b/;
const PHONE_SOLID = /\b\d{10,13}\b/;            // 6045550142
const TEL_LINK = /\btel:\+?\d[\d\s.\-()]{6,}/i;
// Things that look like a phone but are not: a date, a version, a commit range, an IP, a line range.
const NOT_PHONE = [/^\d{4}-\d{2}-\d{2}$/, /^\d+(\.\d+){1,3}$/, /^[0-9a-f]{7,}\.\.[0-9a-f]{7,}$/i,
  /^\d{1,3}(\.\d{1,3}){3}$/, /^\d{1,4}-\d{1,4}$/];

// A real Canadian postal code: the letter positions exclude D, F, I, O, Q, U (and W, Z in the first). A hex
// colour such as #f7f7f5 has the same shape but not the same letters, and DESIGN.md is full of them.
const POSTAL = /(?<![#\w])[ABCEGHJKLMNPRSTVXYabceghjklmnprstvxy]\d[ABCEGHJKLMNPRSTVWXYZabceghjklmnprstvwxyz][\s-]?\d[ABCEGHJKLMNPRSTVWXYZabceghjklmnprstvwxyz]\d(?![\w])/;
// A STATEMENT about a person's status, not the bare term. The bare terms are also the names of question
// categories the apply assistant pauses on, and its own records list them legitimately.
const STATUS = "study[\\s-]?permits?|work[\\s-]?permits?|pgwp|permanent[\\s-]?residen(?:t|cy)|visa[\\s-]?status|immigration[\\s-]?status";
const WHOSE = "my|his|her|their|our|owner's|i am|i'm|he is|she is|they are|holds?|held|on an?|under an?|applying for an?";
// The attribution can trail the term too: "Study Permit holder".
const IMMIGRATION = new RegExp(
  `\\b(?:(?:${WHOSE})\\s+(?:\\w+\\s+){0,2}(?:${STATUS})|(?:${STATUS})\\s+holder)`, "i");

const EMAIL = /\b[\w.+-]+@([\w-]+(?:\.[\w-]+)+)\b/g;
// A package specifier reads like an email: electron-builder@25.1.8, @babel/core@7.24.0, node@sha256.abc123.
const VERSIONISH = /^(?:\d+(?:\.\d+)*(?:[-+][\w.]+)?|sha\d+\.[0-9a-f]+|[0-9a-f]{7,40})$/i;

// A candidate is a phone only if it is not one of the look-alikes, and has enough digits to be a number someone
// could dial.
const looksDialable = (s) => {
  const bare = s.replace(/[^\d]/g, "");
  if (bare.length < 7 || bare.length > 15) return false;
  return !NOT_PHONE.some((re) => re.test(s.trim()));
};

function phoneLeak(body) {
  if (TEL_LINK.test(body)) return true;
  for (const re of [PHONE, PHONE_SOLID]) {
    const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
    for (const m of body.matchAll(g)) if (looksDialable(m[0])) return true;
  }
  return false;
}

function emailLeak(body) {
  for (const m of body.matchAll(EMAIL)) {
    const domain = m[1].toLowerCase();
    if (OURS.some((re) => re.test(domain))) continue;
    if (VERSIONISH.test(domain)) continue;      // a package version, not a person
    return true;
  }
  return false;
}

// `files` is [{path, text}]. Returns [{path, why}]. The why never quotes what matched: this runs in a public CI
// log, so printing the leak would publish it.
export function findLeaks(files, extraLiterals = []) {
  const found = [];
  for (const { path, text } of files) {
    const body = String(text ?? "");
    if (phoneLeak(body)) found.push({ path, why: "looks like a phone number" });
    if (addressLeak(body)) found.push({ path, why: "looks like a street address" });
    if (POSTAL.test(body)) found.push({ path, why: "looks like a postal code" });
    if (IMMIGRATION.test(body)) found.push({ path, why: "mentions immigration paperwork" });
    if (emailLeak(body)) found.push({ path, why: "contains an email address that is not the project's" });
    for (const literal of extraLiterals) {
      if (!literal || String(literal).length < 4) continue;
      if (body.includes(String(literal))) {
        found.push({ path, why: "contains a value from the owner's own config" });
        break;
      }
    }
  }
  return found;
}

// ---- gathering ----
const SKIP = new Set([".git", "node_modules", "dist", ".superpowers", ".update", "backups", "documents", "logs"]);
const isMarkdown = (name) => /\.(?:md|markdown)$/i.test(name);

// Every markdown file in the repository, whatever its folder or the case of its extension. A hardcoded list of
// four root names left b3spoken/CHANGELOG.md, DESIGN.md, NOTICES.md and SOURCES.md unscanned.
export function markdownFiles(root) {
  const out = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (SKIP.has(e.name)) continue;
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (isMarkdown(e.name)) out.push({ path: relative(root, p), text: readFileSync(p, "utf8") });
    }
  };
  walk(root);
  return out;
}

// config.json is gitignored, so it exists only on the owner's machine. Returns null when it is absent OR
// unreadable — both are a skip, and both say so, because a silent clean pass is the failure the skip line exists
// to prevent. Only values under contact-shaped KEYS are returned: walking the whole file turned "Canada" and
// "Software Developer" into search literals and flagged a dozen innocent files.
const CONTACT_KEY = /^(?:e-?mail|phone|mobile|cell|tel|telephone|address|street|address\d?|postal|postalcode|zip|linkedin|github|portfolio|website|url)$/i;

export function ownLiterals(root) {
  const p = join(root, "config.json");
  if (!existsSync(p)) return null;
  let cfg;
  try {
    cfg = JSON.parse(readFileSync(p, "utf8"));
  } catch {
    return null;
  }
  const out = [];
  const walk = (v, key) => {
    if (typeof v === "string") {
      if (key && CONTACT_KEY.test(key)) out.push(v);
    } else if (Array.isArray(v)) {
      for (const x of v) walk(x, key);
    } else if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) walk(x, k);
    }
  };
  walk(cfg, null);
  return out;
}

// ---- CLI ----
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const literals = ownLiterals(root);
  if (literals === null)
    console.log("config.json is not here or could not be read, so the owner's own contact values were not compared.");
  const files = markdownFiles(root);
  const leaks = findLeaks(files, literals ?? []);
  if (!leaks.length) {
    console.log(`OK no personal details in ${files.length} public markdown files`);
    process.exit(0);
  }
  console.error("These public files look like they carry personal details:\n");
  for (const l of leaks) console.error(`  - ${l.path}: ${l.why}`);
  console.error(`
Every branch of this repository is public. Take the detail out, or if it belongs
somewhere, put it in the claude.ai project, which is private.`);
  process.exit(1);
}
