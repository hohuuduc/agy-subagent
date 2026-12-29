'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildOutputs } = require('../scripts/build.cjs');

test('builds a standalone plugin in an empty root and supports rebuilding', (t) => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-build-'));
  t.after(() => fs.rmSync(rootDir, { recursive: true, force: true }));
  buildOutputs({ rootDir });
  const marketplace = JSON.parse(fs.readFileSync(
    path.join(rootDir, '.agents', 'plugins', 'marketplace.json'), 'utf8'
  ));
  const plugin = marketplace.plugins.find(p => p.name === 'agy-live');
  assert.equal(path.resolve(rootDir, plugin.source.path), rootDir);
  const manifest = JSON.parse(fs.readFileSync(
    path.join(rootDir, '.codex-plugin', 'plugin.json'), 'utf8'
  ));
  const skill = path.resolve(rootDir, manifest.skills, 'agy-live');
  for (const file of ['SKILL.md', 'panel.html']) {
    assert.ok(fs.existsSync(path.join(skill, file)), file);
  }
  assert.equal(fs.readdirSync(skill).some(file => file.endsWith('.cmd')), false);
  for (const file of ['live.cjs', 'panel.cjs']) assert.ok(!fs.existsSync(path.join(skill, file)));
  for (const file of [manifest.mcpServers, 'mcp.json']) {
    const config = JSON.parse(fs.readFileSync(path.resolve(rootDir, file), 'utf8'));
    assert.equal(config.mcpServers.agy.url, 'http://127.0.0.1:8787/mcp');
  }
  const panel = path.join(skill, 'panel.html');
  assert.match(fs.readFileSync(panel, 'utf8'), /id="home"/);
  fs.unlinkSync(panel);
  buildOutputs({ rootDir });
  assert.ok(fs.existsSync(panel));
  assert.equal(fs.existsSync(path.join(rootDir, 'outputs')), false);
});
