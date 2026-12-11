import test from 'node:test';
import assert from 'node:assert/strict';
import { dedupe } from '../src/scan/scan.mjs';

test('the same role in two countries stays two jobs', () => {
  const out = dedupe([
    { id: 'a', company: 'Acme', title: 'Account Executive (Toronto)', location: 'Toronto, ON', countries: ['CA'], url: 'https://a/1' },
    { id: 'b', company: 'Acme', title: 'Account Executive (London)', location: 'London, UK', countries: ['GB'], url: 'https://a/2' },
  ]);
  assert.equal(out.length, 2);
  assert.deepEqual(out.flatMap(j => j.countries).sort(), ['CA', 'GB']);
  assert.ok(out.every(j => j.duplicates === 0));
});

test('the same role twice in one country still merges', () => {
  const out = dedupe([
    { id: 'a', company: 'Acme', title: 'Account Executive', location: 'Toronto, ON', countries: ['CA'], url: 'https://a/1' },
    { id: 'b', company: 'Acme', title: 'Account Executive', location: 'Ottawa, ON', countries: ['CA'], url: 'https://a/2' },
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].location, 'Toronto, ON / Ottawa, ON');
  assert.equal(out[0].alsoAt.length, 1);
  assert.deepEqual(out[0].countries, ['CA']);
});

test('a job with no country merges only with others that have none', () => {
  const out = dedupe([
    { id: 'a', company: 'Acme', title: 'Engineer', location: 'Somewhere', countries: [], url: 'https://a/1' },
    { id: 'b', company: 'Acme', title: 'Engineer', location: 'Elsewhere', countries: [], url: 'https://a/2' },
    { id: 'c', company: 'Acme', title: 'Engineer', location: 'Toronto, ON', countries: ['CA'], url: 'https://a/3' },
  ]);
  assert.equal(out.length, 2);
  const none = out.find(j => j.countries.length === 0);
  assert.equal(none.duplicates, 1);
  assert.deepEqual(out.find(j => j.countries.length).countries, ['CA']);
});

test('a posting open in both countries stays one job in both', () => {
  const out = dedupe([{ id: 'a', company: 'Acme', title: 'Engineer', location: 'Remote (Canada, UK)', countries: ['CA', 'GB'], url: 'https://a/1' }]);
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].countries, ['CA', 'GB']);
});

test('a two-country posting is a different key from either single country', () => {
  const out = dedupe([
    { id: 'a', company: 'Acme', title: 'Engineer', location: 'Toronto', countries: ['CA'], url: 'https://a/1' },
    { id: 'b', company: 'Acme', title: 'Engineer', location: 'London', countries: ['GB'], url: 'https://a/2' },
    { id: 'c', company: 'Acme', title: 'Engineer', location: 'Remote (Canada, UK)', countries: ['CA', 'GB'], url: 'https://a/3' },
  ]);
  assert.equal(out.length, 3);
});

test('two records sharing one URL collapse to one, whatever countries they carry', () => {
  const out = dedupe([
    { id: 'a', company: 'Acme', title: 'Engineer', location: 'Toronto', countries: ['CA'], url: 'https://a/same' },
    { id: 'b', company: 'Acme', title: 'Engineer', location: 'London', countries: ['GB'], url: 'https://a/same' },
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].duplicates, 1);
  assert.equal(out[0].location, 'Toronto / London');
  assert.deepEqual(out[0].countries, ['CA', 'GB']);
});
