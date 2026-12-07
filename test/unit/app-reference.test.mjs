import { test, expect } from 'vitest';
import { appReference } from '../../src/cli.mjs';
import { appPath } from '../../src/ops.mjs';

test.each([
  ['421', 'id'],
  ['shop-1', 'slug'],
  ['negozio', 'slug'],
  ['app-2024', 'slug'],
  ['shop.com', 'address'],
  ['www.shop.com', 'address'],
  ['https://shop.com', 'address'],
  ['http://shop-1', 'address'],
  ['Shop', 'address'],
  ['shop_1', 'address'],
  ['-shop', 'address'],
  ['', 'address'],
])('appReference(%j) is %s', (arg, kind) => {
  expect(appReference(arg)).toBe(kind);
});

test('appPath encodes the app reference and keeps the suffix', () => {
  expect(appPath('shop-1')).toBe('/api/v1/apps/shop-1');
  expect(appPath(7, '/start')).toBe('/api/v1/apps/7/start');
  expect(appPath('a/b c')).toBe('/api/v1/apps/a%2Fb%20c');
});
