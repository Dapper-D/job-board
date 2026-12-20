// The person's answers from onboarding. Saved only on their computer (profile.json).
// The search keywords (roles) are the only part that ever leaves it, and only as plain job titles.
import { regionsFor } from './places.mjs';
import { COUNTRIES } from '../scan/country.mjs';

// Each country has its own immigration vocabulary. They are different categories, not translations,
// so an answer for one country is never valid for another.
export const AUTH_BY_COUNTRY = {
  CA: ['citizen', 'permanent-resident', 'open-work-permit', 'employer-permit', 'study-permit', 'needs-sponsorship'],
  GB: ['citizen', 'settled', 'pre-settled', 'skilled-worker', 'graduate-visa', 'needs-sponsorship'],
};
export const CURRENCY = { CA: 'CAD', GB: 'GBP' };
const MODES = ['remote', 'onsite', 'hybrid', 'any'];
// Version 0.1.22 stored one 'remote' answer: yes = allowed, only = required, no = never.
const OLD_REMOTE = { yes: 'any', only: 'remote', no: 'onsite' };
const str = (v, max = 120) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const list = (v, max = 20, len = 80) => [...new Set((Array.isArray(v) ? v : String(v ?? '').split(',')).map(x => str(x, len)).filter(Boolean))].slice(0, max);
const money = v => { const n = Number(String(v ?? '').replace(/[^\d.]/g, '')); return Number.isFinite(n) && n > 0 && n < 10_000_000 ? Math.round(n * 100) / 100 : null; };

// One country's answers, checked against that country's own regions, authorities and currency.
// An unknown country code drops the whole entry.
function cleanCountry(c) {
  const code = str(c?.code, 2);
  if (!COUNTRIES.includes(code)) return null;
  const unit = u => (u === 'hour' ? 'hour' : 'year');
  const regions = regionsFor(code);
  return {
    code,
    mode: MODES.includes(c.mode) ? c.mode : 'any',
    regions: list(c.regions, 20, 10).filter(r => regions.includes(r)),
    cities: list(c.cities, 10, 60),
    // Floor and goal each have their own unit, e.g. at least 35 an hour, aiming for 100,000 a year.
    payFloor: money(c.payFloor), payFloorUnit: unit(c.payFloorUnit), payGoal: money(c.payGoal), payGoalUnit: unit(c.payGoalUnit),
    currency: CURRENCY[code],
    workAuth: AUTH_BY_COUNTRY[code].includes(c.workAuth) ? c.workAuth : '',
    // One short line about working here, in the person's own words, printed under the summary. Empty = not shown.
    workAuthLine: String(c.workAuthLine || '').replace(/\s+/g, ' ').trim().slice(0, 80),
  };
}

// A profile saved before countries existed becomes one Canadian entry carrying the same answers.
const fromOldProfile = p => ({
  code: 'CA', mode: OLD_REMOTE[p.remote] || 'any', regions: p.province ? [p.province] : [], cities: p.cities,
  payFloor: p.payFloor, payFloorUnit: p.payFloorUnit, payGoal: p.payGoal, payGoalUnit: p.payGoalUnit,
  workAuth: p.workAuth, workAuthLine: p.workAuthLine,
});

export function cleanProfile(p = {}) {
  // No slice on the input: the code allow-list and the duplicate check already cap the output at COUNTRIES.length,
  // and slicing first would let leading duplicates push a real country out.
  const raw = Array.isArray(p.countries) ? p.countries : [fromOldProfile(p)];
  const countries = [];
  for (const c of raw) { const e = cleanCountry(c); if (e && !countries.some(x => x.code === e.code)) countries.push(e); }
  // Countries switched off keep their answers here. Built after the active list so an active code always wins.
  const setAside = [];
  for (const c of Array.isArray(p.setAside) ? p.setAside : []) {
    const e = cleanCountry(c);
    if (e && !countries.some(x => x.code === e.code) && !setAside.some(x => x.code === e.code)) setAside.push(e);
  }
  return {
    targetRoles: list(p.targetRoles, 8),
    extraRoles: list(p.extraRoles, 100),
    countries,
    setAside,
    startDate: /^\d{4}-\d{2}-\d{2}$/.test(p.startDate || '') ? p.startDate : '',
    missingSkills: list(p.missingSkills, 30, 60),
    avoidIndustries: list(p.avoidIndustries, 20, 60),
    done: !!p.done,
  };
}

/** The person's answers for one country, or undefined if that country is not in their profile. */
export const countryIn = (profile, code) => (profile?.countries || []).find(c => c.code === code);

// Pay in dollars per year, from a floor/goal given per hour or per year (2,080 working hours a year).
export const yearly = (amount, unit) => (amount == null ? null : unit === 'hour' ? Math.round(amount * 2080) : amount);

// The roles the search uses: the person's targets plus the extra roles they switched on.
// No limit on how many (each is one more Job Bank search in the morning); 100 only stops a broken file.
export const searchRoles = p => { const seen = new Set(); return [...(p.targetRoles || []), ...(p.extraRoles || [])].filter(r => { const k = r.toLowerCase(); return !seen.has(k) && seen.add(k); }).slice(0, 100); };
