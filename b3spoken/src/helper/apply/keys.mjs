// The answer keys and how a derived one is composed. Pure (no I/O), split from answers.mjs so the form-reading
// code can import it without pulling in the file store.
export const KEYS = Object.freeze([
  'firstName', 'lastName', 'email', 'phone', 'addressLine', 'city', 'province', 'postalCode', 'country',
  'linkedin', 'github', 'portfolio', 'noticePeriod', 'earliestStart', 'payFloor', 'payTarget', 'heardAbout', 'willRelocate',
  // Seven questions forms ask constantly that had nowhere to store an answer, so they could never be filled
  // however good the matching got. Measured on the real classifier before they were added.
  'workedHereBefore', 'relativesHere', 'driversLicence', 'willTravel', 'onsiteDays', 'commute', 'accommodations',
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
