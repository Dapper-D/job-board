// Decides which stored answer (a key in KEYS) a form field wants, or that it wants none. Pure: no I/O, no clock.
//
// This is the one place a wrong guess puts the wrong text in front of an employer, so the rule is blunt: below
// FLOOR a field is left blank and flagged, never filled with a best guess. Label matching is therefore anchored
// (the whole label must be the phrase, after dropping "(optional)", asterisks and punctuation); a label that
// merely CONTAINS a keyword is a weak guess and scores under FLOOR.
//
// Order, fixed by the design: adapter map (automationId, then id) -> autocomplete token -> label patterns.
// Before all three, attestations and non-fillable nodes return null: work authorization, sponsorship, visa,
// criminal record, references, EEO and the other NEVER_STORED topics are not matched here, the design pauses
// and asks the person (Task 8). That check runs first so no map entry or autocomplete can route around it.
import { KEYS, DERIVED } from './keys.mjs';

export const FLOOR = 0.75;

import { fold, isAttestation } from './vocab.mjs';
export { isAttestation };
const clean = t => fold(t).replace(/\((?:optional|required|facultatif)\)/g, ' ').replace(/[*:?]/g, ' ').replace(/\s+/g, ' ').trim();

// Work, legal, status or eligibility wording that no ATTEST phrase caught: never guess a loose key for these.
const SENSITIVE = /\b(work|working|legal\w*|status|eligib\w*|permit|authori[sz]\w*|citizen\w*|resident\w*|immigra\w*|permission)\b/;

const AUTOCOMPLETE = {
  'given-name': 'firstName', 'family-name': 'lastName', email: 'email', tel: 'phone', 'tel-national': 'phone',
  'street-address': 'addressLine', 'address-line1': 'addressLine', 'address-level2': 'city', 'address-level1': 'province',
  'postal-code': 'postalCode', country: 'country', 'country-name': 'country',
};

// [key, anchored phrases (whole label), loose phrases (label merely contains them: scored under FLOOR)]
const RULES = [
  ['fullName', /^(?:full name|your full name|name|your name|legal name|full legal name|candidate name)$/, null],
  ['firstName', /^(?:legal |first |given )?(?:first name|given name|forename|prenom)$|^first$/, null],
  ['lastName', /^(?:legal |last |family )?(?:last name|family name|surname|nom de famille)$|^last$/, null],
  ['email', /^(?:e ?mail|email address|e mail address|your email|work email|personal email)$/, /e ?mail/],
  ['phone', /^(?:phone|phone number|telephone|telephone number|mobile|mobile phone|mobile number|cell|cell phone|contact number|your phone)$/, /phone|mobile/],
  ['addressLine', /^(?:street address|address line 1|address 1|address line one|home address|mailing address)$/, /address/],
  ['city', /^(?:city|town|city town|city of residence)$/, /\bcity\b|location/],
  ['province', /^(?:province|state|state province|province state|province territory|region)$/, /province|state/],
  ['postalCode', /^(?:postal code|zip|zip code|zip postal code|postal zip code|postcode|zip or postal code)$/, /postal|zip/],
  ['country', /^(?:country|country region|country of residence)$/, /country/],
  ['linkedin', /^(?:linkedin|linkedin profile|linkedin url|linkedin profile url|linkedin link|your linkedin)$/, /linkedin/],
  ['github', /^(?:github|github profile|github url|github link|github username)$/, /github/],
  ['portfolio', /^(?:website|portfolio|portfolio url|portfolio link|personal website|personal site|website url|portfolio website)$/, /website|portfolio|personal site/],
  ['noticePeriod', /^(?:notice period|notice|what is your notice period)$/, /notice/],
  ['earliestStart', /^(?:earliest start date|available start date|date available|when can you start|earliest availability)$/, /start|availab/],
  ['payFloor', /^(?:minimum salary|minimum salary expectation|minimum compensation|salary minimum|minimum pay)$/, null],
  ['payTarget', /^(?:desired salary|expected salary|salary expectations?|desired compensation|expected compensation|target salary|salary expectation|desired pay|expected pay)$/, /salary|compensation/],
  ['heardAbout', /^(?:how did you hear about (?:us|this (?:role|job|position|opportunity)|this company)|how did you hear about \w+(?: \w+)?|how did you find out about us|where did you hear about (?:us|this (?:role|job|position)))$|^referral source$/, /hear about|find out about/],
  ['willRelocate', /^(?:are you )?(?:willing|open) to (?:relocate|relocation)$|^will you relocate$|^relocation$/, /relocat/],
  ['workedHereBefore', /^(?:have you (?:ever )?(?:previously |before )?worked (?:for|at|with) (?:us|this company|here)|previous employment with (?:us|this company)|are you a (?:former|previous) employee)\??$/, null],
  ['relativesHere', /^(?:do you have any |any )?(?:relatives|family members?|friends or relatives)(?: who are)? (?:employed|working|work) (?:here|at this company|for us|with us)\??$|^do you know anyone (?:who works )?here\??$/, null],
  ['driversLicence', /^(?:do you (?:have|hold) a )?(?:valid )?driver(?:s| s)? licen[cs]e(?: and access to a vehicle)?$/, /driver(?:s| s)? licen[cs]e/],
  ['willTravel', /^(?:are you )?(?:willing|able|open) to travel\??$|^travel (?:willingness|requirement)$|^can you travel\??$/, null],
  ['onsiteDays', /^(?:how many )?days? (?:per week )?(?:can|could|will) you (?:work )?(?:onsite|on site|in (?:the )?office)\??$|^(?:how many )?(?:onsite|on site|in office) days?(?: per week)?\??$/, null],
  ['commute', /^(?:what is your |your )?commute(?: time| distance)?(?: to (?:our|the) office)?\??$|^how (?:far|long) (?:is|would be) your commute\??$/, null],
  // "accommodations" only in the accessibility sense: a housing allowance is a different word with the same spelling.
  ['accommodations', /^(?:do you )?(?:require|need|request)(?: any)? (?:accommodations?|accessibility accommodations?|workplace accommodations?)(?: (?:for|during) the (?:interview|application|hiring) process)?\??$|^(?:accessibility|workplace) accommodations?$/, null],
];
// Labels whose very point is that they are NOT the plain answer (checked before every rule).
const NOT = /\b(preferred|nickname|nick name|maiden|previous|former|emergency|manager|supervisor|reference|spouse|parent|guardian)\b/;

const ok = key => KEYS.includes(key) || Object.hasOwn(DERIVED, key);
const has = (map, k) => map && typeof map === 'object' && k && Object.hasOwn(map, k) ? map[k] : undefined;

export function matchField(node, { map } = {}) {
  if (!node || typeof node !== 'object') return null;
  const type = String(node.type ?? '').toLowerCase();
  if (type === 'hidden' || type === 'file' || type === 'submit' || type === 'button' || type === 'checkbox' || type === 'radio' || type === 'password') return null;
  if (String(node.tag ?? '').toLowerCase() === 'textarea') return null;

  if (isAttestation(node)) return null;

  for (const k of [node.automationId, node.id]) {
    const key = has(map, k);
    if (key !== undefined) { if (ok(key)) return { key, confidence: 1 }; }
  }

  const ac = String(node.autocomplete ?? '').toLowerCase().trim().split(/\s+/).pop();
  if (ac && Object.hasOwn(AUTOCOMPLETE, ac)) return { key: AUTOCOMPLETE[ac], confidence: 0.95 };

  const label = clean(node.label);
  if (!label || NOT.test(label)) return null;
  const norm = label.replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  for (const [key, strong] of RULES) if (strong.test(norm)) return { key, confidence: 0.9 };
  // Loose containment only when exactly one key claims it; still reported under FLOOR so the caller flags it.
  if (SENSITIVE.test(norm)) return null;
  const loose = RULES.filter(([, , l]) => l && l.test(norm)).map(([k]) => k);
  if (loose.length === 1) return { key: loose[0], confidence: 0.5 };
  return null;
}
