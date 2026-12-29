'use strict';

const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const { randomUUID } = require('node:crypto');
const { z } = require('zod');
const { spawnAgy } = require('./agy-client.cjs');
const { createStreamTracker } = require('./stream-parser.cjs');
const { UUID_PATTERN, MODEL_PATTERN, DEFAULT_MODE, EDIT_MODE } = require('./constants.cjs');

const uuid = z.string().regex(UUID_PATTERN).toLowerCase();
const taskOptions = {
  thread: uuid.describe('Current Codex thread UUID'),
  cwd: z.string().min(1).describe('Absolute path of the current project'),
  task: z.string().trim().min(1).max(16000).refine(s => !s.includes('\0')),
  edit: z.boolean().optional().describe('Enable file edits only with permission'),
  timeout: z.number().int().min(1).max(999999).optional(),
  model: z.string().trim().min(1).regex(MODEL_PATTERN).refine(s => !s.startsWith('-')).optional(),
  effort: z.enum(['low', 'medium', 'high']).optional(),
};
const lookup = z.strictObject({ thread: uuid, runId: uuid });
const tools = {
  agy_run: ['Start a new AGY task asynchronously. Poll agy_status for the answer.', z.strictObject(taskOptions)],
  agy_resume: ['Continue an AGY conversation in the same thread and project.', z.strictObject({ ...taskOptions, conversationId: uuid })],
  agy_list: ['List recent AGY runs in one Codex thread.', z.strictObject({ thread: uuid })],
  agy_status: ['Get state, conversation ID, answer and error for one run.', lookup],
  agy_cancel: ['Stop an active AGY run.', lookup],
};

function problem(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}

function createJobs({ localAppData, catalog, notify, spawn = spawnAgy }) {
  const active = new Map();

  function start(input) {
    const { task, thread, edit, conversationId, model, effort, timeout } = input;
    if (active.size >= 8) problem('Quá nhiều tác vụ đang chạy', 429);
    if (!path.isAbsolute(input.cwd) || /^[/\\]{2}/.test(input.cwd)) problem('Cần đường dẫn tuyệt đối trên máy');
    let cwd;
    try {
      cwd = fs.realpathSync(input.cwd);
      if (!fs.statSync(cwd).isDirectory()) problem('Thư mục không hợp lệ');
    } catch { problem('Thư mục không hợp lệ'); }
    let store = catalog.open(thread);
    if (conversationId) {
      if (!store?.readRuns().some(r => r.id === conversationId && (!r.cwd || r.cwd === cwd))) {
        problem('Không tìm thấy phiên trong hội thoại và dự án này', 404);
      }
      if ([...active.values()].some(r => r.conversationId === conversationId)) problem('Phiên đang chạy', 409);
    }
    if (!store) {
      const dir = path.join(localAppData, 'AgySubagent', 'threads', thread);
      fs.mkdirSync(dir);
      store = catalog.open(thread);
      if (!store) problem('Thư mục phiên không hợp lệ');
    }
    const runId = randomUUID();
    const mode = edit ? EDIT_MODE : DEFAULT_MODE;
    const report = store.begin(task, mode, conversationId, { runId, cwd, model, effort });
    const job = { thread, conversationId, cancelled: false };
    function send(kind, title, body) {
      if (kind === 'info') job.conversationId = body;
      if (kind === 'start') report(kind, title, body);
      else {
        try { report(kind, title, body); }
        catch { console.error('Không thể lưu tiến trình AGY', runId); }
      }
      notify(thread);
    }
    send('start', 'Đang kết nối', task);
    const tracker = createStreamTracker(send);
    try {
      job.child = spawn({ cwd, mode, task, conversationId, model, effort, timeout });
    } catch (err) {
      send('error', 'Chưa hoàn tất', { error: err.message });
      problem('Không thể khởi động AGY', 503);
    }
    active.set(runId, job);
    const child = job.child;
    const lines = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
    lines.on('line', line => {
      try { tracker.handleLine(line); }
      catch { tracker.recordProcessError('Dữ liệu AGY không hợp lệ'); }
    });
    child.stderr.setEncoding('utf8').on('data', chunk => tracker.appendStderr(chunk));
    child.on('error', err => tracker.recordProcessError(err.message));
    child.once('close', code => {
      lines.close();
      active.delete(runId);
      if (job.cancelled) send('error', 'Đã hủy', { error: 'Đã hủy' });
      else tracker.finalize(code);
    });
    return { thread, runId, conversationId };
  }

  function invoke(name, args) {
    if (!Object.hasOwn(tools, name)) problem('Không tìm thấy công cụ', 404);
    const parsed = tools[name][1].safeParse(args);
    if (!parsed.success) problem('Tham số không hợp lệ');
    const { thread, runId } = parsed.data;
    if (name === 'agy_run' || name === 'agy_resume') return start(parsed.data);
    if (name === 'agy_cancel') {
      const job = active.get(runId);
      if (!job || job.thread !== thread) problem('Tác vụ không chạy', 404);
      if (!job.child.kill()) problem('Không thể dừng tác vụ', 409);
      job.cancelled = true;
      return { thread, runId, cancelling: true };
    }
    const store = catalog.open(thread);
    if (name === 'agy_list') {
      return { thread, runs: (store?.readRuns() ?? []).map(({ runId, id, start, state, end }) =>
        ({ runId, conversationId: id, start, state, end })) };
    }
    const run = store?.readRuns().find(r => r.runId === runId);
    if (!run) problem('Không tìm thấy tác vụ', 404);
    return { thread, runId, conversationId: run.id, state: run.state, running: active.has(runId),
      ok: run.ok, answer: run.reply, error: run.error };
  }

  function stop() {
    for (const job of active.values()) job.child.kill();
  }
  return { invoke, stop };
}

module.exports = { createJobs, tools };
