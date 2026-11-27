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
import { KEYS, DERIVED } from './answers.mjs';

export const FLOOR = 0.75;

const fold = t => String(t ?? '').normalize('NFKC').replace(/\p{Cf}/gu, '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// Words only, for the attestation scan: ids like "workAuth" or "eeo[gender]" are split into words as well.
const words = t => fold(String(t ?? '').replace(/([a-z])([A-Z])/g, '$1 $2')).replace(/[^a-z0-9]+/g, ' ').trim();
const clean = t => fold(t).replace(/\((?:optional|required|facultatif)\)/g, ' ').replace(/[*:?]/g, ' ').replace(/\s+/g, ' ').trim();

const ATTEST = /\b(sponsor\w*|visa|work (?:authori[sz]\w*|permit|eligib\w*)|authori[sz]ed to work|legally (?:authori[sz]ed|eligible|entitled)|eligible to work|right to work|citizen\w*|immigration|criminal|convict\w*|felony|misdemeanou?r|record suspension|pardon|references?|non compete|noncompete|reason for leaving|race|racial|ethnic\w*|hispanic|latino|gender|sex|veteran|disabilit\w*|disabled|sin|social insurance|social security|ssn|date of birth|birth ?date|birthday|salary history|current (?:salary|compensation|pay)|previous (?:salary|compensation)|eeo|eeoc|permission to work|permanent resident|residen(?:t|cy) status|legally able|able to work legally|employment eligibility|nationality|work auth\w*|workauth\w*|work status|immigration status|security clearance|clearance|(?:over|at least|older than) 18|18 (?:years|or older|or over|plus)|age of majority|confirm\w* (?:that )?(?:all |the )?(?:information|details|above|statements?|answers?)[a-z ]{0,30}|(?:i )?certify (?:that )?[a-z ]{0,30}(?:true|accurate|correct|complete))\b/;

// The one attestation list. Task 8 asks this instead of keeping its own vocabulary: true means "pause and ask
// the person", which is different from matchField's null-or-low-confidence "leave blank". Scans label, name, id, automationId.
export function isAttestation(node) {
  if (!node || typeof node !== 'object') return false;
  const scan = [node.label, node.name, node.id, node.automationId].map(words).join(' ');
  return ATTEST.test(scan) || ATTEST.test(scan.replace(/ /g, ''));
}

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
  ['earliestStart', /^(?:earliest start date|when can you start|earliest availability)$/, /start|availab/],
  ['payFloor', /^(?:minimum salary|minimum salary expectation|minimum compensation|salary minimum|minimum pay)$/, null],
  ['payTarget', /^(?:desired salary|expected salary|salary expectations?|desired compensation|expected compensation|target salary|salary expectation|desired pay|expected pay)$/, /salary|compensation/],
  ['heardAbout', /^(?:how did you hear about (?:us|this (?:role|job|position|opportunity)|this company)|how did you hear about \w+(?: \w+)?|how did you find out about us|where did you hear about (?:us|this (?:role|job|position)))$|^referral source$/, /hear about|find out about/],
  ['willRelocate', /^(?:are you )?(?:willing|open) to (?:relocate|relocation)$|^will you relocate$|^relocation$/, /relocat/],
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
