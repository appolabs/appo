import { test, beforeEach, afterEach, expect } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../../src/cli.mjs';
import {
  installMockFetch,
  resetMockFetch,
  lastRequest,
  requests,
} from '../helpers/mockFetch.mjs';
import {
  storedToken,
  readConfig,
  writeProfile,
  writeConfig,
} from '../../src/config.mjs';

// Capture both console.log and console.error around an async call so the logout
// warning (emitted via console.error) and the PAT-leak sweep can inspect
// everything the verb might have emitted. The copied harness intercepts ONLY
// console.log + console.error (NOT console.warn) — the cli warning path uses
// console.error to be captured here.
async function captureAll(fn) {
  const log = console.log;
  const err = console.error;
  const lines = [];
  console.log = (...args) => lines.push(args.join(' '));
  console.error = (...args) => lines.push(args.join(' '));
  try {
    const result = await fn();
    return { result, lines };
  } finally {
    console.log = log;
    console.error = err;
  }
}

// Run with console.error muted (usage-guard branches write to stderr).
async function silentRun(argv) {
  const original = console.error;
  console.error = () => {};
  try {
    return await run(argv);
  } finally {
    console.error = original;
  }
}

let tmpDir;

// Lazy config path: config.mjs resolves configPath() per call, so setting
// APPO_CONFIG_HOME here in beforeEach is honored on the next read/write despite
// ESM import hoisting. Each test gets a fresh isolated config dir — the real
// ~/.appo/config.json is never touched.
beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), 'appo-cli-'));
  process.env.APPO_CONFIG_HOME = tmpDir;
});

afterEach(() => {
  resetMockFetch();
  const dir = tmpDir;
  delete process.env.APPO_TOKEN;
  delete process.env.APPO_ENV;
  delete process.env.APPO_API_BASE;
  delete process.env.APPO_CONFIG_HOME;
  if (dir) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const API = ['--api', 'http://test.local'];

// --- logout: revoke + always-clear (D-10/D-11) ----------------------------

test('logout 204 issues DELETE /user/tokens/current and clears the local token', async () => {
  writeProfile('default', { api_base: 'http://test.local', token: 'disk-tok' });
  installMockFetch({ status: 204, body: null });

  const { result, lines } = await captureAll(() => run(['logout', ...API]));

  expect(result).toBe(0);
  expect(lastRequest().method).toBe('DELETE');
  expect(lastRequest().path).toMatch(/\/api\/v1\/user\/tokens\/current$/);
  expect(storedToken('default')).toBe(null);
  expect(lines.join('\n')).toMatch(/default/);
});

test('logout 401 (already invalid) still clears the local token + warns, exit 0', async () => {
  writeProfile('default', { api_base: 'http://test.local', token: 'disk-tok' });
  installMockFetch({ status: 401, body: { error: 'unauthorized' } });

  const { result, lines } = await captureAll(() => run(['logout', ...API]));

  expect(result).toBe(0);
  expect(storedToken('default')).toBe(null); // cleared anyway (finally)
  const out = lines.join('\n');
  expect(out).toMatch(/Could not confirm/i);
  expect(out).not.toMatch(/disk-tok/);
});

test('logout network error still clears the local token + warns, exit 0', async () => {
  writeProfile('default', { api_base: 'http://test.local', token: 'disk-tok' });
  // One-off throwing fetch; resetMockFetch/afterEach restores globalThis.fetch.
  installMockFetch({ status: 204, body: null });
  globalThis.fetch = async () => {
    throw new Error('network');
  };

  const { result, lines } = await captureAll(() => run(['logout', ...API]));

  expect(result).toBe(0);
  expect(storedToken('default')).toBe(null);
  const out = lines.join('\n');
  expect(out).toMatch(/Could not confirm/i);
  expect(out).not.toMatch(/disk-tok/);
});

test('logout --env staging clears only staging, siblings untouched (per-env)', async () => {
  writeProfile('default', { api_base: 'http://test.local', token: 'default-tok' });
  writeProfile('staging', { api_base: 'http://test.local', token: 'stg-tok' });
  installMockFetch({ status: 204, body: null });

  const result = await run(['logout', '--env', 'staging', ...API]);

  expect(result).toBe(0);
  expect(storedToken('staging')).toBe(null);
  expect(storedToken('default')).toBe('default-tok'); // sibling untouched
});

// --- whoami: env + api_base + liveness (D-12) ------------------------------

test('whoami 200 reports env + api_base + app count, never the token', async () => {
  writeProfile('default', { api_base: 'http://test.local', token: 'disk-tok' });
  installMockFetch({ status: 200, body: { data: [{ id: 1 }, { id: 2 }] } });

  const { result, lines } = await captureAll(() => run(['whoami', ...API]));

  expect(result).toBe(0);
  const out = lines.join('\n');
  expect(out).toMatch(/default/);
  expect(out).toMatch(/test\.local/);
  expect(out).toMatch(/2 app\(s\)/);
  expect(out).not.toMatch(/disk-tok/);
});

test('whoami names apps of an earlier account waiting on the dashboard', async () => {
  writeProfile('default', { api_base: 'http://test.local', token: 'disk-tok' });
  installMockFetch({ status: 200, body: { data: [], meta: { app_recovery: {
    apps: ['Earlier Shop', 'Earlier Blog'],
    expires_at: '2027-01-17T10:00:00+00:00',
    decide_url: 'https://app.example.test/dashboard',
    message: 'Apps of an earlier Appo account with this email are waiting.',
  } } } });

  const { result, lines } = await captureAll(() => run(['whoami', ...API]));

  expect(result).toBe(0);
  const out = lines.join('\n');
  expect(out).toMatch(/recover\s+2 app\(s\) of an earlier account are waiting until 2027-01-17: decide on https:\/\/app\.example\.test\/dashboard/);
  expect(out).not.toMatch(/disk-tok/);
});

test('whoami without a recovery offer prints no recover line', async () => {
  writeProfile('default', { api_base: 'http://test.local', token: 'disk-tok' });
  installMockFetch({ status: 200, body: { data: [{ id: 1 }], meta: { app_recovery: null } } });

  const { lines } = await captureAll(() => run(['whoami', ...API]));

  expect(lines.join('\n')).not.toMatch(/recover/);
});

test('whoami 401 names the env + appo login, exit 1, no token printed', async () => {
  writeProfile('default', { api_base: 'http://test.local', token: 'disk-tok' });
  installMockFetch({ status: 401, body: { error: 'unauthorized' } });

  const { result, lines } = await captureAll(() => run(['whoami', ...API]));

  expect(result).toBe(1);
  const out = lines.join('\n');
  expect(out).toMatch(/default/);
  expect(out).toMatch(/appo login/);
  expect(out).not.toMatch(/disk-tok/);
});

test('whoami with no token returns 1 and makes no network call', async () => {
  writeConfig({ current: 'default', profiles: {} });
  installMockFetch({ status: 200, body: { data: [] } });

  const { result, lines } = await captureAll(() => run(['whoami', ...API]));

  expect(result).toBe(1);
  expect(requests.length).toBe(0);
  expect(lines.join('\n')).toMatch(/appo login/);
});

// --- env list / env use (D-04/D-13) ---------------------------------------

test('env list marks the active profile and prints no token', async () => {
  writeProfile('production', { api_base: 'http://prod.local', token: 'prod-tok' });
  writeProfile('staging', { api_base: 'http://stg.local', token: 'stg-tok' });
  writeConfig({ ...readConfig(), current: 'staging' });

  const { result, lines } = await captureAll(() => run(['env', 'list']));

  expect(result).toBe(0);
  const out = lines.join('\n');
  expect(out).toMatch(/production/);
  expect(out).toMatch(/staging/);
  expect(out).toMatch(/\*\s+staging/); // active marked
  expect(out).not.toMatch(/prod-tok/);
  expect(out).not.toMatch(/stg-tok/);
});

test('env list on an empty config prints a hint, exit 0', async () => {
  const { result, lines } = await captureAll(() => run(['env', 'list']));

  expect(result).toBe(0);
  expect(lines.join('\n')).toMatch(/No environments yet.*appo login/i);
});

test('env use <name> sets current; unknown -> 2; missing -> 2', async () => {
  writeProfile('staging', { api_base: 'http://stg.local', token: 'stg-tok' });

  const ok = await run(['env', 'use', 'staging']);
  expect(ok).toBe(0);
  expect(readConfig().current).toBe('staging');

  const unknown = await silentRun(['env', 'use', 'nope']);
  expect(unknown).toBe(2);

  const missing = await silentRun(['env', 'use']);
  expect(missing).toBe(2);
});

// --- value-less / empty flag guards (exit 2) ------------------------------

test('--env= (empty value) is a usage error, exit 2', async () => {
  expect(await silentRun(['whoami', '--env='])).toBe(2);
});

test('--api= (empty value) is a usage error, exit 2', async () => {
  expect(await silentRun(['whoami', '--api='])).toBe(2);
});

test('--token= (empty value) is a usage error, exit 2 (no device flow)', async () => {
  expect(await silentRun(['login', '--token='])).toBe(2);
});

// --- --env override (Pitfall 7) -------------------------------------------

test('--env staging overrides current for both token and api_base', async () => {
  writeProfile('production', { api_base: 'http://prod.local', token: 'prod-tok' });
  writeProfile('staging', { api_base: 'http://stg.local', token: 'stg-tok' });
  writeConfig({ ...readConfig(), current: 'production' });
  installMockFetch({ status: 200, body: { data: [] } });

  // No --api so the staging profile's api_base is used.
  await silentRun(['whoami', '--env', 'staging']);

  const req = lastRequest();
  expect(req.headers.Authorization).toBe('Bearer stg-tok');
  expect(req.url).toMatch(/stg\.local/);
  expect(req.url).not.toMatch(/prod\.local/);
});

// WR-01: ops-routed verbs (apps create / ship) must also honor --env.
// The ops.* wrappers previously called apiFetch WITHOUT env, so storedToken()
// re-resolved to `current` — sending the WRONG profile's token to the --env host.
test('--env staging is honored by an ops-routed verb (apps create) — WR-01', async () => {
  writeProfile('production', { api_base: 'http://prod.local', token: 'prod-tok' });
  writeProfile('staging', { api_base: 'http://stg.local', token: 'stg-tok' });
  writeConfig({ ...readConfig(), current: 'production' });
  installMockFetch({ status: 201, body: { data: { id: 9 } } });

  await silentRun(['apps', 'create', '--env', 'staging', '--name', 'X', '--url', 'https://x', '--owner-authorized', '--accept-tos']);

  const req = lastRequest();
  expect(req.headers.Authorization).toBe('Bearer stg-tok');   // staging token, not production's
  expect(req.url).toMatch(/stg\.local/);
  expect(req.url).not.toMatch(/prod\.local/);
});

// --- login --token (D-07) -------------------------------------------------

test('login --token stores on 200 without echoing the PAT', async () => {
  installMockFetch({ status: 200, body: { data: [] } });

  const { result, lines } = await captureAll(() =>
    run(['login', '--token', 'good-pat', ...API]),
  );

  expect(result).toBe(0);
  expect(storedToken('default')).toBe('good-pat');
  expect(lines.join('\n')).not.toMatch(/good-pat/);
});

test('login --token refuses on 401: stores nothing, single probe, no PAT echo', async () => {
  installMockFetch({ status: 401, body: { error: 'unauthorized' } });

  const before = storedToken('default');
  const { result, lines } = await captureAll(() =>
    run(['login', '--token', 'bad-pat', ...API]),
  );

  expect(result).toBe(1);
  expect(storedToken('default')).toBe(before);
  expect(requests.length).toBe(1); // only the validation probe
  expect(lines.join('\n')).not.toMatch(/bad-pat/);
});

// --- value-less flag guards -----------------------------------------------

test('value-less --env returns a usage error (exit 2)', async () => {
  const result = await silentRun(['whoami', '--env']);
  expect(result).toBe(2);
});

// --- PAT-never-printed sweep ----------------------------------------------

test('no auth verb ever prints a stored token (cross-verb sweep)', async () => {
  writeProfile('production', { api_base: 'http://prod.local', token: 'prod-tok' });
  writeProfile('staging', { api_base: 'http://stg.local', token: 'stg-tok' });
  writeConfig({ ...readConfig(), current: 'production' });

  const all = [];

  installMockFetch({ status: 200, body: { data: [{ id: 1 }] } });
  const w = await captureAll(() => run(['whoami', ...API]));
  all.push(...w.lines);

  const e = await captureAll(() => run(['env', 'list']));
  all.push(...e.lines);

  installMockFetch({ status: 204, body: null });
  const l = await captureAll(() => run(['logout', ...API]));
  all.push(...l.lines);

  installMockFetch({ status: 200, body: { data: [] } });
  const t = await captureAll(() => run(['login', '--token', 'good-pat', ...API]));
  all.push(...t.lines);

  const out = all.join('\n');
  for (const tok of ['prod-tok', 'stg-tok', 'good-pat']) {
    expect(out).not.toMatch(new RegExp(tok));
  }
});
