import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { allowedNavigation, isBlockedIp, registrableDomain } from '../src/helper/apply/allowed.mjs';
import { isBlockedIp as scanIsBlockedIp } from '../src/scan/http.mjs';

const posting = 'https://careers.acme-widgets.com/jobs/123';
const ctx = (o = {}) => ({ posting, adapterHosts: ['boards.greenhouse.io'], hops: 0, ...o });
const refused = (url, o) => { const r = allowedNavigation(url, ctx(o)); assert.equal(r.refused, true, `expected refusal: ${url}`); assert.ok(typeof r.why === 'string' && r.why.length > 3); return r; };
const allowed = (url, o) => assert.equal(allowedNavigation(url, ctx(o)), true, `expected allowed: ${url}`);

test('the posting\'s own registrable domain passes, any subdomain', () => {
  allowed(posting);
  allowed('https://acme-widgets.com/');
  allowed('https://apply.acme-widgets.com/start?x=1');
});

test('registrable domains of adapter hosts pass, sibling hosts too', () => {
  allowed('https://boards.greenhouse.io/acme/jobs/1');
  allowed('https://job-boards.greenhouse.io/acme/jobs/1');
  allowed('https://example.org/x', { adapterHosts: ['*.example.org'] });
});

test('known hiring systems pass without an adapter', () => {
  for (const u of ['https://acme.wd5.myworkdayjobs.com/en-US/site', 'https://jobs.lever.co/acme', 'https://jobs.ashbyhq.com/acme',
    'https://acme.icims.com/jobs', 'https://jobs.smartrecruiters.com/Acme', 'https://acme.taleo.net/careersection'])
    allowed(u, { adapterHosts: [] });
});

test('lookalikes are refused', () => {
  refused('https://greenhouse.io.evil.test/', { adapterHosts: ['greenhouse.io'] });
  refused('https://evilgreenhouse.io/');
  refused('https://acme-widgets.com.evil.test/');
  refused('https://xacme-widgets.com/');
  refused('https://acme-widgets.co/');
  refused('https://greenhouse.io.evil.test/', { posting: 'https://greenhouse.io/x' });
});

test('userinfo trick is refused', () => {
  refused('https://greenhouse.io@evil.test/');
  refused('https://boards.greenhouse.io:pw@boards.greenhouse.io/');
  refused('https://evil.test\\@greenhouse.io/');
});

test('IDN homograph is refused, uppercase and trailing dot are normalised', () => {
  refused('https://grеenhouse.io/');          // Cyrillic e
  refused('https://greenhouse.io。evil.test/'); // ideographic full stop
  allowed('https://BOARDS.GreenHouse.IO/x');
  allowed('https://boards.greenhouse.io./x');
  refused('https://boards.greenhouse.io../x');
  refused('https://evil.test./');
});

test('one redirect hop away from the posting is allowed, a second is not', () => {
  allowed('https://sso.unrelated-idp.test/login', { hops: 1 });
  refused('https://sso.unrelated-idp.test/login', { hops: 0 });
  refused('https://other.unrelated-idp.test/x', { hops: 2 });
  allowed('https://boards.greenhouse.io/x', { hops: 2 });
  allowed('https://careers.acme-widgets.com/x', { hops: 3 });
});

test('the hop exemption never lifts the address rules', () => {
  refused('http://127.0.0.1:4747/', { hops: 1 });
  refused('http://localhost:9222/', { hops: 1 });
});

test('the board\'s own origin is refused whatever the port or spelling', () => {
  for (const u of ['http://127.0.0.1:4747/', 'http://127.0.0.1/', 'http://localhost:4747/', 'http://LOCALHOST./', 'http://foo.localhost:4747/',
    'http://[::1]:4747/', 'http://127.1:4747/', 'http://0.0.0.0:4747/'])
    refused(u, { posting: u });
  refused('http://localhost:9222/', { adapterHosts: ['localhost'] });
});

test('private and reserved addresses are refused in every spelling', () => {
  for (const u of ['http://10.0.0.5/', 'http://192.168.1.1/', 'http://172.16.0.1/', 'http://169.254.169.254/latest/meta-data/',
    'http://100.64.0.1/', 'http://0177.0.0.1/', 'http://2130706433/', 'http://0x7f000001/', 'http://0x7f.1/', 'http://017700000001/',
    'http://[::ffff:127.0.0.1]/', 'http://[::ffff:7f00:1]/', 'http://[0:0:0:0:0:ffff:7f00:1]/', 'http://[fe80::1]/', 'http://[fd00::1]/',
    'http://[::ffff:a00:1]/', 'http://[::ffff:c0a8:101]/'])
    refused(u, { posting: u });
});

test('a public bare IP and single-label or internal names are refused', () => {
  refused('http://93.184.216.34/');
  refused('http://93.184.216.34/', { posting: 'http://93.184.216.34/' });
  refused('http://intranet/');
  refused('http://printer.local/');
  refused('http://router.internal/');
  refused('http://router.home.arpa/');
});

test('non-web schemes and unreadable input are refused', () => {
  for (const u of ['file:///etc/passwd', 'data:text/html,<b>x</b>', 'javascript:alert(1)', 'chrome://settings', 'about:blank', 'ftp://greenhouse.io/', 'blob:https://greenhouse.io/x', 'not a url', '', null, undefined, 42])
    refused(u);
});

test('bad context fails closed', () => {
  assert.equal(allowedNavigation('https://acme-widgets.com/', {}).refused, true);
  assert.equal(allowedNavigation('https://acme-widgets.com/', undefined).refused, true);
  assert.equal(allowedNavigation('https://acme-widgets.com/', { posting: 'file:///x', hops: 0 }).refused, true);
  assert.equal(allowedNavigation('https://acme-widgets.com/', ctx({ hops: -1 })).refused, true);
  assert.equal(allowedNavigation('https://acme-widgets.com/', ctx({ hops: 'one' })).refused, true);
  assert.equal(allowedNavigation('https://acme-widgets.com/', ctx({ hops: 1.5 })).refused, true);
});

test('a subframe may only load from the allowlist: no hop exemption', () => {
  allowed('https://boards.greenhouse.io/embed', { frame: true });
  allowed('https://apply.acme-widgets.com/f', { frame: true, hops: 0 });
  refused('https://ads.tracker-network.test/f', { frame: true, hops: 1 });
  refused('https://ads.tracker-network.test/f', { frame: true });
});

test('shared hosting suffixes are not one registrable domain', () => {
  assert.equal(registrableDomain('a.github.io'), 'a.github.io');
  assert.equal(registrableDomain('x.y.herokuapp.com'), 'y.herokuapp.com');
  assert.equal(registrableDomain('www.bbc.co.uk'), 'bbc.co.uk');
  assert.equal(registrableDomain('careers.firm.com.ng'), 'firm.com.ng');
  assert.equal(registrableDomain('co.uk'), null);
  assert.equal(registrableDomain('github.io'), null);
  assert.equal(registrableDomain('com'), null);
  refused('https://attacker.github.io/', { posting: 'https://acme.github.io/jobs' });
  allowed('https://acme.github.io/other', { posting: 'https://acme.github.io/jobs' });
  refused('https://evil.co.uk/', { posting: 'https://acme.co.uk/jobs' });
  refused('https://evil.com.ng/', { posting: 'https://acme.com.ng/jobs' });
});

test('a posting hosted on a bare public suffix gives no allowance', () => {
  refused('https://github.io/', { posting: 'https://github.io/x', adapterHosts: [] });
});

test('why never contains the URL or host it was given', () => {
  const r = refused('https://secret-page-token-abc.evil.test/path?q=sekrit');
  assert.ok(!/secret|sekrit|evil/.test(r.why));
});

test('the blocked-address check agrees with the scan side over a fixture list', () => {
  const addrs = ['0.0.0.0', '0.1.2.3', '1.1.1.1', '8.8.8.8', '9.255.255.255', '10.0.0.1', '10.255.255.255', '11.0.0.0', '100.63.255.255', '100.64.0.0', '100.127.255.255', '100.128.0.0',
    '126.255.255.255', '127.0.0.1', '127.255.255.254', '128.0.0.1', '169.253.1.1', '169.254.0.1', '169.255.0.1', '172.15.255.255', '172.16.0.0', '172.31.255.255', '172.32.0.0',
    '192.0.0.1', '192.0.1.1', '192.0.2.5', '192.167.1.1', '192.168.0.1', '192.169.0.1', '198.17.0.1', '198.18.0.1', '198.19.255.255', '198.20.0.1', '198.51.100.7', '198.51.101.7',
    '203.0.113.9', '203.0.114.9', '223.255.255.255', '224.0.0.1', '239.255.255.255', '240.0.0.1', '255.255.255.255', '93.184.216.34',
    '::', '::1', '::2', '::ffff:127.0.0.1', '::ffff:7f00:1', '0:0:0:0:0:ffff:7f00:1', '::ffff:0:7f00:1', '::127.0.0.1', '::7f00:1', '::ffff:10.0.0.1', '::ffff:8.8.8.8', '::ffff:808:808',
    '::ffff:a9fe:a9fe', '::ffff:c0a8:1', '::ffff:ac10:1', '::ffff:6440:1', '::ffff:e000:1', '64:ff9b::1', '64:ff9b::808:808', '2001:db8::1', '2001:db9::1', '2606:4700:4700::1111',
    '2001:4860:4860::8888', 'fc00::1', 'fd12:3456::1', 'fe80::1', 'febf::1', 'fec0::1', 'ff02::1', 'fb00::1', 'FE80::ABCD', 'FD00::1', '[::1]', 'not-an-ip', '', '1.2.3', '256.1.1.1', '01.2.3.4'];
  assert.ok(addrs.length > 70);
  for (const a of addrs) assert.equal(isBlockedIp(a), scanIsBlockedIp(a), `disagree on ${JSON.stringify(a)}`);
});

test('nothing in the apply tree imports scan/http.mjs, and the module has only node: imports', () => {
  const dir = new URL('../src/helper/apply/', import.meta.url);
  for (const f of readdirSync(dir).filter(n => n.endsWith('.mjs'))) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    assert.ok(!/(?:from|import)\s*\(?\s*['"][^'"]*scan\/http/.test(src), `${f} imports scan/http`);
  }
  const mine = readFileSync(new URL('allowed.mjs', dir), 'utf8');
  for (const m of mine.matchAll(/^\s*import\s[^'"]*['"]([^'"]+)['"]/gm)) assert.match(m[1], /^node:/);
});

test('more disguises: encoded dot, zero-width, fullwidth and circled digits, fragment and query tricks', () => {
  for (const u of ['https://greenhouse.io%2eevil.test/', 'https://boards.greenhouse.io%00.evil.test/', 'https://boards.greenhouse.io​.evil.test/',
    'https://evil.test#@greenhouse.io/', 'https://evil.test?.greenhouse.io/', 'https://evil.test/.greenhouse.io', 'https://boards.greenhouse.io:99999/',
    'http://①②⑦.0.0.1/', 'http://127。0。0。1/', 'http://１２７.0.0.1/', 'http://0/', 'http://localhost%2e/'])
    refused(u, { adapterHosts: ['greenhouse.io'], posting: 'https://careers.acme-widgets.com/' });
});

test('hiring systems are allowed by ATS host shape, not whole corporate or cloud domains', () => {
  const o = { adapterHosts: [] };
  for (const u of ['https://eeho.fa.us2.oraclecloud.com/hcmUI/CandidateExperience', 'https://x.fa.ocs.oraclecloud.com/', 'https://ats.rippling.com/acme/jobs',
    'https://recruiting.ultipro.com/ACM1/JobBoard', 'https://acme.csod.com/ux/ats/careersite/1', 'https://acme.jobs.personio.de/', 'https://career5.successfactors.com/career'])
    allowed(u, o);
  for (const u of ['https://objectstorage.us-ashburn-1.oraclecloud.com/n/x/b/y/o/evil.html', 'https://evil.oraclecloud.com/', 'https://oraclecloud.com/',
    'https://www.workday.com/', 'https://www.rippling.com/', 'https://evil.rippling.com/', 'https://www.ukg.com/', 'https://evil.ultipro.com/', 'https://www.jazz.co/',
    'https://a.b.csod.com/', 'https://evil.successfactors.com/', 'https://www.neogov.com/'])
    refused(u, o);
});

test('more shared platforms: each customer is its own registrable domain', () => {
  const same = (h, d) => assert.equal(registrableDomain(h), d);
  same('a.eu.org', 'a.eu.org'); same('www.a.eu.org', 'a.eu.org');
  same('x.us-east-1.amazonaws.com', 'x.us-east-1.amazonaws.com');
  same('bucket.s3.us-west-2.amazonaws.com', 'bucket.s3.us-west-2.amazonaws.com');
  same('x.eu-west-1.elb.amazonaws.com', 'x.eu-west-1.elb.amazonaws.com');
  same('a.blogspot.co.uk', 'a.blogspot.co.uk'); same('a.blogspot.de', 'a.blogspot.de'); same('w.a.blogspot.com', 'a.blogspot.com');
  same('a.pythonanywhere.com', 'a.pythonanywhere.com'); same('a.eu.pythonanywhere.com', 'a.eu.pythonanywhere.com');
  same('x.pvt.k12.ma.us', 'x.pvt.k12.ma.us'); same('www.x.k12.ma.us', 'x.k12.ma.us'); same('www.town.ma.us', 'town.ma.us');
  same('www.acme.com', 'acme.com');
  refused('https://b.eu.org/', { posting: 'https://a.eu.org/jobs' });
  refused('https://b.us-east-1.amazonaws.com/', { posting: 'https://a.us-east-1.amazonaws.com/jobs' });
});

test('hops given as a string or NaN fail closed', () => {
  for (const hops of ['1', NaN, Infinity, null, {}]) {
    const r = allowedNavigation('https://sso.unrelated-idp.test/', ctx({ hops }));
    assert.equal(r.refused, true, `hops ${String(hops)}`);
  }
});

test('challengeFrame tells a CAPTCHA from an invisible badge and from any other site', async () => {
  const { challengeFrame } = await import('../src/helper/apply/allowed.mjs');
  assert.equal(challengeFrame('https://www.google.com/recaptcha/api2/anchor?k=1'), 'challenge');
  assert.equal(challengeFrame('https://www.google.com/recaptcha/api2/anchor?k=1&size=invisible'), 'badge');
  assert.equal(challengeFrame('https://challenges.cloudflare.com/cdn-cgi/challenge-platform/x'), 'challenge');
  assert.equal(challengeFrame('https://newassets.hcaptcha.com/captcha/v1/x'), 'challenge');
  assert.equal(challengeFrame('https://www.google.com/maps/embed'), null);
  assert.equal(challengeFrame('https://www.googletagmanager.com/ns.html'), null);
  assert.equal(challengeFrame('http://www.google.com/recaptcha/api2/anchor'), null);
  assert.equal(challengeFrame('not a url'), null);
});
