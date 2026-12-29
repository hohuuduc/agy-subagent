'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { timingSafeEqual } = require('node:crypto');
const { createThreadCatalog } = require('./thread-catalog.cjs');
const { PANEL_CSP, UUID_PATTERN } = require('./constants.cjs');
const { createJobs } = require('./jobs.cjs');
const { handleMcp } = require('./mcp.cjs');

function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 128 * 1024) throw Object.assign(new Error('Payload too large'), { status: 413 });
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString()); }
  catch { throw Object.assign(new Error('Invalid JSON'), { status: 400 }); }
}

function startPanelServer({ localAppData = process.env.LOCALAPPDATA, htmlPath, token, port = 8787, onReady, spawn }) {
  if (typeof token !== 'string' || token.length < 32) throw new Error('Missing AGY token');
  const expected = Buffer.from('Bearer ' + token);
  const root = path.join(localAppData, 'AgySubagent', 'threads');
  fs.mkdirSync(root, { recursive: true });
  if (fs.lstatSync(root).isSymbolicLink()) throw new Error('Invalid threads directory');
  const catalog = createThreadCatalog(localAppData);
  const clients = new Set();
  const pending = new Set();
  let timer;
  function notify(thread) {
    pending.add(thread);
    if (!timer) timer = setTimeout(() => {
      for (const res of clients) {
        if (!res.writableNeedDrain) res.write('data: ' + JSON.stringify([...pending]) + '\n\n');
      }
      pending.clear();
      timer = null;
    }, 100);
  }
  const jobs = createJobs({ localAppData, catalog, notify, spawn });
  const heartbeat = setInterval(() => {
    for (const res of clients) if (!res.writableNeedDrain) res.write(': alive\n\n');
  }, 20000);
  heartbeat.unref();

  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', PANEL_CSP);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const host = '127.0.0.1:' + server.address().port;
    const origin = req.headers.origin;
    if (req.headers.host !== host || (origin !== undefined && origin !== 'http://' + host) ||
        ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])) {
      return json(res, 403, { error: 'Forbidden' });
    }
    try {
      const route = req.url;
      if (route === '/health' && req.method === 'GET') {
        return json(res, 200, { name: 'agy-live', version: '2.0.0' });
      }
      if (route === '/mcp' || route.startsWith('/api/')) {
        const supplied = Buffer.from(req.headers.authorization || '');
        if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
          res.setHeader('WWW-Authenticate', 'Bearer');
          return json(res, 401, { error: 'Unauthorized' });
        }
        if (req.method !== 'POST') {
          res.setHeader('Allow', 'POST');
          return json(res, 405, { error: 'Method not allowed' });
        }
        if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
          return json(res, 415, { error: 'Expected application/json' });
        }
        const body = await readBody(req);
        if (route === '/mcp') return await handleMcp(req, res, body, jobs);
        const controller = new AbortController();
        res.once('close', () => controller.abort());
        const result = await jobs.invoke('agy_' + route.slice(5), body, { signal: controller.signal });
        if (res.headersSent || res.destroyed) return;
        return json(res, 200, result);
      }
      if (req.method === 'DELETE') {
        const delMatch = /^\/([^/]+)\/$/.exec(route);
        const thread = delMatch && UUID_PATTERN.test(delMatch[1]) ? delMatch[1].toLowerCase() : null;
        if (!thread) return json(res, 404, { error: 'Not found' });
        if (jobs.hasActive(thread)) {
          return json(res, 409, { error: 'Không thể xóa hội thoại đang có tác vụ chạy' });
        }
        if (!catalog.remove(thread)) return json(res, 404, { error: 'Not found' });
        notify(thread);
        return json(res, 200, { deleted: true, thread });
      }
      if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
      if (route === '/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive' });
        clients.add(res);
        res.once('close', () => clients.delete(res));
        return res.write('retry: 2000\ndata: []\n\n');
      }
      if (route === '/state') return json(res, 200, { threads: catalog.list() });
      const match = /^\/([^/]+)\/(state)?$/.exec(route);
      const store = match && UUID_PATTERN.test(match[1]) && catalog.open(match[1]);
      if (route !== '/' && !store) return json(res, 404, { error: 'Not found' });
      if (match?.[2]) return json(res, 200, { thread: store.thread, runs: store.readRuns(), home: true });
      const html = fs.readFileSync(htmlPath);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    } catch (err) {
      if (res.headersSent) return res.end();
      json(res, err.status || 500, { error: err.status ? err.message : 'AGY unavailable' });
    }
  });
  function stop() {
    for (const res of clients) res.end();
    jobs.stop();
    server.close();
  }
  server.once('close', () => {
    clearInterval(heartbeat);
    clearTimeout(timer);
  });
  server.listen(port, '127.0.0.1', () => onReady?.('http://127.0.0.1:' + server.address().port + '/'));
  return { server, stop };
}

module.exports = { startPanelServer };
