// The questions box. He pastes what the form actually asks; this splits it up and routes each question so that
// every answer comes from his own material or is handed back to him with a reason.
//
// The splitter is rules only, never the AI: a splitter that needs the AI fails exactly when the AI is down, and
// his `claude` login expiring is the common case, not the edge case.
import { normalise, classify, lookup } from './bank.mjs';
import { matchField, FLOOR } from './fields.mjs';
import { valueFor } from './keys.mjs';
import { checkDraft, employerNames } from './bank.mjs';
import { findAiTrap, usesTrap, trapNote } from '../tailor/guard.mjs';

// "(max 300 characters)", "(2000 characters max)", "(limit 500 chars)", "max. 300 characters"
const LIMIT = /[([]?\s*(?:max(?:imum)?\.?|limit|up to|no more than)\s*(\d{2,5})\s*(?:char\w*|words?)?\s*[)\]]?\s*$|[([]?\s*(\d{2,5})\s*(?:char\w*|words?)\s*(?:max(?:imum)?|or less|limit)?\s*[)\]]?\s*$/i;
// A leading list marker: "1.", "1)", "(1)", "Q1.", "-", "*", "•", "–"
const MARKER = /^\s*(?:\(?\s*(?:q\s*)?\d{1,2}\s*[.):\]]|[-*•–—]|•)\s+/i;

// A line is a question when it asks one, or is short enough to be a form's own label for a box. Prose from a job
// description is neither: it is long, and it is a statement.
const MAX_LABEL_WORDS = 14;

// A form's question usually opens with one of these, whether or not it ends in a question mark: "Tell us about a
// project." is a question and "We offer competitive pay." is not.
const CUE = /^(?:why|what|how|when|where|who|which|do|does|did|are|is|have|has|can|could|will|would|should|tell|describe|explain|share|list|provide|give|please|in\s|if\s)\b/i;

function isQuestion(line) {
  const t = line.trim();
  if (t.length < 3) return false;
  if (/\?\s*$/.test(t)) return true;
  const words = t.split(/\s+/);
  if (words.length > MAX_LABEL_WORDS) return false;
  if (CUE.test(t)) return true;
  // Otherwise a box label is a short noun phrase - "Cover letter", "Portfolio" - and prose is a sentence.
  return !/[.!]\s*$/.test(t);
}

/** A pasted block -> the questions in it, in order, each with any character limit the form stated for it.
 *  Exact repeats (by `normalise`) are collapsed, so one question is answered once. */
export function splitQuestions(text) {
  const raw = typeof text === 'string' ? text : '';
  if (!raw.trim()) return [];
  const out = [];
  const seen = new Set();
  for (let line of raw.split(/\r?\n+/)) {
    line = line.replace(MARKER, '').trim();
    if (!line) continue;
    let maxlength = null;
    const m = LIMIT.exec(line);
    if (m) {
      maxlength = Number(m[1] ?? m[2]);
      line = line.slice(0, m.index).trim();
      if (!line) continue;
    }
    if (!isQuestion(line)) continue;
    const key = normalise(line);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ question: line, maxlength });
  }
  return out;
}

// ---- routing ----
// Order is the whole design.
//
// 1. STORE FIRST, before classify. Measured: "Please share your LinkedIn profile" and "How did you hear about
//    this role?" both classify draftable, although both are in his store - and an invented profile URL passes
//    every check there is, because it is not a placeholder, a company name or a duration. So anything he has
//    already told us is answered from what he told us, and the model never sees the question.
// 2. An attestation is his. A wrong answer there is a false statement on an application, so it is handed back
//    whatever else is known. The wording says that it is his to answer, never that something went wrong: a
//    decline he reads as a malfunction is one he pastes past anyway.
// 3. A factual question is filled from the store, or he is asked for it once and it is kept.
// 4. A parametrized question - a number, a duration, a proficiency - is his: a figure comes off his resume, not
//    out of a model.
// 5. What is left is open-ended, and only that goes to the AI.
const WHY = {
  yours: 'This one is yours to answer.',
  parametrized: 'This asks for a number. It should come off your resume, not from the AI, so it is yours to answer.',
  needsKnown: key => `You have not set this yet. Answer it once here and every later form answers it for you.`,
  needsUnknown: 'B3spoken has nowhere to keep this one, so it is yours to answer.',
};

/** One split question -> how it should be answered. `fields` is the answer store with the profile overlay laid
 *  under it (main.mjs applyAnswers), NOT readAnswers alone: pay and start date live only in the overlay. */
export function routeQuestion(entry, { dir, fields } = {}) {
  const question = entry?.question ?? '';
  if (!normalise(question)) return { kind: 'yours', why: 'There is no question here that B3spoken can read.' };

  const kind = classify(question);

  // 1. anything he has already told us, whatever the classifier thinks of the wording.
  //
  // FLOOR exists so a merely-similar label never gets a wrong VALUE typed into it - "address" matching an email
  // field, a yearly figure landing in an hourly box. That reasoning holds here and the floor is not lowered.
  //
  // The identifiers below are the exception, and only because their loose patterns cannot mean anything else:
  // a label containing "linkedin" is asking for a LinkedIn. For those the choice is not "right value or wrong
  // value", it is "his real profile or one the model invented" - and an invented URL passes every check there
  // is, since it is not a placeholder, a company name or a duration. Measured: "Please share your LinkedIn
  // profile" matches linkedin at 0.5 and classifies draftable, so without this it goes to the model.
  const UNAMBIGUOUS = new Set(['linkedin', 'github', 'portfolio', 'email', 'phone']);
  const m = matchField({ label: question });
  const known = m && (m.confidence >= FLOOR || UNAMBIGUOUS.has(m.key)) ? m.key : null;
  if (known && kind !== 'attestation') {
    const text = valueFor(fields || {}, known);
    if (text) return { kind: 'stored', text, key: known };
  }

  // 2. his, always
  if (kind === 'attestation') return { kind: 'yours', why: WHY.yours };

  // 3. factual: fill it or ask him once
  if (kind === 'factual')
    return { kind: 'needs-you', key: known, why: known ? WHY.needsKnown(known) : WHY.needsUnknown };

  // 4. a number comes off the resume
  if (kind === 'parametrized') return { kind: 'yours', why: WHY.parametrized };

  // 5. his own saved words beat a fresh draft
  const own = lookup(dir, question);
  if (own) return { kind: 'saved', text: own.text, entry: own };

  return { kind: 'draftable' };
}

// ---- the one AI call ----

// One prompt, however many open-ended questions. More than this and it is not an application form any more; the
// prompt would also outgrow a single sensible reply.
export const MAX_QUESTIONS = 25;

const PROMPT = (questions, { library, employer, posting }) => `You are helping someone answer a job application.

Answer ONLY from the material below. Never state anything the resume does not support: no invented skills,
numbers, durations, employers, or credentials. Where a project is marked as built with someone else, never
claim it alone - say "our" or name the collaboration.

Write each answer in the first person, in their own plain voice. Do not reuse the same opening twice.

Their resume:
${JSON.stringify(library)}

The employer: ${employer || '(not known)'}
The posting: ${String(posting || '').slice(0, 6000)}

Answer each of these questions. Reply with nothing but the blocks, one per question, in this exact shape:

Q: <the question, copied exactly>
A: <the answer>

${questions.map(q => `Q: ${q}`).join('\n')}`;

// The reply is parsed back by QUESTION TEXT, never by position: an answer shown under the wrong question is one
// he would paste into a real application.
function parseAnswers(raw) {
  const out = new Map();
  const text = typeof raw === 'string' ? raw : '';
  const re = /^[ \t]*Q:[ \t]*(.+?)[ \t]*$\n(?:[ \t]*A:[ \t]*)([\s\S]*?)(?=\n[ \t]*Q:[ \t]*\S|$)/gm;
  for (const m of text.matchAll(re)) {
    const key = normalise(m[1]);
    const answer = m[2].trim();
    if (key && answer && !out.has(key)) out.set(key, answer);
  }
  return out;
}

// Every rule that stands between an answer and his clipboard, in one place.
function verdictFor(text, { question, maxlength, library, employer, otherEmployers, trap }) {
  if (!text) return { why: 'The AI did not answer this one, so it is left for you.' };
  if (trap && usesTrap(trap, text))
    return { why: 'This posting carries an instruction aimed at AI tools, and the answer used it. Answer this one yourself.' };
  const limit = Number(maxlength);
  if (Number.isFinite(limit) && limit > 0 && text.length > limit)
    return { why: `The answer is ${text.length} characters and this box allows ${limit}. Shorten it yourself rather than have it cut.` };
  const v = checkDraft(text, { library, employer, otherEmployers, maxlength });
  if (!v.ok) return { why: v.why };
  return null;
}

/** A pasted block -> one result per question, in the order pasted.
 *  kind: stored | saved | drafted | needs-you | yours | declined. */
export async function answerBlock(text, ctx = {}) {
  const { dir, library, employer, otherEmployers = [], posting, ask, fields } = ctx;
  const entries = splitQuestions(text);
  if (!entries.length) return [];

  if (entries.length > MAX_QUESTIONS)
    return entries.map(e => ({ ...e, kind: 'declined',
      why: `That is ${entries.length} questions; B3spoken answers up to ${MAX_QUESTIONS} at a time. Paste them in smaller batches.` }));

  const trap = findAiTrap(posting);
  const routed = entries.map(e => ({ entry: e, r: routeQuestion(e, { dir, fields }) }));

  // A saved answer is his own words, but it is read against THIS form all the same: a sole claim on a shared
  // project or another company's name is as wrong in his paragraph as in a draft. An answer lifted from an old
  // cover letter is stricter still - the company it was written for counts as another one here.
  for (const row of routed) {
    if (row.r.kind !== 'saved') continue;
    const own = row.r.entry || {};
    const others = own.source === 'letter' ? [...otherEmployers, ...employerNames(own.employer)] : otherEmployers;
    if (own.source === 'letter' && !employerNames(own.employer).length) {
      row.r = { kind: 'declined', why: 'Your answer from an old cover letter has no company on file, so it cannot be checked against this one.' };
      continue;
    }
    const bad = verdictFor(row.r.text, { ...row.entry, library, employer, otherEmployers: others, trap: null });
    if (bad) row.r = { kind: 'declined', why: `Your saved answer does not fit this form: ${bad.why}` };
  }

  const draftable = routed.filter(row => row.r.kind === 'draftable');
  if (draftable.length) {
    let replies = new Map();
    let failed = null;
    try {
      replies = parseAnswers(await ask(PROMPT(draftable.map(row => row.entry.question), { library, employer, posting }) + trapNote(trap)));
    } catch (e) {
      failed = 'The AI did not answer (it failed or timed out), so these are left for you.';
    }
    for (const row of draftable) {
      if (failed) { row.r = { kind: 'declined', why: failed }; continue; }
      const answer = replies.get(normalise(row.entry.question)) || '';
      const bad = verdictFor(answer, { ...row.entry, library, employer, otherEmployers, trap });
      row.r = bad ? { kind: 'declined', why: bad.why } : { kind: 'drafted', text: answer };
    }
  }

  return routed.map(({ entry, r }) => ({ ...entry, ...r }));
}
