// main is public, and docs/ is world-readable on GitHub. Nothing committed here may carry the owner's home
// address, phone number, personal email, or immigration paperwork.
//
// This does NOT check for the private build's identity. public-build-check.mjs already does that, over the real
// source files, which is where it matters; checking it here would only flag the specs and plans that legitimately
// discuss the feature in prose.
//
// Run by .github/workflows/public-build.yml, and by hand: node b3spoken/scripts/docs-privacy-check.mjs
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

// Domains that belong to the project rather than to a person.
const OURS = new Set(["anthropic.com", "github.com", "example.com"]);
const STREET = "Street|St|Avenue|Ave|Road|Rd|Drive|Dr|Way|Boulevard|Blvd|Crescent|Cres|Place|Pl|Court|Ct|Lane";

// Each: [pattern, why]. The why never quotes what matched — this output goes to a public CI log, so printing the
// leak would publish it.
const PATTERNS = [
  [/(?:\(\d{3}\)\s*|\b\d{3}[-.\s])\d{3}[-.\s]\d{4}\b/, "looks like a phone number"],
  [new RegExp(`\\b\\d{1,5}\\s+[A-Z][a-z]+(?:\\s+[A-Z][a-z]+)?\\s+(?:${STREET})\\b`), "looks like a street address"],
  [/\bstudy permits?\b/i, "mentions immigration paperwork"],
];

const EMAIL = /\b[\w.+-]+@([\w-]+\.[\w.-]*[\w-])\b/g;

// `files` is [{path, text}]. Returns [{path, why}], one per pattern that matched, at most one per pattern per file.
export function findLeaks(files, extraLiterals = []) {
  const found = [];
  for (const { path, text } of files) {
    const body = String(text ?? "");
    for (const [re, why] of PATTERNS) if (re.test(body)) found.push({ path, why });
    for (const m of body.matchAll(EMAIL)) {
      const domain = m[1].toLowerCase();
      if (OURS.has(domain)) continue;
      found.push({ path, why: "contains an email address that is not the project's" });
      break;
    }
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

// ---- CLI ----
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");

const walk = (dir, out = []) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith(".md")) out.push(p);
  }
  return out;
};

function gather() {
  const paths = [];
  const docs = join(root, "docs");
  if (existsSync(docs)) paths.push(...walk(docs));
  for (const name of ["CLAUDE.md", "README.md", "CONTRIBUTING.md", "SECURITY.md"]) {
    const p = join(root, name);
    if (existsSync(p)) paths.push(p);
  }
  return paths.map((p) => ({ path: relative(root, p), text: readFileSync(p, "utf8") }));
}

// config.json is gitignored, so it exists only on the owner's machine. When it is there, every contact value in it
// is also searched for literally. When it is not, say so: an absent private file must not look like a clean pass.
function ownLiterals() {
  const p = join(root, "config.json");
  if (!existsSync(p)) return null;
  try {
    const cfg = JSON.parse(readFileSync(p, "utf8"));
    const out = [];
    const walkVal = (v) => {
      if (typeof v === "string") out.push(v);
      else if (v && typeof v === "object") for (const x of Object.values(v)) walkVal(x);
    };
    walkVal(cfg.contact ?? cfg.profile ?? cfg);
    return out;
  } catch {
    return [];
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const literals = ownLiterals();
  if (literals === null) console.log("config.json is not here, so the owner's own contact values were not compared.");
  const leaks = findLeaks(gather(), literals ?? []);
  if (!leaks.length) {
    console.log("OK no personal details in the public docs");
    process.exit(0);
  }
  console.error("These public files look like they carry personal details:\n");
  for (const l of leaks) console.error(`  - ${l.path}: ${l.why}`);
  console.error(`
main is public and docs/ is readable by anyone on GitHub. Take the detail out, or
if it belongs somewhere, put it in the claude.ai project, which is private.`);
  process.exit(1);
}
