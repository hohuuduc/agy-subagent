'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseInlineTokens,
  parseMarkdownBlocks,
} = require('../src/agy-live/ui/markdown.js');

test('parseInlineTokens parses inline code, bold, italic, and links safely', () => {
  const tokens = parseInlineTokens('Check **file** `live.cjs` and *status* in [docs](https://example.com)');
  assert.deepEqual(tokens, [
    { type: 'text', value: 'Check ' },
    { type: 'strong', value: 'file' },
    { type: 'text', value: ' ' },
    { type: 'code', value: 'live.cjs' },
    { type: 'text', value: ' and ' },
    { type: 'em', value: 'status' },
    { type: 'text', value: ' in ' },
    { type: 'link', label: 'docs', href: 'https://example.com' },
  ]);
});

test('parseMarkdownBlocks parses headings, lists, tables, blockquotes, and code fences', () => {
  const md = [
    '## Summary',
    '',
    '- First item',
    '- Second item',
    '',
    '| File | Role |',
    '| --- | --- |',
    '| `live.cjs` | Runner |',
    '',
    '> Key note',
    '',
    '```js',
    'const ok = true;',
    '```',
  ].join('\n');

  const blocks = parseMarkdownBlocks(md);
  assert.deepEqual(blocks, [
    { type: 'heading', level: 2, text: 'Summary' },
    { type: 'list', ordered: false, items: ['First item', 'Second item'] },
    {
      type: 'table',
      headers: ['File', 'Role'],
      rows: [['`live.cjs`', 'Runner']],
    },
    { type: 'blockquote', text: 'Key note' },
    { type: 'code', lang: 'js', content: 'const ok = true;', closed: true },
  ]);
});

test('parseMarkdownBlocks handles unclosed code fence gracefully while streaming', () => {
  const streamingMd = 'Result:\n```json\n{"status": "running"';
  const blocks = parseMarkdownBlocks(streamingMd);
  assert.deepEqual(blocks, [
    { type: 'paragraph', text: 'Result:' },
    { type: 'code', lang: 'json', content: '{"status": "running"', closed: false },
  ]);
});
