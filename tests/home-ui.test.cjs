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
  const requests = [];
  const source = fs.readFileSync(path.join(__dirname, '../src/ui/panel.js'), 'utf8');
  vm.runInNewContext(source, {
    document: { getElementById: get, createElement: node, createDocumentFragment: node },
    confirm: () => true,
    fetch: async (url, options = {}) => {
      requests.push({ url, method: options.method || 'GET' });
      if (options.method === 'DELETE') {
        const id = decodeURIComponent(url.replace(/^\/|\/$/g, ''));
        const index = threads.findIndex((item) => item.thread === id);
        if (index >= 0) threads.splice(index, 1);
        return { ok: true, json: async () => ({ deleted: true, thread: id }) };
      }
      return { ok: url === 'state', text: async () => JSON.stringify({ threads }) };
    },
    setInterval() {},
    setTimeout(fn) { poll = fn; },
  });
  await new Promise((resolve) => setImmediate(resolve));
  const links = () => get('threads').children.map((item) => item.children[0]?.href);
  assert.equal(get('home').hidden, false);
  assert.deepEqual(links(), ['/abc/', '/def/']);
  const firstDelete = get('threads').children[0].children[1];
  const secondDelete = get('threads').children[1].children[1];
  assert.equal(firstDelete.disabled, true);
  assert.equal(secondDelete.disabled, undefined);
  get('search').value = 'dieu chinh';
  get('search').input();
  assert.deepEqual(links(), ['/abc/']);
  get('search').value = 'DEF';
  get('search').input();
  assert.deepEqual(links(), ['/def/']);
  get('search').value = '';
  get('active-only').checked = true;
  get('active-only').change();
  assert.deepEqual(links(), ['/abc/']);
  threads[1].active = true;
  await poll();
  assert.deepEqual(links(), ['/abc/', '/def/']);
  get('active-only').checked = false;
  get('active-only').change();
  threads[1].active = false;
  await poll();
  const inactiveDelete = get('threads').children[1].children[1];
  await inactiveDelete.onclick();
  assert.ok(requests.some((req) => req.method === 'DELETE' && req.url === '/def/'));
  assert.deepEqual(links(), ['/abc/']);
  threads.length = 0;
  await poll();
  assert.equal(get('threads').children[0].className, 'empty-state');
});
