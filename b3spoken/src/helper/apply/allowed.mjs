// Where the driven browser is allowed to go. Task 8 asks before every navigation and on every redirect:
//   allowedNavigation(url, { posting, adapterHosts, hops, frame }) -> true | { refused: true, why }
//
// The rule is an allowlist plus ONE recorded hop, compared by REGISTRABLE domain (never by host or suffix string):
//   - the posting's own registrable domain,
//   - the registrable domains of the adapter's `hosts` and of the known hiring systems below,
//   - `hops` === 1: the first redirect away from the posting may land anywhere public (an SSO provider, a Phenom
//     front door). `hops` is the position in the redirect chain: 0 is a direct navigation, 1 the first redirect.
//     Two or more hops must be back inside the allowlist. A subframe (`frame: true`) never gets the hop.
// Refused no matter what, hop or no hop: anything but http(s), URLs carrying a username/password, a private or
// reserved address in any spelling (the board's own origin, 127.0.0.1:<port>, carries the API token), localhost and
// other internal names, bare IP addresses, and single-label hosts.
//
// `why` is fixed text. It never echoes the URL: it came from a page, and nothing logs a URL that came from a page.
//
// Known limit, NOT accepted: this reads the name in the URL. A public name that resolves to a private address
// (127.0.0.1.nip.io, localtest.me) passes every string rule here and could point Chrome at the board's own UI and
// its API token. That cannot be solved in this module. Task 8 OWNS the defence: on every navigation response it
// must check the resolved remoteIPAddress against the blocked-address predicate and end the session when it is
// private or loopback.
//
// The blocked-address check below is a COPY of isBlockedIp in the scan side's HTTP module (this tree must not import that
// module). test/apply-allowed.test.mjs asserts the two agree over a fixture list. Change one, change both.
import net from 'node:net';

const refuse = why => ({ refused: true, why });

// ---- blocked addresses (copy; see above) ----
const BLOCKED_V4 = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
];
const v4num = ip => ip.split('.').reduce((n, o) => (n << 8) + Number(o), 0) >>> 0;
function normalizeV6(ip) {
  try { return new URL(`http://[${ip}]`).hostname.slice(1, -1); } catch { return String(ip).toLowerCase(); }
}
export function isBlockedIp(ip) {
  if (net.isIPv4(ip)) {
    const n = v4num(ip);
    return BLOCKED_V4.some(([base, bits]) => (n >>> (32 - bits)) === (v4num(base) >>> (32 - bits)));
  }
  if (net.isIPv6(ip)) {
    const x = normalizeV6(ip);
    const inside = x.match(/^::(?:ffff:(?:0:)?)?([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (inside) {
      const [hi, lo] = inside.slice(1).map(h => parseInt(h, 16));
      const v4 = `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
      if (net.isIPv4(v4)) return isBlockedIp(v4);
    }
    return x === '::' || x === '::1' || /^f[cd]/.test(x) || /^fe[89ab]/.test(x) || /^ff/.test(x) || /^2001:db8/.test(x) || /^64:ff9b/.test(x);
  }
  return true;
}

// ---- known hiring systems ----
// Mirrors the systems the scan side knows (src/scan/sources) and the ATS pattern in src/helper/contacts.mjs.
// Deliberately NOT here: google.com, apple.com, amazon.jobs and the job aggregators (not shared hiring systems), nor
// whole corporate or product domains (workday.com, ukg.com, jazz.co, neogov.com, bare oraclecloud.com / rippling.com).
// Two kinds of entry:
//  - HIRING_SYSTEMS: registrable domains that exist to host tenants' career pages, allowed whole.
//  - HIRING_HOSTS: the ATS host SHAPE on a bigger domain. Only a host matching the pattern is allowed, not the domain.
export const HIRING_SYSTEMS = Object.freeze([
  'greenhouse.io', 'lever.co', 'ashbyhq.com', 'myworkdayjobs.com', 'myworkdaysite.com', 'smartrecruiters.com',
  'workable.com', 'bamboohr.com', 'breezy.hr', 'pinpointhq.com', 'teamtailor.com', 'eightfold.ai', 'icims.com',
  'sapsf.com', 'sapsf.eu', 'taleo.net', 'jobvite.com', 'rippling-ats.com', 'phenompeople.com', 'avature.net',
  'recruitee.com', 'applytojob.com', 'pageuppeople.com', 'jibeapply.com', 'governmentjobs.com',
]);
export const HIRING_HOSTS = Object.freeze([
  /^[a-z0-9-]+\.fa\.(?:[a-z0-9-]+\.)*oraclecloud\.com$/,        // Oracle Recruiting Cloud: <tenant>.fa.<region>.oraclecloud.com, never object storage
  /^ats\.rippling\.com$/,
  /^recruiting\d*\.ultipro\.com$/,
  /^[a-z0-9-]+\.csod\.com$/,                                       // Cornerstone career sites are one label per tenant
  /^[a-z0-9-]+\.jobs\.personio\.(?:com|de)$/,
  /^(?:career|jobs)\d*\.successfactors\.(?:com|eu)$/,
]);

// ---- registrable domains ----
// No public-suffix list ships with Node, so this is a small embedded one, biased to be STRICT: when unsure, the
// registrable domain is longer, which allows less. Two parts: (1) shared-hosting suffixes, where every customer is
// its own registrable domain (a posting on acme.github.io must not allow attacker.github.io); (2) country
// second-level suffixes, plus a rule for any unlisted "co.xx"-shaped pair.
const SHARED_HOSTING = new Set([
  'github.io', 'gitlab.io', 'herokuapp.com', 'vercel.app', 'netlify.app', 'pages.dev', 'workers.dev', 'web.app', 'firebaseapp.com',
  'blogspot.com', 'wordpress.com', 'azurewebsites.net', 'azurestaticapps.net', 'cloudfront.net', 'amazonaws.com', 's3.amazonaws.com',
  'appspot.com', 'onrender.com', 'fly.dev', 'glitch.me', 'repl.co', 'replit.app', 'wixsite.com', 'weebly.com', 'webflow.io',
  'carrd.co', 'notion.site', 'ngrok.io', 'ngrok-free.app', 'trycloudflare.com', 'myshopify.com', 'bubbleapps.io', 'surge.sh',
  'framer.website', 'framer.app', 'eu.org', 'pythonanywhere.com', 'eu.pythonanywhere.com', 'compute.amazonaws.com', 'compute-1.amazonaws.com',
  'blob.core.windows.net', 'storage.googleapis.com', 'cloudfunctions.net', 'run.app', 'r2.dev', 'elasticbeanstalk.com', 'digitaloceanspaces.com', 'now.sh', 'ghost.io', 'my.canva.site', 'typedream.app', 'super.site', 'bitbucket.io', 'gitbook.io',
]);
const COUNTRY_SECOND = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'me.uk', 'ltd.uk', 'plc.uk', 'net.uk', 'sch.uk',
  'com.au', 'net.au', 'org.au', 'edu.au', 'gov.au', 'co.nz', 'org.nz', 'net.nz', 'govt.nz', 'ac.nz',
  'co.jp', 'ne.jp', 'or.jp', 'ac.jp', 'go.jp', 'co.in', 'net.in', 'org.in', 'ac.in', 'gov.in', 'edu.in',
  'com.br', 'net.br', 'org.br', 'gov.br', 'com.mx', 'org.mx', 'gob.mx', 'com.cn', 'net.cn', 'org.cn', 'gov.cn', 'edu.cn',
  'com.hk', 'com.sg', 'edu.sg', 'gov.sg', 'co.za', 'org.za', 'ac.za', 'com.ng', 'org.ng', 'edu.ng', 'gov.ng', 'co.ke',
  'co.kr', 'or.kr', 'ac.kr', 'com.tr', 'com.ar', 'com.co', 'co.il', 'co.id', 'com.my', 'com.ph', 'com.pk', 'com.eg',
  'com.sa', 'com.ua', 'com.tw', 'com.vn', 'co.th', 'com.pe', 'com.ve', 'com.bd', 'com.gh',
]);
const GENERIC_SECOND = new Set(['co', 'com', 'org', 'net', 'gov', 'edu', 'ac', 'ne', 'or', 'go', 'gob', 'govt', 'ltd', 'plc', 'me', 'sch', 'mil', 'nom']);

/** The registrable domain of an already-normalised ASCII host ("a.b.example.co.uk" -> "example.co.uk"), or null when the host IS a public suffix. */
export function registrableDomain(host) {
  const labels = String(host).toLowerCase().split('.');
  if (labels.length < 2 || labels.some(l => !l)) return null;
  const tail = n => labels.slice(-n).join('.');
  let suffixLen = 1;
  for (let n = Math.min(labels.length, 3); n >= 2; n--) {
    if (SHARED_HOSTING.has(tail(n)) || COUNTRY_SECOND.has(tail(n))) { suffixLen = n; break; }
  }
  if (suffixLen === 1 && labels.length >= 3 && GENERIC_SECOND.has(labels.at(-2)) && labels.at(-1).length === 2) suffixLen = 2;
  // blogspot.com and its country twins (blogspot.co.uk, blogspot.de ...): every blog is its own site.
  const bs = labels.lastIndexOf('blogspot');
  if (bs >= 0 && labels.length - bs <= 3) suffixLen = Math.max(suffixLen, labels.length - bs);
  // AWS: <name>.<region>.amazonaws.com and <bucket>.s3.<region>.amazonaws.com; the region (and s3) belong to the suffix.
  if (tail(2) === 'amazonaws.com') {
    const r = labels.findIndex(l => /^[a-z]{2}(?:-gov|-iso[a-z]?)?-[a-z]+-\d$/.test(l));
    if (r >= 0) suffixLen = Math.max(suffixLen, labels.length - (/^s3(?:-website)?$|^dualstack$/.test(labels[r - 1] ?? '') ? r - 1 : r));
  }
  // US locality and school names: a.k12.ma.us, a.pvt.k12.ma.us, town.ma.us. Any x.<state>.us is treated as a suffix.
  if (labels.at(-1) === 'us' && labels.length >= 3 && labels.at(-2).length === 2) {
    suffixLen = Math.max(suffixLen, 2);
    const k = labels.length - 3;
    if (['k12', 'cc', 'lib', 'tec', 'pvt', 'chtr', 'paroch', 'mus'].includes(labels[k])) suffixLen = Math.max(suffixLen, 3);
    if (labels[k] === 'k12' && ['pvt', 'chtr', 'paroch'].includes(labels[k - 1])) suffixLen = Math.max(suffixLen, 4);
  }
  if (labels.length <= suffixLen) return null;
  return labels.slice(-(suffixLen + 1)).join('.');
}

// ---- parsing ----
const INTERNAL_TLDS = new Set(['localhost', 'local', 'localdomain', 'internal', 'intranet', 'lan', 'home', 'corp', 'private', 'arpa']);

// Everything the URL parser already did for us (lowercase, punycode for IDN, dotted form for integer/octal/hex IPv4,
// one spelling for IPv6) is relied on: it is the same parser Chrome uses, so the host seen here is the host Chrome
// connects to. Returns { host } or { refused }.
function parseWeb(raw) {
  if (typeof raw !== 'string' || !raw) return refuse('not a web address');
  let u;
  try { u = new URL(raw); } catch { return refuse('not a web address'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return refuse('not a web page (only http and https)');
  if (u.username || u.password) return refuse('address carries a username or password');
  let host = u.hostname;
  if (host.startsWith('[')) {
    const v6 = host.slice(1, -1);
    return isBlockedIp(v6) ? refuse('private or reserved address') : refuse('bare IP address, not a named site');
  }
  if (host.endsWith('.')) host = host.slice(0, -1);
  if (!host || host.includes('..') || host.startsWith('.')) return refuse('malformed host name');
  if (net.isIP(host)) return isBlockedIp(host) ? refuse('private or reserved address') : refuse('bare IP address, not a named site');
  const labels = host.split('.');
  const tld = labels.at(-1);
  if (labels.length < 2) return refuse('internal or single-label host name');
  if (INTERNAL_TLDS.has(tld)) return refuse('internal or reserved host name');
  if (/^[0-9]+$/.test(tld) || /^0x[0-9a-f]*$/.test(tld)) return refuse('malformed host name');
  return { host };
}

const domainOf = raw => {
  const p = parseWeb(raw);
  return p.refused ? null : registrableDomain(p.host);
};
// Adapter hosts are written as "boards.greenhouse.io", "*.myworkdayjobs.com" or a full URL.
const domainOfHostEntry = h => {
  if (typeof h !== 'string' || !h) return null;
  const bare = h.replace(/^\*\./, '');
  return domainOf(/^[a-z][a-z0-9+.-]*:\/\//i.test(bare) ? bare : `https://${bare}/`);
};

const KNOWN_DOMAINS = new Set(HIRING_SYSTEMS.map(h => domainOfHostEntry(h)));

/**
 * @param {string} url  the destination (top document or subframe)
 * @param {{posting: string, adapterHosts?: string[], hops?: number, frame?: boolean}} ctx
 * @returns {true | {refused: true, why: string}}
 */
export function allowedNavigation(url, ctx) {
  const { posting, adapterHosts = [], hops = 0, frame = false } = ctx || {};
  if (!Number.isInteger(hops) || hops < 0) return refuse('redirect count is not valid');
  if (!Array.isArray(adapterHosts)) return refuse('adapter hosts are not valid');
  const dest = parseWeb(url);
  if (dest.refused) return dest;
  const destDomain = registrableDomain(dest.host);
  if (!destDomain) return refuse('host is a public suffix, not a site');
  const postingDomain = domainOf(posting);
  if (!postingDomain) return refuse('the posting address is not a usable web address');
  if (destDomain === postingDomain || KNOWN_DOMAINS.has(destDomain) || HIRING_HOSTS.some(re => re.test(dest.host))) return true;
  if (adapterHosts.some(h => domainOfHostEntry(h) === destDomain)) return true;
  if (!frame && hops === 1) return true; // the one recorded hop from the posting
  return refuse(frame ? 'subframe is outside the allowed sites' : hops >= 2 ? 'second redirect leads outside the allowed sites' : 'outside the allowed sites');
}

// A page that embeds a CAPTCHA loads it from a challenge host in a subframe. This says what a subframe address is:
// 'challenge' (the person has to solve it), 'badge' (an invisible reCAPTCHA badge, which nobody solves) or null
// (anything else). Only an https address can be either.
export function challengeFrame(url) {
  let u;
  try { u = new URL(String(url)); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const h = u.hostname.toLowerCase();
  const kind = () => (/[?&]size=invisible\b/i.test(u.search) ? 'badge' : 'challenge');
  if (/(?:^|\.)hcaptcha\.com$/.test(h) || h === 'challenges.cloudflare.com') return kind();
  if ((h === 'recaptcha.net' || h === 'www.recaptcha.net' || h === 'google.com' || h === 'www.google.com') && /^\/recaptcha\//i.test(u.pathname)) return kind();
  return null;
}
