'use strict';

const childProcess = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

/**
 * Resolves the local agy.exe installation path, falling back to PATH lookup.
 */
function resolveAgyBinary(env = process.env, existsSync = fs.existsSync) {
  if (env.USERPROFILE) {
    const candidate = path.join(env.USERPROFILE, 'AppData', 'Local', 'agy', 'bin', 'agy.exe');
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return 'agy.exe';
}

/**
 * Builds the CLI argument vector passed to agy.exe.
 */
function buildAgyArgs(options) {
  const args = [
    '--mode',
    options.mode,
    '--output-format',
    'stream-json',
  ];

  if (options.model) {
    args.push('--model', options.model);
  }

  if (options.effort) {
    args.push('--effort', options.effort);
  }

  if (options.timeout) {
    args.push('--print-timeout', `${options.timeout}s`);
  }

  if (options.conversationId) {
    args.push('--conversation', options.conversationId);
  }

  args.push('-p', options.task);
  return args;
}

/**
 * Spawns agy.exe in headless streaming JSON mode.
 */
function spawnAgy(options, env = process.env) {
  const binary = resolveAgyBinary(env);
  const agyArgs = buildAgyArgs(options);

  const childEnv = { ...env };
  delete childEnv.AGY_MCP_TOKEN;
  delete childEnv.CODEX_THREAD_ID;
  return childProcess.spawn(binary, agyArgs, {
    env: childEnv,
    cwd: options.cwd,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

module.exports = {
  resolveAgyBinary,
  buildAgyArgs,
  spawnAgy,
};
