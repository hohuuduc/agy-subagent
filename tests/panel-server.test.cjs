'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { buildPanelHtml } = require('../scripts/build.cjs');
const { createPanelStore } = require('../src/agy-live/lib/panel-store.cjs');
const { startPanelServer } = require('../src/agy-live/lib/panel-server.cjs');

const THREAD_ID = '01a2b5ce-948c-7701-8621-e8a07bf30020';
const UI_SRC_DIR = path.resolve(__dirname, '..', 'src', 'ui');

function httpGet(url) {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          resolve({ statusCode: res.statusCode, headers: res.headers, body });
        });
      })
      .on('error', reject);
  });
}

test('Home lists summaries and serves only the selected conversation at its thread URL', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-home-'));
  const htmlPath = path.join(root, 'panel.html');
  const other = THREAD_ID.slice(0, -1) + '1';
  let handle;
  try {
    buildPanelHtml(UI_SRC_DIR, htmlPath);
    const url = await new Promise((resolve) => {
      handle = startPanelServer({
        localAppData: root, port: 0, token: 'a'.repeat(32),
        htmlPath,
        onReady: resolve,
      });
    });
    const home = await httpGet(new URL('/', url));
    assert.equal(home.statusCode, 200);
    assert.match(home.headers['content-security-policy'], /default-src 'none'/);
    assert.match(home.body, /AGY Subagent Monitor/);
    assert.equal(new URL(url).pathname, '/');
    assert.doesNotMatch(home.body, /data-home-path/);
    assert.equal((await httpGet(url)).statusCode, 200);
    assert.match(home.body, /id="threads"/);
    assert.deepEqual(JSON.parse((await httpGet(url + 'state')).body), { threads: [] });
    for (const id of [THREAD_ID, other]) {
      const report = createPanelStore(id, root).begin('Task ' + id, 'plan');
      report('done', 'Hoàn tất', { output: 'Private ' + id });
    }
    const summary = await httpGet(url + 'state');
    assert.equal(JSON.parse(summary.body).threads.length, 2);
    assert.doesNotMatch(summary.body, /Private/);
    const detail = url + THREAD_ID + '/';
    assert.equal((await httpGet(detail)).statusCode, 200);
    const selected = JSON.parse((await httpGet(detail + 'state')).body);
    assert.equal(selected.home, true);
    assert.equal(selected.thread, THREAD_ID);
    assert.deepEqual(selected.runs.map((run) => run.reply), ['Private ' + THREAD_ID]);
    assert.equal((await httpGet(new URL('../', detail))).statusCode, 200);
    for (const route of ['/old-token/state', '/unknown', url + 'missing/', url + other.slice(0, -1) + '2/state']) {
      assert.equal((await httpGet(new URL(route, url))).statusCode, 404);
    }
    const delRes = await fetch(url + other + '/', { method: 'DELETE' });
    assert.equal(delRes.status, 200);
    assert.deepEqual(await delRes.json(), { deleted: true, thread: other });
    const afterDelete = JSON.parse((await httpGet(url + 'state')).body);
    assert.deepEqual(afterDelete.threads.map((item) => item.thread), [THREAD_ID]);
    assert.equal((await fetch(url + other + '/', { method: 'DELETE' })).status, 404);
    assert.equal((await fetch(url + 'not-a-uuid/', { method: 'DELETE' })).status, 404);
  } finally {
    if (handle) {
      await new Promise((resolve) => handle.server.close(resolve));
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
});
