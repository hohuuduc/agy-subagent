'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { UUID_PATTERN } = require('./constants.cjs');
const { createPanelStore, isProcessAlive } = require('./panel-store.cjs');

const MAX_TITLE_LENGTH = 160;
const RUN_FILE_SUFFIX = '.run.json';
const RUN_PREFIX_PATTERN = /^(\d+)-/;

/**
 * Checks whether a PID is a valid positive integer belonging to a live process.
 */
function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  return isProcessAlive(pid);
}

/**
 * Collapses whitespace and truncates a task description to at most 160 characters.
 */
function summarizeTask(task) {
  if (typeof task !== 'string') {
    return '';
  }
  const normalized = task.replace(/\s+/g, ' ').trim();
  if (normalized.length <= MAX_TITLE_LENGTH) {
    return normalized;
  }
  let cut = normalized.slice(0, MAX_TITLE_LENGTH - 3).trimEnd();
  if (cut.length > 0) {
    const lastCode = cut.charCodeAt(cut.length - 1);
    if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
      cut = cut.slice(0, -1);
    }
  }
  return `${cut}...`;
}

/**
 * Validates an epoch millisecond timestamp.
 */
function isValidTimestamp(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 8640000000000000;
}

/**
 * Derives the latest epoch millisecond timestamp for a run record.
 */
function resolveUpdated(record) {
  const stepTime = Array.isArray(record.steps) ? record.steps.at(-1)?.time : undefined;
  return Math.max(...[record.start, record.end, stepTime].filter(isValidTimestamp));
}

/**
 * Orders run filenames newest-first using numeric timestamp prefixes when present.
 */
function compareRunNamesDesc(a, b) {
  const matchA = RUN_PREFIX_PATTERN.exec(a);
  const matchB = RUN_PREFIX_PATTERN.exec(b);
  if (matchA && matchB) {
    const numA = Number(matchA[1]);
    const numB = Number(matchB[1]);
    if (Number.isFinite(numA) && Number.isFinite(numB) && numA !== numB) {
      return numB - numA;
    }
  }
  if (a === b) {
    return 0;
  }
  return a < b ? 1 : -1;
}

/**
 * Checks whether a cached file stat fingerprint still matches the current stat.
 */
function isSameStat(cached, stat) {
  return (
    cached.size === stat.size &&
    cached.mtimeMs === stat.mtimeMs &&
    cached.ctimeMs === stat.ctimeMs &&
    cached.ino === stat.ino
  );
}

/**
 * Resolves the AgySubagent/threads root directory when it exists as a real directory.
 */
function resolveThreadsRoot(localAppData) {
  if (typeof localAppData !== 'string' || !localAppData.trim()) {
    return null;
  }
  const threadsDir = path.resolve(localAppData, 'AgySubagent', 'threads');
  try {
    const stat = fs.lstatSync(threadsDir);
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      return null;
    }
    const realThreadsDir = fs.realpathSync(threadsDir);
    return { threadsDir, realThreadsDir };
  } catch {
    return null;
  }
}

/**
 * Resolves an existing thread directory while rejecting invalid UUIDs,
 * path traversal attempts, and symlink or junction directories.
 */
function resolveExistingThreadDir(root, thread) {
  if (!root || typeof thread !== 'string' || !UUID_PATTERN.test(thread)) {
    return null;
  }
  const candidateDir = path.resolve(root.threadsDir, thread);
  if (path.dirname(candidateDir) !== root.threadsDir) {
    return null;
  }
  try {
    const stat = fs.lstatSync(candidateDir);
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      return null;
    }
    const realCandidateDir = fs.realpathSync(candidateDir);
    const relative = path.relative(root.realThreadsDir, realCandidateDir);
    if (
      !relative ||
      relative === '.' ||
      relative === '..' ||
      path.isAbsolute(relative) ||
      relative.includes('/') ||
      relative.includes('\\') ||
      !UUID_PATTERN.test(relative)
    ) {
      return null;
    }
    return candidateDir;
  } catch {
    return null;
  }
}

/**
 * Computes live active status and display state from a cached run summary.
 */
function resolveRunStatus(summary) {
  if (summary.hasEnd || summary.ok !== null) {
    const fallbackState = summary.ok === false ? 'Chưa hoàn tất' : 'Hoàn tất';
    return {
      active: false,
      state: summary.rawState || fallbackState,
    };
  }

  if (summary.rawState === 'Gián đoạn') {
    return {
      active: false,
      state: 'Gián đoạn',
    };
  }

  if (isPidAlive(summary.pid)) {
    return {
      active: true,
      state: summary.rawState || 'Đang xử lý',
    };
  }

  return {
    active: false,
    state: 'Gián đoạn',
  };
}

/**
 * Creates a read-only catalog for listing AGY thread conversations and
 * opening stores for existing threads without creating new directories.
 */
function createThreadCatalog(localAppData = process.env.LOCALAPPDATA) {
  const fileCache = new Map();

  function readRunSummary(filePath, seenFiles, thread) {
    seenFiles.add(filePath);

    let stat;
    try {
      stat = fs.lstatSync(filePath);
    } catch {
      fileCache.delete(filePath);
      return null;
    }

    if (stat.isSymbolicLink() || !stat.isFile()) {
      fileCache.delete(filePath);
      return null;
    }

    const cached = fileCache.get(filePath);
    if (cached && isSameStat(cached, stat)) {
      return cached.summary;
    }

    let raw;
    try {
      raw = fs.readFileSync(filePath, 'utf8');
    } catch {
      return null;
    }

    let summary = null;
    try {
      const record = JSON.parse(raw);
      if (isValidTimestamp(record?.start) && (!record.thread || record.thread === thread)) {
        summary = {
          title: summarizeTask(record.task),
          updated: resolveUpdated(record),
          rawState: typeof record.state === 'string' ? record.state.trim() : '',
          hasEnd: Boolean(record.end),
          ok: typeof record.ok === 'boolean' ? record.ok : null,
          pid: Number.isInteger(record.pid) && record.pid > 0 ? record.pid : null,
        };
      }
    } catch {
      summary = null;
    }

    fileCache.set(filePath, {
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      ctimeMs: stat.ctimeMs,
      ino: stat.ino,
      summary,
    });

    return summary;
  }

  function list() {
    const root = resolveThreadsRoot(localAppData);
    if (!root) {
      fileCache.clear();
      return [];
    }

    let entries;
    try {
      entries = fs.readdirSync(root.threadsDir, { withFileTypes: true });
    } catch {
      fileCache.clear();
      return [];
    }

    const seenFiles = new Set();
    const items = [];

    for (const entry of entries) {
      if (entry.isSymbolicLink() || !entry.isDirectory()) {
        continue;
      }

      const threadDir = resolveExistingThreadDir(root, entry.name);
      if (!threadDir) {
        continue;
      }

      let dirEntries;
      try {
        dirEntries = fs.readdirSync(threadDir, { withFileTypes: true });
      } catch {
        continue;
      }

      const runFiles = [];
      for (const fileEntry of dirEntries) {
        if (
          !fileEntry.isSymbolicLink() &&
          fileEntry.isFile() &&
          fileEntry.name.endsWith(RUN_FILE_SUFFIX)
        ) {
          runFiles.push(fileEntry.name);
        }
      }

      if (runFiles.length === 0) {
        continue;
      }

      runFiles.sort(compareRunNamesDesc);

      let latest = null;
      for (const fileName of runFiles) {
        const candidate = readRunSummary(path.join(threadDir, fileName), seenFiles, entry.name);
        if (candidate) {
          latest = candidate;
          break;
        }
      }

      if (!latest) {
        continue;
      }

      const { active, state } = resolveRunStatus(latest);
      items.push({
        thread: entry.name,
        title: latest.title,
        count: runFiles.length,
        updated: latest.updated,
        state,
        active,
      });
    }

    for (const cachedPath of fileCache.keys()) {
      if (!seenFiles.has(cachedPath)) {
        fileCache.delete(cachedPath);
      }
    }

    items.sort((a, b) => {
      if (b.updated !== a.updated) {
        return b.updated - a.updated;
      }
      return a.thread.localeCompare(b.thread);
    });

    return items;
  }

  function open(thread) {
    const root = resolveThreadsRoot(localAppData);
    const threadDir = resolveExistingThreadDir(root, thread);
    if (!threadDir) {
      return null;
    }
    return createPanelStore(thread, localAppData);
  }

  function remove(thread) {
    const root = resolveThreadsRoot(localAppData);
    const threadDir = resolveExistingThreadDir(root, thread);
    if (!threadDir) {
      return false;
    }
    fs.rmSync(threadDir, { recursive: true, force: true });
    const prefix = threadDir + path.sep;
    for (const cachedPath of fileCache.keys()) {
      if (cachedPath === threadDir || cachedPath.startsWith(prefix)) {
        fileCache.delete(cachedPath);
      }
    }
    return true;
  }

  return {
    list,
    open,
    remove,
  };
}

module.exports = {
  createThreadCatalog,
};
