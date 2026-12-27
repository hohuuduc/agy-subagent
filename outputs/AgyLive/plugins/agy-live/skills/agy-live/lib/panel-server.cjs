'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const {
  PANEL_CSP,
  SERVER_IDLE_TIMEOUT_MS,
  SERVER_IDLE_CHECK_MS,
} = require('./constants.cjs');

/**
 * Starts the localhost-only HTTP server serving the Monitor UI and JSON state.
 */
function startPanelServer({ store, htmlPath, onReady, onIdleExit = () => process.exit() }) {
  const tokenPrefix = '/' + crypto.randomBytes(24).toString('hex');
  const rootPath = `${tokenPrefix}/`;
  const statePath = `${tokenPrefix}/state`;
  let lastActivityTime = Date.now();

  const server = http.createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', PANEL_CSP);

    const address = server.address();
    const expectedHost = `127.0.0.1:${address.port}`;
    const isAllowedRoute = req.url === rootPath || req.url === statePath;

    if (req.method !== 'GET' || req.headers.host !== expectedHost || !isAllowedRoute) {
      res.writeHead(404);
      res.end();
      return;
    }

    lastActivityTime = Date.now();

    try {
      if (req.url === statePath) {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ thread: store.thread, runs: store.readRuns() }));
      } else {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(fs.readFileSync(htmlPath));
      }
    } catch {
      res.writeHead(503);
      res.end();
    }
  });

  server.listen(0, '127.0.0.1', () => {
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
