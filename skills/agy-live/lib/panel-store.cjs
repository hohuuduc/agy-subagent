'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {
  THREAD_ID_PATTERN,
  MAX_STORED_RUNS,
  TEXT_FLUSH_THROTTLE_MS,
} = require('./constants.cjs');

/**
 * Validates and returns the active Codex thread ID.
 */
function requireThreadId(env = process.env) {
  const threadId = env.CODEX_THREAD_ID;
  if (!THREAD_ID_PATTERN.test(threadId || '')) {
    throw new Error('Missing CODEX_THREAD_ID');
  }
  return threadId;
}

/**
 * Checks whether a process with the given PID is still alive.
 */
function isProcessAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Atomically writes JSON data to disk via a temp file rename.
 */
function writeJsonAtomic(filePath, data) {
  const tempPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(data));
  fs.renameSync(tempPath, filePath);
}

/**
 * Creates a file-backed store for a single Codex thread's AGY runs and panel config.
 */
function createPanelStore(thread, localAppData = process.env.LOCALAPPDATA) {
  const dir = path.join(localAppData, 'AgySubagent', 'threads', thread);
  fs.mkdirSync(dir, { recursive: true });
  const configPath = path.join(dir, 'panel.json');

  function readRuns() {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.run.json'))
      .map((entry) => entry.name)
      .sort()
      .slice(-MAX_STORED_RUNS)
      .flatMap((name) => {
        let record;
        try {
          record = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
        } catch {
          // One unreadable record should not hide the rest of the conversation.
          return [];
        }
        if (!record || typeof record.start !== 'number' || record.thread !== thread) return [];
        if (!record.end && !isProcessAlive(record.pid)) {
          record.state = 'Gián đoạn';
        }
        return record;
      });
  }

  function listRunSummaries() {
    return readRuns().map(({ id, start, state }) => ({ id, start, state }));
  }

  function begin(task, mode, requestedId, meta = {}) {
    const start = Date.now();
    const runFile = path.join(dir, `${start}-${crypto.randomUUID()}.run.json`);
    const record = {
      thread,
      start,
      pid: process.pid,
      task,
      mode,
      id: requestedId,
      state: 'Đang kết nối',
      steps: [],
      reply: '',
    };

    if (meta && meta.model) {
      record.model = meta.model;
    } else if (meta?.configuredModel) {
      record.configuredModel = meta.configuredModel;
    }
    if (meta && meta.effort) {
      record.effort = meta.effort;
    }

    let lastFlushTime = 0;

    return function report(kind, title, body = '') {
      if (kind === 'model') {
        record.model = body;
        delete record.configuredModel;
      } else if (kind === 'info') {
        record.id = body;
        record.state = 'Đang xử lý';
      } else if (kind === 'tool') {
        record.steps.push({ time: Date.now(), title, target: body });
        record.state = 'Đang xử lý';
      } else if (kind === 'text' || kind === 'replace') {
        record.reply = kind === 'text' ? record.reply + body : body;
        record.state = 'Đang trả lời';
      } else if (kind === 'done' || kind === 'error') {
        record.state = title;
        record.end = Date.now();
        record.ok = kind === 'done';

        if (body && typeof body === 'object') {
          if (typeof body.output === 'string' && body.output.length > 0) {
            record.reply = body.output;
            record.finalOutput = body.output;
          }
          if (typeof body.error === 'string' && body.error.length > 0) {
            record.error = body.error;
          }
          if (typeof body.durationSeconds === 'number') {
            record.durationSeconds = body.durationSeconds;
          }
          if (body.usage && typeof body.usage === 'object') {
            record.usage = body.usage;
          }
          if (typeof body.numTurns === 'number') {
            record.numTurns = body.numTurns;
          }
        } else if (typeof body === 'string' && body.length > 0) {
          if (kind === 'done') {
            record.reply = body;
            record.finalOutput = body;
          } else {
            record.error = body;
          }
        }
      }

      // Flush text chunks on a tight interval and immediately on line boundaries.
      const shouldThrottleText =
        kind === 'text' &&
        !String(body).includes('\n') &&
        Date.now() - lastFlushTime < TEXT_FLUSH_THROTTLE_MS;

      if (shouldThrottleText) {
        return;
      }

      writeJsonAtomic(runFile, record);
      lastFlushTime = Date.now();
    };
  }

  function getActiveUrl() {
    try {
      const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      // Older daemons return 404 at / and cannot serve the new Home entry point.
      if (config.rootHome === true && isProcessAlive(config.pid)) {
        return config.url;
      }
      return null;
    } catch {
      return null;
    }
  }

  function saveServerConfig(pid, url) {
    writeJsonAtomic(configPath, { pid, url, rootHome: true });
  }

  return {
    thread,
    localAppData,
    dir,
    configPath,
    readRuns,
    listRunSummaries,
    begin,
    getActiveUrl,
    saveServerConfig,
  };
}

module.exports = {
  requireThreadId,
  isProcessAlive,
  writeJsonAtomic,
  createPanelStore,
};
