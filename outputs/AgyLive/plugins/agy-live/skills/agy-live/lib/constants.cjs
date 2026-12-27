'use strict';

// Default execution mode when --edit is not supplied.
const DEFAULT_MODE = 'plan';
const EDIT_MODE = 'accept-edits';

// Validation patterns for CLI arguments and runtime identifiers.
const UUID_PATTERN = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const THREAD_ID_PATTERN = /^[a-f0-9-]{36}$/i;
const TIMEOUT_PATTERN = /^[1-9]\d{0,5}$/;
const MODEL_PATTERN = /^[^\x00-\x1f\x7f]{1,128}$/;

// Reasoning effort values supported by agy.exe.
const VALID_EFFORTS = new Set(['low', 'medium', 'high']);

// Parameter keys inspected when deriving a display target for tool steps.
const TOOL_TARGET_KEYS = [
  'Path',
  'FilePath',
  'TargetFile',
  'AbsolutePath',
  'DirectoryPath',
  'SearchDirectory',
  'CommandLine',
  'Query',
  'Pattern',
  'Url',
];

// Localized labels displayed in the Monitor UI.
const TOOL_STATE_LABELS = {
  ACTIVE: 'Đang chạy',
  DONE: 'Đã xong',
  ERROR: 'Lỗi',
  FAILED: 'Thất bại',
};

const USAGE_MESSAGE =
  'node live.cjs [--edit] [--resume ID] [--timeout seconds] [--model name] [--effort low|medium|high] "task"';

// Panel storage and server tuning constants.
const MAX_STORED_RUNS = 100;
const TEXT_FLUSH_THROTTLE_MS = 60;
const SERVER_IDLE_TIMEOUT_MS = 1800000;
const SERVER_IDLE_CHECK_MS = 60000;
const SERVER_POLL_INTERVAL_MS = 100;
const SERVER_POLL_MAX_ATTEMPTS = 50;
const STDERR_TAIL_LIMIT = 1200;
const RESULT_ERROR_TAIL_LIMIT = 800;

const PANEL_CSP =
  "default-src 'none'; connect-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'";

module.exports = {
  DEFAULT_MODE,
  EDIT_MODE,
  UUID_PATTERN,
  THREAD_ID_PATTERN,
  TIMEOUT_PATTERN,
  MODEL_PATTERN,
  VALID_EFFORTS,
  TOOL_TARGET_KEYS,
  TOOL_STATE_LABELS,
  USAGE_MESSAGE,
  MAX_STORED_RUNS,
  TEXT_FLUSH_THROTTLE_MS,
  SERVER_IDLE_TIMEOUT_MS,
  SERVER_IDLE_CHECK_MS,
  SERVER_POLL_INTERVAL_MS,
  SERVER_POLL_MAX_ATTEMPTS,
  STDERR_TAIL_LIMIT,
  RESULT_ERROR_TAIL_LIMIT,
  PANEL_CSP,
};
