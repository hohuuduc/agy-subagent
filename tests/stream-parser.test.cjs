'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  extractToolTarget,
  createStreamTracker,
} = require('../src/agy-live/lib/stream-parser.cjs');

test('stream reports model changes from init through final result', () => {
  const models = [];
  const tracker = createStreamTracker((kind, _, value) => {
    if (kind === 'model') models.push(value);
  });
  tracker.handleLine(JSON.stringify({ event: 'init', model: 'first' }));
  tracker.handleLine(JSON.stringify({ step_update: { model: 'first' } }));
  tracker.handleLine(JSON.stringify({ result: { model: 'last' } }));
  assert.deepEqual(models, ['first', 'last']);
});

test('extractToolTarget picks the first available path or command parameter', () => {
  assert.equal(extractToolTarget({ Path: 'a.txt', FilePath: 'b.txt' }), 'a.txt');
  assert.equal(extractToolTarget({ SearchDirectory: 'src' }), 'src');
  assert.equal(extractToolTarget({ CommandLine: 'npm test' }), 'npm test');
  assert.equal(extractToolTarget({}), '');
  assert.equal(extractToolTarget(null), '');
});

test('createStreamTracker captures streamed text, final output, duration, and usage', () => {
  const emitted = [];
  const tracker = createStreamTracker((kind, title, body) => {
    emitted.push({ kind, title, body });
  });

  tracker.handleLine('not-json');
  tracker.handleLine(JSON.stringify({ event: 'init', conversation_id: 'conv-123' }));
  tracker.handleLine(
    JSON.stringify({
      step_update: {
        step_type: 'tool',
        step_index: 1,
        state: 'ACTIVE',
        tool_name: 'read_file',
        tool_info: { parameters: { Path: 'D:\\repo\\sample.txt' } },
      },
    })
  );
  // Duplicate step index and state should be ignored.
  tracker.handleLine(
    JSON.stringify({
      step_update: {
        step_type: 'tool',
        step_index: 1,
        state: 'ACTIVE',
        tool_name: 'read_file',
      },
    })
  );
  tracker.handleLine(
    JSON.stringify({
      step_update: {
        step_type: 'tool',
        step_index: 1,
        state: 'DONE',
        tool_name: 'read_file',
        duration_seconds: 0.64,
        tool_info: { parameters: { Path: 'D:\\repo\\sample.txt' } },
      },
    })
  );
  tracker.handleLine(
    JSON.stringify({
      step_update: {
        step_type: 'agent_response',
        text_delta: 'partial',
      },
    })
  );
  tracker.handleLine(
    JSON.stringify({
      result: {
        response: 'final answer',
        status: 'SUCCESS',
        duration_seconds: 4.2,
        num_turns: 1,
        usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 },
      },
    })
  );

  const summary = tracker.finalize(0);
  assert.equal(summary.ok, true);
  assert.equal(summary.answer, 'final answer');
  assert.equal(summary.durationSeconds, 4.2);
  assert.deepEqual(summary.usage, { input_tokens: 100, output_tokens: 20, total_tokens: 120 });

  assert.deepEqual(
    emitted.slice(0, 5).map((e) => [e.kind, e.title, e.body]),
    [
      ['info', 'Đã kết nối', 'conv-123'],
      ['tool', 'Đang chạy · read_file', 'D:\\repo\\sample.txt'],
      ['tool', 'Đã xong · read_file  0.6 s', 'D:\\repo\\sample.txt'],
      ['text', '', 'partial'],
      ['replace', '', 'final answer'],
    ]
  );

  assert.deepEqual(emitted.at(-1), {
    kind: 'done',
    title: 'Hoàn tất',
    body: {
      output: 'final answer',
      durationSeconds: 4.2,
      usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 },
      numTurns: 1,
    },
  });
});

test('createStreamTracker captures non-delta step text and failure error details', () => {
  const emitted = [];
  const tracker = createStreamTracker((kind, title, body) => {
    emitted.push({ kind, title, body });
  });

  tracker.handleLine(JSON.stringify({ event: 'init', conversation_id: 'conv-err' }));
  tracker.handleLine(
    JSON.stringify({
      step_update: { step_type: 'agent_response', text: 'partial progress' },
    })
  );
  tracker.appendStderr('boom');
  const summary = tracker.finalize(1);

  assert.equal(summary.ok, false);
  assert.equal(summary.answer, 'partial progress');
  assert.deepEqual(emitted.at(-1), {
    kind: 'error',
    title: 'Chưa hoàn tất',
    body: {
      error: 'boom',
      output: 'partial progress',
      durationSeconds: undefined,
      usage: undefined,
    },
  });
});
