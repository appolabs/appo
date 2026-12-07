import { test, describe, afterEach, beforeEach, expect, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { run } from '../../src/cli.mjs';
import { installMockFetch, resetMockFetch, lastRequest, requests, stubToken } from '../helpers/mockFetch.mjs';

const API = ['--api', 'http://test.local'];
let tmp;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'appo-customize-'));
});
afterEach(() => {
  resetMockFetch();
  vi.restoreAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function capture(argv) {
  const out = [];
  const err = [];
  const log = vi.spyOn(console, 'log').mockImplementation((...a) => out.push(a.join(' ')));
  const error = vi.spyOn(console, 'error').mockImplementation((...a) => err.push(a.join(' ')));
  try {
    const result = await run(argv);
    return { result, out: out.join('\n'), err: err.join('\n') };
  } finally {
    log.mockRestore();
    error.mockRestore();
  }
}

function stubStdin(text) {
  const original = fs.readFileSync;
  vi.spyOn(fs, 'readFileSync').mockImplementation((p, ...rest) => (p === 0 ? text : original(p, ...rest)));
}

const block = { injected_css: 'a{color:red}', injected_javascript: null };
const readBody = { app: 7, fields: [], previous_block: block, css_bytes: 12, js_bytes: 0, limit_bytes: 50000, preparation: {} };
const dryBody = {
  will: 'customize', app: 7, fields: ['injected_css'], block: { injected_css: 'rewrite', injected_javascript: 'none' },
  css_bytes: 4, js_bytes: 0, limit_bytes: 50000, previous_block: block, confirm_required: true, note: 'Server note.',
};
const appliedBody = { customized: true, app: 7, fields: ['injected_css'], previous_block: block };

describe('appo customize', () => {
  test('read: one PATCH with empty body, prints the block and bytes, exit 0', async () => {
    stubToken();
    installMockFetch({ status: 200, body: readBody });
    const { result, out } = await capture(['customize', '7', ...API]);
    expect(result).toBe(0);
    expect(requests.length).toBe(1);
    expect(lastRequest().method).toBe('PATCH');
    expect(lastRequest().body).toEqual({});
    expect(out).toContain('CSS: 12 of 50000 bytes');
    expect(out).toContain('a{color:red}');
    expect(out).toContain('Current JavaScript block: none');
    expect(out).not.toMatch(/preview/i);
  });

  test('--out writes the block bodies to files and prints the paths', async () => {
    stubToken();
    installMockFetch({ status: 200, body: readBody });
    const { result, out } = await capture(['customize', '7', '--out', tmp, ...API]);
    expect(result).toBe(0);
    expect(fs.readFileSync(path.join(tmp, 'appo-assistant.css'), 'utf8')).toBe('a{color:red}');
    expect(fs.existsSync(path.join(tmp, 'appo-assistant.js'))).toBe(false);
    expect(out).toContain(path.join(tmp, 'appo-assistant.css'));
  });

  test('--out refuses to overwrite a differing file, identical content is kept', async () => {
    stubToken();
    fs.writeFileSync(path.join(tmp, 'appo-assistant.css'), 'edited');
    installMockFetch({ status: 200, body: readBody });
    const { result, err } = await capture(['customize', '7', '--out', tmp, ...API]);
    expect(result).toBe(2);
    expect(err).toContain('appo-assistant.css');
    expect(fs.readFileSync(path.join(tmp, 'appo-assistant.css'), 'utf8')).toBe('edited');

    fs.writeFileSync(path.join(tmp, 'appo-assistant.css'), 'a{color:red}');
    installMockFetch({ status: 200, body: readBody });
    const again = await capture(['customize', '7', '--out', tmp, ...API]);
    expect(again.result).toBe(0);
  });

  test('dry run: no confirm key, no mode key, actions and bytes printed, exit 3', async () => {
    stubToken();
    installMockFetch({ status: 200, body: dryBody });
    const { result, out } = await capture(['customize', '7', '--css', 'a{}', ...API]);
    expect(result).toBe(3);
    expect(lastRequest().body).toEqual({ injected_css: 'a{}' });
    expect('confirm' in lastRequest().body).toBe(false);
    expect('mode' in lastRequest().body).toBe(false);
    expect(out.split('\n')[0]).toBe('Server note.');
    expect(out).toContain('CSS: rewrite the block; 4 of 50000 bytes');
    expect(out).toContain('JavaScript: no block, nothing removed');
    expect(out).toContain('a{color:red}');
    expect(out).not.toMatch(/preview/i);
  });

  test('dry run with the server note prints it once, without a repeated hint', async () => {
    stubToken();
    const note = 'Dry run: nothing was written. Add --confirm to write it.';
    installMockFetch({ status: 200, body: { ...dryBody, note } });
    const { result, out } = await capture(['customize', '7', '--css', 'a{}', ...API]);
    expect(result).toBe(3);
    expect(out.split('\n')[0]).toBe(note);
    expect(out.match(/Add --confirm/g)).toHaveLength(1);
    expect(out.match(/Dry run/g)).toHaveLength(1);
  });

  test('dry run without a server note prints the CLI header and hint', async () => {
    stubToken();
    const withoutNote = { ...dryBody };
    delete withoutNote.note;
    installMockFetch({ status: 200, body: withoutNote });
    const { result, out } = await capture(['customize', '7', '--css', 'a{}', ...API]);
    expect(result).toBe(3);
    expect(out).toContain('Dry run: nothing written.');
    expect(out).toContain('Add --confirm to write it.');
  });

  test('action words for insert and remove', async () => {
    stubToken();
    installMockFetch({ status: 200, body: { ...dryBody, block: { injected_css: 'insert', injected_javascript: 'remove' } } });
    const { out } = await capture(['customize', '7', '--css', 'a{}', '--js', '', ...API]);
    expect(out).toContain('CSS: create the block');
    expect(out).toContain('JavaScript: remove the block');
  });

  test('--confirm sends confirm true and prints the written fields, exit 0', async () => {
    stubToken();
    installMockFetch({ status: 200, body: appliedBody });
    const { result, out } = await capture(['customize', '7', '--css', 'a{}', '--confirm', ...API]);
    expect(result).toBe(0);
    expect(lastRequest().body).toEqual({ injected_css: 'a{}', confirm: true });
    expect('mode' in lastRequest().body).toBe(false);
    expect(out).toContain('Written: CSS.');
    expect(out).not.toMatch(/preview/i);
  });

  test('no-op prints that nothing changed, exit 0', async () => {
    stubToken();
    installMockFetch({ status: 200, body: { customized: false, app: 7, fields: [], previous_block: block } });
    const { result, out } = await capture(['customize', '7', '--css', 'a{}', '--confirm', ...API]);
    expect(result).toBe(0);
    expect(out).toContain('Nothing changed.');
  });

  test('--css-file reads the file', async () => {
    stubToken();
    const file = path.join(tmp, 'x.css');
    fs.writeFileSync(file, 'b{}');
    installMockFetch({ status: 200, body: dryBody });
    await capture(['customize', '7', '--css-file', file, ...API]);
    expect(lastRequest().body).toEqual({ injected_css: 'b{}' });
  });

  test('--css-file - and --js-file - read stdin', async () => {
    stubToken();
    stubStdin('c{}');
    installMockFetch({ status: 200, body: dryBody });
    await capture(['customize', '7', '--css-file', '-', ...API]);
    expect(lastRequest().body).toEqual({ injected_css: 'c{}' });
    installMockFetch({ status: 200, body: dryBody });
    await capture(['customize', '7', '--js-file', '-', ...API]);
    expect(lastRequest().body).toEqual({ injected_javascript: 'c{}' });
  });

  test('both file flags set to - is exit 2 with no request', async () => {
    stubToken();
    installMockFetch({ status: 200, body: dryBody });
    const { result } = await capture(['customize', '7', '--css-file', '-', '--js-file', '-', ...API]);
    expect(result).toBe(2);
    expect(requests.length).toBe(0);
  });

  test('inline value with its file twin is exit 2', async () => {
    stubToken();
    installMockFetch({ status: 200, body: dryBody });
    expect((await capture(['customize', '7', '--css', 'a{}', '--css-file', 'x', ...API])).result).toBe(2);
    expect((await capture(['customize', '7', '--js', 'a', '--js-file', 'x', ...API])).result).toBe(2);
    expect(requests.length).toBe(0);
  });

  test('bare --css is exit 2', async () => {
    stubToken();
    installMockFetch({ status: 200, body: dryBody });
    const { result } = await capture(['customize', '7', '--css', ...API]);
    expect(result).toBe(2);
    expect(requests.length).toBe(0);
  });

  test('--css with an empty value sends an empty string', async () => {
    stubToken();
    installMockFetch({ status: 200, body: dryBody });
    await capture(['customize', '7', '--css', '', ...API]);
    expect(lastRequest().body).toEqual({ injected_css: '' });
  });

  test('--preset is sent with the code', async () => {
    stubToken();
    installMockFetch({ status: 200, body: dryBody });
    await capture(['customize', '7', '--css', 'a{}', '--preset', 'safe-area', ...API]);
    expect(lastRequest().body).toEqual({ injected_css: 'a{}', preset: 'safe-area' });
  });

  test('--out with --confirm is exit 2', async () => {
    stubToken();
    installMockFetch({ status: 200, body: appliedBody });
    const { result } = await capture(['customize', '7', '--out', tmp, '--confirm', ...API]);
    expect(result).toBe(2);
    expect(requests.length).toBe(0);
  });

  test('422 refusal prints the message, exit 1', async () => {
    stubToken();
    installMockFetch({ status: 422, body: { error: 'validation_error', code: 'too_large', message: 'The block is too large.' } });
    const { result, err } = await capture(['customize', '7', '--css', 'a{}', '--confirm', ...API]);
    expect(result).toBe(1);
    expect(err).toContain('Error: The block is too large.');
  });

  test('a changed_meanwhile refusal prints the server message, exit 1', async () => {
    stubToken();
    const message = 'The code of the app changed after this request read it. Nothing was changed. Send the request again.';
    installMockFetch({ status: 422, body: { error: 'validation_error', code: 'changed_meanwhile', message, details: {} } });
    const { result, err } = await capture(['customize', '7', '--css', 'a{}', '--confirm', ...API]);
    expect(result).toBe(1);
    expect(err).toContain(`Error: ${message}`);
  });

  test('--json: dry run exits 3, read and confirmed exit 0, body printed', async () => {
    stubToken();
    installMockFetch({ status: 200, body: dryBody });
    const dry = await capture(['customize', '7', '--css', 'a{}', '--json', ...API]);
    expect(dry.result).toBe(3);
    expect(JSON.parse(dry.out)).toEqual(dryBody);
    installMockFetch({ status: 200, body: readBody });
    expect((await capture(['customize', '7', '--json', ...API])).result).toBe(0);
    installMockFetch({ status: 200, body: appliedBody });
    const done = await capture(['customize', '7', '--css', 'a{}', '--confirm', '--json', ...API]);
    expect(done.result).toBe(0);
    expect(JSON.parse(done.out)).toEqual(appliedBody);
  });

  test('missing id without a terminal is exit 2 with usage', async () => {
    stubToken();
    const { result, err } = await capture(['customize', ...API]);
    expect(result).toBe(2);
    expect(err).toContain('Usage: appo customize <app>');
  });

  test('unreadable --css-file is exit 2 naming the path', async () => {
    stubToken();
    installMockFetch({ status: 200, body: dryBody });
    const missing = path.join(tmp, 'nope.css');
    const { result, err } = await capture(['customize', '7', '--css-file', missing, ...API]);
    expect(result).toBe(2);
    expect(err).toContain(missing);
    expect(requests.length).toBe(0);
  });

  test('control characters in server text are stripped', async () => {
    stubToken();
    installMockFetch({ status: 200, body: { ...dryBody, note: 'ok\u001b[31mred' } });
    const { out } = await capture(['customize', '7', '--css', 'a{}', ...API]);
    expect(out).not.toContain('\u001b');
  });
});

describe('appo customize: app id validation', () => {
  test('a reference that is neither a slug nor an id exits 2, sends no request and echoes no control character', async () => {
    stubToken();
    installMockFetch({ status: 200, body: readBody });
    const { result, err } = await capture(['customize', '5?confirm=1\u001b[31m', '--css', 'a{}', ...API]);
    expect(result).toBe(2);
    expect(err).toContain('Invalid app "');
    expect(err).not.toContain('\u001b');
    expect(requests.length).toBe(0);
  });
});

describe('appo customize: server notes', () => {
  test('read prints the preparation note', async () => {
    stubToken();
    installMockFetch({ status: 200, body: { ...readBody, preparation_note: 'Appo has not prepared this site yet.' } });
    const { result, out } = await capture(['customize', '7', ...API]);
    expect(result).toBe(0);
    expect(out).toContain('Appo has not prepared this site yet.');
  });

  test('read without the key is unchanged', async () => {
    stubToken();
    installMockFetch({ status: 200, body: readBody });
    const { out } = await capture(['customize', '7', ...API]);
    expect(out).not.toContain('undefined');
    expect(out).not.toContain('prepared');
  });

  test('dry run prints the preparation note', async () => {
    stubToken();
    installMockFetch({ status: 200, body: { ...dryBody, preparation_note: 'Preparation pending.' } });
    const { result, out } = await capture(['customize', '7', '--css', 'a{}', ...API]);
    expect(result).toBe(3);
    expect(out).toContain('Server note.');
    expect(out).toContain('Preparation pending.');
  });

  test('write prints Written and the preparation note', async () => {
    stubToken();
    installMockFetch({ status: 200, body: { ...appliedBody, preparation_note: 'Preparation pending.' } });
    const { result, out } = await capture(['customize', '7', '--css', 'a{}', '--confirm', ...API]);
    expect(result).toBe(0);
    expect(out).toContain('Written:');
    expect(out).toContain('Preparation pending.');
  });

  test('customized false prints Nothing changed and the note', async () => {
    stubToken();
    installMockFetch({ status: 200, body: { customized: false, app: 7, note: 'injected_css holds no block of yours, so nothing is removed.' } });
    const { out } = await capture(['customize', '7', '--css', '', '--confirm', ...API]);
    expect(out).toContain('Nothing changed.');
    expect(out).toContain('injected_css holds no block of yours, so nothing is removed.');
  });

  test('customized false without a note prints only Nothing changed', async () => {
    stubToken();
    installMockFetch({ status: 200, body: { customized: false, app: 7 } });
    const { out } = await capture(['customize', '7', '--css', '', '--confirm', ...API]);
    expect(out.trim()).toBe('Nothing changed.');
  });

  test('control characters in notes are stripped', async () => {
    stubToken();
    installMockFetch({ status: 200, body: { ...appliedBody, preparation_note: 'x\u001b[31my' } });
    const { out } = await capture(['customize', '7', '--css', 'a{}', '--confirm', ...API]);
    expect(out).not.toContain('\u001b');
  });

  test('--json prints the raw body', async () => {
    stubToken();
    const body = { ...appliedBody, preparation_note: 'n' };
    installMockFetch({ status: 200, body });
    const { out } = await capture(['customize', '7', '--css', 'a{}', '--confirm', '--json', ...API]);
    expect(JSON.parse(out)).toEqual(body);
  });

  test('a 429 rate_limited envelope prints only the retry delay', async () => {
    stubToken();
    installMockFetch({ status: 429, body: { error: 'rate_limited', code: 'rate_limited', message: 'Too many requests. Retry after the time in Retry-After.', details: { retry_after: 17 } } });
    const { result, err } = await capture(['customize', '7', '--css', 'a{}', '--confirm', ...API]);
    expect(result).toBe(1);
    expect(err.trim()).toBe('Retry in 17 seconds.');
    expect(err).not.toContain('Retry-After');
  });

  test('a 429 rate_limited envelope without a delay prints the message', async () => {
    stubToken();
    installMockFetch({ status: 429, body: { error: 'rate_limited', code: 'rate_limited', message: 'Too many requests.', details: {} } });
    const { result, err } = await capture(['customize', '7', '--css', 'a{}', '--confirm', ...API]);
    expect(result).toBe(1);
    expect(err).toContain('Too many requests.');
  });
});
