'use strict';

const {
  TOOL_TARGET_KEYS,
  MODEL_PATTERN,
  TOOL_STATE_LABELS,
  STDERR_TAIL_LIMIT,
  RESULT_ERROR_TAIL_LIMIT,
} = require('./constants.cjs');

/**
 * Extracts the most relevant file path, directory, command, or query from tool parameters.
 */
function extractToolTarget(parameters) {
  if (!parameters || typeof parameters !== 'object') {
    return '';
  }
  for (const key of TOOL_TARGET_KEYS) {
    if (parameters[key]) {
      return String(parameters[key]);
    }
  }
  return '';
}

/**
 * Extracts streamed text from an agent_response step update across supported schemas.
 */
function extractStepText(step) {
  if (!step || step.step_type !== 'agent_response') {
    return '';
  }
  if (typeof step.text_delta === 'string' && step.text_delta.length > 0) {
    return step.text_delta;
  }
  if (typeof step.text === 'string' && step.text.length > 0) {
    return step.text;
  }
  if (typeof step.content === 'string' && step.content.length > 0) {
    return step.content;
  }
  return '';
}

/**
 * Extracts the final response text from a result payload across supported schemas.
 */
function extractResultText(result) {
  if (!result || typeof result !== 'object') {
    return null;
  }
  for (const key of ['response', 'text', 'output', 'content']) {
    if (typeof result[key] === 'string') {
      return result[key];
    }
  }
  return null;
}

/**
 * Creates a stateful parser for agy.exe stream-json NDJSON output.
 */
function createStreamTracker(send) {
  const state = {
    conversationId: undefined,
    started: false,
    answer: '',
    finalOutput: '',
    error: '',
    status: '',
    durationSeconds: undefined,
    usage: undefined,
    numTurns: undefined,
    seenTools: new Set(),
  };

  function recordProcessError(message) {
    state.error = String(message || '');
  }

  function appendStderr(chunk) {
    state.error = (state.error + String(chunk)).slice(-STDERR_TAIL_LIMIT);
  }

  function handleLine(line) {
    let payload;
    try {
      payload = JSON.parse(line);
    } catch {
      return;
    }

    if (payload.event === 'init') {
      state.conversationId = payload.conversation_id;
      state.started = true;
      send('info', 'Đã kết nối', state.conversationId);
    }

    const step = payload.step_update;
    if (step?.step_type === 'tool') {
      const dedupeKey = `${step.step_index}-${step.state}`;
      if (!state.seenTools.has(dedupeKey)) {
        state.seenTools.add(dedupeKey);
        const target = extractToolTarget(step.tool_info?.parameters);
        const label = TOOL_STATE_LABELS[step.state] || step.state;
        const duration = step.duration_seconds
          ? `  ${step.duration_seconds.toFixed(1)} s`
          : '';
        send('tool', `${label} · ${step.tool_name}${duration}`, target);
      }
    }

    const delta = extractStepText(step);
    if (delta) {
      state.answer += delta;
      send('text', '', delta);
    }

    const result = payload.result || payload.final_result || payload;
    const model = result.model || result.model_name || payload.model || step?.model;
    if (typeof model === 'string' && MODEL_PATTERN.test(model) && model !== state.model) {
      state.model = model;
      send('model', '', model);
    }
    if (result.status) {
      state.status = result.status;
    }

    if (typeof result.duration_seconds === 'number') {
      state.durationSeconds = result.duration_seconds;
    }
    if (result.usage && typeof result.usage === 'object') {
      state.usage = result.usage;
    }
    if (typeof result.num_turns === 'number') {
      state.numTurns = result.num_turns;
    }

    const responseText = extractResultText(result);
    if (typeof responseText === 'string') {
      state.finalOutput = responseText;
      if (responseText.trim() !== state.answer.trim()) {
        state.answer = responseText;
        send('replace', '', state.answer);
      }
    }

    if (result.error) {
      state.error = String(result.error.message || result.error).slice(-RESULT_ERROR_TAIL_LIMIT);
    }
  }

  function finalize(exitCode) {
    const finalAnswer = state.finalOutput || state.answer;
    const ok =
      exitCode === 0 &&
      state.started &&
      (state.status === 'SUCCESS' || (!state.status && Boolean(finalAnswer.trim())));

    const failureDetail = state.error || state.status || 'Không nhận được kết quả';
    if (ok) {
      send('done', 'Hoàn tất', {
        output: finalAnswer,
        durationSeconds: state.durationSeconds,
        usage: state.usage,
        numTurns: state.numTurns,
      });
    } else {
      send('error', 'Chưa hoàn tất', {
        error: failureDetail,
        output: finalAnswer,
        durationSeconds: state.durationSeconds,
        usage: state.usage,
      });
    }

    return {
      ok,
      answer: finalAnswer,
      error: failureDetail,
      conversationId: state.conversationId,
      durationSeconds: state.durationSeconds,
      usage: state.usage,
    };
  }

  return {
    recordProcessError,
    appendStderr,
    handleLine,
    finalize,
  };
}

module.exports = {
  extractToolTarget,
  extractStepText,
  extractResultText,
  createStreamTracker,
};
