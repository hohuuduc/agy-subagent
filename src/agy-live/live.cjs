'use strict';

const readline = require('node:readline');
const { parseLiveArgs, formatStartTitle } = require('./lib/cli-args.cjs');
const { spawnAgy } = require('./lib/agy-client.cjs');
const { createStreamTracker } = require('./lib/stream-parser.cjs');
const { MODEL_PATTERN } = require('./lib/constants.cjs');

function configuredModel() {
  try {
    const file = require('node:path').join(require('node:os').homedir(), '.gemini', 'antigravity-cli', 'settings.json');
    const { model } = JSON.parse(require('node:fs').readFileSync(file, 'utf8'));
    if (typeof model === 'string' && MODEL_PATTERN.test(model)) return model;
  } catch {
    // AGY can run without a user settings file.
  }
}

/**
 * Executes a single AGY subagent run, streaming progress to the Monitor panel
 * and writing only the final non-streamed response to stdout for the calling agent.
 */
function runLive(argv = process.argv.slice(2)) {
  const options = parseLiveArgs(argv);
  const panel = require('./panel.cjs');
  const render = panel.begin(options.task, options.mode, options.conversationId, {
    model: options.model,
    configuredModel: options.model ? undefined : configuredModel(),
    effort: options.effort,
  });

  function send(kind, title, body = '') {
    try {
      render(kind, title, body);
    } catch {
      if (kind === 'start') {
        throw new Error('Không thể khởi tạo Monitor');
      }
    }
  }

  send('start', formatStartTitle(options), options.task);

  const child = spawnAgy(options);
  const tracker = createStreamTracker(send);

  child.on('error', (err) => {
    tracker.recordProcessError(err.message);
  });

  child.stderr.setEncoding('utf8').on('data', (chunk) => {
    tracker.appendStderr(chunk);
  });

  const lines = readline.createInterface({
    input: child.stdout,
    crlfDelay: Infinity,
  });

  lines.on('line', (line) => {
    tracker.handleLine(line);
  });

  child.on('close', (code) => {
    // Flush any remaining buffered line before finalizing.
    lines.close();

    const result = tracker.finalize(code);
    if (result.ok) {
      process.stdout.write(result.answer);
    } else {
      console.error('AGY chưa hoàn tất.');
    }
    process.exitCode = result.ok ? 0 : 1;
  });
}

runLive();
