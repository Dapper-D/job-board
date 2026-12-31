// Dev-only browser check for the job board. Run by hand: node scripts/board-ui-check.mjs. Starts the real helper on a
// temporary data folder with a seeded job pool and drives / in Playwright. Never imported by shipped code.
// Needs Playwright (PLAYWRIGHT_PATH or global).
import { makeJob } from '../src/scan/job.mjs';
import { seedPool, startHarness } from './lib/ui-harness.mjs';

const daysAgo = n => new Date(Date.now() - n * 864e5).toISOString();
const job = (id, company, title, location, extra = {}) => makeJob({
  source: 'greenhouse', company, nativeId: id, title, location, postedAt: daysAgo(1),
  url: `https://boards.greenhouse.io/${company.toLowerCase()}/jobs/${id}`,
  description: 'Build and test software with JavaScript and SQL. Work with a small team.', ...extra,
});
const jobs = [
  job(1, 'Acme', 'Software Developer', 'Vancouver, BC'),
  job(2, 'Borealis', 'Security Analyst', 'Toronto, ON'),
  job(3, 'Cedar', 'Data Analyst', 'Calgary, AB'),
  job(4, 'Delta', 'Support Engineer', 'Winnipeg, MB'),
  job(5, 'Elm', 'Web Developer', 'Halifax, NS'),
  job(6, 'Fjord', 'Cloud Engineer', 'Montreal, QC'),
  job(7, 'Granite', 'QA Engineer', 'London, United Kingdom'),
  job(8, 'Harbour', 'Systems Administrator', 'Manchester, United Kingdom'),
  job(9, 'Iris', 'Backend Developer', 'Edinburgh, United Kingdom'),
  job(10, 'Juniper', 'Network Technician', 'Bristol, United Kingdom'),
  job(11, 'Kestrel', 'Platform Developer', 'Remote - Canada'),
  // No posting date: the pool's first-seen date is what keeps it on the board.
  { ...job(12, 'Larch', 'IT Specialist', 'Ottawa, ON', { postedAt: null }), firstSeen: daysAgo(1) },
];

const { app, base, dir, page, ok, done, allowConsoleErrors } = await startHarness({ jobs });

// Waits for something in the page; a timeout is a failed assertion, not a crashed check.
const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 8000 }).then(() => true, () => false);
const rowsAre = n => until(want => document.querySelectorAll('#list li.job').length === want, n);
const countIs = text => until(want => document.getElementById('count').textContent === want, text);
const tab = view => page.click(`.tabs button[data-view="${view}"]`);
const titles = () => page.locator('#list li.job h2').allTextContents();
const BOARD_FILTERS = ['#countries', '#regions', '#remote', '#minLabel', '#age'];
const visible = async ids => Promise.all(ids.map(id => page.locator(id).isVisible()));
// The router: which containers are on screen, and a move to another one.
const shownViews = () => page.evaluate(() => [...document.querySelectorAll('.view')].filter(v => v.checkVisibility()).map(v => v.id).join());
const go = async (hash, id = hash.slice(1)) => {
  await page.evaluate(h => { location.hash = h; }, hash);
  return until(want => [...document.querySelectorAll('.view')].filter(v => !v.hidden).map(v => v.id).join() === want, id);
};
// The list is on Job Matches; the default route is the dashboard.
const openMatches = async () => { await page.goto(`${base}/`); await go('#matches'); };
// The figures tiles, label -> [value, the words under it], and the titles on the dashboard's rows. The three
// parts are read by class, never by their position in the tile: which of them comes first is the design's
// business, and reading them by index had the dashboard leading with a label where the mockup leads with the
// number. Each part is still required to be there — a missing one reads as undefined and fails.
const figures = () => page.locator('#dashboard .figure').evaluateAll(lis => Object.fromEntries(lis.map(li => {
  const at = cls => li.querySelector(cls)?.textContent;
  return [at('.figure-label'), [at('.figure-value'), at('.figure-note')]];
})));
const figuresAre = want => until(w => [...document.querySelectorAll('#dashboard .figure')]
  .map(li => `${li.querySelector('.figure-label')?.textContent}=${li.querySelector('.figure-value')?.textContent}`)
  .join() === w, want);
const dashTitles = () => page.locator('#dashboard .dash-row h2').allTextContents();
const listTotal = () => page.evaluate(async () => (await api(`/api/jobs?${query('', 0, 1)}`)).total);
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
// The dashboard is on screen and has something on it. What that is belongs to the dashboard, not to the router.
const dashboardFilled = () => page.evaluate(() => {
  const d = document.getElementById('dashboard');
  return d.checkVisibility() && d.innerText.trim() !== '';
});
// A direct load is settled once the router has run and the first load has written the count.
const loaded = () => until(() => document.getElementById('count').textContent !== '');
const hiddenAbove = () => page.evaluate(() => ['skel', 'count'].filter(id => {
  const parent = document.getElementById(id).parentElement;
  return parent.closest('[hidden]') || parent.closest('.view');
}).join());

// Contrast. Everything a person reads has to clear 4.5:1 against what is actually painted behind it. The December
// audit found an Apply button at 2.49:1 and nothing in the repository would have caught it; this is what catches it
// now. The measured ratio is printed whether the assertion passes or fails, so a value that only just clears is
// visible rather than hidden behind an "ok". Backgrounds are composited up the ancestors with their alpha.
//
// TWO LIMITS, BOTH DELIBERATE. Read them before trusting a number here.
//
// 1. No gradient is sampled: only background-color is read. Where a surface carries a gradient, olympus.css
//    declares its background-color as that gradient's DARKEST stop, which makes the measurement the worst case
//    *only for dark text on a light surface* — .apply (#bd9949, the dark end of the gilding) and .crest
//    (--oly-marble-dim, the shaded end of the stone). Darkening the ground is the worst case there.
//    For LIGHT text on a DARK surface the relation inverts: the darkest stop is the BEST case, and a gradient
//    that lightens the surface is not seen at all. .job carries a rgba(237, 232, 218, .045) wash across its top
//    90px, so the real colour under a title is #202637, not the #161d2f printed below — 12.31:1 against the
//    13.71:1 this prints. Enormous margin either way, so nothing is breached today; but a surface where light
//    text sits on a lightening gradient could pass here and fail in front of a person. If one is added, give it
//    a background-color at the LIGHTEST stop instead, or sample the painted pixel.
// 2. behind() walks ancestors' background-color and nothing else, so a background-image on an ancestor is
//    invisible to it. The one that matters is the rail: the fluted column is three SVG layers over the wall's
//    own veining and gradient, all of them background-images on #rail, and none of them is read here. The rail
//    is measured against --oly-panel (#161d2f) while what is actually painted is darker (#0c1523 to #070c15),
//    so the printed ratio is the pessimistic one for the rail's light labels — except over the column itself.
//    The shaft is 56px wide at the LEFT edge and the items begin at 41px, so a label does cross its lit side on
//    purpose: that side tops out at #36383f, where #ccd5e1 is 7.9:1, which is why the column is drawn in dark
//    granite rather than the white marble it was. Repaint the column lighter, or move the rail's left padding,
//    and read the rail with your eyes, because nothing here will tell you.
const AA = 4.5;
const measure = (pairs) => page.evaluate((wanted) => {
  const chan = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const lum = ([r, g, b]) => 0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b);
  const parse = (s) => { const n = (s.match(/[\d.]+/g) || []).map(Number); return n.length < 3 ? null : [n[0], n[1], n[2], n.length > 3 ? n[3] : 1]; };
  const over = (top, under) => top.slice(0, 3).map((c, i) => c * top[3] + under[i] * (1 - top[3]));
  // What is behind the element: every ancestor's background colour, composited from the first opaque one up.
  const behind = (el) => {
    const stack = [];
    for (let n = el.parentElement; n; n = n.parentElement) {
      const c = parse(getComputedStyle(n).backgroundColor);
      if (c && c[3] > 0) { stack.push(c); if (c[3] === 1) break; }
    }
    return stack.reverse().reduce((under, c) => over(c, under), [255, 255, 255]);
  };
  const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  return wanted.map(([name, sel]) => {
    const el = document.querySelector(sel);
    if (!el) return { name, missing: true };
    const cs = getComputedStyle(el);
    const own = parse(cs.backgroundColor);
    const under = behind(el);
    const bg = own && own[3] > 0 ? over(own, under) : under;
    const fg = over(parse(cs.color), bg);
    const hex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
    return { name, ratio: ratio(fg, bg), fg: hex(fg), bg: hex(bg) };
  });
}, pairs);
// The fit ring's medallion. Its edge is a box-shadow rim, not a fill difference: the disc used to be filled
// with the card's own colour at 1.04:1, so the edge vanished and only the arc said a ring was there. A rim is
// easy to delete by accident and nothing above would notice, so it is measured here against the card behind it.
// 3:1 is the floor for a boundary a person has to see but does not read, and the rim is drawn inside the disc,
// so what is compared is the rim as painted against the card as painted.
const ringRim = () => page.evaluate(() => {
  const chan = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const lum = ([r, g, b]) => 0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b);
  const parse = (s) => { const n = (s.match(/[\d.]+/g) || []).map(Number); return n.length < 3 ? null : [n[0], n[1], n[2], n.length > 3 ? n[3] : 1]; };
  const over = (top, under) => top.slice(0, 3).map((c, i) => c * top[3] + under[i] * (1 - top[3]));
  const disc = document.querySelector('#list li.job .fit-disc');
  if (!disc) return { missing: true };
  // The rim is the first inset layer of the disc's box-shadow: "inset 0 0 0 1px <colour>" in any order.
  const inset = (getComputedStyle(disc).boxShadow || '').split(/,(?![^(]*\))/).map((s) => s.trim()).filter((s) => s.includes('inset'));
  const spread = inset.find((s) => /\b0px 0px 0px 1px\b/.test(s));
  const card = parse(getComputedStyle(disc.closest('.job')).backgroundColor);
  // The colour has to be cut out of the layer first: the offsets are numbers too, and parse() takes the first
  // three it finds, which would read "0px" as the alpha and make the rim come out as the card.
  const colour = spread && parse((spread.match(/rgba?\([^)]*\)/) || [])[0] || '');
  if (!colour || !card) return { none: true, shadow: getComputedStyle(disc).boxShadow };
  const rim = over(colour, card);
  const [hi, lo] = [lum(rim), lum(card.slice(0, 3))].sort((x, y) => y - x);
  const hex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
  return { ratio: (hi + 0.05) / (lo + 0.05), rim: hex(rim), card: hex(card.slice(0, 3)) };
});
const contrastOk = async (pairs) => {
  for (const r of await measure(pairs)) {
    if (r.missing) { ok(false, `contrast: ${r.name} — nothing on the page matches it`); continue; }
    ok(r.ratio >= AA, `contrast: ${r.name} is ${r.ratio.toFixed(2)}:1 (${r.fg} on ${r.bg}, needs ${AA})`);
  }
};

// Made-up answers for the four buttons that would need an AI or the network: only enough to draw the panel.
const stubs = {
  documents: { files: { resume: 'fake-resume.pdf', letter: 'fake-letter.pdf' } },
  prep: { items: [], ask: ['FAKE question'] },
  contacts: { contacts: [], domain: '', hunter: false, draft: { subject: 'FAKE', body: 'FAKE' } },
  review: { call: 'Apply', techScore: 1, fitScore: 1, summary: 'FAKE', requirements: [], gaps: [], leadWith: [], eligibility: '', at: daysAgo(0) },
};
const stubFeatures = async () => { for (const [path, json] of Object.entries(stubs)) await page.route(`**/api/jobs/*/${path}`, r => r.fulfill({ json })); };
const unstubFeatures = async () => { for (const path of Object.keys(stubs)) await page.unroute(`**/api/jobs/*/${path}`); };
// Every button on a card in the list, and what each one opens.
async function cardEntryPoints(first) {
  await stubFeatures();
  const shows = target => target.waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false);
  const heading = name => first.getByRole('heading', { name });
  for (const [name, opens] of [
    ['Make my resume and cover letter', ['Download both', 'Resume PDF', 'Cover letter PDF'].map(n => first.getByRole('button', { name: n, exact: true }))],
    ['Interview prep', [heading('Questions to ask them')]],
    ['Recruiter contacts', [heading('Who to contact')]],
    ['Get an AI review now', [heading(/Your AI.s read/)]],
    ['Writing help', [heading('Writing help (uses your AI)'), first.getByRole('button', { name: 'LinkedIn note', exact: true })]],
    ['Answer their questions', [first.getByRole('textbox', { name: 'The questions this application asks' }), first.getByRole('button', { name: 'Answer these', exact: true })]],
    ['Track this', [first.getByRole('combobox', { name: 'Status' }), first.getByLabel('Follow up on'), first.locator('details.notes > summary')]],
  ]) {
    const button = first.getByRole('button', { name, exact: true });
    const there = await button.isVisible();
    ok(there, `first card has the button "${name}"`);
    if (!there) continue;
    await button.click();
    let opened = true;
    for (const target of opens) opened = await shows(target) && opened;
    ok(opened, `"${name}" opens what it should`);
  }
  // The two panels whose fetches are shared: each button settles back to its own label, and the panel can ask again.
  for (const name of ['Interview prep', 'Recruiter contacts']) {
    const button = first.getByRole('button', { name, exact: true });
    ok(await button.isVisible() && await button.isEnabled(), `"${name}" returns to its resting label`);
  }
  const asked = page.waitForRequest('**/api/jobs/*/contacts', { timeout: 5000 }).then(r => r.postDataJSON(), () => null);
  await first.getByRole('button', { name: 'Look again', exact: true }).click();
  ok((await asked)?.refresh === true, '"Look again" asks for the contacts afresh');
  await unstubFeatures();
}

try {
  app.saveProfile({ ...app.profile(), countries: [{ code: 'CA', mode: 'any' }, { code: 'GB', mode: 'any' }] });
  await openMatches();

  // every seeded job, before anything is tracked
  ok(await rowsAre(12), 'the list renders twelve rows');
  ok(await countIs('12 jobs'), '#count reports twelve');
  ok(new URL(page.url()).pathname === '/', 'a finished profile stays on the board');
  ok((await titles()).includes('IT Specialist'), 'the job with no posting date is listed');

  await page.fill('#q', 'analyst');
  ok(await rowsAre(2) && await countIs('2 jobs'), 'typing in the search narrows the list');
  ok((await titles()).sort().join('|') === 'Data Analyst|Security Analyst', 'to the jobs that match');
  await page.fill('#q', '');
  ok(await rowsAre(12), 'clearing the search brings them back');

  // the first card: its way to apply, and every button and what it opens
  const first = page.locator('#list li.job').first();
  const firstId = await first.getAttribute('data-job');
  const own = jobs.find(j => j.id === firstId);
  ok(await first.locator('h2').textContent() === own.title, 'first card shows its title');
  const facts = await first.locator('.meta span').allTextContents();
  ok(facts.includes(own.company) && facts.includes(own.location), 'and its employer and location');
  const apply = first.locator('a.apply');
  ok(await apply.isVisible() && await apply.textContent() === 'Apply on their site' && await apply.getAttribute('href') === own.applyUrl, 'first card links to its own job to apply');

  await cardEntryPoints(first);

  // two tracked: one applied with its follow-up still to come, one applied with it overdue
  app.track(jobs[0].id, { status: 'applied' });
  app.track(jobs[1].id, { status: 'applied', followUp: daysAgo(3).slice(0, 10) });
  await openMatches();
  ok(await rowsAre(10) && await countIs('10 jobs'), 'tracked jobs leave To apply: ten rows are left');
  // The contrast floor, on the board and then on the dashboard. One job is given a score, an AI's fit and a pay
  // figure for the length of this pass, so the ring, the match label and the pay all have something to measure.
  await page.route('**/api/jobs?*', async route => {
    const json = await (await route.fetch()).json();
    Object.assign(json.jobs[0] || {}, {
      salary: '$100,000 – $120,000 a year',
      match: { label: 'Strong', score: 82, pay: { low: 100000, high: 120000, unit: 'year', currency: 'CAD' } },
      review: { call: 'Apply', techScore: 9, fitScore: 8, summary: 'FAKE summary', requirements: [], gaps: [], leadWith: ['FAKE'], eligibility: '', at: daysAgo(0) },
    });
    await route.fulfill({ json });
  });
  await openMatches();
  ok(await rowsAre(10), 'the scored job is on the board for the contrast pass');
  await contrastOk([
    ["a job title", "#list li.job h2"],
    ["a job's employer and location line", "#list li.job .meta"],
    ["a job's pay", "#list li.job .meta .pay"],
    ["a job's snippet", "#list li.job .snippet"],
    ["the Apply button", "#list li.job a.apply"],
    ["a card button", "#list li.job .row button"],
    ["the match label", "#list li.job .score"],
    ["the fit ring's figure", "#list li.job .fit-figure b"],
    ["the fit ring's scale", "#list li.job .fit-figure small"],
    ["the employer crest's initial", "#list li.job .crest"],
    ["a rail item", '#rail a:not([aria-current])'],
    ["the rail's current item", '#rail a[aria-current="page"]'],
    ["the status line", "#status"],
    ["the count line", "#count"],
    ["a filter control", "#remote"],
    ["the search box's placeholder row", "#q"],
    ["the footer", "footer"],
    ["the key's explanation", "#key p"],
  ]);
  await page.goto(`${base}/`);
  ok(await until(() => document.querySelectorAll("#dashboard .figure").length > 0), "the dashboard has drawn its figures");
  await contrastOk([
    ["a dashboard figure's label", "#dashboard .figure-label"],
    ["a dashboard figure's value", "#dashboard .figure-value"],
    ["a dashboard figure's note", "#dashboard .figure-note"],
    ["the dashboard's section heading", "#dashboard .dash-bar h2"],
    ["the View All link", "#dashboard .view-all"],
    ["a dashboard row's title", "#dashboard .dash-row h2"],
    ["the rail's current item on the dashboard", '#rail a[aria-current="page"]'],
  ]);

  // The serif the identity is set in ships as a file and is served by the helper. The mockup linked Google
  // Fonts; the app may not fetch anything at runtime, so the two weights are vendored. The page's CSP is
  // default-src 'none', and without font-src 'self' the browser refuses the woff2 silently and everything falls
  // back to a system serif that looks nearly right — which is why the loaded face is asserted, not eyeballed.
  const face = await page.evaluate(async () => {
    await document.fonts.ready;
    return {
      loaded: [...document.fonts].filter(f => f.status === 'loaded').map(f => `${f.family} ${f.weight}`).join(', '),
      bold: document.fonts.check('700 20px "Cormorant Garamond"'),
      semi: document.fonts.check('600 15px "Cormorant Garamond"'),
      asked: getComputedStyle(document.querySelector('#list li.job h2')).fontFamily,
    };
  });
  ok(face.bold && face.semi, `both Cormorant weights are loaded, not the fallback serif (${face.loaded || 'nothing loaded'})`);
  ok(/^"Cormorant Garamond"/.test(face.asked), `a job title asks for Cormorant first (${face.asked})`);
  for (const f of ['CormorantGaramond-SemiBold.woff2', 'CormorantGaramond-Bold.woff2']) {
    const r = await page.request.get(`${base}/fonts/${f}`);
    ok(r.status() === 200 && r.headers()['content-type'] === 'font/woff2', `/fonts/${f} is served as a font (${r.status()} ${r.headers()['content-type']})`);
  }

  // Figures. Cormorant's default numerals are oldstyle, which drops the 3 in B3spoken below the baseline and
  // turns a version or a score into text figures. Every serif run that can hold a digit asks for lining ones;
  // this pins the ones a person reads as a name or as a quantity, because the fix looks fine in the source and
  // wrong on the screen.
  await page.goto(`${base}/`);
  await until(() => document.querySelectorAll('#dashboard .figure').length > 0);
  const numerals = await page.evaluate(() => Object.fromEntries(
    [['the name', '.brand'], ['the rail wordmark', '#rail .mark b'], ['the version tag', '#version'],
     ['a tile value', '#dashboard .figure-value'], ['a plate initial', '#dashboard .crest']]
      .map(([name, sel]) => [name, document.querySelector(sel) ? getComputedStyle(document.querySelector(sel)).fontVariantNumeric : 'missing'])));
  for (const [name, got] of Object.entries(numerals)) ok(/lining-nums/.test(got), `${name} asks for lining figures (${got})`);

  // The tile leads with its number. The check reads the three parts by class, so this is a design decision
  // asserted on purpose rather than one the helpers happened to freeze.
  ok(await page.locator('#dashboard .figure').first().evaluate(li => [...li.children].map(k => k.className).join() === 'figure-value,figure-label,figure-note'),
    `a tile is the number, then its name, then the note (${await page.locator('#dashboard .figure').first().evaluate(li => [...li.children].map(k => k.className).join())})`);

  // The sigil at the head of the rail: the mockup's wreath with the temple in it, and the wordmark under it.
  const mark = await page.evaluate(() => {
    const m = document.querySelector('#rail .mark');
    if (!m) return { missing: true };
    const sig = m.querySelector('.sigil');
    return { word: m.querySelector('b')?.textContent, drawn: (getComputedStyle(sig).backgroundImage.match(/url\("data:image/g) || []).length, hidden: m.getAttribute('aria-hidden') };
  });
  ok(!mark.missing && mark.word === 'B3spoken' && mark.drawn === 2 && mark.hidden === 'true',
    `the rail carries the sigil and the wordmark, and does not read it out twice (${JSON.stringify(mark)})`);

  // The greeting. With nothing stored it greets him without a name; with the first name he gave setup it uses
  // that and nothing else. On a build with one user, a placeholder or somebody else's name is worse than none.
  const greeting = () => page.locator('#dashboardTitle').textContent();
  ok(await until(() => document.getElementById('dashboardTitle').textContent === 'Welcome back!'),
    `with no name stored the dashboard greets him without one (${await greeting()})`);
  app.saveContactAnswers({ firstName: 'Jordan' });
  await page.goto(`${base}/`);
  ok(await until(() => document.getElementById('dashboardTitle').textContent === 'Welcome back, Jordan!'),
    `and by the name setup holds when there is one (${await greeting()})`);
  app.saveContactAnswers({ firstName: '' });
  await page.goto(`${base}/`);
  ok(await until(() => document.getElementById('dashboardTitle').textContent === 'Welcome back!'),
    `and back to the nameless greeting when it is cleared (${await greeting()})`);
  await openMatches();
  ok(await rowsAre(10), 'the board comes back after the greeting pass');

  // One palette, not two. app.css ships a light theme with its own dark media query; olympus.css redefines the
  // same tokens on :root, so Olympus is what shows whatever the system is set to. color-scheme says so on :root
  // rather than on #rail, so a person whose system is in light mode gets dark native selects and scrollbars on
  // the dark page instead of light ones.
  await page.emulateMedia({ colorScheme: 'light' });
  const theme = await page.evaluate(() => ({
    scheme: getComputedStyle(document.documentElement).colorScheme,
    page: getComputedStyle(document.body).backgroundColor,
    card: getComputedStyle(document.querySelector('#list li.job')).backgroundColor,
  }));
  ok(theme.scheme === 'dark', `:root declares the colour scheme, so native controls follow the page (${theme.scheme})`);
  ok(theme.page === 'rgb(13, 18, 32)' && theme.card === 'rgb(22, 29, 47)', `with the system in light mode the board is still the Olympus ground (page ${theme.page}, card ${theme.card})`);
  await contrastOk([['a job title with the system in light mode', '#list li.job h2'], ['the Apply button with the system in light mode', '#list li.job a.apply']]);
  await page.emulateMedia({ colorScheme: null });

  // The reduced-motion guard still reaches everything; the identity added no animation that escapes it.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const slowest = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('#rail a, #list li.job, .apply, .crest, .skel')]
    .flatMap(e => [getComputedStyle(e).transitionDuration, getComputedStyle(e).animationDuration])
    .flatMap(d => d.split(',')).map(d => parseFloat(d) * (d.includes('ms') ? 1 : 1000))));
  ok(slowest <= 0.01, `with reduced motion asked for, the longest transition or animation is ${slowest}ms`);
  await page.emulateMedia({ reducedMotion: null });

  const rim = await ringRim();
  if (rim.missing) ok(false, 'the fit ring: no medallion on the board to measure');
  else if (rim.none) ok(false, `the fit ring's medallion has no rim of its own (${rim.shadow})`);
  else ok(rim.ratio >= 3, `the fit ring's medallion has an edge of its own at ${rim.ratio.toFixed(2)}:1 against the card (${rim.rim} on ${rim.card}, needs 3) — without it the disc is the card's colour at 1.04:1 and only the arc shows`);

  await page.unroute('**/api/jobs?*');
  await openMatches();
  ok(await rowsAre(10), 'the board comes back after the contrast pass');

  ok((await visible(BOARD_FILTERS)).every(Boolean), 'the board shows its own filters');

  await go('#tracked');
  // Tracked opens on Applied. Its old default, To apply, is the untracked list that Job Matches already shows, so
  // two rail items landed on the same list and Tracked opened on nothing he had tracked.
  ok(await page.locator('.tabs button.on').getAttribute('data-view') === 'applied' && await rowsAre(2),
    `Tracked opens on Applied (${await page.locator('.tabs button.on').getAttribute('data-view')})`);
  await tab('applied');
  ok(await rowsAre(2) && await countIs('2 jobs'), 'the Applied tab shows the two applied jobs');
  ok((await titles()).sort().join('|') === 'Security Analyst|Software Developer', 'and they are the ones that were tracked');
  ok((await visible(BOARD_FILTERS)).every(v => !v), 'the board filters are hidden on a tracked tab');
  ok((await visible(['#q', '#sort'])).every(Boolean), 'search and sort stay visible there');

  await tab('due');
  ok(await rowsAre(1) && await countIs('1 job'), 'the Follow-ups tab loads the one that is due');
  ok((await titles()).join() === 'Security Analyst', 'and it is the overdue one');

  await tab('');
  ok(await rowsAre(10) && (await visible(BOARD_FILTERS)).every(Boolean), 'back on To apply the rows and filters return');

  // all seven tracked tabs, each with its badge and its own list: one job in each of the other four statuses for now
  const others = ['interview', 'offer', 'rejected', 'not-interested'];
  others.forEach((status, i) => app.track(jobs[2 + i].id, { status }));
  await page.goto(`${base}/`); // a fresh load, so the badges are counted again
  await rowsAre(6);
  await go('#tracked');
  const tabs = page.getByRole('navigation', { name: 'Views', exact: true }).getByRole('button');
  const tabText = () => tabs.evaluateAll(bs => bs.map(b => b.textContent.replace(/\s+/g, ' ').trim()).join('|'));
  const wantTabs = 'To apply (6)|Applied (2)|Interview (1)|Offer (1)|Rejected (1)|Not interested (1)|Follow-ups (1)';
  ok(await until(want => [...document.querySelectorAll('.tabs button')].map(b => b.textContent.replace(/\s+/g, ' ').trim()).join('|') === want, wantTabs), `the seven tracked tabs are there with their badges (${await tabText()})`);
  ok((await Promise.all((await tabs.all()).map(t => t.isVisible()))).every(Boolean), 'and all seven are on screen');
  ok(await page.locator('#dueCount').textContent() === '(1)', '#dueCount reports the one that is due');
  for (const [i, status] of others.entries()) {
    await tab(status);
    // by title: the tab before it had one row too
    ok(await until(want => [...document.querySelectorAll('#list li.job h2')].map(h => h.textContent).join() === want, jobs[2 + i].title), `the ${status} tab lists its own job`);
  }
  for (let i = 0; i < others.length; i++) app.track(jobs[2 + i].id, { status: '' });
  await tab('');

  // the rail: every section by name, the current one marked
  await page.goto(`${base}/`);
  await rowsAre(10);
  const rail = page.getByRole('navigation', { name: 'Sections', exact: true });
  const sections = ['Dashboard', 'Job Matches', 'Tracked', 'Follow-Ups', 'Resume & Cover Letter', 'Interview Prep', 'Contacts', 'Settings'];
  // Follow-Ups carries the number due, so a rail item is matched by its name with an optional count after it.
  const esc = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const link = name => rail.getByRole('link', { name: new RegExp(`^${esc(name)}( \\(\\d+\\))?$`) });
  const railNames = () => rail.getByRole('link').allTextContents().then(t => t.map(x => x.replace(/\s*\(\d+\)$/, '')));
  const current = () => page.locator('#rail [aria-current]').evaluateAll(els => els.map(e => `${e.textContent}:${e.getAttribute('aria-current')}`).join());
  ok(await railNames().then(t => t.join('|') === sections.join('|')), `the rail lists the eight sections in order (${await railNames().then(t => t.join('|'))})`);
  for (const name of sections) ok(await link(name).isVisible(), `the rail has a link called "${name}"`);
  if (!await link('Interview Prep').count()) throw new Error('no rail');
  ok(await current() === 'Dashboard:page', 'Dashboard is marked as the current page');

  // The number of follow-ups due, on the rail: the tab badge for it is inside Tracked, two clicks from here, and
  // a due follow-up he does not see is a lost thread.
  const railDue = () => page.locator('#rail a[href="#followups"]').innerText().then(t => t.replace(/\s+/g, ' ').trim());
  const railDueIs = want => until(w => document.querySelector('#rail a[href="#followups"]').textContent.replace(/\s+/g, ' ').trim() === w, want);
  ok(await railDueIs('Follow-Ups (1)'), `the rail's Follow-Ups carries the number due (${await railDue()})`);
  // and it follows the tracker, with no reload: a follow-up set on a card, then taken off again
  await go('#matches');
  await rowsAre(10);
  const tracking = page.locator('#list li.job').first();
  await tracking.getByRole('button', { name: 'Track this', exact: true }).click();
  await tracking.getByLabel('Follow up on').fill(new Date().toISOString().slice(0, 10));
  ok(await railDueIs('Follow-Ups (2)'), `a follow-up set on a card raises the rail's count at once (${await railDue()})`);
  await tracking.getByLabel('Follow up on').fill('');
  ok(await railDueIs('Follow-Ups (1)'), `and clearing it puts the count back (${await railDue()})`);
  await page.goto(`${base}/`);
  await rowsAre(10);
  await link('Interview Prep').click();
  ok(await until(() => location.hash === '#prep' && !document.getElementById('prep').hidden) && await current() === 'Interview Prep:page', 'clicking Interview Prep moves to #prep and marks it alone');
  await link('Settings').focus();
  await page.keyboard.press('Enter');
  ok(await until(() => !document.getElementById('settings').hidden) && await current() === 'Settings:page', 'the rail works by keyboard too');
  await page.keyboard.press('Tab');
  ok(await page.evaluate(() => !!document.activeElement.closest('#settings')), 'and the next Tab goes into the view it opened');
  await go('#nonsense', 'dashboard');
  ok(await current() === 'Dashboard:page', 'an unknown hash marks Dashboard');
  ok(await page.locator('#rail').evaluate(n => getComputedStyle(n).colorScheme) === 'dark', 'the rail asks for dark native controls');
  const boxes = () => page.evaluate(() => Object.fromEntries(['#rail', 'header', 'main'].map(q => [q, document.querySelector(q).getBoundingClientRect().toJSON()])));
  let box = await boxes();
  ok(box['#rail'].right <= box.main.left && box['#rail'].right <= box.header.left, 'on a wide window the rail is a column beside the page');
  await go('#matches');
  await page.setViewportSize({ width: 1100, height: 600 });
  await page.evaluate(() => scrollTo(0, 900));
  box = await boxes();
  ok(await page.evaluate(() => scrollY) > 0 && box['#rail'].top === 0 && box.header.top === 0, 'scrolled down the list, the rail and the header stay in place');
  await page.evaluate(() => scrollTo(0, 0));

  // narrow: one row along the top that scrolls sideways itself, never the page
  const pageOver = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const oneRow = () => page.locator('#rail a').evaluateAll(as => new Set(as.map(a => Math.round(a.getBoundingClientRect().top))).size === 1);
  for (const width of [900, 880, 560, 400]) {
    await page.setViewportSize({ width, height: 900 });
    for (const hash of ['#dashboard', '#matches', '#tracked', '#followups', '#docs', '#settings']) {
      await go(hash);
      const px = await pageOver();
      ok(px <= 0, `no horizontal page scroll at ${width}px on ${hash} (${px}px over)`);
    }
    if (width === 900) continue;
    box = await boxes();
    ok(await oneRow() && box['#rail'].bottom <= box.header.top && await page.locator('#rail').evaluate(n => getComputedStyle(n).overflowX) === 'auto', `at ${width}px the rail is a horizontal scroller above the header`);
  }
  // at 400px the last link starts off to the side; opening its page brings it into sight
  await page.goto('about:blank');
  await page.goto(`${base}/#settings`);
  await until(() => !document.getElementById('settings').hidden);
  ok(await until(() => {
    const r = document.getElementById('rail'), a = r.querySelector('[aria-current]')?.getBoundingClientRect(), b = r.getBoundingClientRect();
    return r.scrollWidth > r.clientWidth && a && a.left >= b.left && a.right <= b.right;
  }), 'at 400px the current section is scrolled into view in the rail');
  await page.setViewportSize({ width: 1100, height: 1400 });

  // A start that fails: the rail is drawn before the first fetch, so the one state in which he needs the setup
  // page is not the one state in which he cannot reach it. Without this, an error line sits over an empty
  // Dashboard with no link to anywhere.
  allowConsoleErrors(true);
  await page.route('**/api/countries', r => r.abort());
  await page.goto('about:blank');
  await page.goto(`${base}/`);
  ok(await until(() => /isn.t answering/.test(document.getElementById('status').textContent)), 'when a fetch at startup fails the board says so');
  ok(await page.locator('#rail a').count() === sections.length, `and the rail still has its ${sections.length} links (${await page.locator('#rail a').count()})`);
  ok(await page.evaluate(() => document.querySelector('main').classList.contains('no-board')), 'with no bare filter row and list left under the error');
  await link('Settings').click();
  ok(await until(() => !document.getElementById('settings').hidden && document.getElementById('dashboard').hidden), 'Settings is still one click away');
  ok(await page.locator('#settings').getByRole('link', { name: 'Edit setup', exact: true }).isVisible(), 'and the link to the setup page is on it');
  await page.unroute('**/api/countries');
  allowConsoleErrors(false);

  // the router
  await page.goto(`${base}/`);
  ok(await loaded() && await shownViews() === 'dashboard' && await dashboardFilled(), 'the default route shows exactly one view, the dashboard');
  ok(await hiddenAbove() === '', '#skel and #count are in no view and under nothing hidden');

  ok(await go('#matches') && await shownViews() === 'matches', '#matches shows Job Matches alone');
  await page.fill('#q', 'developer');
  ok(await rowsAre(3), 'a search on Job Matches narrows the list');
  ok(await go('#tracked') && await shownViews() === 'tracked', '#tracked shows Tracked and hides Job Matches');
  ok(await go('#matches') && await shownViews() === 'matches' && await page.inputValue('#q') === 'developer' && await rowsAre(3), 'back on Job Matches the search text is still there');
  await page.fill('#q', '');
  ok(await rowsAre(10), 'and clearing it brings the rows back');

  ok(await go('#followups') && await rowsAre(1) && (await titles()).join() === 'Security Analyst', '#followups lists what is due');
  ok((await visible(BOARD_FILTERS)).every(v => !v) && (await visible(['#q', '#sort', '#list', '#count'])).every(Boolean), 'with search, sort and the list, without the board filters');
  ok(await go('#matches') && await rowsAre(10) && (await visible(BOARD_FILTERS)).every(Boolean), 'Job Matches goes back to the untracked list');

  await go('#tracked');
  await tab('applied');
  ok(await rowsAre(2), 'Tracked shows the tab picked there');
  await go('#matches');
  ok(await rowsAre(10), 'leaving it, Job Matches is not stuck on that tab');
  await go('#tracked');
  ok(await rowsAre(2) && await page.locator('.tabs button.on').getAttribute('data-view') === 'applied', 'and Tracked comes back on it');

  for (const id of ['docs', 'prep', 'contacts', 'settings']) {
    ok(await go(`#${id}`) && await shownViews() === id && (await visible(['#list', '#q', '#count'])).every(v => !v), `#${id} shows its own view without the job list`);
    ok(await hiddenAbove() === '', `#skel and #count stay outside hidden containers on #${id}`);
  }

  ok(await go('#nonsense', 'dashboard') && await shownViews() === 'dashboard', 'an unknown hash falls back to the dashboard');
  ok(await dashboardFilled(), 'and the page is not blank');
  await page.goto(`${base}/#nonsense`);
  await page.reload();
  ok(await loaded() && await shownViews() === 'dashboard' && await dashboardFilled(), 'loading an unknown hash directly does the same');
  await page.goto('about:blank');
  await page.goto(`${base}/#followups`);
  ok(await rowsAre(1) && await shownViews() === 'followups', 'loading #followups directly opens it');

  // Settings: the four controls that left the header, each still working from there
  const settings = page.locator('#settings');
  ok(await page.locator('header').locator('#checkUpdate, #healthGo, #kw, .setup-link').count() === 0, 'the header no longer holds the four settings controls');
  // by its name, so this holds for whatever link leads there
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  ok(await until(() => !document.getElementById('settings').hidden) && await shownViews() === 'settings', 'a link called Settings opens it');
  await page.fill('#kw', 'welder, baker');
  await settings.getByRole('button', { name: 'Save', exact: true }).click();
  for (let i = 0; i < 50 && app.settings().keywords.join() !== 'welder,baker'; i++) await page.waitForTimeout(100);
  ok(app.settings().keywords.join() === 'welder,baker', 'Settings saves the Job Bank keywords');
  const asked2 = page.waitForRequest('**/api/update?force=1', { timeout: 5000 }).then(() => true, () => false);
  await page.route('**/api/update?force=1', r => r.fulfill({ json: { available: false } }));
  await settings.getByRole('button', { name: 'Check for updates', exact: true }).click();
  ok(await asked2 && await until(() => document.getElementById('checkUpdate').textContent === 'You have the newest version'), 'Check for updates asks and answers');
  await page.unroute('**/api/update?force=1');
  await settings.getByRole('button', { name: 'Health check', exact: true }).click();
  ok(await until(() => document.getElementById('health').dataset.done === '1') && await page.locator('#health').isVisible(), 'Health check draws its report');
  await settings.getByRole('link', { name: 'Edit setup', exact: true }).click();
  ok(await page.waitForURL('**/setup', { timeout: 5000 }).then(() => true, () => false), 'Edit setup opens setup');

  await page.setViewportSize({ width: 400, height: 900 });
  await openMatches();
  ok(await rowsAre(10), 'the board loads at 400px');
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok(over <= 0, `no horizontal page scroll at 400px (${over}px over)`);
  await go('#settings');
  const overSettings = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok(overSettings <= 0, `nor on Settings at 400px (${overSettings}px over)`);

  // the dashboard: four figures and the top four matches. Two of the untracked jobs have been read by an AI.
  const reviews = Object.fromEntries([[jobs[2], 8], [jobs[3], 5]].map(([j, fitScore]) => [j.id,
    { call: 'Apply', techScore: 9, fitScore, summary: 'FAKE summary', requirements: [], gaps: [], leadWith: ['FAKE'], eligibility: '', at: daysAgo(0) }]));
  app.reviewOf = id => reviews[id];
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${base}/`);
  ok(await figuresAre('Matched Jobs=10,Applications=2,Follow-Ups=1,Avg Fit Score=6.5'), `the dashboard shows four figures (${JSON.stringify(await figures())})`);
  // counted over a full load and a moment after it, before this check asks for anything itself
  let asks = 0;
  const count = r => { if (new URL(r.url()).pathname === '/api/jobs') asks++; };
  page.on('request', count);
  await page.reload();
  await figuresAre('Matched Jobs=10,Applications=2,Follow-Ups=1,Avg Fit Score=6.5');
  await page.waitForTimeout(700);
  ok(asks === 1, `opening the dashboard asks for the jobs once (${asks})`);
  asks = 0;
  await go('#settings'); await go('#dashboard');
  await page.waitForTimeout(700);
  ok(asks === 1, `and coming back to it asks once more (${asks})`);
  page.off('request', count);
  ok(await listTotal() === 10, 'Matched Jobs is the total from the API');
  let f = await figures();
  ok(['Applications', 'Follow-Ups'].every(k => f[k]?.[1].includes('all countries')) && !f['Matched Jobs']?.[1].includes('all countries'), 'the two whole-pool figures say "all countries"');
  ok(f['Avg Fit Score']?.[1] === 'out of 10 · 2 AI-reviewed of the top 10', `Avg Fit says its scale and what it averaged (${f['Avg Fit Score']?.[1]})`);
  const rows = page.locator('#dashboard .dash-row');
  ok(await rows.count() === 4 && await rows.locator('h2').count() === 4 && await rows.locator('a.apply').count() === 4, 'four header rows, each with its way to apply');
  ok(await rows.locator('button, .aisum, .reasons, .snippet').count() === 0, 'and no Make or Prep button, summary or snippet');
  ok(!await page.locator('#list').isVisible(), 'the job list is not on the dashboard');
  const best = await page.evaluate(async () => { const q = query('', 0, 4); q.set('sort', 'score'); return (await api(`/api/jobs?${q}`)).jobs.map(j => j.title); });
  ok((await dashTitles()).join() === best.join(), 'the rows are the four best matches');
  await page.getByRole('link', { name: 'View All', exact: true }).click();
  ok(await until(() => location.hash === '#matches' && !document.getElementById('matches').hidden) && await rowsAre(10), '"View All" moves to #matches');

  // opened somewhere else first, then the dashboard: the figures still draw, and stay best match first
  for (const hash of ['#tracked', '#followups']) {
    await page.goto('about:blank');
    await page.goto(`${base}/${hash}`);
    await until(h => !document.querySelector(h).hidden, hash);
    await go('#dashboard');
    ok(await figuresAre('Matched Jobs=10,Applications=2,Follow-Ups=1,Avg Fit Score=6.5') && (await dashTitles()).join() === best.join(), `opened on ${hash}, the dashboard still draws`);
  }

  // warnings stay on a compact row, and so does the stage of a saved job
  await page.route('**/api/jobs?*', async route => {
    const json = await (await route.fetch()).json();
    Object.assign(json.jobs[0] || {}, { aiTrap: { instruction: 'FAKE trap', phrases: [] }, match: { label: 'Good', score: 60, scam: { stop: ['FAKE asks for money'] } }, track: { status: 'saved' } });
    Object.assign(json.jobs[1] || {}, { match: { label: 'Good', score: 55, scam: { warn: ['FAKE looks odd'] } } });
    await route.fulfill({ json });
  });
  await page.goto(`${base}/`);
  await until(() => document.querySelectorAll('#dashboard .dash-row').length === 4);
  ok(await rows.nth(0).getByText(/AI trap in this posting/).isVisible() && await rows.nth(0).getByText(/Possible scam/).isVisible(), 'a row keeps the AI trap and scam warnings');
  ok(await rows.nth(1).getByText(/Be careful/).isVisible(), 'and the lesser warning');
  ok(await rows.nth(0).locator('.badge.stage').textContent().catch(() => '') === 'Saved', 'and shows that a job is saved');
  await page.unroute('**/api/jobs?*');

  // only the United Kingdom: Matched Jobs falls, the whole-pool figures do not
  app.saveProfile({ ...app.profile(), countries: [{ code: 'GB', mode: 'any' }] });
  await page.goto(`${base}/`);
  ok(await figuresAre('Matched Jobs=4,Applications=2,Follow-Ups=1'), `with a country filter Matched Jobs falls and Applications does not (${JSON.stringify(await figures())})`);
  ok(await listTotal() === 4, 'and is still the total from the API');
  app.saveProfile({ ...app.profile(), countries: [{ code: 'CA', mode: 'any' }, { code: 'GB', mode: 'any' }] });

  // no job carries a review: no Avg Fit tile and nothing that is not a number
  app.reviewOf = () => null;
  await page.goto(`${base}/`);
  ok(await figuresAre('Matched Jobs=10,Applications=2,Follow-Ups=1'), `with no reviews the Avg Fit tile is absent (${JSON.stringify(await figures())})`);
  ok(!/NaN|undefined|Avg Fit/.test(await page.locator('#dashboard').innerText()), 'and nothing reads NaN');

  // an empty pool: zeros, and words rather than a blank page
  for (const j of jobs.slice(0, 2)) app.track(j.id, { status: '', followUp: '' });
  seedPool(dir, []);
  await app.refresh();
  await page.goto(`${base}/`);
  ok(await figuresAre('Matched Jobs=0,Applications=0,Follow-Ups=0'), `an empty pool reads zero everywhere (${JSON.stringify(await figures())})`);
  ok(await page.getByText(/No matches to show/).isVisible() && await rows.count() === 0 && !/NaN/.test(await page.locator('#dashboard').innerText()), 'and the page says so, not blank');

  // a first-ever fetch: still refreshing, nothing scored, so poll() loads no list. The dashboard draws all the same.
  await page.route('**/api/status', async route => route.fulfill({ json: { ...await (await route.fetch()).json(), refreshing: true, scores: false } }));
  let firstRun = 0;
  const countFirst = r => { if (new URL(r.url()).pathname === '/api/jobs') firstRun++; };
  page.on('request', countFirst);
  await page.goto(`${base}/`);
  ok(await figuresAre('Matched Jobs=0,Applications=0,Follow-Ups=0') && await page.getByText(/No matches to show/).isVisible(), `while the first fetch runs the dashboard shows its figures (${JSON.stringify(await figures())})`);
  await page.waitForTimeout(4500); // two more turns of poll()
  ok(firstRun === 1, `and asks for the jobs once however long it takes (${firstRun})`);
  page.off('request', countFirst);
  await page.unroute('**/api/status');

  // The waiting block: a turning hourglass in the middle of the board, with the placeholder cards under it. It
  // stands for the whole of a refresh now, not only the stretch where a country is named — that first stretch is
  // the one the owner photographed, "Updating jobs…" in the header over an empty page.
  const glass = page.locator('#hourglass');
  const cards = page.locator('#skelCards li.skel');
  let fetching = null;
  await page.route('**/api/status', async route => route.fulfill({ json: { ...await (await route.fetch()).json(), refreshing: true, fetching } }));
  await openMatches();
  ok(await until(() => document.getElementById('hourglass')?.checkVisibility()), 'while a refresh runs with no country named yet, the hourglass turns on the board');
  ok(await cards.count() === 3, 'and the placeholder cards pulse under it, in the stretch that used to show nothing at all');
  ok(await page.evaluate(() => !!document.getElementById('hourglass').closest('main') && !document.getElementById('hourglass').closest('header')), 'it stands in the board area, not in the header');
  ok(await page.evaluate(() => {
    const g = document.getElementById('hourglass').getBoundingClientRect(), b = document.getElementById('skel').getBoundingClientRect();
    return Math.abs((g.left + g.right) / 2 - (b.left + b.right) / 2) < 2;
  }), 'centred in the block, above the cards');
  ok((await glass.boundingBox()).width >= 72, `at a size that reads as the thing he is waiting on (${(await glass.boundingBox()).width}px)`);
  ok(await page.locator('#skel').getAttribute('aria-label') === null && await glass.getAttribute('aria-hidden') === 'true' && await page.locator('#skelCards').getAttribute('aria-hidden') === 'true',
    'nothing in it is read out and it takes no label of its own: #status says "Updating jobs…" and would otherwise be read twice');
  const spins = sel => page.evaluate(q => getComputedStyle(document.querySelector(q)).animationName, sel);
  ok(await spins('.hg-turn') === 'hg-turn' && await spins('#hgDrainA rect') === 'hg-drain', 'the glass is turning and the sand is falling');
  // once a country is named, the block says whose jobs are arriving, as it always did
  fetching = 'CA';
  await page.evaluate(() => status());
  ok(await until(() => document.getElementById('skel').getAttribute('aria-label') === 'Getting jobs for Canada') && await cards.count() === 3 && await glass.isVisible(),
    'once a country is named the block is labelled with it, and the hourglass stays');
  // The dashboard and a tracked tab: the two places a placeholder card never reaches. The hourglass is on both,
  // because the refresh is running wherever he happens to be standing.
  await go('#dashboard');
  ok(await glass.isVisible() && await cards.count() === 0, 'on the dashboard the hourglass stands on its own, with no cards for a list the dashboard does not have');
  await go('#tracked');
  await tab('applied');
  ok(await glass.isVisible() && await cards.count() === 0, 'and on a tracked tab, where the list is the tracker and a refresh replaces nothing in it');
  await tab('');
  ok(await until(() => document.querySelectorAll('#skelCards li.skel').length === 3), 'back on the untracked list the cards come back');
  // Reduced motion. app.css forces every animation on the page to .01ms, which on a loop this long would leave
  // the glass frozen part way through a turn, lying on its side; it has to come off outright and leave a still.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openMatches();   // the untracked list, so the cards are drawn and their own guard is read here too
  ok(await until(() => document.getElementById('hourglass')?.checkVisibility()), 'with reduced motion asked for, the hourglass is still shown');
  ok(await page.evaluate(() => ['.hg-turn', '#hgDrainA rect', '#hgHeapA rect', '.hg-a .hg-fall', '#skelCards li.skel']
    .map(q => getComputedStyle(document.querySelector(q)).animationName).join() === 'none,none,none,none,none'), 'with nothing turning, no sand in the air and no pulse: both guards agree');
  ok(await page.evaluate(() => getComputedStyle(document.querySelector('.hg-turn')).transform) === 'none', 'and the glass upright, not caught half way through a turn');
  await page.emulateMedia({ reducedMotion: null });
  await page.unroute('**/api/status');
  await page.goto(`${base}/`);
  ok(await until(() => document.getElementById('skel')?.hidden === true), 'when the refresh ends the whole block goes');

  const long = 'Developer'.repeat(16).slice(0, 140);
  seedPool(dir, [job(13, 'Maple', long, 'Vancouver, BC'), job(14, 'Nimbus', 'Software Developer '.repeat(8).slice(0, 140), 'Toronto, ON')]);
  await app.refresh();
  await page.setViewportSize({ width: 400, height: 900 });
  await page.goto(`${base}/`);
  ok(await until(() => document.querySelectorAll('#dashboard .dash-row').length === 2) && (await dashTitles()).some(t => t.length === 140), 'a 140-character title is on the dashboard');
  ok(await overflow() <= 0, `no horizontal page scroll with it at 400px (${await overflow()}px over)`);
  await go('#matches');
  await rowsAre(2);
  ok(await overflow() <= 0, `nor on Job Matches (${await overflow()}px over)`);
  // the same for an employer and a place with nowhere to break
  seedPool(dir, [job(15, 'Employer'.repeat(18), 'Software Developer', `${'Place'.repeat(20)}, BC`)]);
  await app.refresh();
  for (const [hash, row] of [['#dashboard', '#dashboard .dash-row'], ['#matches', '#list li.job']]) {
    await page.goto('about:blank');
    await page.goto(`${base}/${hash}`);
    ok(await until(q => document.querySelectorAll(q).length === 1, row) && await overflow() <= 0, `a long employer name does not scroll ${hash} at 400px (${await overflow()}px over)`);
  }
  // the fit ring: one job an AI has reviewed, one with only B3spoken's score, one that nothing has scored. With no
  // resume on file the helper scores nothing, so the score out of 100 is laid onto the API's answer here.
  seedPool(dir, [job(16, 'Onyx', 'Reviewed Developer', 'Vancouver, BC'), job(17, 'Pine', 'Ruled Developer', 'Toronto, ON'), job(18, 'Quartz', 'Blank Developer', 'Calgary, AB'), job(19, 'Raven', 'Zero Developer', 'Regina, SK')]);
  await app.refresh();
  app.reviewOf = id => id.endsWith(':16')
    ? { call: 'Apply', techScore: 9, fitScore: 8, summary: 'FAKE summary', requirements: [], gaps: [], leadWith: ['FAKE'], eligibility: '', at: daysAgo(0) } : null;
  await page.route('**/api/jobs?*', async route => {
    const json = await (await route.fetch()).json();
    for (const j of json.jobs) {
      delete j.match;
      if (j.id.endsWith(':16')) j.match = { label: 'Strong', score: 81 };
      if (j.id.endsWith(':17')) j.match = { label: 'Good', score: 72 };
      if (j.id.endsWith(':19')) j.match = { label: 'Stretch', score: 0 };
    }
    await route.fulfill({ json });
  });
  // What one row shows in its score column, and how much of the ring is drawn, as the browser computed it.
  const column = (rowsAt, title) => page.locator(rowsAt).filter({ hasText: title }).evaluate(row => {
    const slot = row.querySelector('.slot'), arc = slot.querySelector('.fit-arc');
    return {
      rings: row.querySelectorAll('.slot svg').length,
      ring: slot.querySelector('.fit-disc')?.textContent ?? null,
      call: slot.querySelector('.score')?.textContent ?? null,
      tech: slot.querySelector('.fit-tech')?.textContent ?? null,
      colour: slot.querySelector('.score')?.className ?? null,
      text: slot.textContent,
      filled: arc ? parseFloat(getComputedStyle(arc).strokeDasharray) / arc.getTotalLength() : null,
      stroke: arc ? getComputedStyle(arc).stroke : null,
      // the dark disc is 64px square and the figure sits in the middle of it
      centred: arc ? (() => {
        const d = slot.querySelector('.fit-disc').getBoundingClientRect(), f = slot.querySelector('.fit-figure b').getBoundingClientRect();
        return d.width === 64 && d.height === 64 && Math.abs((f.left + f.right) - (d.left + d.right)) < 3 && f.top > d.top && f.bottom < d.bottom;
      })() : null,
      // from the bottom of the title to the employer and place under it
      metaGap: row.querySelector('.meta').getBoundingClientRect().top - row.querySelector('h2').getBoundingClientRect().bottom,
      titleLeft: Math.round(row.querySelector('h2').getBoundingClientRect().left),
      slotShown: slot.checkVisibility(),
    };
  });
  await page.setViewportSize({ width: 1100, height: 1000 });
  for (const [hash, rowsAt] of [['#dashboard', '#dashboard .dash-row'], ['#matches', '#list li.job']]) {
    await page.goto('about:blank');
    await page.goto(`${base}/${hash}`);
    await until(q => document.querySelectorAll(q).length === 4, rowsAt);
    const [read, ruled, none] = [await column(rowsAt, 'Reviewed Developer'), await column(rowsAt, 'Ruled Developer'), await column(rowsAt, 'Blank Developer')];
    ok(read.rings === 1 && read.ring === '8/10fit', `${hash}: a reviewed job's ring reads fit out of 10 (${read.ring})`);
    ok(read.call === 'Apply' && read.tech === 'tech 9/10' && read.colour === 'score strong', `${hash}: its call and tech score stay beside the ring, in the label's colour (${read.call}, ${read.tech})`);
    ok(!read.text.includes('81'), `${hash}: and B3spoken's own score is not mixed into it`);
    ok(ruled.rings === 1 && ruled.ring === '72of 100' && ruled.call === 'Good' && ruled.colour === 'score good' && ruled.tech === null, `${hash}: a scored-only job's ring reads out of 100 with its label (${ruled.ring} ${ruled.call})`);
    ok(Math.abs(read.filled - 0.8) < 0.01 && Math.abs(ruled.filled - 0.72) < 0.01 && read.stroke !== 'none', `${hash}: each arc is filled to its own scale (${read.filled}, ${ruled.filled})`);
    ok(read.centred && ruled.centred, `${hash}: each figure sits in the middle of its disc`);
    const zero = await column(rowsAt, 'Zero Developer');
    ok(zero.rings === 1 && zero.ring === '0of 100' && zero.filled === 0 && zero.call === 'Stretch', `${hash}: a score of zero is a score: a ring reading "0", with nothing filled (${zero.ring})`);
    ok([read, ruled, zero].every(r => r.metaGap <= 12), `${hash}: the ring sits beside the title and the employer, not between them (${[read, ruled, zero].map(r => Math.round(r.metaGap))}px)`);
    ok(none.rings === 0 && none.text === '' && none.filled === null, `${hash}: a job nothing has scored has no ring and no "0" ("${none.text}")`);
    ok(none.slotShown && none.titleLeft === read.titleLeft && ruled.titleLeft === read.titleLeft, `${hash}: beside scored rows its column is left blank and the titles line up`);
  }
  await page.setViewportSize({ width: 400, height: 900 });
  const narrow = [await column('#list li.job', 'Reviewed Developer'), await column('#list li.job', 'Ruled Developer')];
  ok(narrow.every(r => r.metaGap <= 12), `at 400px too (${narrow.map(r => Math.round(r.metaGap))}px)`);
  ok(!(await column('#list li.job', 'Blank Developer')).slotShown && await overflow() <= 0, `at 400px the blank column goes, and no sideways scroll (${await overflow()}px over)`);
  await page.unroute('**/api/jobs?*');
  // nothing on the list scored: no column to line up, so none is held open
  app.reviewOf = () => null;
  await page.setViewportSize({ width: 1100, height: 1000 });
  for (const [hash, rowsAt] of [['#dashboard', '#dashboard .dash-row'], ['#matches', '#list li.job']]) {
    await page.goto('about:blank');
    await page.goto(`${base}/${hash}`);
    await until(q => document.querySelectorAll(q).length === 4, rowsAt);
    const none = await column(rowsAt, 'Blank Developer');
    ok(none.rings === 0 && !none.slotShown, `${hash}: with nothing scored there is no score column`);
  }
  // ---- the documents, prep and contacts pages ----
  seedPool(dir, jobs);
  await app.refresh();
  app.reviewOf = () => null;
  await page.setViewportSize({ width: 1100, height: 1400 });
  const PAGES = ['docs', 'prep', 'contacts'];
  const open = async hash => { await page.goto('about:blank'); await page.goto(`${base}/#${hash}`); };
  const picks = id => page.locator(`#${id} .picker button`);
  const groups = id => page.locator(`#${id} .picker`).evaluate(box => [...box.querySelectorAll('h2')].map(h => [h.textContent, [...h.nextElementSibling.querySelectorAll('button strong')].map(t => t.textContent)]));
  const pick = async (id, title) => {
    await picks(id).filter({ hasText: title }).click();
    return until(([i, t]) => document.querySelector(`#${i} .picked h2`)?.textContent === t, [id, title]);
  };
  const seen = target => target.waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false);

  // nothing tracked and nothing scored (no resume on file): words, and no control to click into
  for (const id of PAGES) {
    await open(id);
    ok(await seen(page.locator(`#${id} .picker`).getByText(/Nothing to pick yet/)), `#${id}: with nothing to pick the page says so`);
    ok(await page.locator(`#${id}`).locator('button, select, input, ul, ol').count() === 0, `#${id}: and renders no empty control`);
  }

  // two tracked and two scored: tracked first, then the scored ones; an unscored, untracked job is not offered
  app.track(jobs[0].id, { status: 'applied' });
  app.track(jobs[1].id, { status: 'interview' });
  // Data Analyst has been reviewed: the helper puts its fit x 10 in match.score and keeps B3spoken's own as
  // ruleScore. The picker shows the order the server gave, which is that fit x 10 — so Data Analyst (fit 8, own
  // 30) comes above Support Engineer (own 60). That is one ordering laid across two scales, and it is deliberate:
  // the dashboard, Job Matches and Tracked all show it, and the picker disagreeing with them is worse than the
  // mixing. Whether the server should rank that way is the owner's open question. This pin was turned round on
  // 2026-12-31, on purpose; it was not lost.
  const rule = score => ({ label: 'Good', score });
  const reviewed = (fit, ruleScore) => ({ label: 'Strong', score: fit * 10, ruleScore, byAi: true });
  let scoredAs = { [jobs[0].id]: rule(40), [jobs[2].id]: reviewed(8, 30), [jobs[3].id]: rule(60) };
  await page.route('**/api/jobs?*', async route => {
    const json = await (await route.fetch()).json();
    for (const j of json.jobs) if (scoredAs[j.id]) j.match = scoredAs[j.id];
    json.jobs.sort((a, b) => (b.match?.score ?? 0) - (a.match?.score ?? 0)); // as the server would have
    await route.fulfill({ json });
  });
  await stubFeatures();
  const wanted = JSON.stringify([['Your tracked jobs', ['Security Analyst', 'Software Developer']], ['Best matches', ['Data Analyst', 'Support Engineer']]]);
  for (const id of PAGES) {
    await open(id);
    await seen(picks(id).first());
    ok(JSON.stringify(await groups(id)) === wanted, `#${id}: the picker lists tracked jobs, then scored ones (${JSON.stringify(await groups(id))})`);
    ok(await page.locator(`#${id} .picked`).innerText() === '', `#${id}: nothing is shown below until a job is picked`);
  }
  // inside one status it is the server's order too: Software Developer is fit 9 (own 20), Security Analyst own 50
  app.track(jobs[1].id, { status: 'applied' });
  scoredAs = { [jobs[0].id]: reviewed(9, 20), [jobs[1].id]: rule(50) };
  await open('docs');
  await seen(picks('docs').first());
  ok((await groups('docs'))[0][1].join() === 'Software Developer,Security Analyst', `tracked jobs of one status keep the server's order too (${(await groups('docs'))[0][1]})`);
  app.track(jobs[1].id, { status: 'interview' });
  scoredAs = { [jobs[0].id]: rule(40), [jobs[2].id]: reviewed(8, 30), [jobs[3].id]: rule(60) };

  // a visit to a pick page asks for the jobs twice (tracked, and the rest), and picking a job asks no more
  await openMatches();
  await rowsAre(10);
  let asks3 = 0;
  const count3 = r => { if (new URL(r.url()).pathname === '/api/jobs') asks3++; };
  page.on('request', count3);
  for (const visit of ['first', 'second']) {
    asks3 = 0;
    await go('#docs');
    await seen(picks('docs').first());
    await page.waitForTimeout(700);
    ok(asks3 === 2, `the ${visit} visit to #docs asks for the jobs twice (${asks3})`);
    asks3 = 0;
    await pick('docs', 'Support Engineer');
    await page.waitForTimeout(700);
    ok(asks3 === 0, `and picking a job there asks for none (${asks3})`);
    await go('#settings');
  }
  page.off('request', count3);

  // a search left in Job Matches does not narrow the picker
  await openMatches();
  await page.fill('#q', 'zzzz');
  await rowsAre(0);
  await go('#prep');
  ok(await seen(picks('prep').first()) && await picks('prep').count() === 4, 'the Job Matches search does not narrow the picker');

  ok(await pick('prep', 'Data Analyst') && await seen(page.locator('#prep .picked').getByRole('heading', { name: 'Questions to ask them' })), 'picking a job on #prep renders the prep panel');
  ok(await page.locator('#prep .picked .meta').innerText().then(t => t.includes('Cedar')) && await page.locator('#prep .picked a.apply').count() === 1, 'and says which job it is for');
  ok(await seen(page.locator('#prep .picked').getByRole('button', { name: 'Interview prep', exact: true })), 'its button settles on "Interview prep"');
  ok(await picks('prep').filter({ hasText: 'Data Analyst' }).getAttribute('aria-pressed') === 'true' && await page.locator('#prep .picker [aria-pressed="true"]').count() === 1, 'the picker marks the chosen job alone');
  await go('#matches'); await go('#prep');
  ok(await seen(page.locator('#prep .picked').getByRole('heading', { name: 'Questions to ask them' })) && await until(() => document.querySelector('#prep .picker [aria-pressed="true"] strong')?.textContent === 'Data Analyst'), 'coming back, the chosen job is still there');

  await go('#contacts');
  ok(await pick('contacts', 'Software Developer') && await seen(page.locator('#contacts .picked').getByRole('heading', { name: 'Who to contact' })), 'picking a job on #contacts renders the contacts panel');
  ok(await seen(page.locator('#contacts .picked').getByRole('button', { name: 'Recruiter contacts', exact: true })), 'its button settles on "Recruiter contacts"');

  // whatever a button was called, it is called that again after the fetch
  const labels = await page.evaluate(async id => {
    const out = [];
    for (const run of [(box, b) => loadPrep(id, box, b), (box, b) => loadContactsFor({ id }, box, b)]) {
      const b = document.createElement('button');
      b.textContent = 'FAKE label';
      await run(document.createElement('div'), b);
      out.push(b.textContent);
    }
    return out.join();
  }, jobs[0].id);
  ok(labels === 'FAKE label,FAKE label', `the shared fetches leave a button's own label (${labels})`);

  await go('#docs');
  const picked = page.locator('#docs .picked');
  ok(await pick('docs', 'Security Analyst'), 'picking a job on #docs');
  ok(await seen(picked.getByRole('button', { name: 'Make my resume and cover letter', exact: true })), 'shows the Make button');
  ok(await picked.locator('.files').count() === 1, 'and the files area');
  ok(await seen(picked.getByRole('heading', { name: 'Writing help (uses your AI)' })) && await seen(picked.getByRole('button', { name: 'Interview debrief', exact: true })), 'and the Writing help section, with the tools for its status');
  await picked.getByRole('button', { name: 'Make my resume and cover letter', exact: true }).click();
  ok(await seen(picked.getByRole('button', { name: 'Download both', exact: true })), 'making them there shows the files');
  const waitingOn = id => page.evaluate(i => cardFiles.get(i)?.size || 0, id);
  await pick('docs', 'Software Developer');
  ok(await waitingOn(jobs[1].id) === 0 && await waitingOn(jobs[0].id) === 1, 'picking another job stops the last one waiting for its documents');
  await unstubFeatures();
  await page.unroute('**/api/jobs?*');

  // documents that arrive late: the morning's run finishes while the cards are on screen
  app.track(jobs[0].id, { status: '' });
  app.track(jobs[1].id, { status: '' });
  let made = [];
  await page.route('**/api/status', async route => route.fulfill({ json: { ...await (await route.fetch()).json(), ...(made.length ? { preparing: { running: true, done: made.length, total: 9 } } : {}) } }));
  await page.route('**/api/tracker', async route => {
    const json = await (await route.fetch()).json();
    for (const id of made) json.documents[id] = stubs.documents.files;
    await route.fulfill({ json });
  });
  await openMatches();
  await rowsAre(12);
  const paste = async j => {
    await page.fill('#pasteUrl', j.url);
    await page.click('#pasteGo');
    return until(id => !!document.querySelector(`#pasted li.job[data-job="${id}"]`), j.id);
  };
  const late = jobs[6], both = jobs[7];
  ok(await paste(late), 'a pasted link puts its card above the list');
  const card = (where, j) => page.locator(`${where} li.job[data-job="${j.id}"]`);
  const download = (where, j) => card(where, j).getByRole('button', { name: 'Download both', exact: true });
  ok(await waitingOn(late.id) === 2 && await download('#pasted', late).count() === 0, 'the pasted card and the list card both wait for its documents');
  await page.fill('#q', 'Software Developer');
  await rowsAre(1);
  ok(await waitingOn(late.id) === 1, 'the card that leaves the list stops waiting; the pasted one carries on');
  made = [late.id];
  await page.click('#refresh');
  ok(await seen(download('#pasted', late)), '"Download both" appears on the pasted card without a reload');
  ok(await card('#pasted', late).getByRole('button', { name: 'Make them again', exact: true }).count() === 1 && await waitingOn(late.id) === 0, 'and it stops waiting');
  await page.fill('#q', '');
  await rowsAre(12);
  await paste(both);
  made = [late.id, both.id];
  await page.click('#refresh');
  ok(await seen(download('#pasted', both)) && await seen(download('#list', both)), 'one job on screen twice gets its documents in both places');
  // and on the documents page
  app.track(jobs[2].id, { status: 'saved' });
  await go('#docs');
  await pick('docs', 'Data Analyst');
  made = [late.id, both.id, jobs[2].id];
  ok(await seen(page.locator('#docs .picked').getByRole('button', { name: 'Download both', exact: true })), 'late documents reach the documents page too');
  await page.unroute('**/api/status');
  await page.unroute('**/api/tracker');
  app.track(jobs[2].id, { status: '' });

  // a letter that claims he built shared work alone: he is told, wherever the files are offered
  const caution = 'Your cover letter says you built FAKE Project alone, and you have it marked as built with someone else. Worth a look before you send it.';
  let cautioned = [jobs[8].id];
  await page.route('**/api/tracker', async route => {
    const json = await (await route.fetch()).json();
    for (const id of cautioned) json.documents[id] = { ...stubs.documents.files, note: 'FAKE note', caution };
    await route.fulfill({ json });
  });
  const warned = scope => scope.locator('.files .caution');
  const says = async scope => await seen(warned(scope)) && await warned(scope).innerText() === `Warning: ${caution}`;
  await openMatches();
  await rowsAre(12);
  ok(await says(card('#list', jobs[8])), 'the card shows the sole-authorship caution');
  ok(await card('#list', jobs[8]).locator('.files .problems').innerText() === 'FAKE note', 'and the note, apart from it');
  const edge = loc => loc.evaluate(e => getComputedStyle(e).borderLeftColor);
  ok(await edge(warned(card('#list', jobs[8]))) !== await edge(card('#list', jobs[8]).locator('.files .problems')), 'the caution does not look like a note');
  app.track(jobs[8].id, { status: 'saved' });
  await go('#docs');
  await pick('docs', jobs[8].title);
  ok(await says(page.locator('#docs .picked')), 'and so does the documents page');
  app.track(jobs[8].id, { status: '' });
  // just made: the answer to Make carries no caution, so the board asks for it
  cautioned = [];
  await page.route('**/api/jobs/*/documents', r => { cautioned = [jobs[9].id]; return r.fulfill({ json: stubs.documents }); });
  await openMatches();
  await rowsAre(12);
  await card('#list', jobs[9]).getByRole('button', { name: 'Make my resume and cover letter', exact: true }).click();
  ok(await says(card('#list', jobs[9])), 'documents just made show the caution too');
  await page.unroute('**/api/jobs/*/documents');
  await page.unroute('**/api/tracker');

  // and every card entry point still works from the list
  await openMatches();
  await rowsAre(12);
  await cardEntryPoints(page.locator('#list li.job').first());

  // a long title in the picker and on the chosen row, at 400px
  seedPool(dir, [job(20, 'Employer'.repeat(18), 'Developer'.repeat(16).slice(0, 140), `${'Place'.repeat(20)}, BC`)]);
  await app.refresh();
  app.track((await page.evaluate(async () => (await api(`/api/jobs?${new URLSearchParams({ maxAgeDays: 14 })}`)).jobs[0].id)), { status: 'saved' });
  await stubFeatures();
  await page.setViewportSize({ width: 400, height: 900 });
  for (const id of PAGES) {
    await open(id);
    await seen(picks(id).first());
    await picks(id).first().click();
    await seen(page.locator(`#${id} .picked h2`));
    await page.waitForTimeout(300);
    ok(await overflow() <= 0, `#${id}: no horizontal page scroll at 400px with a long title picked (${await overflow()}px over)`);
  }
  await unstubFeatures();
} catch (e) { ok(false, `the check stopped early: ${e.stack}`); } finally { await done(); }
