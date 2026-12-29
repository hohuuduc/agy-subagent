'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter, once } = require('node:events');
const { PassThrough } = require('node:stream');
const { randomUUID } = require('node:crypto');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
const { startPanelServer } = require('../src/agy-live/lib/panel-server.cjs');

async function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-mcp-'));
  const token = randomUUID();
  const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
  const children = [];
  const handle = startPanelServer({
    localAppData: root, port: 0, token,
    htmlPath: path.resolve('skills/agy-live/panel.html'),
    spawn(options) {
      const child = Object.assign(new EventEmitter(), {
        options, stdout: new PassThrough(), stderr: new PassThrough(),
        kill() { setImmediate(() => this.emit('close', null)); return true; },
        line(obj) { this.stdout.write(JSON.stringify(obj) + '\n'); },
      });
      children.push(child);
      return child;
    },
  });
  await once(handle.server, 'listening');
  const url = 'http://127.0.0.1:' + handle.server.address().port;
  t.after(() => {
    handle.stop();
    handle.server.closeAllConnections();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const post = (route, args, h = headers) =>
    fetch(url + route, { method: 'POST', headers: h, body: JSON.stringify(args) });
  return { root, headers, children, url, post };
}

test('SDK discovery, AGY run, live events, REST, continuation and cancellation share a single server', async t => {
  const { root, headers, children, url, post } = await fixture(t);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(url + '/mcp'), { requestInit: { headers } }));
  t.after(() => client.close());
  const names = (await client.listTools()).tools.map(tool => tool.name).sort();
  assert.deepEqual(names, ['agy_cancel', 'agy_list', 'agy_resume', 'agy_run', 'agy_status']);
  const call = async (name, args) => {
    const result = await client.callTool({ name, arguments: args });
    assert.ok(!result.isError, JSON.stringify(result.content));
    return result.structuredContent;
  };
  const thread = randomUUID();
  const conversationId = randomUUID();
  const args = { thread, cwd: root, task: 'Say OK' };
  const events = await fetch(url + '/events', { signal: AbortSignal.timeout(5000) });
  const reader = events.body.getReader();
  await reader.read();
  const { runId } = await call('agy_run', args);
  const child = children[0];
  assert.equal(child.options.mode, 'plan');
  assert.equal(child.options.cwd, fs.realpathSync(root));
  child.line({ event: 'init', conversation_id: conversationId });
  assert.match(Buffer.from((await reader.read()).value).toString(), new RegExp(thread));
  await reader.cancel();
  assert.equal((await (await post('/api/status', { thread, runId })).json()).running, true);
  child.line({ result: { status: 'SUCCESS', response: 'OK' } });
  child.emit('close', 0);
  assert.equal((await call('agy_status', { thread, runId })).answer, 'OK');
  assert.equal((await call('agy_list', { thread })).runs[0].conversationId, conversationId);
  const state = await (await fetch(url + '/' + thread + '/state')).json();
  assert.equal(state.runs[0].runId, runId);
  assert.equal(state.runs[0].ok, true);
  const resume = { ...args, edit: true, conversationId, model: 'test', effort: 'low' };
  const next = await call('agy_resume', resume);
  assert.equal(children[1].options.mode, 'accept-edits');
  assert.equal(children[1].options.conversationId, conversationId);
  assert.equal((await post('/api/resume', resume)).status, 409);
  assert.equal((await post('/api/cancel', { thread: randomUUID(), runId: next.runId })).status, 404);
  await call('agy_cancel', { thread, runId: next.runId });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await call('agy_status', { thread, runId: next.runId })).state, 'Đã hủy');
});

test('rejects invalid origins, missing tokens, traversal, extra options and cross-thread resumes', async t => {
  const { root, headers, post, url, children } = await fixture(t);
  const args = { thread: randomUUID(), task: 'hello', cwd: root };
  for (const route of ['/mcp','/api/run']) {
    assert.equal((await post(route, args, {})).status, 401);
    assert.equal((await post(route, args, { ...headers, Origin: 'https://bad.invalid' })).status, 403);
  }
  assert.equal((await fetch(url + '/mcp', { headers })).status, 405);
  for (const change of [{ thread: '../' }, { cwd: '.' }, { edit: 'true' }, { task: '' }, { model: '--edit' }, { mode: 'yolo' }]) {
    assert.equal((await post('/api/run', { ...args, ...change })).status, 400);
  }
  assert.equal((await post('/api/resume', { ...args, conversationId: randomUUID() })).status, 404);
  assert.equal(children.length, 0);
  const { runId } = await (await post('/api/run', args)).json();
  children[0].emit('error', new Error('AGY missing'));
  children[0].emit('close', -1);
  const result = await (await post('/api/status', { thread: args.thread, runId })).json();
  assert.equal(result.ok, false);
  assert.equal(result.error, 'AGY missing');
});

test('soft timeout keeps process alive and agy_status supports extend and wait', async t => {
  const { root, headers, children, url, post } = await fixture(t);
  const client = new Client({ name: 'test-timeout', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(url + '/mcp'), { requestInit: { headers } }));
  t.after(() => client.close());
  const call = async (name, args) => {
    const result = await client.callTool({ name, arguments: args });
    assert.ok(!result.isError, JSON.stringify(result.content));
    return result.structuredContent;
  };
  const thread = randomUUID();
  const conversationId = randomUUID();
  let killed = false;
  const started = await call('agy_run', { thread, cwd: root, task: 'Long task', timeout: 1 });
  const child = children[0];
  const origKill = child.kill.bind(child);
  child.kill = () => { killed = true; return origKill(); };
  assert.equal(child.options.timeout, undefined);
  assert.equal(typeof started.deadlineAt, 'number');
  child.line({ event: 'init', conversation_id: conversationId });

  const timedOutStatus = await call('agy_status', { thread, runId: started.runId, wait: 5 });
  assert.equal(timedOutStatus.running, true);
  assert.equal(timedOutStatus.timedOut, true);
  assert.equal(timedOutStatus.remainingSeconds, 0);
  assert.equal(timedOutStatus.state, 'Quá thời gian chờ (vẫn đang chạy)');
  assert.equal(killed, false);

  const immediateStatus = await call('agy_status', { thread, runId: started.runId, wait: 5 });
  assert.equal(immediateStatus.timedOut, true);
  assert.equal(immediateStatus.running, true);
  assert.equal((await fetch(url + '/' + thread + '/', { method: 'DELETE' })).status, 409);

  const extended = await call('agy_status', { thread, runId: started.runId, extend: 10 });
  assert.equal(extended.running, true);
  assert.equal(extended.timedOut, false);
  assert.ok(extended.remainingSeconds >= 1 && extended.remainingSeconds <= 10);

  const waitPromise = call('agy_status', { thread, runId: started.runId, wait: 5 });
  setTimeout(() => {
    child.line({ result: { status: 'SUCCESS', response: 'DONE AFTER EXTEND' } });
    child.emit('close', 0);
  }, 50);
  const finished = await waitPromise;
  assert.equal(finished.running, false);
  assert.equal(finished.timedOut, false);
  assert.equal(finished.ok, true);
  assert.equal(finished.answer, 'DONE AFTER EXTEND');
  assert.equal(killed, false);

  for (const bad of [{ extend: 0 }, { extend: -5 }, { wait: 0 }, { wait: 61 }]) {
    assert.equal((await post('/api/status', { thread, runId: started.runId, ...bad })).status, 400);
  }
});
