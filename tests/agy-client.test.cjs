'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {
  resolveAgyBinary,
  buildAgyArgs,
} = require('../src/agy-live/lib/agy-client.cjs');

test('resolveAgyBinary prefers local USERPROFILE install when present', () => {
  const expected = path.join('C:\\Users\\Tester', 'AppData', 'Local', 'agy', 'bin', 'agy.exe');
  assert.equal(
    resolveAgyBinary({ USERPROFILE: 'C:\\Users\\Tester' }, (p) => p === expected),
    expected
  );
  assert.equal(
    resolveAgyBinary({ USERPROFILE: 'C:\\Users\\Tester' }, () => false),
    'agy.exe'
  );
  assert.equal(resolveAgyBinary({}, () => true), 'agy.exe');
});

test('buildAgyArgs preserves exact legacy flags when model and effort are omitted', () => {
  const args = buildAgyArgs({
    mode: 'plan',
    timeout: '60',
    conversationId: '01a2b5ce-948c-7701-8621-e8a07bf30020',
    task: 'read file',
  });

  assert.deepEqual(args, [
    '--mode',
    'plan',
    '--output-format',
    'stream-json',
    '--print-timeout',
    '60s',
    '--conversation',
    '01a2b5ce-948c-7701-8621-e8a07bf30020',
    '-p',
    'read file',
  ]);
});

test('buildAgyArgs forwards --model and --effort when specified', () => {
  const args = buildAgyArgs({
    mode: 'accept-edits',
    model: 'gemini-4-neon',
    effort: 'high',
    task: 'refactor module',
  });

  assert.deepEqual(args, [
    '--mode',
    'accept-edits',
    '--output-format',
    'stream-json',
    '--model',
    'gemini-4-neon',
    '--effort',
    'high',
    '-p',
    'refactor module',
  ]);
});
