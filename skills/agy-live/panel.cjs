'use strict';

const childProcess = require('node:child_process');
const path = require('node:path');
const {
  SERVER_POLL_INTERVAL_MS,
  SERVER_POLL_MAX_ATTEMPTS,
} = require('./lib/constants.cjs');
const { requireThreadId, createPanelStore } = require('./lib/panel-store.cjs');
const { startPanelServer } = require('./lib/panel-server.cjs');
const HOME_PORT = 8787;
const HOME_ORIGIN = `http://127.0.0.1:${HOME_PORT}/`;
const PORT_BUSY_EXIT = 98;

/**
 * Parses CLI flags accepted by panel.cjs.
 */
function parsePanelArgs(rawArgs) {
  const queue = [...rawArgs];
  let list = false;
  let serve = false;
  let home = false;
  let threadArg;

  while (queue.length > 0) {
    const token = queue.shift();
    if (token === '--home') {
      home = true;
      continue;
    }

    if (token === '--list') {
      list = true;
      continue;
    }

    if (token === '--serve') {
      serve = true;
      continue;
    }

    if (token === '--thread') {
      if (queue.length === 0) {
        throw new Error('Missing value for --thread');
      }
      threadArg = queue.shift();
      continue;
    }

    if (token.startsWith('--thread=')) {
      threadArg = token.slice('--thread='.length);
      continue;
    }

    throw new Error('Unexpected option');
  }

  if ((list && serve) || (home && (list || threadArg !== undefined))) {
    throw new Error('Unexpected option');
  }

  return { list, serve, threadArg, home };
}

/**
 * Resolves and validates the target thread ID using the existing validator.
 */
function resolveThreadId(threadArg, env = process.env) {
  if (threadArg !== undefined) {
    try {
      return requireThreadId({ CODEX_THREAD_ID: threadArg });
    } catch {
      throw new Error('Invalid --thread');
    }
  }
  return requireThreadId(env);
}

/**
 * Spawns a detached panel server process and waits until its URL is written.
 */
function ensurePanelServer(store, flags, onReady) {
  const home = flags.includes('--home');
  function activeUrl() {
    const url = store.getActiveUrl();
    return home && !url?.startsWith(HOME_ORIGIN) ? null : url;
  }
  const existingUrl = activeUrl();
  if (existingUrl) {
    onReady(existingUrl);
    return;
  }

  const daemon = childProcess.spawn(
    process.execPath,
    [__filename, '--serve', ...flags],
    {
      detached: true,
      windowsHide: true,
      stdio: 'ignore',
    }
  );
  daemon.unref();

  let attempts = 0;
  let portBusy = false;
  daemon.once('exit', code => {
    portBusy = code === PORT_BUSY_EXIT;
  });
  const timer = setInterval(() => {
    const url = activeUrl();
    if (url) {
      clearInterval(timer);
      onReady(url);
      return;
    }

    if (portBusy) {
      clearInterval(timer);
      console.error(`Không thể mở AGY Monitor. Cổng ${HOME_PORT} đang được sử dụng.`);
      process.exitCode = 1;
      return;
    }
    attempts += 1;
    if (attempts > SERVER_POLL_MAX_ATTEMPTS) {
      clearInterval(timer);
      throw new Error('Panel unavailable');
    }
  }, SERVER_POLL_INTERVAL_MS);
}

function openHome(url) {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/[a-f0-9]{48}\/$/.test(url)) {
    throw new Error('Invalid Monitor URL');
  }
  const homeUrl = new URL('/', url).href;
  console.log(homeUrl);
  if (process.platform === 'win32') {
    childProcess.spawn('explorer.exe', [homeUrl], { stdio: 'ignore', windowsHide: true }).unref();
  }
}

function runPanelCli(rawArgs = process.argv.slice(2), env = process.env) {
  const options = parsePanelArgs(rawArgs);
  // Home has its own server config, separate from all UUID-based chat directories.
  const thread = options.home ? 'home' : resolveThreadId(options.threadArg, env);
  const store = createPanelStore(thread);

  if (options.list) {
    console.log(JSON.stringify(store.listRunSummaries()));
  } else if (options.serve) {
    const { server } = startPanelServer({
      store,
      port: options.home ? HOME_PORT : 0,
      catalog: options.home ? require('./lib/thread-catalog.cjs').createThreadCatalog() : null,
      htmlPath: path.join(__dirname, 'panel.html'),
      onReady: (url) => console.log(url),
    });
    server.once('error', error => {
      if (!options.home || error.code !== 'EADDRINUSE') throw error;
      process.exitCode = PORT_BUSY_EXIT;
    });
  } else if (options.home) {
    ensurePanelServer(store, ['--home'], openHome);
  } else {
    ensurePanelServer(store, ['--thread', thread], console.log);
  }
}

if (require.main === module) {
  runPanelCli();
} else {
  const thread = requireThreadId();
  const store = createPanelStore(thread);
  module.exports = {
    begin: store.begin,
    current: store.getActiveUrl,
    thread,
  };
}
