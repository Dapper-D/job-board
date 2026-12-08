// Start the answer bank from the cover letters the person already wrote.
//
// A letter has no questions in it, so none is recovered from its prose. What a letter does have is paragraphs
// that each answer one of the boxes forms keep asking: "why do you want to work here", "tell us about a project".
// A paragraph that reads that way is filed under a few usual wordings of that question; every other paragraph
// (greeting, thanks, sign-off, anything unsure) is left out. The bank matches wording exactly, so a wording
// nobody files under is simply not a hit, and the box is drafted as usual.
//
// What this must never do is let the person's old words reach an employer unseen. Every seeded entry is
// `source: "letter"`, `approved: false`: lookup() does not return it until the person approves it in setup
// (approveAnswer), and even then answerFor runs checkDraft on it, because an old letter names its old employer
// and describes projects that may have been built with someone else. An entry still naming its original
// employer is kept but `flagged`; checkDraft refuses it for any other employer.
//
// Nothing here logs, and no error message carries a letter, a question or an answer.
import { createHash } from 'node:crypto';
import { extractText } from '../resume/extract.mjs';
import { normalise, readBank, writeEntry, namesEmployer } from './bank.mjs';

// Usual wordings, most common first. Each must be a question bank.mjs treats as draftable (a test holds this).
export const WORDINGS = Object.freeze({
  why: ['Why do you want to work here?', 'Why are you interested in this role?', 'Why are you interested in working here?'],
  project: ['Tell us about a project you are proud of', 'Describe a project you have worked on', 'Tell us about a project you have built'],
});

const WHY_CUE = /\b(?:why|because|excited|interested|drawn|passion\w*|appeals?|attracts?|attracted|want to (?:work|join|be)|eager|motivat\w*)\b/i;
const PROJECT_CUE = /\b(?:project|projects|built|developed|created|designed|implemented)\b/i;
const NOT_AN_ANSWER = /^(?:dear|to whom|hello|hi\b|sincerely|regards|best regards|kind regards|yours|respectfully|thank you|thanks)\b/i;
const MIN = 60, MAX = 1200;

const paragraphs = text => {
  const t = String(text ?? '').replace(/\r\n?/g, '\n').trim();
  // Blank lines separate paragraphs when the file has them (wrapped lines inside one are joined); otherwise a
  // Word file has one paragraph per line.
  const chunks = /\n[ \t]*\n/.test(t) ? t.split(/\n[ \t]*\n/).map(c => c.replace(/\s*\n\s*/g, ' ')) : t.split('\n');
  return chunks.map(c => c.replace(/\s+/g, ' ').trim()).filter(Boolean);
};

// Which usual question does each body paragraph answer? At most one paragraph per kind per letter.
function candidates(text) {
  const body = paragraphs(text).filter(p => !NOT_AN_ANSWER.test(p) && p.length >= MIN && p.length <= MAX);
  const out = [];
  let why = false, project = false;
  body.forEach((p, i) => {
    const w = WHY_CUE.test(p), pr = PROJECT_CUE.test(p);
    const kind = i === 0 ? (w ? 'why' : pr ? 'project' : null) : (pr && !project ? 'project' : w && !why ? 'why' : null);
    if (kind === 'why' && !why) { why = true; out.push({ kind, text: p }); }
    else if (kind === 'project' && !project) { project = true; out.push({ kind, text: p }); }
  });
  return out;
}

const originOf = t => createHash('sha256').update(String(t).replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 32);
const same = (a, b) => String(a).replace(/\s+/g, ' ').trim() === String(b).replace(/\s+/g, ' ').trim();
const employerOf = v => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 120);

// -> { added, skipped }. skipped counts paragraphs that were recognised but not added: the same words are already
// banked (this letter seeded before, or the same paragraph in two letters), or every usual wording is taken.
export function seedFromLetters(dir, letters) {
  if (typeof dir !== 'string' || !dir) throw new Error('seed: dir is required');
  if (!Array.isArray(letters)) throw new Error('seed: letters must be a list');
  let added = 0, skipped = 0;
  for (const l of letters) {
    if (!l || typeof l !== 'object' || typeof l.text !== 'string' || !l.text.trim()) continue;
    const employer = employerOf(l.employer);
    for (const c of candidates(l.text)) {
      const bank = readBank(dir).answers;
      // The letter's own identity (a hash of the paragraph as written) is what is compared, so an answer the
      // person has since edited still counts as this paragraph already seeded.
      const origin = originOf(c.text);
      if (Object.values(bank).some(e => e.origin === origin || same(e.text, c.text))) { skipped++; continue; }
      // First wording not taken by anything (a hand-written answer included). Never overwrites.
      const question = WORDINGS[c.kind].find(q => !Object.hasOwn(bank, normalise(q)));
      if (!question) { skipped++; continue; }
      writeEntry(dir, normalise(question), {
        text: c.text, writtenAt: new Date().toISOString(), uses: 0, lastSentTo: '',
        source: 'letter', approved: false, employer, question, origin,
        // No employer on file means no way to tell whether the old one is still named: treated as flagged.
        flagged: !employer || namesEmployer(c.text, employer),
      });
      added++;
    }
  }
  return { added, skipped };
}

// The seeded answers still waiting for the person: what the setup page shows to approve, edit or leave.
export function reviewList(dir) {
  return Object.entries(readBank(dir).answers)
    .filter(([, e]) => e.source === 'letter' && !e.approved)
    .map(([key, e]) => ({ key, question: e.question, text: e.text, employer: e.employer, flagged: e.flagged, approved: false }));
}

// The person has read these words and accepts them, optionally after changing them. Still source "letter", so
// answerFor keeps checking it.
export function approveAnswer(dir, key, text, employer) {
  const e = typeof key === 'string' && Object.hasOwn(readBank(dir).answers, key) ? readBank(dir).answers[key] : null;
  if (!e || e.source !== 'letter') throw new Error('seed: no such answer');
  let t = e.text;
  if (text !== undefined) {
    t = typeof text === 'string' ? text.trim().slice(0, 8000) : '';
    if (!t) throw new Error('seed: an approved answer needs text');
  }
  // The company is how the answer is kept off other companies' forms, so it cannot be approved without one.
  const emp = employer === undefined || employer === '' ? e.employer : employerOf(employer);
  if (!emp) throw new Error('seed: say which company this letter was written for');
  writeEntry(dir, key, { ...e, text: t, employer: emp, approved: true, flagged: namesEmployer(t, emp) });
}

// "Oladapo Omoworare - Cover Letter - Electronic Arts - Full-Stack Software Engineer.docx" -> "Electronic Arts".
// "... Cover Letter Template" and anything that does not follow that shape give "" (flagged, not guessed).
export function employerFromFilename(filename) {
  const base = String(filename ?? '').replace(/^.*[\\/]/, '').replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/\s*\(\d+\)\s*$/, '');
  const parts = base.split(/\s+[-–—]\s+/).map(s => s.trim());
  const i = parts.findIndex(p => /^cover letter$/i.test(p));
  return i >= 0 && parts[i + 1] ? employerOf(parts[i + 1]) : '';
}

// Files from the setup page ({filename, dataBase64}) -> [{employer, text}]. A file that cannot be read is
// skipped; the message never carries its name or contents.
export function lettersFromFiles(files) {
  if (!Array.isArray(files)) throw new Error('seed: files must be a list');
  const out = [];
  for (const f of files.slice(0, 60)) {
    if (!f || typeof f.dataBase64 !== 'string') continue;
    try {
      const { text } = extractText(Buffer.from(f.dataBase64, 'base64'), String(f.filename ?? ''));
      if (text) out.push({ employer: employerFromFilename(f.filename), text });
    } catch { /* unreadable: skipped */ }
  }
  return out;
}
