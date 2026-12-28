'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  requireThreadId,
  createPanelStore,
} = require('../src/agy-live/lib/panel-store.cjs');

const THREAD_ID = '01a2b5ce-948c-7701-8621-e8a07bf30020';

test('requireThreadId validates UUID-like format', () => {
  assert.equal(requireThreadId({ CODEX_THREAD_ID: THREAD_ID }), THREAD_ID);
  assert.throws(() => requireThreadId({}), /Missing CODEX_THREAD_ID/);
  assert.throws(() => requireThreadId({ CODEX_THREAD_ID: 'invalid' }), /Missing CODEX_THREAD_ID/);
});

test('createPanelStore records finalOutput, errors, usage, and optional model metadata', () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-panel-store-'));
  try {
    const store = createPanelStore(THREAD_ID, tempRoot);
    const url = 'http://127.0.0.1:12345/legacy/';
    fs.writeFileSync(store.configPath, JSON.stringify({ pid: process.pid, url }));
    assert.equal(store.getActiveUrl(), null);
    store.saveServerConfig(process.pid, url);
    assert.equal(store.getActiveUrl(), url);

    const reportDefault = store.begin('default task', 'plan', undefined);
    reportDefault('start', 'Đang kết nối · plan', 'default task');
    reportDefault('info', 'Đã kết nối', 'conv-1');
    reportDefault('done', 'Hoàn tất', {
      output: '## Report\n- Found 3 files',
      durationSeconds: 3.5,
      usage: { total_tokens: 450 },
    });

    const reportCustom = store.begin('custom model task', 'accept-edits', undefined, {
      model: 'gemini-4-neon',
      effort: 'high',
    });
    reportCustom('start', 'Đang kết nối · accept-edits · gemini-4-neon (high)', 'custom model task');
    reportCustom('info', 'Đã kết nối', 'conv-2');
    reportCustom('error', 'Chưa hoàn tất', { error: 'timeout reached' });

    const runs = store.readRuns();
    assert.equal(runs.length, 2);

    const defaultRun = runs.find((r) => r.id === 'conv-1');
    const customRun = runs.find((r) => r.id === 'conv-2');

    assert.equal('model' in defaultRun, false);
    assert.equal('effort' in defaultRun, false);
    assert.equal(defaultRun.finalOutput, '## Report\n- Found 3 files');
    assert.equal(defaultRun.reply, '## Report\n- Found 3 files');
    assert.equal(defaultRun.durationSeconds, 3.5);
    assert.deepEqual(defaultRun.usage, { total_tokens: 450 });

    assert.equal(customRun.model, 'gemini-4-neon');
    assert.equal(customRun.effort, 'high');
    assert.equal(customRun.ok, false);
    assert.equal(customRun.error, 'timeout reached');

    const summaries = store.listRunSummaries();
    assert.equal(summaries.length, 2);
    assert.deepEqual(Object.keys(summaries[0]).sort(), ['id', 'start', 'state']);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});
