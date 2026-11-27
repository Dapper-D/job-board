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
import { isAttestation } from './fields.mjs';

const fold = t => String(t ?? '').normalize('NFKC').replace(/\p{Cf}/gu, '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// A question that asks for a number or a rating: the answer is a form value, never prose to draft.
const PARAM = /\bhow (?:many|much|long)\b|\brate (?:your|yourself)\b|\bscale of\b|\bon a scale\b|\b\d\s*(?:-|to|\/)\s*\d{1,2}\b|\bproficiency\b|\blevel of (?:experience|proficiency|expertise)\b|\byears? of (?:experience|work)\b|\bnumber of years\b|\bself[- ]?(?:rate|assess)\w*/;

// "attestation" first and always: an attestation worded like a number question ("how many years have you been
// authorized to work") is still an attestation. The vocabulary is isAttestation's; there is no second list here.
export function classify(question) {
  const q = String(question ?? '');
  if (isAttestation({ label: q })) return 'attestation';
  if (PARAM.test(fold(q))) return 'parametrized';
  return 'draftable';
}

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
    answers[key] = {
      text: e.text.slice(0, MAX), writtenAt: when(e.writtenAt),
      uses: Number.isInteger(e.uses) && e.uses > 0 ? e.uses : 0, lastSentTo: slotText(e.lastSentTo),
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
  };
  ensureDir(dir);
  writeJson(bankFile(dir), cur);
}

export function lookup(dir, question) {
  const key = normalise(question);
  const { answers } = readBank(dir);
  if (!key || !Object.hasOwn(answers, key)) return null;
  const { text, writtenAt, uses, lastSentTo } = answers[key];
  return { text, writtenAt, uses, lastSentTo };
}

// ---- checkDraft ------------------------------------------------------------------------------------------

const PLACEHOLDER = /\[[^\]\n]{1,80}\]|\{\{[^}\n]*\}\}|<[A-Za-z][^>\n]{0,60}>|\bTODO\b|\bTBD\b|\blorem ipsum\b|\bX{3,}\b/i;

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

const WORDNUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20 };
const YEARS = new RegExp(
  String.raw`\b(\d{1,2}(?:\.\d)?|${Object.keys(WORDNUM).join('|')})\+?\s*(?:years?|yrs?)(?:\s+of)?\s+(?:(?:hands-on|professional|commercial|practical|working|work)\s+)?(?:experience\s+(?:with|in|using|of)\s+)?([a-z0-9#+.]+)`, 'gi');
function yearClaims(text) {
  const out = [];
  for (const m of fold(text).matchAll(YEARS)) out.push(`${WORDNUM[m[1]] ?? Number(m[1])}|${m[2].replace(/\.$/, '')}`);
  return out;
}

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

// The shared flag is set in setup (Task 11); until then this check is INERT on real data. Inert is not passing.
// The shared marker. src/helper/resume/library.mjs has NO marker for a jointly built project (an entry holds only
// id, kind, heading, dates, details, bullets, flagged), so this reads an explicit `shared: true` on the entry,
// which a later task populates. Until then the check can never fire on real data.
const OWN_VERB = /\b(?:built|created|developed|designed|wrote|made|engineered|architected|implemented|launched|authored|coded)\b/;
const SOLE = /\bi\b|\bmy own\b|\bsingle-?handed\w*|\bsolely\b|\bon my own\b|\bby myself\b/;
const TOGETHER = /\b(?:we|our|us|with|jointly|together|alongside|co|partner\w*|team\w*|collaborat\w*|pair\w*|group)\b/;
const projectName = heading => String(heading ?? '').split(/\s+[-–—|:]\s+|\s*[(|:]/)[0].trim();

export function checkDraft(text, { library, employer, otherEmployers = [], maxlength } = {}) {
  const draft = typeof text === 'string' ? text : '';
  if (!draft.trim()) return { ok: false, why: 'The draft is empty.' };
  if (!library || typeof library !== 'object') return { ok: false, why: 'There is no resume library to check the draft against.' };

  if (PLACEHOLDER.test(draft)) return { ok: false, why: 'The draft still contains placeholder text.' };

  const limit = Number(maxlength);
  if (Number.isFinite(limit) && limit > 0 && draft.length > limit) return { ok: false, why: `The draft is ${draft.length} characters; the box allows ${limit}.` };

  const lib = plain(libraryText(library));
  const emp = plain(employer);
  const sameAsEmployer = n => emp && (emp.includes(n) || n.includes(emp));
  // First line: the caller knows every employer in the tracker; any of their names in the text is a reused
  // paragraph, trigger word or not. The caller's knowledge is the limit of this check.
  const padded = ` ${plain(draft)} `;
  for (const other of Array.isArray(otherEmployers) ? otherEmployers : []) {
    const n = plain(other);
    if (!n || sameAsEmployer(n)) continue;
    if (padded.includes(` ${n} `)) return { ok: false, why: `The draft names another company (${String(other).trim()}).` };
  }
  // Second line, a backstop for an employer the caller did not know about: a capitalised name after join / work at.
  for (const name of companyNames(draft)) {
    const n = plain(name);
    if (!n) continue;
    if (sameAsEmployer(n)) continue;
    if (lib.includes(n)) continue;
    return { ok: false, why: `The draft names a company (${name}) that is neither this employer nor on the resume.` };
  }

  const supported = new Set(yearClaims(libraryText(library)));
  for (const claim of yearClaims(draft)) {
    if (!supported.has(claim)) {
      const [yrs, what] = claim.split('|');
      return { ok: false, why: `The draft claims ${yrs} years of ${what}, which the resume does not state.` };
    }
  }

  for (const e of Array.isArray(library.entries) ? library.entries : []) {
    if (!e || e.shared !== true) continue;
    const name = plain(projectName(e.heading));
    if (name.length < 3) continue;
    for (const sentence of draft.split(/(?<=[.!?])\s+|\n+/)) {
      const s = plain(sentence);
      if (s.includes(name) && OWN_VERB.test(s) && SOLE.test(s) && !TOGETHER.test(s.replace(name, ' '))) {
        return { ok: false, why: `The draft says you alone built ${projectName(e.heading)}, which you built jointly.` };
      }
    }
  }
  return { ok: true };
}
