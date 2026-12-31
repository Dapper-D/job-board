// The helper's local web server. It is only reachable from this computer:
// - listens on 127.0.0.1 only;
// - answers only requests addressed to 127.0.0.1:<port> or localhost:<port> (blocks DNS-rebinding tricks);
// - every /api call needs this run's secret token, which only the board page served here knows
//   (other websites can't read that page, and no cross-site headers are ever sent);
// - the page is locked down with a strict Content-Security-Policy.
import http from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { queryJobs, PROVINCES, VIEWS, viewCounts, DEFAULT_AGE_DAYS } from './jobs.mjs';

import { readAsset } from './assets.mjs';
import { regionsFor, regionName } from './places.mjs';
import { AUTH_BY_COUNTRY, CURRENCY } from './profile.mjs';
import { COUNTRIES } from '../scan/country.mjs';

const COUNTRY_NAMES = { CA: 'Canada', GB: 'the United Kingdom' };
// What setup and the board know about each country. A country missing its auth list, currency or name still gets an
// entry (the page stays usable) and a warning naming exactly what is absent.
const warnedCountries = new Set(); // one warning per country per process: the page asks on every load
export function countriesPayload(codes = COUNTRIES, warn = console.warn) {
  return codes.map(code => {
    const missing = [['name', COUNTRY_NAMES[code]], ['currency', CURRENCY[code]], ['work-authorisation list', AUTH_BY_COUNTRY[code]]].filter(([, v]) => !v).map(([k]) => k);
    if (missing.length && !warnedCountries.has(code)) {
      warnedCountries.add(code);
      warn(`B3spoken: country ${code} has no ${missing.join(', no ')}; add it to COUNTRY_NAMES in server.mjs and to CURRENCY and AUTH_BY_COUNTRY in profile.mjs.`);
    }
    return { code, name: COUNTRY_NAMES[code] || code, currency: CURRENCY[code] || '', auth: AUTH_BY_COUNTRY[code] ?? [], regions: regionsFor(code).map(r => ({ code: r, name: regionName(code, r) })) };
  });
}

const page = f => readAsset(`src/helper/public/${f}`);
// The two serif weights the identity is set in ship with the app and are served from here: the board must look
// the same with no network, so nothing is fetched from a font host at runtime. They are under public/ so that
// test/assets.test.mjs's two directions still meet — every STATIC key is a file inside public/, and every file
// the pages need is in ASSET_FILES, which is what the .exe carries.
const STATIC = { '/app.js': 'text/javascript; charset=utf-8', '/roles.js': 'text/javascript; charset=utf-8', '/country.js': 'text/javascript; charset=utf-8', '/app.css': 'text/css; charset=utf-8', '/olympus.css': 'text/css; charset=utf-8', '/setup.js': 'text/javascript; charset=utf-8', '/fonts/CormorantGaramond-SemiBold.woff2': 'font/woff2', '/fonts/CormorantGaramond-Bold.woff2': 'font/woff2' };
const PAGES = { '/': 'index.html', '/index.html': 'index.html', '/setup': 'setup.html' };
// font-src is 'self' and nothing else: without it default-src 'none' refuses the two woff2 files above and the
// page falls back to a system serif with no error anywhere.
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const sameToken = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

async function readBody(req, max = 1e6) {
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > max) throw Object.assign(new Error('request too large'), { status: 413 }); chunks.push(c); }
  const text = Buffer.concat(chunks).toString('utf8');
  try { return text ? JSON.parse(text) : {}; } catch { throw Object.assign(new Error('bad JSON'), { status: 400 }); }
}

// Errors can carry a typed value in their message, so the message is never
// logged: only the kind of error and where it happened.
const logError = e => {
  const head = `${e?.name || 'Error'}: ${e?.message}`, stack = String(e?.stack || '');
  const frames = stack.startsWith(head) ? stack.slice(head.length).split('\n').slice(1, 7).join('\n') : ''; // positional: whatever the message holds is never kept
  const tag = ['code', 'syscall', 'errno'].map(k => (/^[A-Za-z0-9_-]{1,40}$/.test(String(e?.[k] ?? '')) ? ` ${k}=${e[k]}` : '')).join('');
  console.error(`helper error: ${e?.name || 'Error'}${tag}\n${frames}`);
};

// app: { status(), jobs(), job(id), settings(), saveSettings(s), refresh() }
export function createServer(app, { token = randomBytes(24).toString('base64url') } = {}) {
  let port = 0;
  const send = (res, status, body, type = 'application/json; charset=utf-8', extra = {}) => {
    res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', ...extra });
    res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
  };
  const server = http.createServer(async (req, res) => {
    try {
      const host = String(req.headers.host || '').toLowerCase();
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return send(res, 421, { error: 'wrong host' });
      const url = new URL(req.url, `http://${host}`);
      if (url.pathname === '/health') return send(res, 200, { app: 'b3spoken' }); // lets a second start find this one
      if (!url.pathname.startsWith('/api/')) {
        if (req.method !== 'GET') return send(res, 405, { error: 'method not allowed' });
        if (PAGES[url.pathname]) {
          const html = page(PAGES[url.pathname]).toString('utf8').replace('__TOKEN__', token);
          return send(res, 200, html, 'text/html; charset=utf-8', { 'content-security-policy': CSP, 'x-frame-options': 'DENY' });
        }
        if (STATIC[url.pathname]) return send(res, 200, page(url.pathname.slice(1)), STATIC[url.pathname]);
        return send(res, 404, { error: 'not found' });
      }
      if (!sameToken(req.headers['x-b3spoken-token'], token)) return send(res, 403, { error: 'missing or wrong token' });
      const origin = req.headers.origin;
      if (origin && origin !== `http://${host}`) return send(res, 403, { error: 'wrong origin' });
      const route = `${req.method} ${url.pathname}`;
      if (route === 'GET /api/status') return send(res, 200, await app.status());
      if (route === 'GET /api/jobs') {
        const p = Object.fromEntries(url.searchParams);
        // Countries are one code or a comma list ("CA,GB"); region is one code for the first country, or a JSON map
        // ({"CA":"ON","GB":""}) giving each country its own. The old ?province=BC still means Canada + that province.
        const asked = String(p.country || '').split(',').filter(c => COUNTRIES.includes(c));
        const legacy = !asked.length && PROVINCES.includes(p.province);
        const countries = legacy ? ['CA'] : asked;
        let given = {};
        try { const m = JSON.parse(p.region); if (m && typeof m === 'object' && !Array.isArray(m)) given = m; else given = { [countries[0]]: String(p.region) }; }
        catch { given = { [countries[0]]: legacy ? p.province : String(p.region || '') }; }
        const region = Object.fromEntries(countries.map(c => [c, typeof given[c] === 'string' && regionsFor(c).includes(given[c]) ? given[c] : '']));
        const country = countries.length > 1 ? countries : countries[0] || '';
        const page = queryJobs(app.jobs(), { q: String(p.q || '').slice(0, 200), country, region, remote: p.remote, source: p.source, maxAgeDays: Number(p.maxAgeDays) || DEFAULT_AGE_DAYS, offset: Math.max(0, Number(p.offset) || 0), limit: Math.max(1, Number(p.limit) || 50), sort: p.sort === 'date' ? 'date' : 'score', view: VIEWS.includes(p.view) ? p.view : '', minLabel: ['Good', 'Strong'].includes(p.minLabel) ? p.minLabel : '' });
        return send(res, 200, { ...page, jobs: page.jobs.map(j => { const r = app.reviewOf?.(j.id); return { ...j, ...(r ? { review: r } : {}) }; }), counts: viewCounts(app.jobs()) }); // AI traps are found when jobs are scored (see main.mjs)
      }
      const conM = url.pathname.match(/^\/api\/jobs\/(.+)\/contacts$/);
      if (conM && req.method === 'POST') return send(res, 200, await app.contacts(decodeURIComponent(conM[1]), { refresh: (await readBody(req)).refresh === true }));
      if (route === 'PUT /api/hunter-key') return send(res, 200, app.saveHunterKey((await readBody(req)).key));
      // The questions box: he pastes what the form asks, and gets one checked answer per question.
      const qM = url.pathname.match(/^\/api\/jobs\/(.+)\/questions$/);
      if (qM && req.method === 'POST')
        return send(res, 200, await app.answerQuestions(decodeURIComponent(qM[1]), String((await readBody(req)).text || '')));
      // One answer kept from the box, so a later paste answers that question itself.
      // An answer he chose to keep, so the same question answers itself next time.
      const kM = url.pathname.match(/^\/api\/jobs\/(.+)\/keep-answer$/);
      if (kM && req.method === 'POST') {
        const b = await readBody(req);
        return send(res, 200, app.keepAnswer(String(b.question || ''), String(b.text || '')));
      }
      const aM = url.pathname.match(/^\/api\/answers\/([A-Za-z]+)$/);
      if (aM && req.method === 'POST')
        return send(res, 200, app.saveOneAnswer(aM[1], String((await readBody(req)).value || '')));

      const revM = url.pathname.match(/^\/api\/jobs\/(.+)\/review$/);
      if (revM && req.method === 'POST') return send(res, 200, await app.review(decodeURIComponent(revM[1]), { again: (await readBody(req)).again === true }));
      const draftM = url.pathname.match(/^\/api\/jobs\/(.+)\/drafts?$/);
      if (draftM && req.method === 'POST') { const body = await readBody(req); return send(res, 200, await app.draft(decodeURIComponent(draftM[1]), String(body.kind || ''), body.values || {})); }
      if (draftM && req.method === 'GET') return send(res, 200, app.drafts(decodeURIComponent(draftM[1])));
      const prepM = url.pathname.match(/^\/api\/jobs\/(.+)\/prep$/);
      if (prepM && req.method === 'POST') return send(res, 200, await app.prep(decodeURIComponent(prepM[1])));
      const docs = url.pathname.match(/^\/api\/jobs\/(.+)\/documents(?:\/(resume|letter))?$/);
      if (docs) {
        const id = decodeURIComponent(docs[1]);
        if (req.method === 'POST' && !docs[2]) return send(res, 200, await app.makeDocuments(id));
        if (req.method === 'GET' && !docs[2]) return send(res, 200, app.documents(id) || {});
        if (req.method === 'GET') { const f = app.documentFile(id, docs[2]); return send(res, 200, f.bytes, 'application/pdf', { 'content-disposition': `attachment; filename="${f.name.replace(/[^\w .,-]/g, '_')}"` }); }
      }
      if (req.method === 'GET' && url.pathname.startsWith('/api/jobs/')) {
        const job = app.job(decodeURIComponent(url.pathname.slice('/api/jobs/'.length)));
        return job ? send(res, 200, job) : send(res, 404, { error: 'no such job' });
      }
      if (route === 'GET /api/settings') return send(res, 200, app.settings());
      if (route === 'PUT /api/settings') return send(res, 200, app.saveSettings(await readBody(req)));
      if (route === 'PUT /api/autostart') return send(res, 200, app.autostart((await readBody(req)).on));
      if (route === 'GET /api/health') return send(res, 200, await app.healthCheck());
      if (route === 'POST /api/jobbank/check') return send(res, 200, await app.checkJobBank());
      // Apply assistant. Four routes and no more: nothing here submits an application.
      // Setup panel: stored answers, the answer bank, and projects built with someone else.
      if (route === 'GET /api/answers') return send(res, 200, app.contactAnswers());
      if (route === 'PUT /api/answers') return send(res, 200, app.saveContactAnswers(await readBody(req)));
      if (route === 'POST /api/bank/seed') return send(res, 200, app.seedLetters(await readBody(req, 40e6)));
      if (route === 'GET /api/bank/review') return send(res, 200, app.bankReview());
      if (route === 'POST /api/bank/approve') return send(res, 200, app.approveBank(await readBody(req)));
      if (route === 'GET /api/shared') return send(res, 200, app.sharedProjects());
      if (route === 'PUT /api/shared') return send(res, 200, app.saveSharedProjects(await readBody(req)));
      if (route === 'POST /api/refresh') { const r = app.refresh(); r.catch?.(() => {}); return send(res, 202, { started: true }); }
      // Import from the old Job Hunt Kit
      if (route === 'GET /api/kit/find') return send(res, 200, { found: app.findKits() });
      if (route === 'POST /api/kit/import') return send(res, 200, app.importKit((await readBody(req)).dir));
      // Updates
      if (route === 'GET /api/update') return send(res, 200, await app.checkUpdate(url.searchParams.get('force') === '1'));
      if (route === 'POST /api/update/install') return send(res, 200, await app.installUpdate());
      // One-click AI setup
      if (route === 'POST /api/ai/install') return send(res, 202, app.aiInstall((await readBody(req)).provider));
      if (route === 'GET /api/ai/install') return send(res, 200, app.aiInstallStatus());
      if (route === 'POST /api/ai/signin') return send(res, 200, app.aiSignIn((await readBody(req)).provider));
      if (route === 'POST /api/ai/test') return send(res, 200, await app.aiTest((await readBody(req)).provider));
      if (route === 'POST /api/ai/detect') return send(res, 200, await app.aiDetect());
      // Board: tracker, pasted links, documents already made.
      if (route === 'GET /api/tracker') return send(res, 200, { entries: app.tracker(), due: app.dueCount(), documents: app.documentIndex() });
      if (req.method === 'PUT' && url.pathname.startsWith('/api/tracker/')) return send(res, 200, app.track(decodeURIComponent(url.pathname.slice('/api/tracker/'.length)), await readBody(req)));
      if (route === 'POST /api/paste') { const r = await app.paste(String((await readBody(req)).url || '').slice(0, 2000)); return send(res, 200, r); }
      // Onboarding: resume, library, roles and answers.
      if (route === 'POST /api/resume') return send(res, 200, app.uploadResume(await readBody(req, 15e6)));
      if (route === 'POST /api/resume/ai') { const b = await readBody(req, 4e6); return send(res, 200, await app.resumeWithAi(b.provider, b.answers)); }
      if (route === 'GET /api/resume/chrome-plan') return send(res, 200, app.chromeReadPlan());
      if (route === 'GET /api/library') return send(res, 200, app.library() || {});
      if (req.method === 'PUT' && url.pathname.startsWith('/api/library/bullets/')) return send(res, 200, app.updateBullet(decodeURIComponent(url.pathname.slice('/api/library/bullets/'.length)), await readBody(req)));
      if (route === 'POST /api/roles/check') return send(res, 200, app.checkRole((await readBody(req)).target));
      if (route === 'GET /api/career') return send(res, 200, app.careerSaved() || {});
      if (route === 'POST /api/career') return send(res, 200, await app.career({ again: (await readBody(req)).again === true }));
      if (route === 'PUT /api/roles') return send(res, 200, app.saveRoles(await readBody(req)));
      // What the setup page and the board's filters need to know about each country this build can search.
      if (route === 'GET /api/countries') return send(res, 200, countriesPayload());
      if (route === 'GET /api/profile') return send(res, 200, app.profile());
      if (route === 'PUT /api/profile') return send(res, 200, app.saveProfile(await readBody(req)));
      return send(res, 404, { error: 'not found' });
    } catch (e) {
      send(res, e.status || 500, { error: e.status ? e.message : 'something went wrong in the helper' });
      if (!e.status) logError(e);
    }
  });
  return {
    server, token,
    listen(wanted = 4747) {
      return new Promise((resolve, reject) => {
        const tryPort = p => {
          server.once('error', e => (e.code === 'EADDRINUSE' && p !== 0 ? tryPort(p === wanted + 9 ? 0 : p + 1) : reject(e)));
          server.listen(p, '127.0.0.1', () => { port = server.address().port; resolve(port); });
        };
        tryPort(wanted);
      });
    },
    close: () => new Promise(r => server.close(r)),
    get port() { return port; },
  };
}
