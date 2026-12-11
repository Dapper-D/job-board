// The person's job list: the shared daily pool plus Job Bank, fetched on their own computer.
// Duplicates between the two are merged, so each job is shown and counted once.
import { join } from 'node:path';
import { SOURCES } from '../scan/sources/index.mjs';
import { dedupe } from '../scan/scan.mjs';
import { readJson, writeJson } from './paths.mjs';
import { regionsOf } from './places.mjs';
import { isCanada } from '../scan/job.mjs';
import { countriesOf } from '../scan/country.mjs';

const JOBBANK_EVERY_MS = 6 * 3600e3; // Job Bank at most every 6 hours (it asks for 5 s between requests)
const JOBBANK_RETRY_MS = 3600e3; // after a partial result, try again in an hour

// Job Bank is a Canadian government feed: a helper that is not set to Canada never asks it for anything.
export async function refreshJobBank(dir, settings, { now = Date.now(), force = false, log = () => {}, fetchJobs, countries = ['CA'] } = {}) {
  if (!countries.includes('CA')) return { fetchedAt: now, keywords: settings.keywords || [], jobs: [] };
  const file = join(dir, 'jobbank.json');
  const have = readJson(file, null);
  if (!force && have && now - have.fetchedAt < (have.missed ? JOBBANK_RETRY_MS : JOBBANK_EVERY_MS) && JSON.stringify(have.keywords) === JSON.stringify(settings.keywords || [])) return have;
  const missed = [];
  const get = fetchJobs || (t => SOURCES.jobbank.fetchJobs(t, { now, onError: e => missed.push({ keyword: e.keyword || '', error: e.code || e.message }) }));
  log(`checking Job Bank for postings from the last ${MAX_AGE_DAYS} days…`);
  const jobs = (await get({ keywords: settings.keywords || [], maxAgeDays: MAX_AGE_DAYS, maxPages: 40 })).filter(j => j.canada);
  const saved = { fetchedAt: now, keywords: settings.keywords || [], jobs, ...(missed.length ? { missed } : {}) };
  writeJson(file, saved);
  log(`Job Bank: ${jobs.length} postings`);
  return saved;
}

export function mergeJobs(poolJobs = [], jobBankJobs = []) {
  return dedupe([...poolJobs, ...jobBankJobs]).sort((a, b) => String(b.postedAt || '').localeCompare(String(a.postedAt || '')));
}

const PROVINCE_NAMES = { BC: 'british columbia', AB: 'alberta', SK: 'saskatchewan', MB: 'manitoba', ON: 'ontario', QC: 'quebec|québec', NB: 'new brunswick', NS: 'nova scotia', PE: 'prince edward island', NL: 'newfoundland|labrador', YT: 'yukon', NT: 'northwest territories', NU: 'nunavut' };
export const PROVINCES = Object.keys(PROVINCE_NAMES);

// In a region of one country: by its name, its code ("Burnaby, BC") or one of its cities ("Burnaby, Canada").
// A job that is not in that country at all is never in its region. Only once the country matches does a posting that
// names no region ("Canada Off-Site", "2 Locations", or nothing at all) stay: it might well be in this one, and hiding
// it loses real jobs, so the person decides. That generosity must not cross countries, or UK jobs would pass an
// Ontario filter.
// A job with an empty list (a Job Bank posting located "Remote" or "Various locations") is still Canadian when its source says so.
export const jobCountries = job => (job.countries?.length ? job.countries : job.canada ? ['CA'] : []);
export function inRegion(job, country, code) {
  if (!jobCountries(job).includes(country)) return false;
  if (country === 'CA' && !PROVINCE_NAMES[code]) return true;
  const where = regionsOf(job.location, country);
  return where.size ? where.has(code) : true;
}

// Filters for the board. Every filter is optional.
// Fresh jobs first: the board shows the last 3 days unless the person picks 24 hours, 2 days, 7 days or 14 days.
// A job with no posting date counts from the day the daily scan first saw it (firstSeen); with neither, it's left out.
export const DEFAULT_AGE_DAYS = 3;
export const MAX_AGE_DAYS = 14;
// Board tabs: '' is "To apply" (not tracked yet, or saved); each status has its own tab; 'due' is follow-ups; 'tracked' is all of them.
export const STATUS_VIEWS = ['applied', 'interview', 'offer', 'rejected', 'not-interested'];
export const VIEWS = ['', 'tracked', 'due', ...STATUS_VIEWS];
// A job nobody applied to (not tracked, only saved or noted, or pasted in) leaves the board once it's more than
// 14 days old: from its posting date, else the day it was pasted, else the day the daily scan first saw it.
// Jobs the person acted on (applied, interview, offer, rejected, not interested) stay in their tabs for good.
const ACTED = ['applied', 'interview', 'offer', 'rejected', 'not-interested'];
const jobDate = j => Date.parse(j.postedAt || j.pastedAt || j.firstSeen || '');
export const expired = (j, now = Date.now()) => !ACTED.includes(j.track?.status) && jobDate(j) < now - MAX_AGE_DAYS * 864e5;
const isDue = (t, today) => !!(t?.followUp && t.followUp <= today && !['rejected', 'not-interested', 'offer'].includes(t.status));
// How many jobs are in each tab (tracked tabs only; the To apply count comes with the list).
export function viewCounts(jobs, now = Date.now()) {
  const today = new Date(now).toISOString().slice(0, 10);
  const out = { tracked: 0, due: 0, ...Object.fromEntries(STATUS_VIEWS.map(v => [v, 0])) };
  for (const j of jobs) {
    const t = j.track; if (!t || expired(j, now)) continue;
    if (t.status || t.notes) out.tracked++;
    if (STATUS_VIEWS.includes(t.status)) out[t.status]++;
    if (isDue(t, today)) out.due++;
  }
  return out;
}
// Is this place in that country? Canada also takes "North America" and "anywhere" for remote jobs, as it always has.
const placeIn = (place, country, remote) => (country === 'CA' ? isCanada(place, remote) : countriesOf(place, remote).includes(country));
// One posting open to several places lists the person's own countries' places first, in the order they picked
// them, so it does not read as a job they cannot take. Stable: places in the same country keep their order.
export function homeFirst(places, countries = ['CA'], remote = false) {
  if (places.length < 2) return places;
  const rank = p => { const i = countries.findIndex(c => placeIn(p, c, remote)); return i < 0 ? countries.length : i; };
  return [...places].sort((a, b) => rank(a) - rank(b));
}

// The board's filter for what the person will work on, from their profile alone: each picked country's own regions
// and its own remote mode, in the order they picked them. The board's saved view filter (settings.country and settings.region) is only
// a narrowing of what they look at, so it never decides which jobs get documents prepared.
const MODE_TO_REMOTE = { any: 'yes', remote: 'only', onsite: 'no' };
export function boardFilterOf(profile) {
  const countries = (profile?.countries || []).map(c => c.code);
  if (!countries.length) return { country: ['CA'], region: {}, remote: { CA: 'yes' } };
  return {
    country: countries,
    region: Object.fromEntries(profile.countries.map(c => [c.code, c.regions || []])),
    remote: Object.fromEntries(profile.countries.map(c => [c.code, MODE_TO_REMOTE[c.mode] || 'yes'])),
  };
}

// Resumes and cover letters are made ahead of time only for matches at or above this score. Weaker Stretch matches stay
// on the board, and their documents are made when the person asks for them.
export const PREP_MIN_SCORE = 45;
export function queryJobs(jobs, { q = '', country = '', region = '', remote = '', maxAgeDays = DEFAULT_AGE_DAYS, source = '', offset = 0, limit = 50, now = Date.now(), sort = 'score', showSkipped = false, minLabel = '', minScore = 0, view = '' } = {}) {
  const today = new Date(now).toISOString().slice(0, 10);
  const LABELS = ['Stretch', 'Good', 'Strong'];
  const words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
  const days = Math.min(MAX_AGE_DAYS, Math.max(1, Number(maxAgeDays) || DEFAULT_AGE_DAYS));
  const cutoff = now - days * 864e5;
  // country: one code or several. region: one code or a list (for the first country), or { CA: [...], GB: [...] }.
  const countries = [].concat(country || []);
  const regionsBy = region && typeof region === 'object' && !Array.isArray(region) ? region : { [countries[0]]: region };
  const modeOf = c => (remote && typeof remote === 'object' ? remote[c] || 'yes' : remote);
  const regionList = c => [].concat(regionsBy[c] || []).filter(Boolean);
  const hits = jobs.filter(j => {
    if (expired(j, now)) return false;
    if (view === 'tracked') { if (!j.track?.status && !j.track?.notes) return false; }
    else if (view === 'due') { if (!isDue(j.track, today)) return false; }
    else if (STATUS_VIEWS.includes(view)) { if (j.track?.status !== view) return false; }
    else if (j.track?.status && j.track.status !== 'saved') return false; // To apply: jobs you've acted on move to their own tab
    // Tracked tabs ignore the board's filters, so each tab holds exactly what its count says. Search is the
    // exception: after eighty applications, a list you can't search is a list you can't use.
    if (view) {
      if (!words.length) return true;
      const hay = `${j.title} ${j.company} ${j.department || ''} ${j.location}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    }
    if (j.match && j.match.label === 'Skip' && !showSkipped && !j.pasted && !j.track) return false; // Skip jobs never appear (unless the person added or tracked them)
    if (minLabel && j.match && LABELS.indexOf(j.match.label) < LABELS.indexOf(minLabel)) return false;
    if (minScore && j.match && !j.pasted && !j.track && !((j.match.score ?? 0) >= minScore)) return false;
    if (source && j.source !== source) return false;
    if (remote === 'only' && !j.remote) return false;
    if (countries.length && !j.pasted && !j.track) {
      // The job must be in one of the person's countries, and in one of that country's regions they picked, if any.
      // Remote jobs stay unless remote is off, but still only in the person's own countries.
      const ok = countries.some(c => jobCountries(j).includes(c) && (modeOf(c) !== 'only' || j.remote) && (!regionList(c).length || regionList(c).some(r => inRegion(j, c, r)) || (modeOf(c) !== 'no' && j.remote)));
      if (!ok) return false;
    }
    if (!j.pasted && !j.track && !(Date.parse(j.postedAt || j.firstSeen) >= cutoff)) return false; // saved and pasted jobs stay until they expire
    if (words.length) { const hay = `${j.title} ${j.company} ${j.department || ''} ${j.location}`.toLowerCase(); if (!words.every(w => hay.includes(w))) return false; }
    return true;
  });
  // The list shows the first 3 places; the full job (GET /api/jobs/<id>) keeps them all.
  // One posting open to several regions ("Remote - US / Remote - Canada") shows its Canadian places first,
  // so it doesn't read as a job you can't take.
  // Some postings open with a bare "About us" heading on its own line. Dropping it buys the card a line of
  // actual content. Anything more aggressive than this cuts real sentences: plenty of postings open with
  // "The City of Edmonton is seeking a...", which is exactly what the reader wants.
  const HEADING = /^(?:about\s+(?:us|the\s+(?:company|team|role))|who\s+we\s+are|our\s+story|company\s+overview|about\s+[A-Z][\w&.'-]*(?:\s+[A-Z][\w&.'-]*){0,2})\s*[:\-\u2014]?\s*$/i;
  const roleText = (d) => {
    const t = String(d || '').trim();
    const nl = t.indexOf('\n');
    if (nl < 0 || nl > 60) return t;
    return HEADING.test(t.slice(0, nl).trim()) ? t.slice(nl + 1).trim() : t;
  };
  const slim = ({ description, ...rest }) => {
    const places = homeFirst(String(rest.location || '').split(' / '), countries.length ? countries : ['CA'], rest.remote);
    return { ...rest, location: places.slice(0, 3).join(' / '), moreLocations: Math.max(0, places.length - 3), snippet: roleText(description).slice(0, 280) };
  };
  if (sort === 'score') hits.sort((a, b) => (b.match?.score ?? 0) - (a.match?.score ?? 0) || String(b.postedAt || '').localeCompare(String(a.postedAt || '')));
  return { total: hits.length, jobs: hits.slice(offset, offset + Math.min(limit, 200)).map(slim) };
}
