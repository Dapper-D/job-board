// Which UK region (one of the twelve ITL level-1 regions) a job's location is in. Same shape as places.mjs.
// Employers write "Leeds", "Manchester, Greater Manchester", "Reading, Berkshire" or "EH1 1YZ"; the region comes from
// the county, the town or the postcode area. A job can list several places ("Leeds / Bristol, UK"): it is in each region.
//
// The order of evidence matters and is the same as in src/scan/country.mjs: an explicit country name first, then the
// foreign-place veto, then the weaker evidence (county, town, postcode). So "Berkshire County, MA" is not the UK.

const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Code -> display name, in display order.
export const REGIONS = {
  LDN: 'London', SE: 'South East', SW: 'South West', EE: 'East of England', EM: 'East Midlands', WM: 'West Midlands',
  NW: 'North West', NE: 'North East', YH: 'Yorkshire and the Humber', SCT: 'Scotland', WLS: 'Wales', NIR: 'Northern Ireland',
};

// Counties and regions that exist in the UK only.
const NAMES = {
  LDN: ['greater london'],
  SE: ['south east england', 'east sussex', 'west sussex', 'berkshire', 'buckinghamshire', 'oxfordshire', 'isle of wight'],
  SW: ['south west england', 'gloucestershire', 'wiltshire'],
  EE: ['east of england', 'east anglia', 'hertfordshire', 'bedfordshire', 'cambridgeshire'],
  EM: ['east midlands', 'leicestershire', 'nottinghamshire', 'derbyshire', 'lincolnshire', 'northamptonshire'],
  WM: ['west midlands', 'staffordshire', 'warwickshire', 'worcestershire', 'herefordshire', 'shropshire'],
  NW: ['north west england', 'greater manchester', 'merseyside', 'lancashire', 'cumbria'],
  NE: ['north east england', 'tyne and wear', 'county durham', 'tyneside'],
  YH: ['yorkshire', 'west yorkshire', 'south yorkshire', 'north yorkshire', 'east riding'],
  SCT: ['scotland', 'isle of bute', 'aberdeenshire', 'lanarkshire', 'ayrshire', 'lothian', 'renfrewshire', 'perthshire', 'dumfries and galloway', 'scottish borders'],
  WLS: ['wales', 'south wales', 'north wales', 'glamorgan', 'gwynedd', 'powys', 'ceredigion', 'pembrokeshire', 'carmarthenshire', 'monmouthshire', 'flintshire', 'denbighshire'],
  NIR: ['northern ireland', 'county antrim', 'county down', 'county armagh', 'county tyrone', 'county fermanagh', 'county londonderry'],
};

// Counties and towns whose names a US or Canadian place shares. They count only when the same part also carries a country
// name, a postcode or a county above: "Guildford, Surrey, UK" and "Reading, Berkshire" are British; "London", "Reading"
// and "Surrey" on their own are not, and "Reading, PA" never reaches here (see foreign()).
const SHARED = {
  LDN: ['london', 'city of london', 'westminster', 'croydon', 'camden', 'islington', 'lambeth', 'hackney'],
  SE: ['surrey', 'kent', 'hampshire', 'sussex', 'brighton', 'southampton', 'portsmouth', 'reading', 'canterbury', 'oxford', 'winchester',
    'hastings', 'maidstone', 'newbury', 'ashford', 'chatham', 'windsor', 'guildford', 'aylesbury', 'horsham', 'aldershot'],
  SW: ['somerset', 'devon', 'cornwall', 'dorset', 'bristol', 'exeter', 'plymouth', 'taunton', 'salisbury', 'bath', 'gloucester', 'cheltenham', 'truro'],
  EE: ['essex', 'norfolk', 'suffolk', 'cambridge', 'peterborough', 'norwich', 'ipswich', 'colchester', 'chelmsford', 'bedford', 'st albans',
    'st. albans', 'watford', 'harlow'],
  EM: ['derby', 'lincoln', 'northampton', 'mansfield', 'chesterfield'],
  WM: ['birmingham', 'coventry', 'worcester', 'dudley', 'shrewsbury', 'warwick', 'stafford', 'telford'],
  NW: ['cheshire', 'manchester', 'liverpool', 'salford', 'bolton', 'blackburn', 'preston', 'lancaster', 'carlisle', 'chester', 'st helens', 'warrington', 'oldham'],
  NE: ['northumberland', 'newcastle', 'durham', 'sunderland', 'darlington', 'stockton'],
  YH: ['york', 'hull', 'bradford', 'wakefield', 'halifax', 'scarborough', 'harrogate'],
  SCT: ['aberdeen', 'inverness', 'stirling', 'perth', 'paisley', 'livingston', 'ayr', 'fife'],
  WLS: ['newport', 'swansea', 'bangor'],
  NIR: ['derry', 'londonderry', 'antrim', 'bangor'],
};

/** Names a UK place shares with a US or Canadian one: not evidence on their own, but a place the UK itself knows. */
export const AMBIGUOUS_GB = [...new Set(Object.values(SHARED).flat())];

// Towns and cities whose names are not shared with a Canadian or US place of any size, so a bare name is enough.
// Not here, on purpose: Manchester, Birmingham, Bristol, Liverpool, Brighton, Southampton, Portsmouth, Coventry, Aberdeen,
// Swansea, Derby, Norwich, Plymouth, Northampton (each has a US or Canadian namesake), nor London, Cambridge, Richmond,
// Hamilton, Windsor, Kingston, Halifax, Newcastle, Durham, Oxford, Exeter...
const CITIES = {
  LDN: ['feltham'],
  SE: ['slough', 'gatwick', 'burgess hill', 'crawley', 'basingstoke', 'woking', 'milton keynes', 'eastbourne', 'bracknell', 'farnborough', 'high wycombe', 'tunbridge wells'],
  SW: ['swindon', 'bournemouth', 'torquay', 'yeovil', 'weston-super-mare'],
  EE: ['stevenage', 'luton', 'southend-on-sea', 'basildon', 'hemel hempstead'],
  EM: ['leicester', 'nottingham', 'loughborough', 'corby'],
  WM: ['wolverhampton', 'walsall', 'cannock', 'solihull', 'redditch', 'stoke-on-trent', 'stoke on trent', 'leamington spa'],
  NW: ['stockport', 'wigan', 'blackpool', 'rochdale', 'macclesfield', 'crewe', 'salford quays'],
  NE: ['newcastle upon tyne', 'newcastle-upon-tyne', 'gateshead', 'middlesbrough', 'hartlepool'],
  YH: ['leeds', 'sheffield', 'huddersfield', 'doncaster', 'rotherham', 'barnsley', 'scunthorpe', 'kingston upon hull'],
  SCT: ['edinburgh', 'glasgow', 'dundee', 'east kilbride', 'motherwell', 'falkirk', 'dunfermline', 'kirkcaldy', 'glenrothes'],
  WLS: ['cardiff', 'wrexham', 'merthyr tydfil', 'port talbot', 'llanelli'],
  NIR: ['belfast', 'lisburn', 'newry', 'armagh', 'craigavon', 'newtownabbey', 'coleraine'],
};

/** The bare names that identify a UK place with no other evidence. */
export const CITIES_GB = Object.values(CITIES).flat();

// Postcode areas (the letters before the first digit). Areas that straddle two regions list both, on purpose: for a region
// filter, including a job is the better error than hiding it. (KT1 is Kingston and is actually in London; KT is listed for
// both because the rest of KT is in Surrey.)
const POSTCODE_AREAS = {
  LDN: ['E', 'EC', 'N', 'NW', 'SE', 'SW', 'W', 'WC', 'BR', 'CR', 'DA', 'EN', 'HA', 'IG', 'KT', 'RM', 'SM', 'TW', 'UB', 'WD'],
  SE: ['BN', 'CT', 'GU', 'HP', 'ME', 'MK', 'OX', 'PO', 'RG', 'RH', 'SL', 'SO', 'TN', 'BR', 'CR', 'DA', 'KT', 'SM', 'TW', 'UB'],
  SW: ['BA', 'BH', 'BS', 'DT', 'EX', 'GL', 'PL', 'SN', 'SP', 'TA', 'TQ', 'TR'],
  EE: ['AL', 'CB', 'CM', 'CO', 'IP', 'LU', 'NR', 'PE', 'SG', 'SS', 'WD', 'EN', 'RM', 'IG'],
  EM: ['DE', 'LE', 'LN', 'NG', 'NN'],
  WM: ['B', 'CV', 'DY', 'ST', 'TF', 'WR', 'WS', 'WV', 'HR', 'SY'],
  NW: ['BB', 'BL', 'CA', 'CH', 'CW', 'FY', 'L', 'LA', 'M', 'OL', 'PR', 'SK', 'WA', 'WN'],
  NE: ['DH', 'DL', 'NE', 'SR', 'TS'],
  YH: ['BD', 'DN', 'HD', 'HG', 'HU', 'HX', 'LS', 'S', 'WF', 'YO'],
  SCT: ['AB', 'DD', 'DG', 'EH', 'FK', 'G', 'HS', 'IV', 'KA', 'KW', 'KY', 'ML', 'PA', 'PH', 'TD', 'ZE'],
  WLS: ['CF', 'LD', 'LL', 'NP', 'SA', 'SY'],
  NIR: ['BT'],
};
const AREA_REGIONS = {};
for (const [code, areas] of Object.entries(POSTCODE_AREAS)) for (const a of areas) (AREA_REGIONS[a] ||= new Set()).add(code);
// Outward code, one space, inward code: "M1 4BT", "SW1A 1AA". Case matters and the space is required, so "A12BC" is safe.
const POSTCODE = /\b([A-Z]{1,2})\d[A-Z\d]?\s\d[A-Z]{2}\b/g;

// Names that look like part of a UK name but are not: used up so "wales" is not read inside "new south wales".
const SINKS = ['new south wales', 'new england', 'new york', 'new hampshire', 'new london'];

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const entry = (name, code, shared) => [new RegExp(`(^|[^a-z])${esc(fold(name))}(?![a-z])`, 'g'), code, shared];
// Longest names first, so "greater manchester" is read before "manchester" and "newcastle upon tyne" before "newcastle".
const PLACES = [
  ...Object.entries(NAMES).flatMap(([c, l]) => l.map(n => [n, c, false])),
  ...Object.entries(CITIES).flatMap(([c, l]) => l.map(n => [n, c, false])),
  ...Object.entries(SHARED).flatMap(([c, l]) => l.map(n => [n, c, true])),
  ...SINKS.map(n => [n, null, false]),
].sort((a, b) => b[0].length - a[0].length).map(([n, c, s]) => entry(n, c, s));
// A name in two regions ("bangor") is one entry, not two: the first would use the text up before the second saw it.
const merged = new Map();
for (const [re, code, isShared] of PLACES) {
  const k = re.source + isShared;
  if (merged.has(k)) merged.get(k)[1].push(code); else merged.set(k, [re, [code], isShared]);
}
const ENTRIES = [...merged.values()];

// An explicit country name is the strongest evidence and stands even beside another country.
// "New England" and "New South Wales" are not Britain.
const GB_COUNTRY = /\b(united kingdom|uk|(?<!new )england|scotland|(?<!new south )wales|northern ireland|great britain|britain|gb)\b/i;

// Which regions a country name allows: the UK-wide names allow all; a nation's name (Scotland, Wales, Northern Ireland, England)
// allows that nation only. No country name at all allows everything (the corroboration then came from a county or postcode).
const UK_WIDE = /\b(united kingdom|uk|great britain|britain|gb)\b/i;
const NATIONS = [[/\bscotland\b/i, ['SCT']], [/(?<!new south )\bwales\b/i, ['WLS']], [/\bnorthern ireland\b/i, ['NIR']],
  [/(?<!new )\bengland\b/i, ['LDN', 'SE', 'SW', 'EE', 'EM', 'WM', 'NW', 'NE', 'YH']]];
function nationOk(part, code) {
  if (UK_WIDE.test(part)) return true;
  const named = NATIONS.filter(([re]) => re.test(part));
  return !named.length || named.some(([, codes]) => codes.includes(code));
}

// This lookup's own foreign-place skip: Canada and the US (not shared with the Canadian lookup's list, which names the UK).
// A part naming either is about that place, whatever county or town name it carries.
const FOREIGN_NAME = /\b(canada|canadian|united states|usa|u\.s\.a?|british columbia|alberta|saskatchewan|manitoba|ontario|quebec|new brunswick|nova scotia|prince edward island|newfoundland|yukon|nunavut|northwest territories|alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming|district of columbia)\b/i;
const FOREIGN_CODE = /,\s*(AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC|BC|AB|SK|MB|ON|QC|NB|NS|PE|NL|YT|NT|NU)\b(?!-)/;
// "Berkshire County": a US way of writing a county. UK ones read "County Durham".
const US_COUNTY = /\b(?!county\b)[a-z]+ county\b/i;
export const foreign = part => FOREIGN_NAME.test(part) || FOREIGN_CODE.test(part) || US_COUNTY.test(part);

/**
 * regionsOf("Reading, Berkshire / Edinburgh") -> Set {'SE', 'SCT'}
 *
 * `known` says the caller already knows this job is in Britain, so a bare shared name needs no further corroboration:
 * inside a British job "London" is London, not Ontario. src/helper/places.mjs passes it, because regionsOf(location,
 * country) is only ever asked about a job already placed in that country. Left off - the default - the question is the
 * cold one src/scan/country.mjs asks, where a bare "London" is no evidence at all.
 */
export function regionsOf(location, { known = false } = {}) {
  const text = String(location || '');
  const wholeExplicit = GB_COUNTRY.test(text);
  const out = new Set();
  for (const part of text.split(/\s+\/\s+|\s*[;•|]\s*/)) {
    if (!part.trim()) continue;
    const explicit = GB_COUNTRY.test(part);
    if (!explicit && foreign(part)) continue;
    const sure = new Set(), shared = new Set();
    for (const m of part.matchAll(POSTCODE)) for (const c of AREA_REGIONS[m[1]] || []) sure.add(c);
    let low = ` ${fold(part)} `;
    for (const [re, codes, isShared] of ENTRIES) {
      re.lastIndex = 0;
      if (!re.test(low)) continue;
      re.lastIndex = 0;
      low = low.replace(re, '$1 '); // used up: "greater manchester" isn't also "manchester"
      for (const code of codes) if (code) (isShared ? shared : sure).add(code);
    }
    // A shared name counts when something says Britain, and only in a nation that same something names: "Bangor, Northern
    // Ireland" is not also Welsh. "UK" and "Britain" name every nation. The corroboration can come from this part, from a
    // sibling part ("London / United Kingdom", which several boards write, and "United Kingdom / London"), or from the
    // caller knowing the job is British already. Whichever it is constrains the nation: "Bangor / Scotland" is in Scotland
    // and so is neither the Welsh nor the Northern Irish Bangor.
    const corroborator = explicit || sure.size ? part : wholeExplicit ? text : known ? part : null;
    if (corroborator !== null) shared.forEach(c => { if (nationOk(corroborator, c)) sure.add(c); });
    sure.forEach(c => out.add(c));
  }
  return out;
}
