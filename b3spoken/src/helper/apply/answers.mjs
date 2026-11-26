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
import { dataDir, ensureDir, readJson, writeJson } from '../paths.mjs';

export const KEYS = Object.freeze([
  'firstName', 'lastName', 'email', 'phone', 'addressLine', 'city', 'province', 'postalCode', 'country',
  'linkedin', 'github', 'portfolio', 'noticePeriod', 'earliestStart', 'payFloor', 'payTarget', 'heardAbout', 'willRelocate',
]);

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

export const answersFile = (dir = dataDir()) => join(dir, 'answers.json');

export function readAnswers(dir = dataDir()) {
  return cleanAnswers(readJson(answersFile(dir), {}));
}

// An empty value clears the answer. Never put `value` into a message below.
export function writeAnswer(dir, key, value, source = 'user') {
  if (NEVER_STORED.includes(key)) throw new Error(`answers: "${key}" is never stored; ask the person each time`);
  if (!KEYS.includes(key)) throw new Error('answers: unknown key');
  const cur = readAnswers(dir);
  const v = str(value, MAX);
  if (v) cur.fields[key] = { value: v, updatedAt: new Date().toISOString(), source: str(source, 40) || 'user' };
  else delete cur.fields[key];
  ensureDir(dir);
  writeJson(answersFile(dir), cleanAnswers(cur));
}
