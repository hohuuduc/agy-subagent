'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseLiveArgs,
  formatStartTitle,
} = require('../src/agy-live/lib/cli-args.cjs');

const SAMPLE_UUID = '01a2b5ce-948c-7701-8621-e8a07bf30020';

test('parseLiveArgs uses plan mode and default model when optional flags are omitted', () => {
  const options = parseLiveArgs(['inspect repository']);
  assert.deepEqual(options, {
    mode: 'plan',
    conversationId: undefined,
    timeout: undefined,
    model: undefined,
    effort: undefined,
    task: 'inspect repository',
  });
  assert.equal(formatStartTitle(options), 'Đang kết nối · plan');
});

test('parseLiveArgs parses --model, -m, --model=, and --effort options', () => {
  const withFlags = parseLiveArgs([
    '--edit',
    '--resume',
    SAMPLE_UUID,
    '--timeout',
    '120',
    '--model',
    'gemini-4-neon',
    '--effort',
    'High',
    'implement feature',
  ]);

  assert.deepEqual(withFlags, {
    mode: 'accept-edits',
    conversationId: SAMPLE_UUID,
    timeout: '120',
    model: 'gemini-4-neon',
    effort: 'high',
    task: 'implement feature',
  });
  assert.equal(
    formatStartTitle(withFlags),
    'Đang kết nối · accept-edits · gemini-4-neon (high)'
  );

  const shortAlias = parseLiveArgs(['-m', 'gemini-4-hydrogen', 'quick check']);
  assert.equal(shortAlias.model, 'gemini-4-hydrogen');
  assert.equal(shortAlias.effort, undefined);
  assert.equal(formatStartTitle(shortAlias), 'Đang kết nối · plan · gemini-4-hydrogen');

  const inlineSyntax = parseLiveArgs([
    '--model=claude-sonnet-5-5',
    '--effort=medium',
    'review diff',
  ]);
  assert.equal(inlineSyntax.model, 'claude-sonnet-5-5');
  assert.equal(inlineSyntax.effort, 'medium');
});

test('parseLiveArgs supports -- separator before task text starting with hyphen', () => {
  const options = parseLiveArgs(['--model', 'orchestrator', '--', '--literal task']);
  assert.equal(options.model, 'orchestrator');
  assert.equal(options.task, '--literal task');
});

test('parseLiveArgs rejects invalid flags and missing values', () => {
  assert.throws(() => parseLiveArgs([]), /node live\.cjs/);
  assert.throws(() => parseLiveArgs(['   ']), /node live\.cjs/);
  assert.throws(() => parseLiveArgs(['--unknown', 'task']), /Unexpected option/);
  assert.throws(() => parseLiveArgs(['--resume', 'not-a-uuid', 'task']), /Unexpected option/);
  assert.throws(() => parseLiveArgs(['--timeout', '0', 'task']), /Unexpected option/);
  assert.throws(() => parseLiveArgs(['--model', '--edit', 'task']), /Invalid model name/);
  assert.throws(() => parseLiveArgs(['--model', '   ', 'task']), /Invalid model name/);
  assert.throws(() => parseLiveArgs(['--model', 'bad\nname', 'task']), /Invalid model name/);
  assert.throws(() => parseLiveArgs(['--effort', 'extreme', 'task']), /Invalid effort level/);
  assert.throws(() => parseLiveArgs(['--model']), /Missing value/);
});
