'use strict';

const {
  DEFAULT_MODE,
  EDIT_MODE,
  UUID_PATTERN,
  TIMEOUT_PATTERN,
  MODEL_PATTERN,
  VALID_EFFORTS,
  USAGE_MESSAGE,
} = require('./constants.cjs');

/**
 * Splits a "--flag=value" token into its flag name and inline value.
 * Returns null for inlineValue if no "=" delimiter is present.
 */
function splitFlagToken(token) {
  const eqIndex = token.indexOf('=');
  if (eqIndex === -1) {
    return { flag: token, inlineValue: null };
  }
  return {
    flag: token.slice(0, eqIndex),
    inlineValue: token.slice(eqIndex + 1),
  };
}

/**
 * Reads the value for a flag from either an inline "=value" or the next argv element.
 */
function readOptionValue(inlineValue, queue, optionName) {
  if (inlineValue !== null) {
    return inlineValue;
  }
  if (queue.length === 0) {
    throw new Error(`Missing value for ${optionName}`);
  }
  return queue.shift();
}

/**
 * Parses and validates CLI arguments for live.cjs.
 */
function parseLiveArgs(rawArgs) {
  const queue = [...rawArgs];
  const options = {
    mode: DEFAULT_MODE,
    conversationId: undefined,
    timeout: undefined,
    model: undefined,
    effort: undefined,
    task: '',
  };

  const positional = [];
  let stopFlags = false;

  while (queue.length > 0) {
    const token = queue.shift();

    if (!stopFlags && token === '--') {
      stopFlags = true;
      continue;
    }

    if (!stopFlags && token.startsWith('-')) {
      const { flag, inlineValue } = splitFlagToken(token);

      if (flag === '--edit' && inlineValue === null) {
        options.mode = EDIT_MODE;
        continue;
      }

      if (flag === '--resume') {
        const value = readOptionValue(inlineValue, queue, '--resume');
        if (!UUID_PATTERN.test(value)) {
          throw new Error('Unexpected option');
        }
        options.conversationId = value;
        continue;
      }

      if (flag === '--timeout') {
        const value = readOptionValue(inlineValue, queue, '--timeout');
        if (!TIMEOUT_PATTERN.test(value)) {
          throw new Error('Unexpected option');
        }
        options.timeout = value;
        continue;
      }

      if (flag === '--model' || flag === '-m') {
        const value = readOptionValue(inlineValue, queue, flag).trim();
        if (!value || value.startsWith('-') || !MODEL_PATTERN.test(value)) {
          throw new Error('Invalid model name');
        }
        options.model = value;
        continue;
      }

      if (flag === '--effort') {
        const value = readOptionValue(inlineValue, queue, '--effort').trim().toLowerCase();
        if (!VALID_EFFORTS.has(value)) {
          throw new Error('Invalid effort level (expected low, medium, or high)');
        }
        options.effort = value;
        continue;
      }

      throw new Error('Unexpected option');
    }

    positional.push(token);
  }

  if (positional.length !== 1 || !positional[0].trim()) {
    throw new Error(USAGE_MESSAGE);
  }

  options.task = positional[0];
  return options;
}

/**
 * Formats the initial status title sent to the Monitor UI.
 */
function formatStartTitle(options) {
  let title = `Đang kết nối · ${options.mode}`;
  if (options.model) {
    title += ` · ${options.model}`;
  }
  if (options.effort) {
    title += ` (${options.effort})`;
  }
  return title;
}

module.exports = {
  parseLiveArgs,
  formatStartTitle,
};
