'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const THREAD_ID = '01a2b5ce-948c-7701-8621-e8a07bf30020';
const BUILT_LIVE_PATH = path.resolve(
  __dirname,
  '..',
  'outputs',
  'AgyLive',
  'plugins',
  'agy-live',
  'skills',
  'agy-live',
  'live.cjs'
);

/**
 * Runs built live.cjs inside a child Node process with a mocked child_process.spawn
 * to verify exact stdout, stderr, exit code, spawned agy args, and persisted run state.
 */
function runBuiltLiveWithMock(cliArgs, mockEvents, exitCode = 0) {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-live-int-'));
  const capturePath = path.join(tempRoot, 'spawn-capture.json');

  const runnerCode = `
    const fs = require('node:fs');
    const { Readable } = require('node:stream');
    const { EventEmitter } = require('node:events');
    const cp = require('node:child_process');
    const mockEvents = JSON.parse(process.env.MOCK_EVENTS);
    const mockExitCode = Number(process.env.MOCK_EXIT_CODE);
    cp.spawn = (bin, args, opts) => {
      fs.writeFileSync(process.env.CAPTURE_PATH, JSON.stringify({ bin, args, opts }));
      const child = new EventEmitter();
      child.stderr = Readable.from(['']);
      child.stdout = Readable.from(mockEvents.map((item) => JSON.stringify(item) + '\\n'));
      child.stdout.on('end', () => setImmediate(() => child.emit('close', mockExitCode)));
      return child;
    };
    process.argv = [process.execPath, process.env.LIVE_PATH, ...JSON.parse(process.env.CLI_ARGS)];
    require(process.env.LIVE_PATH);
  `;

  const result = spawnSync(process.execPath, ['-e', runnerCode], {
    encoding: 'utf8',
    env: {
      ...process.env,
      CODEX_THREAD_ID: THREAD_ID,
      LOCALAPPDATA: tempRoot,
      LIVE_PATH: BUILT_LIVE_PATH,
      CAPTURE_PATH: capturePath,
      CLI_ARGS: JSON.stringify(cliArgs),
      MOCK_EVENTS: JSON.stringify(mockEvents),
      MOCK_EXIT_CODE: String(exitCode),
    },
  });

  const captured = fs.existsSync(capturePath)
    ? JSON.parse(fs.readFileSync(capturePath, 'utf8'))
    : null;

  const threadDir = path.join(tempRoot, 'AgySubagent', 'threads', THREAD_ID);
  assert.equal(fs.existsSync(path.join(threadDir, 'panel.json')), false);
  const runFiles = fs.existsSync(threadDir)
    ? fs.readdirSync(threadDir).filter((f) => f.endsWith('.run.json'))
    : [];
  const runRecord =
    runFiles.length > 0
      ? JSON.parse(fs.readFileSync(path.join(threadDir, runFiles[0]), 'utf8'))
      : null;

  fs.rmSync(tempRoot, { recursive: true, force: true });
  return { result, captured, runRecord };
}

test('built live.cjs preserves stdout and omits --model by default', () => {
  const { result, captured, runRecord } = runBuiltLiveWithMock(
    ['sample input'],
    [
      { event: 'init', conversation_id: 'conv-default' },
      { step_update: { step_type: 'agent_response', text_delta: 'OK' } },
      { result: { response: 'OK', status: 'SUCCESS' } },
    ],
    0
  );

  assert.equal(result.status, 0);
  assert.equal(result.stdout, 'OK');
  assert.equal(result.stderr, '');
  assert.deepEqual(captured.args, [
    '--mode',
    'plan',
    '--output-format',
    'stream-json',
    '-p',
    'sample input',
  ]);
  assert.equal('model' in runRecord, false);
  assert.equal(runRecord.ok, true);
  assert.equal(runRecord.state, 'Hoàn tất');
  assert.equal(runRecord.reply, 'OK');
  assert.equal(runRecord.finalOutput, 'OK');
});

test('built live.cjs forwards --model and --effort while preserving stdout contract', () => {
  const { result, captured, runRecord } = runBuiltLiveWithMock(
    ['--edit', '--model', 'gemini-4-neon', '--effort', 'high', 'apply patch'],
    [
      { event: 'init', conversation_id: 'conv-model' },
      { result: { response: 'Patched cleanly', status: 'SUCCESS' } },
    ],
    0
  );

  assert.equal(result.status, 0);
  assert.equal(result.stdout, 'Patched cleanly');
  assert.equal(result.stderr, '');
  assert.deepEqual(captured.args, [
    '--mode',
    'accept-edits',
    '--output-format',
    'stream-json',
    '--model',
    'gemini-4-neon',
    '--effort',
    'high',
    '-p',
    'apply patch',
  ]);
  assert.equal(runRecord.model, 'gemini-4-neon');
  assert.equal(runRecord.effort, 'high');
  assert.equal(runRecord.ok, true);
  assert.equal(runRecord.finalOutput, 'Patched cleanly');
});

test('built live.cjs preserves stderr and non-zero exit code on failure', () => {
  const { result, runRecord } = runBuiltLiveWithMock(
    ['failing task'],
    [{ event: 'init', conversation_id: 'conv-fail' }],
    1
  );

  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /AGY chưa hoàn tất\./);
  assert.equal(runRecord.ok, false);
  assert.equal(runRecord.state, 'Chưa hoàn tất');
});
