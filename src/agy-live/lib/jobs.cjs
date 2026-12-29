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
const statusOptions = z.strictObject({
  thread: uuid,
  runId: uuid,
  extend: z.number().int().min(1).max(999999).optional().describe('Extend soft timeout by N seconds from now while still running'),
  wait: z.number().int().min(1).max(60).optional().describe('Wait up to N seconds for completion or soft timeout before returning'),
});
const tools = {
  agy_run: ['Start a new AGY task asynchronously. Optional timeout is a soft deadline in seconds; poll or wait via agy_status.', z.strictObject(taskOptions)],
  agy_resume: ['Continue an AGY conversation in the same thread and project. Optional timeout is a soft deadline in seconds.', z.strictObject({ ...taskOptions, conversationId: uuid })],
  agy_list: ['List recent AGY runs in one Codex thread.', z.strictObject({ thread: uuid })],
  agy_status: ['Get state, conversation ID, answer, error and soft-timeout status. Pass wait to block briefly and extend to register more wait time.', statusOptions],
  agy_cancel: ['Stop an active AGY run.', lookup],
};

function problem(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}

function createJobs({ localAppData, catalog, notify, spawn = spawnAgy, now = Date.now }) {
  const active = new Map();

  function clearDeadlineTimer(job) {
    if (job.deadlineTimer) {
      clearTimeout(job.deadlineTimer);
      job.deadlineTimer = null;
    }
  }

  function wakeWaiters(job) {
    for (const wake of job.waiters) wake();
    job.waiters.clear();
  }

  function scheduleDeadline(job) {
    clearDeadlineTimer(job);
    if (job.deadlineAt === null) return;
    const delay = Math.max(0, job.deadlineAt - now());
    job.deadlineTimer = setTimeout(() => {
      job.deadlineTimer = null;
      if (!active.has(job.runId)) return;
      job.send('timeout', 'Quá thời gian chờ (vẫn đang chạy)');
      wakeWaiters(job);
    }, delay);
    job.deadlineTimer.unref?.();
  }

  function waitForUpdate(job, waitSeconds, signal) {
    let maxMs = waitSeconds * 1000;
    if (job.deadlineAt !== null) {
      const remainingMs = job.deadlineAt - now();
      if (remainingMs <= 0) return Promise.resolve();
      maxMs = Math.min(maxMs, remainingMs);
    }
    if (signal?.aborted) return Promise.resolve();
    return new Promise(resolve => {
      const done = () => {
        clearTimeout(waitTimer);
        job.waiters.delete(done);
        signal?.removeEventListener('abort', done);
        resolve();
      };
      const waitTimer = setTimeout(done, maxMs);
      waitTimer.unref?.();
      job.waiters.add(done);
      signal?.addEventListener('abort', done, { once: true });
    });
  }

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
    const deadlineAt = typeof timeout === 'number' ? now() + timeout * 1000 : null;
    const report = store.begin(task, mode, conversationId, { runId, cwd, model, effort });
    const job = {
      runId,
      thread,
      conversationId,
      cancelled: false,
      deadlineAt,
      deadlineTimer: null,
      waiters: new Set(),
      send: null,
    };
    function send(kind, title, body) {
      if (kind === 'info') job.conversationId = body;
      if (kind === 'start') report(kind, title, body);
      else {
        try { report(kind, title, body); }
        catch { console.error('Không thể lưu tiến trình AGY', runId); }
      }
      notify(thread);
    }
    job.send = send;
    send('start', 'Đang kết nối', task);
    const tracker = createStreamTracker(send);
    try {
      // Do not forward timeout to --print-timeout so the process stays alive past soft timeout.
      job.child = spawn({ cwd, mode, task, conversationId, model, effort });
    } catch (err) {
      send('error', 'Chưa hoàn tất', { error: err.message });
      problem('Không thể khởi động AGY', 503);
    }
    active.set(runId, job);
    scheduleDeadline(job);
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
      clearDeadlineTimer(job);
      active.delete(runId);
      if (job.cancelled) send('error', 'Đã hủy', { error: 'Đã hủy' });
      else tracker.finalize(code);
      wakeWaiters(job);
    });
    return { thread, runId, conversationId, ...(deadlineAt !== null ? { deadlineAt } : {}) };
  }

  async function invoke(name, args, { signal } = {}) {
    if (!Object.hasOwn(tools, name)) problem('Không tìm thấy công cụ', 404);
    const parsed = tools[name][1].safeParse(args);
    if (!parsed.success) problem('Tham số không hợp lệ');
    const { thread, runId, extend, wait } = parsed.data;
    if (name === 'agy_run' || name === 'agy_resume') return start(parsed.data);
    if (name === 'agy_cancel') {
      const job = active.get(runId);
      if (!job || job.thread !== thread) problem('Tác vụ không chạy', 404);
      if (!job.child.kill()) problem('Không thể dừng tác vụ', 409);
      job.cancelled = true;
      return { thread, runId, cancelling: true };
    }
    if (name === 'agy_list') {
      const store = catalog.open(thread);
      return { thread, runs: (store?.readRuns() ?? []).map(({ runId, id, start, state, end }) =>
        ({ runId, conversationId: id, start, state, end })) };
    }
    const activeJob = active.get(runId);
    if (activeJob && activeJob.thread === thread) {
      if (typeof extend === 'number') {
        activeJob.deadlineAt = now() + extend * 1000;
        scheduleDeadline(activeJob);
        activeJob.send('extend', 'Đang xử lý');
      }
      if (typeof wait === 'number') {
        await waitForUpdate(activeJob, wait, signal);
      }
    }
    const store = catalog.open(thread);
    const run = store?.readRuns().find(r => r.runId === runId);
    if (!run) problem('Không tìm thấy tác vụ', 404);
    const liveJob = active.get(runId);
    const running = Boolean(liveJob && liveJob.thread === thread);
    const hasDeadline = running && liveJob.deadlineAt !== null;
    const remainingMs = hasDeadline ? liveJob.deadlineAt - now() : 0;
    const timedOut = hasDeadline && remainingMs <= 0;
    return {
      thread,
      runId,
      conversationId: run.id,
      state: run.state,
      running,
      timedOut,
      ...(hasDeadline ? { remainingSeconds: Math.max(0, Math.ceil(remainingMs / 1000)), deadlineAt: liveJob.deadlineAt } : {}),
      ok: run.ok,
      answer: run.reply,
      error: run.error,
    };
  }

  function hasActive(thread) {
    for (const job of active.values()) {
      if (job.thread === thread) return true;
    }
    return false;
  }

  function stop() {
    for (const job of active.values()) {
      clearDeadlineTimer(job);
      wakeWaiters(job);
      job.child.kill();
    }
  }
  return { invoke, hasActive, stop };
}

module.exports = { createJobs, tools };
