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
// Countries named in the live pool's own locations (measured 2026-12-11) that can sit beside a Canadian-sounding city:
// "Laval, France", "Abbotsford, Victoria, Australia". Only names the pool actually carries; not a world list.
const POOL_FOREIGN = 'france|australia|ireland|mexico|singapore|romania|spain|poland|brazil|japan|china|netherlands|italy|israel|colombia|argentina|philippines|pakistan|ukraine|sweden|switzerland|new zealand|south africa|nigeria|egypt|turkey|portugal|korea|vietnam|indonesia';
export const NOT_CANADA = new RegExp(`\\b(uk|united kingdom|england|scotland|wales|northern ireland|britain|great britain|gb|west yorkshire|greater london|greater manchester|usa|united states|u\\.s\\.|india|germany|europe|emea|apac|latam|wa|washington|${POOL_FOREIGN})\\b`, 'i');
// A US state code ending the place ("Toronto, OH", "Toronto, OH 44101"), not one inside a list of cities ("SEA, SF, NY, Toronto").
// CA is left out: it is Canada's own code as often as California's.
const US_STATE_END = /,\s*(AL|AK|AZ|AR|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)(\s+\d{5}(-\d{4})?)?\s*$/;

// US states written out, ending the place ("Ontario, California"). Not helper/places-gb.mjs's `foreign`: that lists
// Canadian provinces as foreign too, and would veto every Canadian job.
const US_STATE_NAMES = /,\s*(alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming|district of columbia)(\s+\d{5}(-\d{4})?)?\s*$/i;
// A province's name used as a US city's name, then California's code: "Ontario, CA" is Ontario, California. Only when the
// province is the whole first segment: "Toronto, Ontario, CA" has a real Canadian city before it.
const PROVINCE_THEN_CA = new RegExp(`^\\s*(${PROVINCES.join('|')})\\s*,\\s*CA(\\s+\\d{5}(-\\d{4})?)?\\s*$`, 'i');

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const CITY_RES = CITIES.map(c => new RegExp(`(^|[^a-z])${esc(c)}([^a-z]|$)`));
const CODE_RES = CODES.map(c => new RegExp(`(,|\\(|\\s-)\\s*${c}\\b(?!-)`));
const US = /\b(united states|usa|u\.s\.a?)\b/i;
// Names that put a part somewhere other than Britain. Weaker evidence (a county, a postcode) never beats these.
const NOT_BRITAIN = new RegExp(`\\b(united states|usa|u\\.s\\.a?|canada|india|germany|${POOL_FOREIGN})\\b`, 'i');
const CA_POSTCODE = /\b[A-Z]\d[A-Z]\s*\d[A-Z]\d\b/;

function inCanada(part) {
  const low = part.toLowerCase();
  // "(CAN)" is how Walmart writes the country: "(CAN) NS HALIFAX 03636 WM SUPERCENTER".
  if (/\bcanada\b|\bcanadian\b|\bcan\b(?= *$)|\(can\)/i.test(part)) return true;
  // "Ontario, CA, United States" is Ontario, California.
  if (US.test(part)) return false;
  // A written-out or coded US state, or "Ontario, CA", puts a province-named place in the US, so it is checked before the
  // province name below. A part with a province in it and no such ending ("Burnaby, British Columbia") is unaffected.
  if (US_STATE_END.test(part) || US_STATE_NAMES.test(part) || PROVINCE_THEN_CA.test(part)) return false;
  if (PROVINCES.some(p => low.includes(p))) return true;
  if (CODE_RES.some(re => re.test(part))) return true;
  if (CA_POSTCODE.test(part)) return true;
  return CITY_RES.some(re => re.test(low)) && !NOT_CANADA.test(part) && !US_STATE_END.test(part);
}

// ---- United Kingdom ----
// Counties and regions that exist in the UK only. Left out on purpose because a US or Canadian place shares them:
// Surrey, Kent, Essex, Hampshire, Somerset, Devon, Cornwall, Norfolk, Suffolk, Cheshire, Dorset, Northumberland.
// A country name is the strongest evidence and stands even beside other countries ("Remote (Canada, United Kingdom)").
// "New England" and "New South Wales" are not Britain.
const GB_COUNTRY = /\b(united kingdom|uk|gbr|(?<!new )england|scotland|(?<!new south )wales|northern ireland|great britain|britain|gb|greater london|greater manchester|west yorkshire)\b/i;
const GB_REGION = /\b(yorkshire|merseyside|tyne and wear|west midlands|east midlands|east anglia|berkshire|buckinghamshire|oxfordshire|hertfordshire|bedfordshire|cambridgeshire|northamptonshire|leicestershire|nottinghamshire|derbyshire|lincolnshire|staffordshire|warwickshire|worcestershire|gloucestershire|wiltshire|herefordshire|shropshire|lancashire|cumbria|county durham|east sussex|west sussex)\b/i;
// Outward code, one space, inward code: "M1 4BT", "SW1A 1AA". Unspaced forms are not read, so "A12BC" in an address is safe.
const GB_POSTCODE = /\b[A-Z]{1,2}\d[A-Z\d]?\s\d[A-Z]{2}\b/;

// Bare names of places that exist in one country only, handed in by whoever owns the list (this module imports nothing,
// so it cannot read src/helper/places-gb.mjs itself). See registerCities.
const CITY_LISTS = {};
let citiesRegistered = false;
export function registerCities(code, names) {
  citiesRegistered = true;
  CITY_LISTS[code] = (names || []).map(n => new RegExp(`(^|[^a-z])(?<!new )${esc(String(n).toLowerCase())}([^a-z]|$)`));
}

function inBritain(part) {
  if (GB_COUNTRY.test(part)) return true;
  if (NOT_BRITAIN.test(part) || US_STATE_END.test(part)) return false; // "Berkshire County, MA"
  if (GB_REGION.test(part) || GB_POSTCODE.test(part)) return true;
  // A bare name is only evidence when nothing else in the part puts the place in Canada: "New Glasgow, NS" is not Glasgow.
  const low = part.toLowerCase();
  return (CITY_LISTS.GB || []).some(re => re.test(low)) && !inCanada(part);
}

const RULES = { CA: inCanada, GB: inBritain };

// ---- Splitting a location into the places it names ----
// "A / B" and "A; B". A bracketed list stays whole ("Remote (Canada, United Kingdom, United States)"): each rule reads the
// whole phrase, so a country name anywhere in it counts, and the foreign-place veto sees the state or country that
// disambiguates a place ("Remote (Vancouver, WA)") instead of having it split away from the place.
function placesIn(location) {
  return String(location || '').split(/\s+\/\s+|\s*;\s*/).map(p => p.trim()).filter(Boolean);
}

// Evidence a place is somewhere else that this module cannot hold itself (it imports nothing): the helper's list of
// written-out US states, Canadian provinces and foreign country names. Registered by job.mjs, like the UK cities.
let FOREIGN_TEST = () => false;
let foreignRegistered = false;
export function registerForeign(test) { FOREIGN_TEST = test; foreignRegistered = true; }

// The place lists are registered by job.mjs as a side effect of importing it. Reading a job's country without them would
// answer differently depending on what else was imported ("Edinburgh" is [] here, ['GB'] with job.mjs), so it is refused.
function needRegistered() {
  if (!citiesRegistered || !foreignRegistered)
    throw new Error('country.mjs was used without job.mjs: import job.mjs first, it registers the place lists this module reads');
}

const NOT_HOME = { CA: NOT_CANADA, GB: NOT_BRITAIN };
const NOWHERE = /^(remote|work from home|wfh|anywhere|worldwide|home[- ]based|[\s()\-,/:])*$/i;

/**
 * Does this location name a place outside `home`? Used before an employer's own country is given to a job that came back
 * with no country: a US state (code or written out), any foreign country name, or a region of another country vetoes it.
 * A bare "Remote" (no place at all) is not a place: it reads as home only for CA (a Canadian employer's remote job, as
 * shipped); for any other home it is refused, so a worldwide job is not filed under one country.
 */
export function namesOtherCountry(location, home) {
  needRegistered();
  const text = String(location || '');
  if (NOWHERE.test(text)) return home !== 'CA';
  return placesIn(text).some(part =>
    COUNTRIES.some(c => c !== home && RULES[c]?.(part)) || (NOT_HOME[home] || NOT_CANADA).test(part) || US.test(part) || US_STATE_END.test(part) || FOREIGN_TEST(part));
}

// Words that say how or where a job is done without naming a place. What is left after they, digits and punctuation go
// is a place name, or nothing at all.
const GENERIC = /\b(remote|hybrid|on-?site|work from home|wfh|anywhere|worldwide|home[- ]based|virtual|field|head|office|offices|headquarters|hq|corporate|main|campus|site|store|branch|plant|location|locations|various|multiple|several|all|n\/a|tbd|varies|flexible|and|or|the|of|number|no)\b/gi;

/** True when a location names no place at all: blank, "Remote", "3 Locations", "Head Office", "Store 1234". */
export function namesNoPlace(location) {
  return !String(location || '').replace(GENERIC, ' ').replace(/[^\p{L}]+/gu, '').length;
}

/**
 * Every country this location gives positive evidence for: sorted, distinct, possibly empty.
 * `remote` is accepted for the callers that have it; "remote" is not a place, so it adds nothing.
 */
export function countriesOf(location, remote = false) {
  needRegistered();
  const parts = placesIn(location);
  // A country in COUNTRIES with no rule yet has no evidence to give: adding one is data first, a rule second.
  return COUNTRIES.filter(code => RULES[code] && parts.some(RULES[code])).sort();
}

