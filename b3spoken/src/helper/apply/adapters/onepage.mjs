// The one-page adapter: Greenhouse, Ashby, Lever, SmartRecruiters and Workable, whose application is one form on
// one page. This is the only place that knows what those boards' pages look like. It is PURE: given a snapshot
// it returns a decision. No transport, no file, no clock, no network. Task 8 owns the loop: it takes the
// snapshot, calls next(), performs the action, records it in state and asks again.
//
// SNAPSHOT  {url, nodes: [...]}  (a bare array is taken as nodes). Each node is the shape in test/fixtures/apply:
//           {selector, tag, type, name, id, automationId, autocomplete, label, options, required, maxlength}
//           plus optional `visible` (false hides it), `role`, and for an iframe `src`. Only visible nodes count.
// STATE     {answers: {fields}, filled: [selector, ...]}   `answers` is readAnswers() output; `filled` is every
//           selector the caller has already filled or uploaded. Nothing here mutates it.
// DECISION  {action:'upload', selector}
//           {action:'fill', fields:[{selector, key, value}]}       every matched, answerable, unfilled field
//           {action:'blocked', kind:'captcha'|'account'}
//           {action:'done', needsPerson:[{selector, label, why, required}]}   what is left for the person
// why is one of: attestation | combobox | no-answer | draftable | parametrized | factual | unmatched.
// Attestations are never filled, by any path: matchField refuses them and next() checks again before filling.
import { matchField, FLOOR, isAttestation } from '../fields.mjs';
import { valueFor } from '../answers.mjs';
import { classify } from '../bank.mjs';

export const hosts = Object.freeze(['greenhouse.io', 'ashbyhq.com', 'lever.co', 'smartrecruiters.com', 'workable.com']);
const SOURCES = Object.freeze(['greenhouse', 'ashby', 'lever', 'smartrecruiters', 'workable']);

// Keyed by id or automationId, as matchField reads it. Only ids the boards use for their core fields; every
// other field is matched by label.
export const map = Object.freeze({
  first_name: 'firstName', last_name: 'lastName', email: 'email', phone: 'phone', // Greenhouse
  _systemfield_name: 'fullName', _systemfield_email: 'email',                       // Ashby
});

export const hostOf = url => { try { const u = new URL(String(url)); return u.protocol === 'https:' ? u.hostname.toLowerCase() : null; } catch { return null; } };
export const onBoard = host => !!host && hosts.some(h => host === h || host.endsWith(`.${h}`));

// The session reaches the form BY URL. The no-submit guard treats a bare "Apply" as a submit control, so a
// job-page "Apply" button can never be clicked. Returns null when the posting is not on a board host (a company
// page embedding a board, a missing url): the caller must then ask the person, not click.
export function startUrl(job) {
  const host = hostOf(job?.url);
  if (!onBoard(host)) return null;
  const u = new URL(job.url);
  u.hash = '';
  const path = u.pathname.replace(/\/+$/, '');
  if (host.endsWith('greenhouse.io')) { u.hash = 'app'; return u.toString(); }       // the form is inline on the job page
  if (host.endsWith('ashbyhq.com')) u.pathname = /\/application$/.test(path) ? path : `${path}/application`;
  else if (host.endsWith('lever.co')) u.pathname = /\/apply$/.test(path) ? path : `${path}/apply`;
  else if (host.endsWith('workable.com')) u.pathname = /\/apply$/.test(path) ? path : `${path}/apply`;
  return u.toString();                                                                // SmartRecruiters: posting url as given
}

const nodesOf = s => (Array.isArray(s) ? s : Array.isArray(s?.nodes) ? s.nodes : []).filter(n => n && typeof n === 'object' && n.visible !== false);
const urlOf = s => (Array.isArray(s) ? '' : String(s?.url ?? ''));
const type = n => String(n.type ?? '').toLowerCase();
const tag = n => String(n.tag ?? '').toLowerCase();

const CAPTCHA_SRC = /recaptcha|hcaptcha|turnstile|challenges\.cloudflare\.com|captcha/i;
// A visible challenge frame. An invisible reCAPTCHA badge (size=invisible, or a zero-size frame) does not block.
export function isCaptcha(snapshot) {
  return nodesOf(snapshot).some(n => tag(n) === 'iframe' && CAPTCHA_SRC.test(String(n.src ?? ''))
    && !/[?&]size=invisible\b/i.test(String(n.src)) && !(Number(n.width) === 0 || Number(n.height) === 0));
}

const SIGNIN_PATH = /\/(?:log-?in|sign-?in|sso|auth(?:enticate)?)(?:\/|$)/i;
// A sign-in or create-account wall: a visible password box, or a sign-in URL with no resume input to fill.
export function isAccountWall(snapshot) {
  const nodes = nodesOf(snapshot);
  if (nodes.some(n => type(n) === 'password')) return true;
  let path = '';
  try { path = new URL(urlOf(snapshot)).pathname; } catch { /* no url */ }
  return SIGNIN_PATH.test(path) && !nodes.some(n => type(n) === 'file');
}

// The thank-you or confirmation page: the form is gone. A one-page board has no review step of its own; the
// person's review is the filled form, which next() reports as done.
export function isReviewPage(snapshot) {
  let path = '';
  try { path = new URL(urlOf(snapshot)).pathname; } catch { /* no url */ }
  const inputs = nodesOf(snapshot).filter(n => ['input', 'textarea', 'select'].includes(tag(n)) && type(n) !== 'hidden');
  return /\/(?:confirmation|thanks?|thank-you|submitted)\b/i.test(path) && inputs.length === 0;
}

const TEXTY = new Set(['', 'text', 'email', 'tel', 'url', 'number', 'search']);
const isCombobox = n => String(n.role ?? '').toLowerCase() === 'combobox' || !!n.ariaHasPopup || !!n.ariaAutocomplete;
const isResume = n => type(n) === 'file' && /resume|\bcv\b|curriculum/i.test([n.label, n.name, n.id].join(' ')) && !/cover/i.test([n.label, n.name].join(' '));

export function next(snapshot, state = {}) {
  if (isAccountWall(snapshot)) return { action: 'blocked', kind: 'account' };
  if (isCaptcha(snapshot)) return { action: 'blocked', kind: 'captcha' };

  const filled = new Set(Array.isArray(state?.filled) ? state.filled : []);
  const nodes = nodesOf(snapshot).filter(n => n.selector && ['input', 'textarea', 'select'].includes(tag(n)) && type(n) !== 'hidden');

  const resume = nodes.find(isResume);
  if (resume && !filled.has(resume.selector)) return { action: 'upload', selector: resume.selector };

  const fields = [], left = [];
  const seen = new Set();
  for (const n of nodes) {
    if (seen.has(n.selector)) continue;
    seen.add(n.selector);
    if (filled.has(n.selector) || type(n) === 'file') continue;
    const why = reason(n);
    if (why === null) {
      const m = matchField(n, { map });
      const value = valueFor(state?.answers?.fields, m.key);
      if (value) { fields.push({ selector: n.selector, key: m.key, value }); continue; }
      left.push(entry(n, 'no-answer'));
    } else left.push(entry(n, why));
  }
  if (fields.length) return { action: 'fill', fields };
  return { action: 'done', needsPerson: left };
}

// null means "fillable from the answer store". Anything else is why the person must act.
function reason(n) {
  if (isAttestation(n)) return 'attestation';
  if (tag(n) !== 'input' || !TEXTY.has(type(n))) return soft(n);
  if (isCombobox(n)) return 'combobox';
  const m = matchField(n, { map });
  return m && m.confidence >= FLOOR ? null : soft(n);
}
const soft = n => {
  const c = n.label ? classify(n.label) : 'draftable';
  if (c === 'attestation' || c === 'factual' || c === 'parametrized') return c;
  return tag(n) === 'textarea' ? 'draftable' : 'unmatched';
};
const entry = (n, why) => ({ selector: n.selector, label: String(n.label ?? ''), why, required: !!n.required });

export const adapter = Object.freeze({
  id: 'onepage', hosts, startUrl, map, isAccountWall, isCaptcha, isReviewPage, next,
  handles: job => SOURCES.includes(String(job?.source ?? '').toLowerCase()) || onBoard(hostOf(job?.url)),
});
