import { test, describe, afterEach, expect } from 'vitest';
import { run } from '../../src/cli.mjs';
import {
  installMockFetch,
  resetMockFetch,
  lastRequest,
  requests,
  stubToken,
} from '../helpers/mockFetch.mjs';

// Capture console.log output around an async call (verbs are async).
async function captureLog(fn) {
  const original = console.log;
  const lines = [];
  console.log = (...args) => lines.push(args.join(' '));
  try {
    const result = await fn();
    return { result, lines };
  } finally {
    console.log = original;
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

afterEach(() => resetMockFetch());

const API = ['--api', 'http://test.local'];

// --- publish (POST -> 204, confirm-gated) ---------------------------------

test('publish without --confirm issues NO write and returns 3', async () => {
  stubToken();
  installMockFetch({ status: 204 });
  const { result } = await captureLog(() => run(['publish', '7', '--stores', 'apple_appstore', ...API]));
  expect(result).toBe(3);
  expect(requests.length).toBe(0); // T-01-13: gate before any POST
});

test('publish without --confirm prints a preview (no write performed notice)', async () => {
  stubToken();
  installMockFetch({ status: 204 });
  const { lines } = await captureLog(() =>
    run(['publish', '7', '--stores', 'apple_appstore', ...API]),
  );
  const out = lines.join('\n');
  expect(out).toMatch(/publish/);
  expect(out).toMatch(/no write performed/i);
});

test('publish with --confirm POSTs /publish body {app_stores:[...]} and returns 0', async () => {
  stubToken();
  installMockFetch({ status: 204 });
  const { result } = await captureLog(() =>
    run(['publish', '7', '--stores', 'apple_appstore', '--confirm', ...API]),
  );
  expect(result).toBe(0);
  const req = lastRequest();
  expect(req.method).toBe('POST');
  expect(req.path).toMatch(/\/api\/v1\/apps\/7\/publish$/);
  expect(req.body).toEqual({ app_stores: ['apple_appstore'] });
});

test('publish maps friendly aliases apple/google to canonical tokens', async () => {
  stubToken();
  installMockFetch({ status: 204 });
  await captureLog(() =>
    run(['publish', '7', '--stores', 'apple,google', '--confirm', ...API]),
  );
  const req = lastRequest();
  expect(req.body).toEqual({ app_stores: ['apple_appstore', 'google_playstore'] });
});

test('publish --json on a 204 prints "null" and returns 0', async () => {
  stubToken();
  installMockFetch({ status: 204 });
  const { result, lines } = await captureLog(() =>
    run(['publish', '7', '--stores', 'apple_appstore', '--confirm', '--json', ...API]),
  );
  expect(result).toBe(0);
  expect(lines.join('').trim()).toBe('null');
});

test('publish against a 200 body with demo_account succeeds like the 204 did', async () => {
  stubToken();
  const body = { data: { demo_account: { needed: true, provided: false, url: 'u' } } };
  installMockFetch({ status: 200, body });
  const { result, lines } = await captureLog(() =>
    run(['publish', '7', '--stores', 'apple_appstore', '--confirm', '--json', ...API]),
  );
  expect(result).toBe(0);
  expect(lines.join('').trim()).toBe('null');
});

// IN-01: an explicit empty --stores must not forward [''] — reject as usage err.
test('publish empty --stores returns 2 and issues NO write (IN-01)', async () => {
  stubToken();
  installMockFetch({ status: 204 });
  const result = await silentRun(['publish', '7', '--stores', '', '--confirm', ...API]);
  expect(result).toBe(2);
  expect(requests.length).toBe(0);
});

test('publish --stores with only commas returns 2 (IN-01)', async () => {
  stubToken();
  installMockFetch({ status: 204 });
  const result = await silentRun(['publish', '7', '--stores=,,', '--confirm', ...API]);
  expect(result).toBe(2);
  expect(requests.length).toBe(0);
});

// --stores is validated at the boundary: an unknown token is a usage error
// (exit 2) that names the token and the accepted values, before any request.
async function captureStderr(fn) {
  const original = console.error;
  const lines = [];
  console.error = (...args) => lines.push(args.join(' '));
  try {
    const result = await fn();
    return { result, err: lines.join('\n') };
  } finally {
    console.error = original;
  }
}

describe.each([
  ['ship', '--yes'],
  ['publish', '--confirm'],
])('%s --stores validation', (verb, confirmFlag) => {
  test('an unknown token returns 2, names it and the accepted values, issues no request', async () => {
    stubToken();
    installMockFetch({ status: 200, body: { data: {} } });
    const { result, err } = await captureStderr(() => run([verb, '7', '--stores', 'ios', confirmFlag, ...API]));
    expect(result).toBe(2);
    expect(requests.length).toBe(0);
    expect(err).toContain('"ios"');
    expect(err).toContain('apple, google, apple_appstore, google_playstore');
  });

  test('a valid token mixed with an unknown one returns 2 and issues no request', async () => {
    stubToken();
    installMockFetch({ status: 200, body: { data: {} } });
    const { result, err } = await captureStderr(() => run([verb, '7', '--stores', 'apple,android', confirmFlag, ...API]));
    expect(result).toBe(2);
    expect(requests.length).toBe(0);
    expect(err).toContain('"android"');
  });

  test.each([
    ['--stores', ''],
    ['--stores=,,'],
  ])('an explicit empty value (%s %s) returns 2 and issues no request', async (...stores) => {
    stubToken();
    installMockFetch({ status: 200, body: { data: {} } });
    const { result, err } = await captureStderr(() => run([verb, '7', ...stores.filter((s) => s !== undefined), confirmFlag, ...API]));
    expect(result).toBe(2);
    expect(requests.length).toBe(0);
    expect(err).toContain('--stores needs at least one store');
  });

  test('an unknown token returns 2 under --json too, with no request', async () => {
    stubToken();
    installMockFetch({ status: 200, body: { data: {} } });
    const { result } = await captureStderr(() => run([verb, '7', '--stores', 'ios', confirmFlag, '--json', ...API]));
    expect(result).toBe(2);
    expect(requests.length).toBe(0);
  });

  test.each([
    ['apple', ['apple_appstore']],
    ['google', ['google_playstore']],
    ['apple_appstore,google_playstore', ['apple_appstore', 'google_playstore']],
    ['google, apple', ['google_playstore', 'apple_appstore']],
  ])('valid --stores %s POSTs %j', async (raw, expected) => {
    stubToken();
    installMockFetch({ status: 200, body: { data: {} } });
    await captureStderr(() => captureLog(() => run([verb, '7', '--stores', raw, confirmFlag, ...API])));
    expect(requests.length).toBe(1);
    expect(lastRequest().body).toEqual({ app_stores: expected });
  });
});

test('publish without --stores defaults to both stores and gates (exit 3, no write)', async () => {
  stubToken();
  installMockFetch({ status: 204 });
  const { result } = await captureLog(() => run(['publish', '7', ...API]));
  expect(result).toBe(3);
  expect(requests.length).toBe(0); // gate before any POST
});

test('publish --confirm without --stores POSTs both canonical stores', async () => {
  stubToken();
  installMockFetch({ status: 204 });
  const { result } = await captureLog(() => run(['publish', '7', '--confirm', ...API]));
  expect(result).toBe(0);
  const req = lastRequest();
  expect(req.body).toEqual({ app_stores: ['apple_appstore', 'google_playstore'] });
});

test('publish missing id returns 2', async () => {
  stubToken();
  const result = await silentRun(['publish', ...API]);
  expect(result).toBe(2);
});

// --- push (POST -> 201 with recipients_count, confirm-gated) --------------

const ALLOWANCE = (over = {}) => ({
  limit: 500, used: 498, remaining: 2, resets_at: '2027-01-10T00:00:00Z', devices: 5, will_reach: 2, ...over,
});
const pushIndex = (allowance) => ({ status: 200, body: { data: [], push_allowance: allowance } });
const PUSH_ARGS = ['push', '7', '--title', 'Hi', '--body', 'There', ...API];

test('push without --confirm issues no POST and returns 3', async () => {
  stubToken();
  installMockFetch([pushIndex(ALLOWANCE()), { status: 201, body: { data: { id: 1 }, recipients_count: 42 } }]);
  const { result } = await captureLog(() => run(PUSH_ARGS));
  expect(result).toBe(3);
  expect(requests.filter((r) => r.method !== 'GET').length).toBe(0); // T-01-13
});

test('push preview states the reach, the reset date and the Business plan when truncated', async () => {
  stubToken();
  installMockFetch(pushIndex(ALLOWANCE()));
  const { result, lines } = await captureLog(() => run(PUSH_ARGS));
  const out = lines.join('\n');
  expect(result).toBe(3);
  expect(requests[0].path).toMatch(/\/api\/v1\/apps\/7\/push-notifications\?per_page=1$/);
  expect(out).toMatch(/reach\s+2 of 5 devices/);
  expect(out).toMatch(/resets\s+2027-01-10/);
  expect(out).toMatch(/The Business plan has unlimited push notifications\./);
});

test('push preview with enough allowance shows no Business note', async () => {
  stubToken();
  installMockFetch(pushIndex(ALLOWANCE({ remaining: 100, will_reach: 5 })));
  const { lines } = await captureLog(() => run(PUSH_ARGS));
  const out = lines.join('\n');
  expect(out).toMatch(/reach\s+5 of 5 devices/);
  expect(out).not.toMatch(/Business/);
});

test('push preview without a limit shows the device count and no reset line', async () => {
  stubToken();
  installMockFetch(pushIndex(ALLOWANCE({ limit: null, used: null, remaining: null, resets_at: null, will_reach: 5 })));
  const { lines } = await captureLog(() => run(PUSH_ARGS));
  const out = lines.join('\n');
  expect(out).toMatch(/reach\s+5 devices/);
  expect(out).not.toMatch(/resets/);
  expect(out).not.toMatch(/Business/);
});

test('push preview with nothing remaining names the Business plan and exits 3', async () => {
  stubToken();
  installMockFetch(pushIndex(ALLOWANCE({ used: 500, remaining: 0, will_reach: 0 })));
  const { result, lines } = await captureLog(() => run(PUSH_ARGS));
  const out = lines.join('\n');
  expect(result).toBe(3);
  expect(out).toMatch(/reach\s+0 of 5 devices/);
  expect(out).toMatch(/resets\s+2027-01-10/);
  expect(out).toMatch(/Business plan/);
  expect(requests.filter((r) => r.method !== 'GET').length).toBe(0);
});

test('push --json preview includes push_allowance verbatim', async () => {
  stubToken();
  const allowance = ALLOWANCE();
  installMockFetch(pushIndex(allowance));
  const { result, lines } = await captureLog(() => run([...PUSH_ARGS, '--json']));
  expect(result).toBe(3);
  expect(JSON.parse(lines.join('')).push_allowance).toEqual(allowance);
});

test('push preview is unchanged against a backend without push_allowance', async () => {
  stubToken();
  installMockFetch({ status: 200, body: { data: [] } });
  const { result, lines } = await captureLog(() => run(PUSH_ARGS));
  const out = lines.join('\n');
  expect(result).toBe(3);
  expect(out).not.toMatch(/reach|resets|Business/);
  expect(out).toMatch(/no write performed/i);
});

test('push preview is unchanged when the allowance read fails', async () => {
  stubToken();
  installMockFetch({ status: 500, body: { message: 'boom' } });
  const { result, lines } = await captureLog(() => run(PUSH_ARGS));
  expect(result).toBe(3);
  expect(lines.join('\n')).not.toMatch(/reach/);
});

test('push result states devices reached of how many, sends left and reset date', async () => {
  stubToken();
  installMockFetch([
    pushIndex(ALLOWANCE()),
    { status: 201, body: { data: { id: 1 }, recipients_count: 2, devices_requested: 5, push_allowance: ALLOWANCE({ used: 500, remaining: 0 }) } },
  ]);
  const { result, lines } = await captureLog(() => run([...PUSH_ARGS, '--confirm']));
  expect(result).toBe(0);
  expect(lines.join('\n')).toMatch(/Sent to 2 of 5 devices\. 0 sends left until 2027-01-10\./);
});

test('push result without truncation reads Sent to 5 devices', async () => {
  stubToken();
  installMockFetch([
    pushIndex(ALLOWANCE({ remaining: 100, will_reach: 5 })),
    { status: 201, body: { data: { id: 1 }, recipients_count: 5, devices_requested: 5 } },
  ]);
  const { lines } = await captureLog(() => run([...PUSH_ARGS, '--confirm']));
  expect(lines.join('\n')).toMatch(/Sent to 5 devices\./);
});

test('push exhausted allowance (422) prints the message and next action, exits non-zero', async () => {
  stubToken();
  installMockFetch([
    pushIndex(ALLOWANCE({ used: 500, remaining: 0, will_reach: 0 })),
    { status: 422, body: { error: 'prerequisite_failed', code: 'PUSH_ALLOWANCE_EXHAUSTED', message: 'No push notifications left.', details: { next_action: 'upgrade_plan', resets_at: '2027-01-10T00:00:00Z', dashboard_url: 'https://example.test/plans' } } },
  ]);
  const errors = [];
  const original = console.error;
  console.error = (...a) => errors.push(a.join(' '));
  let result;
  try {
    result = await run([...PUSH_ARGS, '--confirm']);
  } finally {
    console.error = original;
  }
  expect(result).not.toBe(0);
  const out = errors.join('\n');
  expect(out).toMatch(/No push notifications left\./);
  expect(out).toMatch(/upgrade_plan/);
});

test('push with --confirm POSTs /push-notifications body {title,body} and returns 0', async () => {
  stubToken();
  installMockFetch({ status: 201, body: { data: { id: 1 }, recipients_count: 42 } });
  const { result } = await captureLog(() =>
    run(['push', '7', '--title', 'Hi', '--body', 'There', '--confirm', ...API]),
  );
  expect(result).toBe(0);
  const req = requests.find((r) => r.method === 'POST');
  expect(req.method).toBe('POST');
  expect(req.path).toMatch(/\/api\/v1\/apps\/7\/push-notifications$/);
  expect(req.body).toEqual({ title: 'Hi', body: 'There' });
});

test('push includes optional fields in the body when supplied', async () => {
  stubToken();
  installMockFetch({ status: 201, body: { data: { id: 1 }, recipients_count: 1 } });
  await captureLog(() =>
    run([
      'push', '7', '--title', 'Hi', '--body', 'There',
      '--target-url', 'https://x', '--image-path', '/p.png', '--scheduled-at', '2026-07-01T10:00:00Z',
      '--confirm', ...API,
    ]),
  );
  const req = lastRequest();
  expect(req.body).toEqual({
    title: 'Hi',
    body: 'There',
    target_url: 'https://x',
    image_path: '/p.png',
    scheduled_at: '2026-07-01T10:00:00Z',
  });
});

test('push human render reads recipients_count off the envelope sibling', async () => {
  stubToken();
  installMockFetch({ status: 201, body: { data: { id: 1 }, recipients_count: 42 } });
  const { lines } = await captureLog(() =>
    run(['push', '7', '--title', 'Hi', '--body', 'There', '--confirm', ...API]),
  );
  expect(lines.join('\n')).toMatch(/Sent to 42 device\(s\)\./);
});

test('push --confirm --json prints the full 201 envelope verbatim', async () => {
  stubToken();
  const body = { data: { id: 1, title: 'Hi' }, recipients_count: 42 };
  installMockFetch({ status: 201, body });
  const { result, lines } = await captureLog(() =>
    run(['push', '7', '--title', 'Hi', '--body', 'There', '--confirm', '--json', ...API]),
  );
  expect(result).toBe(0);
  expect(JSON.parse(lines.join(''))).toEqual(body);
});

// WR-02: a value beginning with `--` must be representable, not swallowed as a
// flag. The `--key=value` form escapes it inline.
test('push --body=--value sends a body that begins with -- (WR-02 key=value)', async () => {
  stubToken();
  installMockFetch({ status: 201, body: { data: { id: 1 }, recipients_count: 1 } });
  await captureLog(() =>
    run(['push', '7', '--title', 'Hi', '--body=--see attached', '--confirm', ...API]),
  );
  const req = lastRequest();
  expect(req.body).toEqual({ title: 'Hi', body: '--see attached' });
});

// WR-02: the `--` sentinel ends option parsing; later tokens are positional.
test('-- sentinel ends option parsing (WR-02)', async () => {
  stubToken();
  installMockFetch({ status: 200, body: { data: { id: 7 } } });
  await captureLog(() => run(['status', ...API, '--', '7']));
  const req = lastRequest();
  expect(req.path).toMatch(/\/api\/v1\/apps\/7$/);
});

// IN-02: a 2xx with no recipients_count must not throw — report 0.
test('push with an empty 2xx body reports 0 device(s) without throwing (IN-02)', async () => {
  stubToken();
  installMockFetch({ status: 201, body: null });
  const { result, lines } = await captureLog(() =>
    run(['push', '7', '--title', 'Hi', '--body', 'There', '--confirm', ...API]),
  );
  expect(result).toBe(0);
  expect(lines.join('\n')).toMatch(/Sent to 0 device\(s\)\./);
});

test('push missing --title returns 2', async () => {
  stubToken();
  const result = await silentRun(['push', '7', '--body', 'There', ...API]);
  expect(result).toBe(2);
});

test('push missing --body returns 2', async () => {
  stubToken();
  const result = await silentRun(['push', '7', '--title', 'Hi', ...API]);
  expect(result).toBe(2);
});

// --- apps remove (DELETE, server-side dry run) -----------------------------

describe('apps remove', () => {
  const dryRun = { will: 'delete', app: 7, name: 'Shop', confirm_required: true, note: 'This removes Shop for good.' };
  const removed = { deleted: true, app: 7, name: 'Shop', message: 'Shop was removed.' };

  test('without --confirm sends one DELETE without a query and exits 3', async () => {
    stubToken();
    installMockFetch({ status: 200, body: dryRun });
    const { result, lines } = await captureLog(() => run(['apps', 'remove', '7', ...API]));
    expect(result).toBe(3);
    expect(requests.length).toBe(1);
    expect(lastRequest().method).toBe('DELETE');
    expect(lastRequest().url.endsWith('/api/v1/apps/7')).toBe(true);
    expect(lines.join('\n')).toContain('This removes Shop for good.');
    expect(lines).not.toContain('Add --confirm to remove it.');
  });

  test('dry run without a server note prints the CLI hint', async () => {
    stubToken();
    installMockFetch({ status: 200, body: { will: 'delete', app: 7, name: 'Shop', confirm_required: true } });
    const { result, lines } = await captureLog(() => run(['apps', 'remove', '7', ...API]));
    expect(result).toBe(3);
    expect(lines).toContain('Add --confirm to remove it.');
  });

  test('with --confirm sends ?confirm=1, prints the message, exits 0', async () => {
    stubToken();
    installMockFetch({ status: 200, body: removed });
    const { result, lines } = await captureLog(() => run(['apps', 'remove', '7', '--confirm', ...API]));
    expect(result).toBe(0);
    expect(requests.length).toBe(1);
    expect(lastRequest().url.endsWith('/api/v1/apps/7?confirm=1')).toBe(true);
    expect(lines.join('\n')).toContain('Shop was removed.');
  });

  test('--json dry run prints the body and exits 3', async () => {
    stubToken();
    installMockFetch({ status: 200, body: dryRun });
    const { result, lines } = await captureLog(() => run(['apps', 'remove', '7', '--json', ...API]));
    expect(result).toBe(3);
    expect(JSON.parse(lines.join('\n'))).toEqual(dryRun);
  });

  test('--json --confirm prints the body and exits 0', async () => {
    stubToken();
    installMockFetch({ status: 200, body: removed });
    const { result, lines } = await captureLog(() => run(['apps', 'remove', '7', '--json', '--confirm', ...API]));
    expect(result).toBe(0);
    expect(JSON.parse(lines.join('\n'))).toEqual(removed);
  });

  test('refused removal prints Blocked and Next, exits 1, no second request', async () => {
    stubToken();
    installMockFetch({
      status: 422,
      body: {
        error: 'prerequisite_failed',
        code: 'app_published',
        message: 'The app is published.',
        details: { next_action: 'Contact support', dashboard_url: 'https://example.test/apps/7' },
      },
    });
    const original = console.error;
    const errors = [];
    console.error = (...args) => errors.push(args.join(' '));
    let result;
    try {
      result = await run(['apps', 'remove', '7', '--confirm', ...API]);
    } finally {
      console.error = original;
    }
    expect(result).toBe(1);
    expect(requests.length).toBe(1);
    const out = errors.join('\n');
    expect(out).toContain('Blocked: The app is published.');
    expect(out).toContain('Next: Contact support -> https://example.test/apps/7');
  });

  test('404 exits 1', async () => {
    stubToken();
    installMockFetch({ status: 404, body: { message: 'Not found' } });
    expect(await silentRun(['apps', 'remove', '99', '--confirm', ...API])).toBe(1);
  });

  test('missing id without a terminal exits 2 with usage', async () => {
    stubToken();
    installMockFetch({ status: 200, body: dryRun });
    const original = console.error;
    const errors = [];
    console.error = (...args) => errors.push(args.join(' '));
    let result;
    try {
      result = await run(['apps', 'remove', ...API]);
    } finally {
      console.error = original;
    }
    expect(result).toBe(2);
    expect(errors.join('\n')).toContain('Usage: appo apps remove <app> [--confirm]');
    expect(requests.length).toBe(0);
  });
});

// --- explicit values on the boolean confirm flag ---------------------------

describe('--confirm with an explicit value', () => {
  const dryRun = { will: 'delete', app: 7, name: 'Shop', confirm_required: true, note: 'This removes Shop for good.' };
  const removed = { deleted: true, app: 7, name: 'Shop', message: 'Shop was removed.' };

  for (const value of ['false', 'no', '0', 'FALSE']) {
    test(`apps remove --confirm=${value} stays a dry run`, async () => {
      stubToken();
      installMockFetch({ status: 200, body: dryRun });
      const { result } = await captureLog(() => run(['apps', 'remove', '7', `--confirm=${value}`, ...API]));
      expect(result).toBe(3);
      expect(lastRequest().url.endsWith('/api/v1/apps/7')).toBe(true);
    });
  }

  for (const value of ['true', 'yes', '1']) {
    test(`apps remove --confirm=${value} removes`, async () => {
      stubToken();
      installMockFetch({ status: 200, body: removed });
      const { result } = await captureLog(() => run(['apps', 'remove', '7', `--confirm=${value}`, ...API]));
      expect(result).toBe(0);
      expect(lastRequest().url.endsWith('/api/v1/apps/7?confirm=1')).toBe(true);
    });
  }

  test('an unrecognised value is not a confirmation', async () => {
    stubToken();
    installMockFetch({ status: 200, body: dryRun });
    const { result } = await captureLog(() => run(['apps', 'remove', '7', '--confirm=maybe', ...API]));
    expect(result).toBe(3);
    expect(lastRequest().url.endsWith('/api/v1/apps/7')).toBe(true);
  });

  test('publish --confirm=false issues no write', async () => {
    stubToken();
    installMockFetch({ status: 204 });
    const { result } = await captureLog(() => run(['publish', '7', '--stores', 'apple_appstore', '--confirm=false', ...API]));
    expect(result).toBe(3);
    expect(requests.length).toBe(0);
  });

  test('testflight --confirm=no issues no request', async () => {
    stubToken();
    installMockFetch({ status: 202, body: {} });
    const { result } = await captureLog(() => run(['testflight', '7', '--confirm=no', ...API]));
    expect(result).toBe(3);
    expect(requests.length).toBe(0);
  });

  test('customize --confirm=0 sends no confirm in the body', async () => {
    stubToken();
    installMockFetch({ status: 200, body: { confirm_required: true, block: { css: 'create' }, css_bytes: 10, js_bytes: 0, limit_bytes: 50000 } });
    const { result } = await captureLog(() => run(['customize', '7', '--css', 'body{}', '--confirm=0', ...API]));
    expect(result).toBe(3);
    expect(lastRequest().body.confirm).toBeUndefined();
  });
});

describe('apps remove: app id validation', () => {
  test('a non-numeric id exits 2 with no request', async () => {
    stubToken();
    installMockFetch({ status: 200, body: { deleted: true } });
    const result = await silentRun(['apps', 'remove', '5/x', '--confirm', ...API]);
    expect(result).toBe(2);
    expect(requests.length).toBe(0);
  });
});
