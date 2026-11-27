// The answers a person types into every application (name, address, phone, links, notice period), written once
// and kept in answers.json beside profile.json, on their computer only. Saved through writeJson: atomic, mode 0600.
//
// What it REFUSES to hold matters more than what it holds. NEVER_STORED are the questions the design stops and
// asks the person at every time (work authorization, criminal record, EEO, SIN...). A stored answer to one of
// those would be filled silently on the next form, so the store cannot hold them: cleanAnswers drops them, and
// writeAnswer THROWS, because a caller trying to store one is a bug to surface, not to ignore.
//
// Nothing here logs, and no error message carries a value (a stored answer is a home address or phone number).
// Errors name the key only.
import { join } from 'node:path';
import { ensureDir, readJson, writeJson } from '../paths.mjs';

export const KEYS = Object.freeze([
  'firstName', 'lastName', 'email', 'phone', 'addressLine', 'city', 'province', 'postalCode', 'country',
  'linkedin', 'github', 'portfolio', 'noticePeriod', 'earliestStart', 'payFloor', 'payTarget', 'heardAbout', 'willRelocate',
]);

// Keys a form may ASK for but that are never stored: storing a full name beside its parts is how the two drift.
// matchField may return one; writeAnswer refuses it (it is not in KEYS).
export const DERIVED = Object.freeze({ fullName: Object.freeze(['firstName', 'lastName']) });

// The text to type for `key`, from answers.fields ({key: {value}}): a stored value directly, or a derived one
// composed from its parts joined by a single space. null when anything needed is missing.
export function valueFor(fields, key) {
  const get = k => { const v = fields && Object.hasOwn(fields, k) ? fields[k]?.value : undefined; return typeof v === 'string' && v.trim() ? v.trim() : null; };
  if (Object.hasOwn(DERIVED, key)) {
    const parts = DERIVED[key].map(get);
    return parts.every(Boolean) ? parts.join(' ') : null;
  }
  return KEYS.includes(key) ? get(key) : null;
}

export const NEVER_STORED = Object.freeze([
  'workAuth', 'sponsorship', 'criminalRecord', 'visa', 'references', 'nonCompete', 'reasonForLeaving',
  'eeoRace', 'eeoGender', 'eeoDisability', 'eeoVeteran', 'sin', 'dateOfBirth', 'salaryHistory',
]);

const MAX = 2000;
const str = (v, max) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const when = v => { const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : new Date(0).toISOString(); };

// Allow-list, not block-list: only a key in KEYS survives, so a NEVER_STORED key (or any new one) is dropped.
export function cleanAnswers(obj) {
  const src = obj && typeof obj === 'object' && obj.fields && typeof obj.fields === 'object' && !Array.isArray(obj.fields) ? obj.fields : {};
  const fields = {};
  for (const key of KEYS) {
    if (!Object.hasOwn(src, key)) continue;
    const e = src[key];
    if (!e || typeof e !== 'object') continue;
    const value = str(e.value, MAX);
    if (!value) continue;
    fields[key] = { value, updatedAt: when(e.updatedAt), source: str(e.source, 40) || 'user' };
  }
  return { fields };
}

// `dir` is required everywhere (no dataDir() default): a missing dir is a caller bug, and a default would let a
// test or a half-wired caller read or write the person's real data folder by accident.
const need = dir => { if (typeof dir !== 'string' || !dir) throw new Error('answers: dir is required'); return dir; };
const known = key => {
  if (NEVER_STORED.includes(key)) throw new Error(`answers: "${key}" is never stored; ask the person each time`);
  if (!KEYS.includes(key)) throw new Error('answers: unknown key');
};

export const answersFile = dir => join(need(dir), 'answers.json');

export function readAnswers(dir) {
  return cleanAnswers(readJson(answersFile(dir), {}));
}

// Refuses a non-string or blank value: clearing is deliberate (clearAnswer), never a side effect of a blank
// captured field. Never put `value` into a message below.
export function writeAnswer(dir, key, value, source = 'user') {
  need(dir);
  known(key);
  const v = typeof value === 'string' ? str(value, MAX) : '';
  if (!v) throw new Error(`answers: "${key}" needs a non-empty text value`);
  const cur = readAnswers(dir);
  cur.fields[key] = { value: v, updatedAt: new Date().toISOString(), source: str(source, 40) || 'user' };
  ensureDir(dir);
  writeJson(answersFile(dir), cleanAnswers(cur));
}

export function clearAnswer(dir, key) {
  need(dir);
  known(key);
  const cur = readAnswers(dir);
  if (!(key in cur.fields)) return;
  delete cur.fields[key];
  writeJson(answersFile(dir), cur);
}
