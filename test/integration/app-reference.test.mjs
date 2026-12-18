import { test, afterEach, expect } from 'vitest';
import { run } from '../../src/cli.mjs';
import * as ops from '../../src/ops.mjs';
import { installMockFetch, resetMockFetch, lastRequest, requests, stubToken } from '../helpers/mockFetch.mjs';

// An app is named by its slug (scheme) or its numeric id on every command (F-12).

const API = ['--api', 'http://test.local'];
const readyTry = { state: 'ready', message: 'The app is ready to open.', install_url: 'https://p.example/abc' };
const started = { status: 200, body: { data: { id: 5, scheme: 'shop-1', name: 'Shop', base_url: 'https://shop.com', decision: null, install: readyTry } } };
const notFound = { status: 404, body: { error: 'not_found', code: 'resource_not_found', message: 'The requested resource was not found.' } };
const listOf = (apps) => ({ status: 200, body: { data: apps } });
const shop = { id: 5, scheme: 'shop-1', name: 'Shop', base_url: 'https://shop.com', publication_state: 'not_ready' };
const cafe = { id: 9, scheme: 'cafe', name: 'Cafe', base_url: 'https://cafe.com', publication_state: 'live' };

async function capture(fn) {
  const log = console.log;
  const err = console.error;
  const out = [];
  const errs = [];
  console.log = (...a) => out.push(a.join(' '));
  console.error = (...a) => errs.push(a.join(' '));
  try {
    return { result: await fn(), out, errs, all: [...out, ...errs].join('\n') };
  } finally {
    console.log = log;
    console.error = err;
  }
}

const calls = () => requests.map((r) => `${r.method} ${r.path}`);

afterEach(() => resetMockFetch());

test('start <slug> starts that app and never lists or creates', async () => {
  stubToken();
  installMockFetch([started]);
  const { result } = await capture(() => run(['start', 'shop-1', '--fix', 'self', '--phone', 'android', ...API]));
  expect(result).toBe(0);
  expect(calls()).toEqual(['POST /api/v1/apps/shop-1/start']);
});

test('install <slug> takes the start path with install_only', async () => {
  stubToken();
  installMockFetch([started]);
  const { result } = await capture(() => run(['install', 'shop-1', ...API]));
  expect(result).toBe(0);
  expect(calls()).toEqual(['POST /api/v1/apps/shop-1/start']);
  expect(lastRequest().body).toEqual({ iphone_start: 'install', install_only: true });
});

test('start <id> still takes the id path', async () => {
  stubToken();
  installMockFetch([started]);
  await capture(() => run(['start', '421', ...API]));
  expect(calls()).toEqual(['POST /api/v1/apps/421/start']);
});

test('start <address> still looks the address up among the apps', async () => {
  stubToken();
  installMockFetch([listOf([shop]), started]);
  await capture(() => run(['start', 'shop.com', ...API]));
  expect(calls()).toEqual(['GET /api/v1/apps', 'POST /api/v1/apps/shop-1/start']);
});

test('start <https address> still looks the address up among the apps', async () => {
  stubToken();
  installMockFetch([listOf([shop]), started]);
  await capture(() => run(['start', 'https://shop.com', ...API]));
  expect(calls()).toEqual(['GET /api/v1/apps', 'POST /api/v1/apps/shop-1/start']);
});

test('an unknown slug prints the not-found message and offers no creation', async () => {
  stubToken();
  installMockFetch([notFound]);
  const { result, all } = await capture(() => run(['start', 'no-such-app', '--owner-authorized', '--accept-tos', ...API]));
  expect(result).toBe(1);
  expect(all).toContain('The requested resource was not found.');
  expect(calls()).toEqual(['POST /api/v1/apps/no-such-app/start']);
});

test.each([
  [['apps', 'show', 'shop-1'], 'GET /api/v1/apps/shop-1'],
  [['status', 'shop-1'], 'GET /api/v1/apps/shop-1'],
  [['apps', 'check', 'shop-1'], 'POST /api/v1/apps/shop-1/site/check'],
  [['apps', 'remove', 'shop-1'], 'DELETE /api/v1/apps/shop-1'],
  [['suggest', 'shop-1'], 'GET /api/v1/apps/shop-1/adaptation-brief'],
  [['customize', 'shop-1'], 'PATCH /api/v1/apps/shop-1/appearance'],
  [['rejection', 'shop-1'], 'GET /api/v1/apps/shop-1/rejection'],
  [['fix-recipe', 'shop-1'], 'GET /api/v1/apps/shop-1/rejection/recipe'],
])('%j accepts a slug', async (argv, call) => {
  stubToken();
  installMockFetch({ status: 200, body: { data: { id: 5, scheme: 'shop-1' } } });
  const { result } = await capture(() => run([...argv, ...API]));
  expect(result).not.toBe(2);
  expect(calls()).toContain(call);
});

test('testflight accepts a slug', async () => {
  stubToken();
  installMockFetch({ status: 202, body: { data: { id: 3, status: 'queued' } } });
  const { result } = await capture(() => run(['testflight', 'shop-1', '--confirm', ...API]));
  expect(result).toBe(0);
  expect(calls()).toEqual(['POST /api/v1/apps/shop-1/builds/testflight']);
});

test('every ops request encodes the app reference', async () => {
  stubToken();
  installMockFetch({ status: 200, body: { data: {} } });
  const ref = 'a b';
  await ops.getApp('http://test.local', ref);
  await ops.startApp('http://test.local', ref, {});
  await ops.checkSite('http://test.local', ref);
  await ops.getBuild('http://test.local', ref, 3);
  await ops.publishApp('http://test.local', ref, ['apple_appstore']);
  await ops.getInstall('http://test.local', ref);
  await ops.setIcon('http://test.local', ref, 'https://x.com/i.png');
  await ops.setPermissions('http://test.local', ref, { camera: true });
  await ops.getAdaptationBrief('http://test.local', ref);
  await ops.removeApp('http://test.local', ref, { confirm: false });
  await ops.customizeAppearance('http://test.local', ref, {});
  await ops.requestTestFlightBuild('http://test.local', ref);
  expect(requests.length).toBe(12);
  for (const r of requests) {
    expect(r.path.startsWith('/api/v1/apps/a%20b')).toBe(true);
  }
});

test('apps list leads each row with the slug', async () => {
  stubToken();
  installMockFetch(listOf([shop, cafe]));
  const { out } = await capture(() => run(['apps', 'list', ...API]));
  expect(out[0].trim().startsWith('shop-1')).toBe(true);
  expect(out[1].trim().startsWith('cafe')).toBe(true);
});

test('apps list names apps of an earlier account after the rows', async () => {
  stubToken();
  installMockFetch({ status: 200, body: { data: [shop], meta: { last_page: 1, app_recovery: {
    apps: ['Earlier Shop', 'Earlier Blog'],
    expires_at: '2027-01-17T10:00:00+00:00',
    decide_url: 'https://app.example.test/dashboard',
    message: 'Apps of an earlier Appo account with this email are waiting.',
  } } } });
  const { result, out } = await capture(() => run(['apps', 'list', ...API]));
  expect(result).toBe(0);
  expect(out[0].trim().startsWith('shop-1')).toBe(true);
  expect(out[1]).toMatch(/^\s+recover\s+2 app\(s\) of an earlier account are waiting until 2027-01-17: decide on https:\/\/app\.example\.test\/dashboard$/);
});

test('apps list with no apps still names the waiting apps', async () => {
  stubToken();
  installMockFetch({ status: 200, body: { data: [], meta: { last_page: 1, app_recovery: {
    apps: ['Earlier Shop', 'Earlier Blog'],
    expires_at: '2027-01-17T10:00:00+00:00',
    decide_url: 'https://app.example.test/dashboard',
    message: 'Apps of an earlier Appo account with this email are waiting.',
  } } } });
  const { result, out } = await capture(() => run(['apps', 'list', ...API]));
  expect(result).toBe(0);
  expect(out[0]).toMatch(/No apps yet/);
  expect(out[1]).toMatch(/recover\s+2 app\(s\)/);
});

test('listApps keeps returning the plain array', async () => {
  stubToken();
  installMockFetch({ status: 200, body: { data: [shop], meta: { last_page: 1, app_recovery: null } } });
  expect(await ops.listApps('http://test.local')).toEqual([shop]);
});

test('the picker without a terminal lists slugs and the usage names <app>', async () => {
  stubToken();
  installMockFetch(listOf([shop, cafe]));
  const { result, errs } = await capture(() => run(['start', ...API]));
  expect(result).toBe(2);
  expect(errs[0]).toContain('Pass a slug or id: appo start <app>');
  expect(errs[1].trim().startsWith('shop-1')).toBe(true);
});

test('the only app is announced and targeted by its slug', async () => {
  stubToken();
  installMockFetch([listOf([shop]), started]);
  const { out } = await capture(() => run(['start', ...API]));
  expect(out.join('\n')).toContain('Using Shop (shop-1), your only app.');
  expect(calls()).toEqual(['GET /api/v1/apps', 'POST /api/v1/apps/shop-1/start']);
});

test('apps show names the app by its slug', async () => {
  stubToken();
  installMockFetch({ status: 200, body: { data: shop } });
  const { out } = await capture(() => run(['apps', 'show', 'shop-1', ...API]));
  expect(out.join('\n')).toContain('Shop (https://shop.com), shop-1.');
});

test('the help describes <app> as a slug or an id', async () => {
  const { out } = await capture(() => run(['--help']));
  const help = out.join('\n');
  expect(help).toContain('slug or id');
  expect(help).toContain('appo status <app>');
  expect(help).not.toContain('<id>');
});
