// Which countries a job is in. A country is listed only on positive evidence: a country name or code, a region,
// province or county that belongs to one country only, a postcode shape, or a city whose name is not shared with a
// big place elsewhere. A bare ambiguous city ("London", "Surrey", "Halifax") names no country, and a job with no
// country reaches nobody's board rather than the wrong one. "Remote", "Worldwide" and "Anywhere" are not places.
// This is a leaf module: it imports nothing, because the desktop helper imports poolFiles from it and must not
// pull the scan pipeline in with it.

/** The country codes this build knows (ISO 3166-1 alpha-2), in registry order. */
export const COUNTRIES = ['CA', 'GB'];

/** Where a country's published pool lives. Canada keeps the names it has always had. */
export function poolFiles(country) {
  return country === 'CA'
    ? { pool: 'pool.json.gz', meta: 'pool-meta.json' }
    : { pool: `pool-${country}.json.gz`, meta: `pool-meta-${country}.json` };
}

// ---- Canada ----
const PROVINCES = ['british columbia', 'alberta', 'saskatchewan', 'manitoba', 'ontario', 'quebec', 'québec', 'new brunswick', 'nova scotia', 'prince edward island', 'newfoundland', 'labrador', 'yukon', 'northwest territories', 'nunavut'];
// SK, PE and NL are left out: they are also country codes (Slovakia, Peru, Netherlands).
const CODES = ['BC', 'AB', 'MB', 'ON', 'QC', 'NB', 'NS', 'PEI', 'YT', 'NT', 'NU'];
// Only cities whose names aren't shared with big places elsewhere (no Victoria, Richmond, Cambridge, London, Halifax...).
// Halifax is here no longer: Halifax, West Yorkshire is a bigger problem than Halifax, NS is a help, and Halifax, NS
// is still caught by its province name or code.
const CITIES = ['vancouver', 'burnaby', 'coquitlam', 'new westminster', 'north vancouver', 'abbotsford', 'kelowna', 'nanaimo', 'kamloops', 'prince george', 'calgary', 'edmonton', 'red deer', 'lethbridge', 'regina', 'saskatoon', 'winnipeg', 'toronto', 'mississauga', 'brampton', 'markham', 'vaughan', 'oakville', 'kitchener', 'guelph', 'ottawa', 'kanata', 'barrie', 'oshawa', 'sudbury', 'thunder bay', 'montreal', 'montréal', 'laval', 'gatineau', 'quebec city', 'québec city', 'sherbrooke', 'moncton', 'fredericton', "st. john's", 'charlottetown', 'whitehorse', 'yellowknife', 'iqaluit'];
export const NOT_CANADA = /\b(uk|united kingdom|england|scotland|wales|northern ireland|britain|great britain|gb|west yorkshire|greater london|greater manchester|usa|united states|u\.s\.|india|germany|europe|emea|apac|latam|wa|washington)\b/i;

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const CITY_RES = CITIES.map(c => new RegExp(`(^|[^a-z])${esc(c)}([^a-z]|$)`));
const CODE_RES = CODES.map(c => new RegExp(`(,|\\(|\\s-)\\s*${c}\\b(?!-)`));
const US = /\b(united states|usa|u\.s\.a?)\b/i;
const CA_POSTCODE = /\b[A-Z]\d[A-Z]\s*\d[A-Z]\d\b/;

function inCanada(part) {
  const low = part.toLowerCase();
  // "(CAN)" is how Walmart writes the country: "(CAN) NS HALIFAX 03636 WM SUPERCENTER".
  if (/\bcanada\b|\bcanadian\b|\bcan\b(?= *$)|\(can\)/i.test(part)) return true;
  // "Ontario, CA, United States" is Ontario, California.
  if (US.test(part)) return false;
  if (PROVINCES.some(p => low.includes(p))) return true;
  if (CODE_RES.some(re => re.test(part))) return true;
  if (CA_POSTCODE.test(part)) return true;
  return CITY_RES.some(re => re.test(low)) && !NOT_CANADA.test(part);
}

// ---- United Kingdom ----
// Counties and regions that exist in the UK only. Left out on purpose because a US or Canadian place shares them:
// Surrey, Kent, Essex, Hampshire, Somerset, Devon, Cornwall, Norfolk, Suffolk, Cheshire, Dorset, Northumberland.
const GB_NAMES = /\b(united kingdom|uk|england|scotland|wales|northern ireland|great britain|britain|gb|yorkshire|greater london|greater manchester|merseyside|tyne and wear|west midlands|east midlands|east anglia|berkshire|buckinghamshire|oxfordshire|hertfordshire|bedfordshire|cambridgeshire|northamptonshire|leicestershire|nottinghamshire|derbyshire|lincolnshire|staffordshire|warwickshire|worcestershire|gloucestershire|wiltshire|herefordshire|shropshire|lancashire|cumbria|county durham|east sussex|west sussex)\b/i;
const GB_POSTCODE = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/;

const inBritain = part => GB_NAMES.test(part) || GB_POSTCODE.test(part);

const RULES = { CA: inCanada, GB: inBritain };

// ---- Splitting a location into the places it names ----
// "A / B", "A; B", and the commas inside a bracketed list: "Remote (Canada, United Kingdom, United States)".
function placesIn(location) {
  const out = [];
  for (const part of String(location || '').split(/\s+\/\s+|\s*;\s*/)) {
    const m = part.match(/^(.*?)\(([^()]*,[^()]*)\)(.*)$/);
    if (m) out.push(m[1], ...m[2].split(','), m[3]);
    else out.push(part);
  }
  return out.map(p => p.trim()).filter(Boolean);
}

/**
 * Every country this location gives positive evidence for: sorted, distinct, possibly empty.
 * `remote` is accepted for the callers that have it; "remote" is not a place, so it adds nothing.
 */
export function countriesOf(location, remote = false) {
  const parts = placesIn(location);
  return COUNTRIES.filter(code => parts.some(RULES[code])).sort();
}

