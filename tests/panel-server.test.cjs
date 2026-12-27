'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { buildOutputs } = require('../scripts/build.cjs');
const { createPanelStore } = require('../src/agy-live/lib/panel-store.cjs');
const { startPanelServer } = require('../src/agy-live/lib/panel-server.cjs');

const THREAD_ID = '01a2b5ce-948c-7701-8621-e8a07bf30020';
const BUILT_HTML_PATH = path.resolve(
  __dirname,
  '..',
  'outputs',
  'AgyLive',
  'plugins',
  'agy-live',
  'skills',
  'agy-live',
  'panel.html'
);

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
  buildOutputs();
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-panel-server-'));
  let handle;
  try {
    const store = createPanelStore(THREAD_ID, tempRoot);
    const url = await new Promise((resolve) => {
      handle = startPanelServer({
        store,
        htmlPath: BUILT_HTML_PATH,
        onReady: resolve,
      });
    });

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
