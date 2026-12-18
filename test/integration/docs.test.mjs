import { test, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// README.md + llms.txt ship in the published tarball and document the full v0.1
// command surface. These assertions keep both docs in lockstep with the
// authoritative command inventory (06-RESEARCH.md lines 508-527) — a verb added
// to the CLI but missing from either doc fails CI.
const README = readFileSync('README.md', 'utf-8');
const LLMS = readFileSync('llms.txt', 'utf-8');

const COMMANDS = [
  'appo new', 'appo start', 'appo install', 'ship', 'init', 'login', 'logout', 'whoami', 'env list', 'env use',
  'apps create', 'apps list', 'apps show', 'apps check', 'apps update',
  'status', 'rejection', 'fix-recipe', 'publish', 'push',
  'upgrade', 'version', 'run',
  'devices list', 'devices register',
  'appo mcp',
  'appo customize', 'appo suggest', 'appo apps remove', 'appo testflight',
];

test.each(COMMANDS)('README documents "%s"', (cmd) => {
  expect(README).toContain(cmd);
});

test.each(COMMANDS)('llms.txt references "%s"', (cmd) => {
  expect(LLMS).toContain(cmd);
});

test('llms.txt matches the SDK shape (title, tagline, sections, README anchors)', () => {
  expect(LLMS).toMatch(/^# @appolabs\/appo/m);
  expect(LLMS).toMatch(/^> /m);
  expect(LLMS).toMatch(/^## /m);
  expect(LLMS).toMatch(/README\.md#/);
});

// Negative regression guards (SC-2/SC-4): the COMMANDS greps above check command
// NAMES only, so flag-body drift would ship silently. These lock the removed flags
// and build-trigger code paths out of the docs and src/ — CI fails if any reappear.
test('README drops removed flags/wording', () => {
  expect(README).not.toContain('--meta-name');
  expect(README).not.toContain('--meta-desc');
  expect(README).not.toContain('--timeout');
  expect(README).not.toContain('appo build');
  expect(README).not.toMatch(/create\s*→\s*build\s*→\s*poll\s*→\s*publish/);
  expect(LLMS).not.toContain('--meta-name');
  expect(LLMS).not.toContain('--meta-desc');
  expect(LLMS).not.toContain('--timeout');
  expect(LLMS).not.toContain('appo build');
});

// The hidden aliases (apps create, publish, run) stay documented in one
// "Kept for scripts" section on purpose: they are absent from --help only.
const ANSWER_FLAGS = ['--fix', '--phone', '--start', '--iphone', '--appo-help'];

test.each(ANSWER_FLAGS)('README and llms.txt document the answer flag %s', (flag) => {
  expect(README).toContain(flag);
  expect(LLMS).toContain(flag);
});

test('README and llms.txt document the input_required envelope and decision_required', () => {
  for (const doc of [README, LLMS]) {
    expect(doc).toContain('input_required');
    expect(doc).toContain('decision_required');
  }
});

test('--prepare appears only in the apps update documentation', () => {
  for (const doc of [README, LLMS]) {
    for (const line of doc.split('\n').filter((l) => l.includes('--prepare'))) {
      expect(line).toMatch(/apps update|`--prepare on\|off`/);
    }
  }
  const newSection = README.slice(README.indexOf('## appo new'), README.indexOf('## appo ship'));
  expect(newSection).not.toContain('--prepare');
  expect(LLMS).not.toContain('--prepare');
  expect(README).toContain('## Kept for scripts');
});

test('README documents the apps update --permission flag', () => {
  expect(README).toContain('--permission');
});

// v5.0: ship lost its creation arm — `ship --url` must not resurface anywhere
// (docs or source). Creation is `appo new --url <u>`.
test('no ship --url references remain (creation moved to appo new)', () => {
  expect(README).not.toContain('ship --url');
  expect(LLMS).not.toContain('ship --url');
  const cli = readFileSync('src/cli.mjs', 'utf-8');
  const ops = readFileSync('src/ops.mjs', 'utf-8');
  expect(cli + ops).not.toContain('ship --url');
});

// D-05 (253-05): `appo preview` was cleanly renamed to `appo run` — no alias
// period. The command must not resurface in either doc.
test('no appo preview references remain (renamed to appo run)', () => {
  expect(README).not.toContain('appo preview');
  expect(LLMS).not.toContain('appo preview');
});

// 278 D-21/D-23: start is the act, the install link is what it prints. The retired
// words stay out of both docs; `appo run` is named once, in "Kept for scripts".
test('no retired preview or try wording in README and llms.txt', () => {
  for (const doc of [README, LLMS]) {
    expect(doc).not.toMatch(/preview/i);
    expect(doc).not.toMatch(/\btry it\b|\btry on\b|\bthe try\b|iphone_try/i);
  }
});

test('CLI source reads the install names, not the retired ones', () => {
  const src = ['cli.mjs', 'ops.mjs', 'ops.d.mts'].map((f) => readFileSync(`src/${f}`, 'utf-8')).join('\n');
  expect(src).not.toMatch(/preview_url|iphone_try|preview_ready|getPreview/);
  expect(src).toContain('/install');
});

// An agent that lands on either doc must find the connector: the command that
// registers it and the address it registers.
test('both docs give the MCP connector address', () => {
  expect(README).toContain('https://apps.goappo.io/mcp');
  expect(LLMS).toContain('https://apps.goappo.io/mcp');
});

test('src/ has no build-trigger code paths', () => {
  const cli = readFileSync('src/cli.mjs', 'utf-8');
  const ops = readFileSync('src/ops.mjs', 'utf-8');
  expect(cli + ops).not.toMatch(/triggerBuild|pollBuild/);
  expect(cli).not.toContain("case 'build'");   // self-serve build verb removed (v7.0 D4)
});

