'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { startPanelServer } = require('./lib/panel-server.cjs');

const tokenPath = path.join(process.env.LOCALAPPDATA, 'AgySubagent', 'token');
const token = fs.readFileSync(tokenPath, 'utf8').trim();
delete process.env.AGY_MCP_TOKEN;
const { server, stop } = startPanelServer({
  htmlPath: path.resolve(__dirname, '../../skills/agy-live/panel.html'),
  token,
});
server.once('error', error => {
  console.error(error.code === 'EADDRINUSE' ? 'Cổng 8787 đang được sử dụng.' : error.message);
  process.exitCode = 1;
});
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
