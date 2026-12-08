// The questions box. He pastes what the form actually asks; this splits it up and routes each question so that
// every answer comes from his own material or is handed back to him with a reason.
//
// The splitter is rules only, never the AI: a splitter that needs the AI fails exactly when the AI is down, and
// his `claude` login expiring is the common case, not the edge case.
import { normalise } from './bank.mjs';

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
