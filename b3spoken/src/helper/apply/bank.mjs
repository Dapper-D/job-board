// Free-text boxes on an application: decide which kind a question is, reuse the person's own earlier answer,
// and check any drafted answer before it can reach an employer's form.
//
// The owner's rule is "do not lie", and checkDraft is where it is enforced in code. A draft that fails ANY check
// is not softened or rewritten: the caller leaves the box blank and flags it, because a blank is visible and a
// confident wrong sentence is not. checkDraft returns the FIRST failure (the caller blanks the box either way;
// `why` is for the person reading the panel).
//
// The bank is answers-bank.json beside answers.json, written through writeJson (atomic, mode 0600).
// A banked answer is the person's own writing about themselves: nothing here logs one, and no error message
// carries an answer or a question. `dir` is required everywhere (no dataDir() default), as in answers.mjs.
import { join } from 'node:path';
import { ensureDir, readJson, writeJson } from '../paths.mjs';
import { classify } from './vocab.mjs';
export { classify };

const fold = t => String(t ?? '').normalize('NFKC').replace(/\p{Cf}/gu, '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// The bank key: case, accents, punctuation, "(optional)" and asterisks do not make a different question.
export function normalise(question) {
  return fold(question).replace(/\((?:optional|required|facultatif)\)/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

const need = dir => { if (typeof dir !== 'string' || !dir) throw new Error('bank: dir is required'); return dir; };
const MAX = 8000;
const when = v => { const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : new Date(0).toISOString(); };
const slotText = v => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 120);

export const bankFile = dir => join(need(dir), 'answers-bank.json');

function cleanBank(obj) {
  const src = obj && typeof obj === 'object' && obj.answers && typeof obj.answers === 'object' && !Array.isArray(obj.answers) ? obj.answers : {};
  const answers = {};
  for (const [key, e] of Object.entries(src)) {
    if (key === '__proto__' || !e || typeof e !== 'object' || typeof e.text !== 'string' || !e.text.trim()) continue;
    // An entry from before seeding has none of these and is the person's own, approved: written by hand.
    // Anything that says it came from a letter stays unapproved unless the person approved it (approved === true).
    const letter = e.source === 'letter';
    answers[key] = {
      text: e.text.slice(0, MAX), writtenAt: when(e.writtenAt),
      uses: Number.isInteger(e.uses) && e.uses > 0 ? e.uses : 0, lastSentTo: slotText(e.lastSentTo),
      source: letter ? 'letter' : 'written', approved: letter ? e.approved === true : true,
      ...(letter ? { employer: slotText(e.employer), flagged: e.flagged !== false, question: slotText(e.question), origin: slotText(e.origin) } : {}),
    };
  }
  return { answers };
}

export function readBank(dir) {
  return cleanBank(readJson(bankFile(dir), {}));
}

// Only a draftable question is banked: an attestation is asked every time, and a parametrized one changes per form.
// `slot` names where the answer is being used (the employer); saving with a slot counts one use.
export function saveAnswer(dir, question, text, { slot } = {}) {
  need(dir);
  if (classify(question) !== 'draftable') throw new Error('bank: only a free-text question can be banked');
  const t = typeof text === 'string' ? text.trim().slice(0, MAX) : '';
  if (!t) throw new Error('bank: needs a non-empty text answer');
  const key = normalise(question);
  if (!key) throw new Error('bank: needs a question');
  const cur = readBank(dir);
  const prev = Object.hasOwn(cur.answers, key) ? cur.answers[key] : null;
  const s = slotText(slot);
  cur.answers[key] = {
    text: t, writtenAt: new Date().toISOString(),
    uses: (prev?.uses ?? 0) + (s ? 1 : 0), lastSentTo: s || prev?.lastSentTo || '',
    source: 'written', approved: true, // the person typed or accepted these words themselves
  };
  ensureDir(dir);
  writeJson(bankFile(dir), cur);
}

// A seeded entry the person has not approved is invisible here: the person has never seen those words as an
// answer, so they are not reused. (reviewList in seed.mjs is how they get seen.)
export function lookup(dir, question) {
  const key = normalise(question);
  const { answers } = readBank(dir);
  if (!key || !Object.hasOwn(answers, key) || !answers[key].approved) return null;
  const { text, writtenAt, uses, lastSentTo, source, employer } = answers[key];
  return { text, writtenAt, uses, lastSentTo, source, employer: employer ?? '' };
}

// Seeding writes whole entries (source, approved, employer, flagged) that saveAnswer cannot express; cleanBank
// still decides what is kept.
export function writeEntry(dir, key, entry) {
  need(dir);
  if (typeof key !== 'string' || !key || key === '__proto__') throw new Error('bank: needs a key');
  const cur = readBank(dir);
  cur.answers[key] = entry;
  const clean = cleanBank(cur);
  if (!Object.hasOwn(clean.answers, key)) throw new Error('bank: needs a non-empty text answer');
  ensureDir(dir);
  writeJson(bankFile(dir), clean);
}

// Does `text` still name `employer`? Same whole-word, legal-suffix-blind comparison checkDraft uses.
// File names carry a team or product after the company ("Fortinet SOC", "Affirm IAM", "Delta Controls"), and a
// letter says plain "Fortinet". So an employer is also known by its first word: a match on either counts. That
// refuses a little more than needed ("Electronic" for "Electronic Arts"), which only ever blanks a box.
// A generic first word ("The", "General", "Urban") would match ordinary prose, so such a name is known by its
// full form only, which is what it was before the first-word match.
const GENERIC_FIRST = new Set(['the', 'a', 'an', 'first', 'general', 'american', 'national', 'electronic', 'urban', 'new', 'global', 'united', 'international', 'canadian', 'royal', 'north', 'south', 'east', 'west', 'big', 'great', 'good', 'best', 'digital', 'data', 'tech', 'software', 'systems', 'advanced', 'applied']);
export function employerNames(employer) {
  const full = nameKey(employer);
  const first = full.split(' ')[0];
  return [...new Set([full, first.length >= 3 && !GENERIC_FIRST.has(first) ? first : ''].filter(Boolean))];
}
export function namesEmployer(text, employer) {
  const t = plain(text);
  return employerNames(employer).some(n => hasName(t, n));
}

// ---- checkDraft ------------------------------------------------------------------------------------------
// Each check refuses when it is unsure, never the other way: a blank box is visible, a wrong claim is not.

// Placeholder shapes: [x], {{x}}, <x>, (your name), ___, $NAME, ${x}, TODO/TBD/lorem/XXX.
const PLACEHOLDER = /\[[^\]\n]{1,80}\]|\{\{[^}\n]*\}\}|<[A-Za-z][^>\n]{0,60}>|\((?:your|insert|enter|company|employer|name|date|position|role)\b[^)\n]*\)|_{3,}|\$\{[^}\n]*\}|\bTODO\b|\bTBD\b|\blorem ipsum\b|\bX{3,}\b/i;
const DOLLAR_NAME = /\$[A-Z][A-Z_]+\b|__[A-Za-z]\w*__|%[A-Za-z_]{2,}%/;

// Only what the person's own resume supports counts: a flagged (unverified) entry or bullet is not evidence.
function libraryText(lib) {
  const parts = [lib.summary];
  for (const s of Array.isArray(lib.skills) ? lib.skills : []) parts.push(s?.label, ...(Array.isArray(s?.items) ? s.items : []));
  for (const e of Array.isArray(lib.entries) ? lib.entries : []) {
    if (!e || e.flagged) continue;
    parts.push(e.heading, ...(Array.isArray(e.details) ? e.details : []));
    for (const b of Array.isArray(e.bullets) ? e.bullets : []) if (b && !b.flagged) parts.push(b.text);
  }
  return parts.filter(p => typeof p === 'string').join(' \n ');
}
const plain = t => fold(t).replace(/[^\p{L}\p{N}+#.]+/gu, ' ').replace(/\.(?=\s|$)/g, '').replace(/\s+/g, ' ').trim();

// Names are compared whole-word on folded text, with legal suffixes dropped from both sides, so "Meta" is not
// inside "metadata", "Apple" is not inside "Pineapple", and "Palo Alto Networks, Inc." is "Palo Alto Networks".
const LEGAL = /\s(?:inc|incorporated|ltd|llc|corp|corporation|limited|plc|gmbh|co)$/;
export const nameKey = t => { let n = plain(t); for (let i = 0; i < 3; i++) n = n.replace(LEGAL, ''); return n; };
const hasName = (hay, n) => !!n && ` ${hay} `.includes(` ${n} `);
const sameName = (a, b) => !!a && !!b && (hasName(a, b) || hasName(b, a));
const sentences = t => String(t).split(/(?<=[.!?])\s+|\n+|;/).map(x => x.trim()).filter(Boolean);

// ---- durations and proficiency ----
const NUMW = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30 };
const NUM = String.raw`\d{1,2}(?:\.\d)?|${Object.keys(NUMW).join('|')}`;
// Any "N years" (also "N-year", "N+ years", "3 years'"), vague lengths, and "since <year>", wherever they sit.
const DURATIONS = [
  [new RegExp(String.raw`\b(${NUM})\s*(?:\+|plus)?[\s-]*(years?|yrs?|decades?)\b`, 'g'), m => `${NUMW[m[1]] ?? Number(m[1])}${m[2][0] === 'd' ? ' decades' : ' years'}`],
  [/\b(?:(?:a couple of|a few|several|many|multiple|numerous|countless|dozens of)\s+(?:years|decades)|a decade|decades)\b/g, m => m[0]],
  [/\bsince\s+(?:early |late |mid )?((?:19|20)\d{2})\b/g, m => `since ${m[1]}`],
];
const FILLER = new Set(['of', 'experience', 'experienced', 'with', 'in', 'using', 'used', 'use', 'for', 'a', 'an', 'the', 'i', 'my', 'have', 'has', 'had', 'am', 'is', 'was', 'been', 'at', 'on', 'to', 'as', 'work', 'working', 'worked', 'professional', 'professionally', 'hands', 'on', 'commercial', 'practical', 'solid', 'strong', 'over', 'more', 'than', 'about', 'around', 'nearly', 'almost', 'roughly', 'total', 'combined', 'plus', 'year', 'years', 'yrs', 'yr', 'decade', 'decades', 'since', 'also', 'now', 'proficient', 'expert', 'fluent', 'well', 'very', 'also', 'comfortable', 'skilled', 'background', 'knowledge']);
const BREAK = /,|\b(?:and|but|while|which|that|because|so|then)\b/;
const content = piece => (piece.match(/[a-z0-9#+.]+/g) ?? []).map(w => w.replace(/\.+$/, '')).filter(w => w && !FILLER.has(w));
// What the claim is ABOUT: the content words right after it, else the ones right before it.
function subjectOf(before, after) {
  const a = content(after.split(BREAK)[0]).slice(0, 3);
  if (a.length) return a;
  const pieces = before.split(BREAK);
  return content(pieces[pieces.length - 1]).slice(-3);
}
function durationClaims(text) {
  const out = [];
  for (const seg of sentences(text)) {
    const s = fold(seg).replace(/[’']/g, '');
    for (const [re, key] of DURATIONS) {
      for (const m of s.matchAll(re)) out.push({ key: key(m), subject: subjectOf(s.slice(0, m.index), s.slice(m.index + m[0].length)) });
    }
  }
  return out;
}
// A role or filler word is not a skill: "expert developer" must not be backed by a library that says "developer".
const GENERIC = new Set(['developer', 'developers', 'engineer', 'engineers', 'software', 'skills', 'skill', 'experience', 'professional', 'specialist', 'programmer', 'programming', 'technical', 'technology', 'technologies', 'tech', 'it', 'computer', 'science', 'solutions', 'systems', 'applications', 'application']);
const PROFICIENCY = /\b(?:expert(?:ise)?|proficien(?:t|cy)|fluen(?:t|cy)|mastery|extensive experience)\b/g;
function proficiencyClaims(text) {
  const out = [];
  for (const seg of sentences(text)) {
    const s = fold(seg).replace(/[’']/g, '');
    for (const m of s.matchAll(PROFICIENCY)) out.push(subjectOf('', s.slice(m.index + m[0].length)).slice(0, 2).filter(w => !GENERIC.has(w)));
  }
  return out;
}

// ---- other company names ----
const NAME_WORD = String.raw`[A-Z][\w&.'-]*`;
const COMPANY = new RegExp(String.raw`(?:\b[Jj]oin(?:ing)?|\b[Ww]ork(?:ing|ed)?\s+(?:at|for)|\b[Aa]t)\s+(${NAME_WORD}(?:\s+(?:${NAME_WORD}|&|of|and)(?=\s+${NAME_WORD}|\b))*)`, 'g');
const NOT_NAMES = new Set(['i', 'my', 'our', 'the', 'this', 'that', 'we', 'a', 'an', 'in', 'it', 'as', 'and', 'but', 'your', 'its', 'their', 'home', 'work', 'school', 'times']);
function companyNames(text) {
  const out = [];
  for (const m of String(text).matchAll(COMPANY)) {
    const words = m[1].replace(/[.,;:]+$/, '').split(/\s+/);
    const keep = [];
    for (const w of words) { if (NOT_NAMES.has(w.toLowerCase())) break; keep.push(w); }
    while (keep.length && /^(?:&|of|and)$/i.test(keep.at(-1))) keep.pop();
    if (keep.length) out.push(keep.join(' '));
  }
  return out;
}

// ---- shared (jointly built) projects ----
// The shared flag is set in setup (shared.mjs: the person ticks the projects built with someone else, and
// startApply passes the library through withShared). Without a tick this check is INERT. Inert is not passing.
// src/helper/resume/library.mjs has no shared/joint marker of its own, so this reads an explicit `shared: true`.
// A sentence that names a shared project and claims it (an ownership verb, "by me", "my <project>", "solo") with
// no co-author marker is refused, with or without an "I". "with Next.js" is not a co-author: "with" counts only
// when a person follows it, so an honest "with Jude" is refused too (unsure means blank).
const OWN_VERB = /\b(?:built|build|created|developed|designed|wrote|made|engineered|architected|implemented|launched|authored|coded|shipped|led|owned|deployed|delivered|founded|started)\b/;
const SOLE_WORDS = /\b(?:by me|by myself|my own|on my own|solely|single ?handed\w*|solo|alone|mine|entirely|all by myself)\b/;
const CO_AUTHOR = /\b(?:we|our|ours|us|jointly|joint|together|alongside|partners?|partnered|teammates?|colleagues?|classmates?|co ?(?:built|developed|created|authored|designed|wrote|founders?|authors?|owners?|led)|collaborat\w*|paired|pair programming|pairing|group project|team project|team effort|and i|and me|me and|(?:with|by|in) (?:a |an |my |our |the |another )?(?:partner|friend|friends|teammate|team|colleague|classmate|peer|developer|engineer|someone|group)|as (?:a|part of a) (?:team|group))\b/;
const MY_THING = /\b(?:is|was) my\b|\bmy (?:own |personal |solo |side )?(?:project|app|application|tool|creation|product|site|website)\b/;
// "with Jude": a capitalised word after "with" that is neither a known technology nor a word on the resume is a
// person. Unknown technology names read as people here, which can let a sole claim through: the limit of this rule.
const TECH = new Set(['next.js', 'nextjs', 'next', 'react', 'node.js', 'nodejs', 'node', 'python', 'java', 'javascript', 'typescript', 'postgresql', 'postgres', 'mysql', 'sqlite', 'prisma', 'docker', 'kubernetes', 'aws', 'azure', 'gcp', 'git', 'github', 'gitlab', 'tailwind', 'django', 'flask', 'express', 'vue', 'angular', 'svelte', 'sveltekit', 'bootstrap', 'nuxt', 'laravel', 'rails', 'ruby', 'php', 'spring', 'fastapi', 'nest', 'astro', 'remix', 'gatsby', 'jquery', 'redux', 'webpack', 'vite', 'sql', 'html', 'css', 'sass', 'rust', 'go', 'kotlin', 'swift', 'flutter', 'linux', 'openai', 'vercel', 'netlify', 'heroku', 'supabase', 'firebase', 'redis', 'mongodb', 'graphql', 'jest', 'playwright', 'selenium', 'cypress', 'pytorch', 'tensorflow', 'numpy', 'pandas', 'nmap', 'wireshark', 'metasploit', 'burp', 'ai']);
// Words that follow "with" in ordinary prose ("with Great Care"); a name made of one of these is not a person.
const COMMON = new Set(['great', 'good', 'care', 'passion', 'pride', 'love', 'focus', 'help', 'support', 'speed', 'ease', 'attention', 'effort', 'hard', 'deep', 'strong', 'full', 'high', 'much', 'little', 'creativity', 'confidence', 'enthusiasm', 'dedication', 'precision', 'determination', 'energy', 'skill', 'tools', 'tool', 'some', 'all', 'no', 'every', 'each', 'many', 'few', 'more', 'less', 'best', 'better', 'extra', 'real', 'total', 'complete', 'clean', 'simple', 'modern', 'open', 'free', 'open', 'new']);
// A person is one plain name, optionally a plain surname ("Jude", "Jude Smith", "Jude's"): no dots, digits, "+", "#",
// internal capitals (so not "Next.js", "PostgreSQL", "C++"), not a technology, not on the resume, not a common word.
const withPerson = (sentence, lib) => {
  for (const m of String(sentence).matchAll(/\bwith\s+([A-Z][^\s]*)(?:\s+([A-Z][^\s]*))?/g)) {
    const words = [m[1], m[2]].filter(Boolean).map(w => w.replace(/[.,;:!?]+$/, '').replace(/['’]s$/, ''));
    const first = words[0];
    if (!/^[A-Z][a-z]{1,14}$/.test(first)) continue;
    const lower = first.toLowerCase();
    if (TECH.has(lower) || COMMON.has(lower) || hasName(lib, lower)) continue;
    if (words[1] && (!/^[A-Z][a-z]{1,14}$/.test(words[1]) || COMMON.has(words[1].toLowerCase()))) continue;
    return true;
  }
  return false;
};
export const projectName = heading => String(heading ?? '').split(/\s+[-–—|:]\s+|\s*[(|:]/)[0].trim();

export function checkDraft(text, { library, employer, otherEmployers = [], maxlength } = {}) {
  const draft = typeof text === 'string' ? text : '';
  if (!draft.trim()) return { ok: false, why: 'The draft is empty.' };
  if (!library || typeof library !== 'object') return { ok: false, why: 'There is no resume library to check the draft against.' };

  if (PLACEHOLDER.test(draft) || DOLLAR_NAME.test(draft)) return { ok: false, why: 'The draft still contains placeholder text.' };

  const limit = Number(maxlength);
  if (Number.isFinite(limit) && limit > 0 && draft.length > limit) return { ok: false, why: `The draft is ${draft.length} characters; the box allows ${limit}.` };

  const lib = plain(libraryText(library));
  const emp = nameKey(employer);
  const draftPlain = plain(draft);
  // First line: the caller knows every employer in the tracker; any of their names in the text is a reused
  // paragraph, trigger word or not. The caller's knowledge is the limit of this check.
  for (const other of Array.isArray(otherEmployers) ? otherEmployers : []) {
    const n = nameKey(other);
    if (!n || sameName(n, emp)) continue;
    if (hasName(draftPlain, n)) return { ok: false, why: `The draft names another company (${String(other).trim()}).` };
  }
  // Second line, a backstop for an employer the caller did not know about: a capitalised name after join / work at.
  for (const name of companyNames(draft)) {
    const n = nameKey(name);
    if (!n || sameName(n, emp) || hasName(lib, n)) continue;
    return { ok: false, why: `The draft names a company (${name}) that is neither this employer nor on the resume.` };
  }

  // A duration is refused unless the resume states the same length for a matching subject; one whose subject
  // cannot be identified is refused too.
  const stated = durationClaims(libraryText(library));
  for (const c of durationClaims(draft)) {
    const what = c.subject.join(' ');
    if (!c.subject.length) return { ok: false, why: `The draft claims ${c.key} of experience without saying of what, so the resume cannot back it.` };
    if (!stated.some(l => l.key === c.key && l.subject.some(w => c.subject.includes(w)))) {
      return { ok: false, why: `The draft claims ${c.key} of ${what}, which the resume does not state.` };
    }
  }
  for (const subject of proficiencyClaims(draft)) {
    if (!subject.length || !subject.every(w => hasName(lib, w))) {
      return { ok: false, why: `The draft claims expertise${subject.length ? ` in ${subject.join(' ')}` : ''} that the resume does not show.` };
    }
  }

  for (const e of Array.isArray(library.entries) ? library.entries : []) {
    if (!e || e.shared !== true) continue;
    const name = nameKey(projectName(e.heading));
    if (name.length < 3) continue;
    for (const sentence of sentences(draft)) {
      const s = plain(sentence);
      if (!hasName(s, name)) continue;
      const rest = ` ${s} `.split(` ${name} `).join(' ');
      const claims = OWN_VERB.test(s) || SOLE_WORDS.test(s) || s.includes(`my ${name}`) || MY_THING.test(s);
      // A sole-credit phrase in the sentence outranks a name after "with": "by myself with Svelte" is a sole claim.
      if (claims && !CO_AUTHOR.test(rest) && (SOLE_WORDS.test(s) || !withPerson(sentence, lib))) {
        return { ok: false, why: `The draft says you alone built ${projectName(e.heading)}, which you built jointly.` };
      }
    }
  }
  return { ok: true };
}
