'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('Home filters conversations by Vietnamese title, ID and activity as new data arrives', async () => {
  const elements = new Map();
  function node() {
    return {
      children: [], dataset: {}, value: '', hidden: true,
      append(child) { this.children.push(child); },
      replaceChildren(fragment) { this.children = fragment.children; },
      setAttribute() {},
      querySelector: node,
      addEventListener(name, fn) { this[name] = fn; },
    };
  }
  function get(id) {
    if (!elements.has(id)) elements.set(id, node());
    return elements.get(id);
  }
  const threads = [
    { thread: 'abc', title: 'Điều chỉnh', active: true, state: 'Đang chạy', count: 1, updated: 1 },
    { thread: 'def', title: '<script>', active: false, state: 'Hoàn tất', count: 2, updated: 2 },
  ];
  let poll;
  const source = fs.readFileSync(path.join(__dirname, '../src/agy-live/ui/panel.js'), 'utf8');
  vm.runInNewContext(source, {
    document: { body: { dataset: { homePath: '/token/' } }, getElementById: get, createElement: node, createDocumentFragment: node },
    fetch: async (url) => ({ ok: url === '/token/state', text: async () => JSON.stringify({ threads }) }),
    setInterval() {},
    setTimeout(fn) { poll = fn; },
  });
  await new Promise((resolve) => setImmediate(resolve));
  const links = () => get('threads').children.map((item) => item.href);
  assert.equal(get('home').hidden, false);
  assert.deepEqual(links(), ['/token/abc/', '/token/def/']);
  get('search').value = 'dieu chinh';
  get('search').input();
  assert.deepEqual(links(), ['/token/abc/']);
  get('search').value = 'DEF';
  get('search').input();
  assert.deepEqual(links(), ['/token/def/']);
  get('search').value = '';
  get('active-only').checked = true;
  get('active-only').change();
  assert.deepEqual(links(), ['/token/abc/']);
  threads[1].active = true;
  await poll();
  assert.deepEqual(links(), ['/token/abc/', '/token/def/']);
  threads.length = 0;
  await poll();
  assert.equal(get('threads').children[0].className, 'empty-state');
});
