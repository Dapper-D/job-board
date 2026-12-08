// Writes an approved, hand-written bank entry: what a person editing answers-bank.json would produce. The shipped
// code has no writer of its own (nothing in the app saves an answer from a form), so tests build their fixtures here.
import { ensureDir, writeJson } from '../../src/helper/paths.mjs';
import { readBank, bankFile, normalise, classify } from '../../src/helper/apply/bank.mjs';

export function saveAnswer(dir, question, text, { slot } = {}) {
  if (classify(question) !== 'draftable') throw new Error('bank: only a free-text question can be banked');
  const t = typeof text === 'string' ? text.trim().slice(0, 8000) : '';
  if (!t) throw new Error('bank: needs a non-empty text answer');
  const key = normalise(question);
  if (!key) throw new Error('bank: needs a question');
  const cur = readBank(dir);
  const prev = Object.hasOwn(cur.answers, key) ? cur.answers[key] : null;
  const s = String(slot ?? '').trim().slice(0, 120);
  cur.answers[key] = {
    text: t, writtenAt: new Date().toISOString(),
    uses: (prev?.uses ?? 0) + (s ? 1 : 0), lastSentTo: s || prev?.lastSentTo || '',
    source: 'written', approved: true,
  };
  ensureDir(dir);
  writeJson(bankFile(dir), cur);
}
