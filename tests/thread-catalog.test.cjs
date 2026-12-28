'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { isProcessAlive, writeJsonAtomic } = require('../src/agy-live/lib/panel-store.cjs');
const { createThreadCatalog } = require('../src/agy-live/lib/thread-catalog.cjs');

const THREAD_A = '01a2b5ce-948c-7701-8621-e8a07bf30001';
const THREAD_B = '01a2b5ce-948c-7701-8621-e8a07bf30002';
const THREAD_C = '01a2b5ce-948c-7701-8621-e8a07bf30003';
const THREAD_EMPTY = '01a2b5ce-948c-7701-8621-e8a07bf30004';
const THREAD_MISSING = '01a2b5ce-948c-7701-8621-e8a07bf30005';
const THREAD_LINK = '01a2b5ce-948c-7701-8621-e8a07bf30006';
const THREAD_FILE = '01a2b5ce-948c-7701-8621-e8a07bf30007';

function createTempRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'agy-thread-catalog-'));
}

function getThreadsDir(tempRoot) {
  return path.join(tempRoot, 'AgySubagent', 'threads');
}

function writeRunFile(tempRoot, thread, fileName, content) {
  const dir = path.join(getThreadsDir(tempRoot), thread);
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, fileName);
  const serialized = typeof content === 'string' ? content : JSON.stringify(content);
  fs.writeFileSync(filePath, serialized, 'utf8');
  return filePath;
}

function findDeadPid() {
  for (let pid = 99999900; pid < 99999999; pid += 4) {
    if (!isProcessAlive(pid)) {
      return pid;
    }
  }
  return 2147483640;
}

test('list and open return empty results without creating directories when threads root is missing', () => {
  const tempRoot = createTempRoot();
  try {
    const catalog = createThreadCatalog(tempRoot);

    assert.deepEqual(catalog.list(), []);
    assert.equal(catalog.open(THREAD_MISSING), null);
    assert.equal(fs.existsSync(path.join(tempRoot, 'AgySubagent')), false);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('list returns newest threads first with truncated titles, counts, live status, and no reply leakage', () => {
  const tempRoot = createTempRoot();
  try {
    const deadPid = findDeadPid();
    const longTask = `  Line one\n\tLine two   ${'a'.repeat(200)}  `;

    // Oldest thread: completed with 2 runs and a very long task plus secret reply.
    writeRunFile(tempRoot, THREAD_A, '1700000001000-1.run.json', {
      thread: THREAD_A,
      start: 1700000001000,
      end: 1700000002000,
      ok: true,
      state: 'Hoàn tất',
      task: 'older task should not be used',
      reply: 'SECRET_OLDER_REPLY',
    });
    writeRunFile(tempRoot, THREAD_A, '1700000003000-2.run.json', {
      thread: THREAD_A,
      start: 1700000003000,
      end: 1700000004000,
      ok: true,
      state: 'Hoàn tất',
      task: longTask,
      reply: 'SECRET_DONE_REPLY',
      finalOutput: 'SECRET_FINAL_OUTPUT',
    });

    // Middle thread: unfinished with a dead PID -> marked interrupted and inactive.
    writeRunFile(tempRoot, THREAD_B, '1700000010000-1.run.json', {
      thread: THREAD_B,
      start: 1700000010000,
      pid: deadPid,
      state: 'Đang xử lý',
      task: 'Interrupted task',
      reply: 'SECRET_DEAD_REPLY',
    });

    // Newest thread: active process with 3 runs.
    writeRunFile(tempRoot, THREAD_C, '1700000020000-1.run.json', {
      thread: THREAD_C,
      start: 1700000020000,
      end: 1700000021000,
      ok: true,
      state: 'Hoàn tất',
      task: 'first run',
    });
    writeRunFile(tempRoot, THREAD_C, '1700000022000-2.run.json', {
      thread: THREAD_C,
      start: 1700000022000,
      end: 1700000023000,
      ok: true,
      state: 'Hoàn tất',
      task: 'second run',
    });
    writeRunFile(tempRoot, THREAD_C, '1700000025000-3.run.json', {
      thread: THREAD_C,
      start: 1700000025000,
      pid: process.pid,
      state: 'Đang trả lời',
      task: 'Active streaming task',
      steps: [{ time: 1700000026500, title: 'Đang chạy', target: 'file.cjs' }],
      reply: 'SECRET_LIVE_REPLY',
    });

    // Noise entries that must be ignored by list().
    fs.mkdirSync(path.join(getThreadsDir(tempRoot), THREAD_EMPTY), { recursive: true });
    writeRunFile(tempRoot, 'not-a-valid-uuid', '1700000099000-1.run.json', {
      start: 1700000099000,
      end: 1700000099500,
      ok: true,
      state: 'Hoàn tất',
      task: 'Ignored non-uuid',
    });
    fs.writeFileSync(path.join(getThreadsDir(tempRoot), THREAD_FILE), 'not a directory', 'utf8');

    const catalog = createThreadCatalog(tempRoot);
    const items = catalog.list();

    assert.equal(items.length, 3);
    assert.deepEqual(
      items.map((item) => item.thread),
      [THREAD_C, THREAD_B, THREAD_A]
    );

    const expectedKeys = ['active', 'count', 'state', 'thread', 'title', 'updated'];
    for (const item of items) {
      assert.deepEqual(Object.keys(item).sort(), expectedKeys);
    }

    const serialized = JSON.stringify(items);
    assert.equal(serialized.includes('SECRET_'), false);

    assert.deepEqual(items[0], {
      thread: THREAD_C,
      title: 'Active streaming task',
      count: 3,
      updated: 1700000026500,
      state: 'Đang trả lời',
      active: true,
    });

    assert.deepEqual(items[1], {
      thread: THREAD_B,
      title: 'Interrupted task',
      count: 1,
      updated: 1700000010000,
      state: 'Gián đoạn',
      active: false,
    });

    assert.equal(items[2].thread, THREAD_A);
    assert.equal(items[2].count, 2);
    assert.equal(items[2].updated, 1700000004000);
    assert.equal(items[2].state, 'Hoàn tất');
    assert.equal(items[2].active, false);
    assert.ok(items[2].title.length <= 160);
    assert.ok(items[2].title.startsWith('Line one Line two '));
    assert.ok(items[2].title.endsWith('...'));
    assert.equal(/[\r\n\t]/.test(items[2].title), false);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('list reads only the newest valid run, falls back past corrupt files, and skips all-corrupt threads', () => {
  const tempRoot = createTempRoot();
  const originalReadFileSync = fs.readFileSync;
  try {
    const oldestPath = writeRunFile(tempRoot, THREAD_A, '1700000001000-1.run.json', {
      start: 1700000001000,
      end: 1700000001500,
      ok: true,
      state: 'Hoàn tất',
      task: 'Oldest valid run',
    });
    const fallbackPath = writeRunFile(tempRoot, THREAD_A, '1700000002000-2.run.json', {
      start: 1700000002000,
      end: 1700000002500,
      ok: true,
      state: 'Hoàn tất',
      task: 'Newest valid run',
    });
    const corruptPath = writeRunFile(tempRoot, THREAD_A, '1700000003000-3.run.json', '{broken json');

    // Thread with only corrupt and non-object run files must be omitted.
    writeRunFile(tempRoot, THREAD_B, '1700000004000-1.run.json', 'null');
    writeRunFile(tempRoot, THREAD_B, '1700000005000-2.run.json', '{bad');

    const readPaths = [];
    fs.readFileSync = function wrappedReadFileSync(filePath, ...args) {
      readPaths.push(path.resolve(String(filePath)));
      return originalReadFileSync.call(this, filePath, ...args);
    };

    const catalog = createThreadCatalog(tempRoot);
    const items = catalog.list();

    assert.equal(items.length, 1);
    assert.equal(items[0].thread, THREAD_A);
    assert.equal(items[0].title, 'Newest valid run');
    assert.equal(items[0].count, 3);
    assert.equal(items[0].updated, 1700000002500);

    assert.equal(readPaths.includes(path.resolve(corruptPath)), true);
    assert.equal(readPaths.includes(path.resolve(fallbackPath)), true);
    assert.equal(readPaths.includes(path.resolve(oldestPath)), false);
  } finally {
    fs.readFileSync = originalReadFileSync;
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('list caches unchanged large run files across polls and re-reads when the file changes', () => {
  const tempRoot = createTempRoot();
  const originalReadFileSync = fs.readFileSync;
  try {
    const largeReply = 'x'.repeat(250000);
    const runPath = writeRunFile(tempRoot, THREAD_A, '1700000010000-1.run.json', {
      thread: THREAD_A,
      start: 1700000010000,
      pid: process.pid,
      state: 'Đang trả lời',
      task: 'Large streaming task',
      reply: largeReply,
    });

    let readCount = 0;
    const resolvedRunPath = path.resolve(runPath);
    fs.readFileSync = function wrappedReadFileSync(filePath, ...args) {
      if (path.resolve(String(filePath)) === resolvedRunPath) {
        readCount += 1;
      }
      return originalReadFileSync.call(this, filePath, ...args);
    };

    const catalog = createThreadCatalog(tempRoot);

    const first = catalog.list();
    assert.equal(readCount, 1);
    assert.equal(first[0].active, true);
    assert.equal(first[0].state, 'Đang trả lời');

    // Second poll without file changes must hit cache and avoid re-reading.
    const second = catalog.list();
    assert.equal(readCount, 1);
    assert.deepEqual(second, first);

    // Updating the file atomically must invalidate cache on the next poll.
    writeJsonAtomic(runPath, {
      thread: THREAD_A,
      start: 1700000010000,
      end: 1700000015000,
      ok: true,
      pid: process.pid,
      state: 'Hoàn tất',
      task: 'Large streaming task',
      reply: `${largeReply} done`,
    });

    const third = catalog.list();
    assert.equal(readCount, 2);
    assert.equal(third[0].active, false);
    assert.equal(third[0].state, 'Hoàn tất');
    assert.equal(third[0].updated, 1700000015000);
  } finally {
    fs.readFileSync = originalReadFileSync;
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('open returns store for existing threads, rejects invalid or traversal IDs, and never creates directories', () => {
  const tempRoot = createTempRoot();
  try {
    writeRunFile(tempRoot, THREAD_A, '1700000010000-1.run.json', {
      thread: THREAD_A,
      start: 1700000010000,
      end: 1700000011000,
      ok: true,
      state: 'Hoàn tất',
      task: 'Existing thread task',
    });

    const catalog = createThreadCatalog(tempRoot);

    const store = catalog.open(THREAD_A);
    assert.ok(store);
    assert.equal(store.thread, THREAD_A);
    assert.equal(store.readRuns().length, 1);

    assert.equal(catalog.open(THREAD_MISSING), null);
    assert.equal(fs.existsSync(path.join(getThreadsDir(tempRoot), THREAD_MISSING)), false);

    const invalidInputs = [
      '',
      null,
      undefined,
      '..',
      '../outside',
      '..\\outside',
      `${THREAD_A}/..`,
      `${THREAD_A}\\..\\${THREAD_A}`,
      'not-a-uuid',
      '------------------------------------',
    ];
    for (const candidate of invalidInputs) {
      assert.equal(catalog.open(candidate), null);
    }
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('list and open reject symlink or junction thread directories', () => {
  const tempRoot = createTempRoot();
  try {
    const threadsDir = getThreadsDir(tempRoot);
    fs.mkdirSync(threadsDir, { recursive: true });

    const outsideDir = path.join(tempRoot, 'outside-thread');
    fs.mkdirSync(outsideDir, { recursive: true });
    fs.writeFileSync(
      path.join(outsideDir, '1700000050000-1.run.json'),
      JSON.stringify({
        thread: THREAD_LINK,
        start: 1700000050000,
        end: 1700000051000,
        ok: true,
        state: 'Hoàn tất',
        task: 'Outside target should never be exposed',
      }),
      'utf8'
    );

    const linkPath = path.join(threadsDir, THREAD_LINK);
    const linkType = process.platform === 'win32' ? 'junction' : 'dir';
    fs.symlinkSync(outsideDir, linkPath, linkType);

    const catalog = createThreadCatalog(tempRoot);
    assert.deepEqual(catalog.list(), []);
    assert.equal(catalog.open(THREAD_LINK), null);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});
