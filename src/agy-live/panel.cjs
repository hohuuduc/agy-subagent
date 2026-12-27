'use strict';

const childProcess = require('node:child_process');
const path = require('node:path');
const {
  SERVER_POLL_INTERVAL_MS,
  SERVER_POLL_MAX_ATTEMPTS,
} = require('./lib/constants.cjs');
const { requireThreadId, createPanelStore } = require('./lib/panel-store.cjs');
const { startPanelServer } = require('./lib/panel-server.cjs');

const thread = requireThreadId();
const store = createPanelStore(thread);

/**
 * Spawns a detached panel server process and waits until its URL is written.
 */
function ensurePanelServer() {
  const existingUrl = store.getActiveUrl();
  if (existingUrl) {
    console.log(existingUrl);
    return;
  }

  const daemon = childProcess.spawn(process.execPath, [__filename, '--serve'], {
    detached: true,
    windowsHide: true,
    stdio: 'ignore',
  });
  daemon.unref();

  let attempts = 0;
  const timer = setInterval(() => {
    const url = store.getActiveUrl();
    if (url) {
      clearInterval(timer);
      console.log(url);
      return;
    }

    attempts += 1;
    if (attempts > SERVER_POLL_MAX_ATTEMPTS) {
      clearInterval(timer);
      throw new Error('Panel unavailable');
    }
  }, SERVER_POLL_INTERVAL_MS);
}

if (require.main === module) {
  if (process.argv.includes('--list')) {
    console.log(JSON.stringify(store.listRunSummaries()));
  } else if (process.argv.includes('--serve')) {
    startPanelServer({
      store,
      htmlPath: path.join(__dirname, 'panel.html'),
      onReady: (url) => console.log(url),
    });
  } else {
    ensurePanelServer();
  }
}

module.exports = {
  begin: store.begin,
  current: store.getActiveUrl,
  thread,
};
