'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildOutputs } = require('../scripts/build.cjs');

const ROOT_DIR = path.resolve(__dirname, '..');

test('buildOutputs places marketplace.json at repo root pointing to outputs/AgyLive/plugins/agy-live', () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-build-test-'));
  try {
    const tempOutputs = path.join(tempRoot, 'outputs');
    // Seed a legacy nested marketplace folder to verify cleanup.
    fs.mkdirSync(path.join(tempOutputs, 'AgyLive', '.agents', 'plugins'), { recursive: true });
    fs.writeFileSync(
      path.join(tempOutputs, 'AgyLive', '.agents', 'plugins', 'marketplace.json'),
      '{}'
    );

    buildOutputs({ rootDir: tempRoot, outputsDir: tempOutputs });

    const marketplacePath = path.join(tempRoot, '.agents', 'plugins', 'marketplace.json');
    const legacyMarketplaceDir = path.join(tempOutputs, 'AgyLive', '.agents');

    assert.equal(fs.existsSync(marketplacePath), true);
    assert.equal(fs.existsSync(legacyMarketplaceDir), false);

    const marketplace = JSON.parse(fs.readFileSync(marketplacePath, 'utf8'));
    const agyLivePlugin = marketplace.plugins.find((p) => p.name === 'agy-live');
    assert.ok(agyLivePlugin);
    assert.equal(agyLivePlugin.source.path, './outputs/AgyLive/plugins/agy-live');

    const resolvedPluginDir = path.resolve(tempRoot, agyLivePlugin.source.path);
    const skill = path.join(resolvedPluginDir, 'skills', 'agy-live');
    assert.match(fs.readFileSync(path.join(skill, 'AGY Monitor.cmd'), 'utf8'), /"%~dp0panel.cjs" --home/);
    assert.ok(fs.existsSync(path.join(skill, 'lib', 'thread-catalog.cjs')));
    assert.match(fs.readFileSync(path.join(skill, 'panel.html'), 'utf8'), /id="home"/);
    assert.equal(
      fs.existsSync(path.join(resolvedPluginDir, '.codex-plugin', 'plugin.json')),
      true
    );
    assert.equal(
      fs.existsSync(path.join(resolvedPluginDir, 'skills', 'agy-live', 'SKILL.md')),
      true
    );
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('repository root contains built marketplace.json without legacy outputs/AgyLive/.agents', () => {
  const marketplacePath = path.join(ROOT_DIR, '.agents', 'plugins', 'marketplace.json');
  const legacyMarketplaceDir = path.join(ROOT_DIR, 'outputs', 'AgyLive', '.agents');

  assert.equal(fs.existsSync(marketplacePath), true);
  assert.equal(fs.existsSync(legacyMarketplaceDir), false);

  const marketplace = JSON.parse(fs.readFileSync(marketplacePath, 'utf8'));
  const agyLivePlugin = marketplace.plugins.find((p) => p.name === 'agy-live');
  assert.equal(agyLivePlugin.source.path, './outputs/AgyLive/plugins/agy-live');
});
