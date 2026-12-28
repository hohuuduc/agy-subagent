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
const UI_SRC_DIR = path.resolve(__dirname, '..', 'src', 'agy-live', 'ui');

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

test('startPanelServer serves built panel.html and state JSON with CSP headers', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-panel-server-'));
  const htmlPath = path.join(tempRoot, 'panel.html');
  buildPanelHtml(UI_SRC_DIR, htmlPath);
  let handle;
  try {
    const store = createPanelStore(THREAD_ID, tempRoot);
    const url = await new Promise((resolve) => {
      handle = startPanelServer({
        store,
        htmlPath,
        onReady: resolve,
      });
    });

    const root = await httpGet(new URL('/', url));
    assert.equal(root.statusCode, 200);
    const [, prefix] = root.body.match(/data-home-path="([^"]+)"/);
    assert.notEqual(prefix, new URL(url).pathname);
    assert.deepEqual(JSON.parse((await httpGet(new URL(prefix + 'state', url))).body), { threads: [] });
    const htmlRes = await httpGet(url);
    assert.equal(htmlRes.statusCode, 200);
    assert.match(htmlRes.headers['content-type'], /text\/html/);
    assert.match(htmlRes.headers['content-security-policy'], /default-src 'none'/);
    assert.match(htmlRes.body, /AGY Subagent Monitor/);
    assert.match(htmlRes.body, /AgyMarkdown/);
    assert.doesNotMatch(htmlRes.body, /\/\*__PANEL_CSS__\*\//);

    const stateRes = await httpGet(`${url}state`);
    assert.equal(stateRes.statusCode, 200);
    assert.match(stateRes.headers['content-type'], /application\/json/);
    assert.deepEqual(JSON.parse(stateRes.body), { thread: THREAD_ID, runs: [] });

    const missingRes = await httpGet(`${url}unknown`);
    assert.equal(missingRes.statusCode, 404);
  } finally {
    if (handle) {
      clearInterval(handle.idleTimer);
      await new Promise((resolve) => handle.server.close(resolve));
    }
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('Home lists summaries and serves only the selected conversation under its token', async () => {
  const { createThreadCatalog } = require('../src/agy-live/lib/thread-catalog.cjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-home-'));
  const htmlPath = path.join(root, 'panel.html');
  const other = THREAD_ID.slice(0, -1) + '1';
  let handle;
  try {
    buildPanelHtml(UI_SRC_DIR, htmlPath);
    const url = await new Promise((resolve) => {
      handle = startPanelServer({
        store: createPanelStore('home', root),
        catalog: createThreadCatalog(root),
        htmlPath,
        onReady: resolve,
      });
    });
    const home = await httpGet(new URL('/', url));
    assert.equal(home.statusCode, 200);
    assert.ok(home.body.includes('data-home-path="' + new URL(url).pathname + '"'));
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
    for (const route of ['/state', '/unknown', url + 'missing/', url + other.slice(0, -1) + '2/state']) {
      assert.equal((await httpGet(new URL(route, url))).statusCode, 404);
    }
  } finally {
    if (handle) {
      clearInterval(handle.idleTimer);
      await new Promise((resolve) => handle.server.close(resolve));
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
});
