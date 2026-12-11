import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePay } from '../src/helper/tailor/match.mjs';

test('pounds parse, and stay pounds', () => {
  const p = parsePay('£55,000 - £65,000 per annum', { salaryField: true });
  assert.deepEqual(p, { min: 55000, max: 65000, unit: 'year', currency: 'GBP' });
});
test('a GBP hourly rate parses', () => {
  assert.deepEqual(parsePay('£28 per hour', { salaryField: true }),
                   { min: 58240, max: 58240, unit: 'hour', currency: 'GBP' });
});
test('pounds are never converted', () => {
  assert.equal(parsePay('£100,000 a year', { salaryField: true }).max, 100000);
});
test('Canadian dollars now say so', () => {
  assert.equal(parsePay('$90,000 a year', { salaryField: true }).currency, 'CAD');
});
test('the GBP code reads as pounds, and US dollars still convert and say USD', () => {
  assert.equal(parsePay('GBP 60000 - 80000 yearly').currency, 'GBP');
  assert.deepEqual(parsePay('USD 100000 – 140000 yearly'), { min: 137000, max: 191800, unit: 'year', currency: 'USD' });
});
