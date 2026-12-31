// The Windows build embeds exactly the files in ASSET_FILES and nothing else. A file the server serves, or a page
// loads, that is missing from that list works from source and is missing in an installed copy, where nothing else sees it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ASSET_FILES } from '../src/helper/assets.mjs';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const PUB = 'src/helper/public/';

test('every static file the server serves is carried by the .exe', () => {
  const m = read('src/helper/server.mjs').match(/const STATIC = \{([^}]*)\}/);
  assert.ok(m, 'STATIC is found in server.mjs');
  const keys = [...m[1].matchAll(/'\/([^']+)'\s*:/g)].map(x => x[1]);
  assert.ok(keys.length >= 5, 'the STATIC keys were read');
  for (const k of keys) assert.ok(ASSET_FILES.includes(PUB + k), `${k} is served but is not in ASSET_FILES`);
});

test('every script, stylesheet and page the two pages load is carried by the .exe', () => {
  for (const page of ['index.html', 'setup.html']) {
    const refs = [...read(PUB + page).matchAll(/\b(?:src|href)="\/([^"#?]+)"/g)].map(x => x[1]);
    assert.ok(refs.length >= 3, `${page}: references were read`);
    for (const r of refs) {
      const file = r === 'setup' ? 'setup.html' : r;
      assert.ok(ASSET_FILES.includes(PUB + file), `${page} loads /${r}, which is not in ASSET_FILES`);
    }
  }
});

test('every script, stylesheet and link the two pages load is a route the server serves', () => {
  const server = read('src/helper/server.mjs');
  const routes = ['STATIC', 'PAGES'].flatMap(name => {
    const m = server.match(new RegExp(`const ${name} = \\{([^}]*)\\}`));
    assert.ok(m, `${name} is found in server.mjs`);
    return [...m[1].matchAll(/'(\/[^']*)'\s*:/g)].map(x => x[1]);
  });
  for (const page of ['index.html', 'setup.html']) {
    const refs = [...read(PUB + page).matchAll(/\b(?:src|href)="(\/[^"#?]*)/g)].map(x => x[1]);
    assert.ok(refs.length >= 3, `${page}: references were read`);
    for (const r of refs) assert.ok(routes.includes(r), `${page} loads ${r}, which the server does not serve`);
  }
});
