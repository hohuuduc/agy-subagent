'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT_DIR, 'src');

/**
 * Copies a single file, ensuring its parent directory exists.
 */
function copyFileEnsureDir(sourcePath, targetPath) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  if (!fs.existsSync(targetPath) || !fs.readFileSync(sourcePath).equals(fs.readFileSync(targetPath))) {
    fs.copyFileSync(sourcePath, targetPath);
  }
}

/**
 * Assembles the self-contained CSP-safe panel.html from modular UI sources.
 */
function buildPanelHtml(uiDir, targetPath) {
  const template = fs.readFileSync(path.join(uiDir, 'panel.template.html'), 'utf8');
  const css = fs.readFileSync(path.join(uiDir, 'panel.css'), 'utf8').trimEnd();
  const markdownJs = fs.readFileSync(path.join(uiDir, 'markdown.js'), 'utf8').trimEnd();
  const panelJs = fs.readFileSync(path.join(uiDir, 'panel.js'), 'utf8').trimEnd();

  const html = template
    .replace('/*__PANEL_CSS__*/', () => css)
    .replace('/*__MARKDOWN_JS__*/', () => markdownJs)
    .replace('/*__PANEL_JS__*/', () => panelJs);

  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, html, 'utf8');
}

function buildOutputs({ rootDir = ROOT_DIR, srcDir = SRC_DIR } = {}) {
  const skillDir = path.join(rootDir, 'skills', 'agy-live');
  copyFileEnsureDir(
    path.join(srcDir, 'plugin', 'marketplace.json'),
    path.join(rootDir, '.agents', 'plugins', 'marketplace.json')
  );
  copyFileEnsureDir(
    path.join(srcDir, 'plugin', 'plugin.json'),
    path.join(rootDir, '.codex-plugin', 'plugin.json')
  );
  copyFileEnsureDir(path.join(srcDir, 'agy-live', 'SKILL.md'), path.join(skillDir, 'SKILL.md'));
  const manifest = JSON.parse(fs.readFileSync(path.join(srcDir, 'plugin', 'plugin.json'), 'utf8'));
  const { name, version, description, author } = manifest;
  const write = (file, content) => fs.writeFileSync(path.join(rootDir, file), JSON.stringify(content, null, 2) + '\n');
  write('plugin.json', {
    $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
    name, version, description, author, extensions: { 'com.openai': { interface: manifest.interface } }
  });
  const url = 'http://127.0.0.1:8787/mcp';
  write('mcp.json', {
    $schema: 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json',
    mcpServers: { agy: { type: 'streamable-http', url } }
  });
  write('.mcp.json', { mcpServers: { agy: { type: 'http', url } } });
  buildPanelHtml(path.join(srcDir, 'ui'), path.join(skillDir, 'panel.html'));
}

if (require.main === module) {
  buildOutputs();
  console.log('Build completed: .agents/plugins, .codex-plugin and skills/agy-live updated.');
}

module.exports = { buildOutputs, buildPanelHtml };
