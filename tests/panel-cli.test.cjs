'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createPanelStore } = require('../src/agy-live/lib/panel-store.cjs');

const PANEL_PATH = path.resolve(__dirname, '..', 'src', 'agy-live', 'panel.cjs');
const THREAD_ID = '01a2b5ce-948c-7701-8621-e8a07bf30020';
const OTHER_THREAD_ID = '01a2b5ce-948c-7701-8621-e8a07bf30021';

function runPanelCli(args, envOverrides = {}) {
  const env = { ...process.env };
  const overrideUpper = new Set(
    Object.keys(envOverrides).map((key) => key.toUpperCase())
  );
  overrideUpper.add('CODEX_THREAD_ID');

  for (const key of Object.keys(env)) {
    if (overrideUpper.has(key.toUpperCase())) {
      delete env[key];
    }
  }
  Object.assign(env, envOverrides);

  return childProcess.spawnSync(process.execPath, [PANEL_PATH, ...args], {
    env,
    encoding: 'utf8',
  });
}

test('panel.cjs --list returns run summaries without starting a Monitor server', () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-panel-cli-'));
  try {
    const store = createPanelStore(THREAD_ID, tempRoot);
    const report = store.begin('inspect files', 'plan', undefined);
    report('start', 'Đang kết nối · plan', 'inspect files');
    report('info', 'Đã kết nối', 'conv-list-1');
    report('done', 'Hoàn tất', { output: 'ok' });

    const res = runPanelCli(['--list'], {
      LOCALAPPDATA: tempRoot,
      CODEX_THREAD_ID: THREAD_ID,
    });

    assert.equal(res.status, 0, res.stderr);
    const summaries = JSON.parse(res.stdout);
    assert.equal(summaries.length, 1);
    assert.equal(summaries[0].id, 'conv-list-1');
    assert.equal(summaries[0].state, 'Hoàn tất');
    assert.equal(fs.existsSync(store.configPath), false);
    assert.equal(store.getActiveUrl(), null);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('panel.cjs supports valid --thread without CODEX_THREAD_ID and preserves Codex default', () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-panel-cli-'));
  try {
    const store = createPanelStore(THREAD_ID, tempRoot);
    const report = store.begin('resume check', 'plan', undefined);
    report('start', 'Đang kết nối · plan', 'resume check');
    report('info', 'Đã kết nối', 'conv-thread-1');
    report('done', 'Hoàn tất', { output: 'done' });

    // --list with --thread works without CODEX_THREAD_ID and does not start server.
    const listSeparate = runPanelCli(['--list', '--thread', THREAD_ID], {
      LOCALAPPDATA: tempRoot,
    });
    assert.equal(listSeparate.status, 0, listSeparate.stderr);
    assert.equal(JSON.parse(listSeparate.stdout)[0].id, 'conv-thread-1');
    assert.equal(fs.existsSync(store.configPath), false);

    const listInline = runPanelCli([`--thread=${THREAD_ID}`, '--list'], {
      LOCALAPPDATA: tempRoot,
    });
    assert.equal(listInline.status, 0, listInline.stderr);
    assert.equal(JSON.parse(listInline.stdout)[0].id, 'conv-thread-1');
    assert.equal(fs.existsSync(store.configPath), false);

    // Seed an active panel config using current test PID so no server is spawned.
    const expectedUrl = 'http://127.0.0.1:43210/test-token/';
    store.saveServerConfig(process.pid, expectedUrl);

    const urlSeparate = runPanelCli(['--thread', THREAD_ID], {
      LOCALAPPDATA: tempRoot,
    });
    assert.equal(urlSeparate.status, 0, urlSeparate.stderr);
    assert.equal(urlSeparate.stdout.trim(), expectedUrl);

    const urlInline = runPanelCli([`--thread=${THREAD_ID}`], {
      LOCALAPPDATA: tempRoot,
    });
    assert.equal(urlInline.status, 0, urlInline.stderr);
    assert.equal(urlInline.stdout.trim(), expectedUrl);

    // Explicit --thread takes precedence over CODEX_THREAD_ID.
    const urlOverride = runPanelCli(['--thread', THREAD_ID], {
      LOCALAPPDATA: tempRoot,
      CODEX_THREAD_ID: OTHER_THREAD_ID,
    });
    assert.equal(urlOverride.status, 0, urlOverride.stderr);
    assert.equal(urlOverride.stdout.trim(), expectedUrl);

    // Legacy Codex behavior without --thread uses CODEX_THREAD_ID.
    const urlFromEnv = runPanelCli([], {
      LOCALAPPDATA: tempRoot,
      CODEX_THREAD_ID: THREAD_ID,
    });
    assert.equal(urlFromEnv.status, 0, urlFromEnv.stderr);
    assert.equal(urlFromEnv.stdout.trim(), expectedUrl);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('panel.cjs rejects invalid or missing --thread and missing CODEX_THREAD_ID', () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-panel-cli-'));
  try {
    const cases = [
      { args: ['--thread', 'not-a-uuid'], pattern: /Invalid --thread/ },
      { args: ['--thread=../escape'], pattern: /Invalid --thread/ },
      { args: ['--thread='], pattern: /Invalid --thread/ },
      { args: ['--list', '--thread', 'invalid'], pattern: /Invalid --thread/ },
      { args: ['--thread'], pattern: /Missing value for --thread/ },
      { args: [], pattern: /Missing CODEX_THREAD_ID/ },
      { args: ['--list'], pattern: /Missing CODEX_THREAD_ID/ },
      { args: ['--unknown', '--thread', THREAD_ID], pattern: /Unexpected option/ },
      { args: ['--list', '--serve', '--thread', THREAD_ID], pattern: /Unexpected option/ },
    ];

    for (const testCase of cases) {
      const res = runPanelCli(testCase.args, { LOCALAPPDATA: tempRoot });
      assert.notEqual(res.status, 0, `Expected failure for args: ${testCase.args.join(' ')}`);
      assert.match(res.stderr, testCase.pattern);
    }

    assert.equal(fs.existsSync(path.join(tempRoot, 'AgySubagent')), false);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('Home launcher uses one shared server without a chat ID or PowerShell', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-launch-'));
  try {
    const source = `
      const cp = require('node:child_process');
      const { createPanelStore } = require('./src/agy-live/lib/panel-store.cjs');
      const store = createPanelStore('home');
      const url = 'http://127.0.0.1:8787/' + 'a'.repeat(48) + '/';
      store.saveServerConfig(process.pid, process.env.TEST_HOME === 'reuse' ? url : url.replace('8787', '54321'));
      Object.defineProperty(process, 'platform', { value: 'win32' });
      cp.spawn = (file, args) => {
        console.error(JSON.stringify([file, ...args]));
        if (process.env.TEST_HOME === 'busy') {
          return { unref() {}, once(event, fn) { fn(98); } };
        }
        if (file === process.execPath) store.saveServerConfig(process.pid, url);
        return { unref() {}, once() {} };
      };
      process.argv = [process.execPath, process.env.PANEL_PATH, '--home'];
      require('node:module').runMain();
    `;
    const env = { ...process.env, LOCALAPPDATA: root, PANEL_PATH };
    delete env.CODEX_THREAD_ID;
    const launch = mode => childProcess.spawnSync(process.execPath, ['-e', source], {
      cwd: path.resolve(__dirname, '..'), env: { ...env, TEST_HOME: mode }, encoding: 'utf8',
    });
    const result = launch('legacy');
    assert.equal(result.status, 0, result.stderr);
    const calls = result.stderr.trim().split(/\r?\n/).map((line) => JSON.parse(line));
    assert.equal(result.stdout.trim(), 'http://127.0.0.1:8787/');
    assert.deepEqual(calls, [
      [process.execPath, PANEL_PATH, '--serve', '--home'],
      ['explorer.exe', result.stdout.trim()],
    ]);
    const busy = launch('busy');
    assert.equal(busy.status, 1);
    assert.match(busy.stderr, /8787 đang được sử dụng/);
    assert.doesNotMatch(busy.stderr, /explorer/);

    const reuse = launch('reuse');
    assert.equal(reuse.status, 0, reuse.stderr);
    assert.deepEqual(JSON.parse(reuse.stderr), ['explorer.exe', 'http://127.0.0.1:8787/']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
