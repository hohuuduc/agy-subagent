'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const { createThreadCatalog } = require('./thread-catalog.cjs');
const http = require('node:http');
const {
  PANEL_CSP,
  SERVER_IDLE_TIMEOUT_MS,
  SERVER_IDLE_CHECK_MS,
} = require('./constants.cjs');

/**
 * Starts the localhost-only HTTP server serving the Monitor UI and JSON state.
 */
function startPanelServer({ store, catalog, htmlPath, port = 0, onReady, onIdleExit = () => process.exit() }) {
  const tokenPath = () => '/' + crypto.randomBytes(24).toString('hex') + '/';
  const homePath = tokenPath();
  const rootPath = catalog ? homePath : tokenPath();
  const directory = catalog || createThreadCatalog(store.localAppData);
  let lastActivityTime = Date.now();

  const server = http.createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', PANEL_CSP);

    const address = server.address();
    const expectedHost = `127.0.0.1:${address.port}`;
    const isRoot = req.url === '/';
    const isHome = isRoot || req.url.startsWith(homePath);
    if (req.method !== 'GET' || req.headers.host !== expectedHost || (!isHome && !req.url.startsWith(rootPath))) {
      res.writeHead(404);
      res.end();
      return;
    }

    try {
      const route = isRoot ? '' : req.url.slice(isHome ? homePath.length : rootPath.length);
      const detail = isHome && /^([a-f0-9-]{36})\/(state)?$/i.exec(route);
      const selected = detail ? directory.open(detail[1]) : store;
      if (!selected || (!detail && route !== '' && route !== 'state')) {
        res.writeHead(404);
        res.end();
        return;
      }
      lastActivityTime = Date.now();
      if (route === 'state' || detail?.[2]) {
        res.setHeader('Content-Type', 'application/json');
        const state = isHome && !detail
          ? { threads: directory.list() }
          : { thread: selected.thread, runs: selected.readRuns(), ...(detail && { home: true }) };
        res.end(JSON.stringify(state));
      } else {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        const html = fs.readFileSync(htmlPath, 'utf8');
        res.end(isRoot ? html.replace('<body>', `<body data-home-path="${homePath}">`) : html);
      }
    } catch {
      res.writeHead(503);
      res.end();
    }
  });

  server.listen(port, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${server.address().port}${rootPath}`;
    store.saveServerConfig(process.pid, url);
    if (onReady) {
      onReady(url);
    }
  });

  const idleTimer = setInterval(() => {
    if (Date.now() - lastActivityTime > SERVER_IDLE_TIMEOUT_MS) {
      onIdleExit();
    }
  }, SERVER_IDLE_CHECK_MS);
  idleTimer.unref();

  return { server, idleTimer };
}

module.exports = {
  startPanelServer,
};
