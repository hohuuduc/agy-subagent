'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT_DIR, 'src');
const OUTPUTS_DIR = path.join(ROOT_DIR, 'outputs');

/**
 * Copies a single file, ensuring its parent directory exists.
 */
function copyFileEnsureDir(sourcePath, targetPath) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.copyFileSync(sourcePath, targetPath);
}

/**
 * Recursively copies a directory into a clean destination folder, optionally skipping entries.
 */
function syncDirectory(sourceDir, targetDir, skipNames = new Set()) {
  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(targetDir, { recursive: true });

  for (const entry of fs.readdirSync(sourceDir, { withFileTypes: true })) {
    if (skipNames.has(entry.name)) {
      continue;
    }

    const sourcePath = path.join(sourceDir, entry.name);
    const targetPath = path.join(targetDir, entry.name);

    if (entry.isDirectory()) {
      syncDirectory(sourcePath, targetPath);
    } else {
      fs.copyFileSync(sourcePath, targetPath);
    }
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

/**
 * Builds the distributable plugin and orchestration docs under outputs/.
 */
function buildOutputs(options = {}) {
  const rootDir = options.rootDir || ROOT_DIR;
  const srcDir = options.srcDir || SRC_DIR;
  const outputsDir = options.outputsDir || OUTPUTS_DIR;
  const skillSrcDir = path.join(srcDir, 'agy-live');
  const skillOutDir = path.join(
    outputsDir,
    'AgyLive',
    'plugins',
    'agy-live',
    'skills',
    'agy-live'
  );

  // Remove legacy nested marketplace directory inside outputs/AgyLive.
  fs.rmSync(path.join(outputsDir, 'AgyLive', '.agents'), { recursive: true, force: true });

  copyFileEnsureDir(
    path.join(srcDir, 'plugin', 'marketplace.json'),
    path.join(rootDir, '.agents', 'plugins', 'marketplace.json')
  );

  copyFileEnsureDir(
    path.join(srcDir, 'plugin', 'plugin.json'),
    path.join(outputsDir, 'AgyLive', 'plugins', 'agy-live', '.codex-plugin', 'plugin.json')
  );

  syncDirectory(skillSrcDir, skillOutDir, new Set(['ui']));
  buildPanelHtml(path.join(skillSrcDir, 'ui'), path.join(skillOutDir, 'panel.html'));

  copyFileEnsureDir(
    path.join(srcDir, 'docs', 'AGENTS.md'),
    path.join(outputsDir, 'AGENTS.md')
  );
}

if (require.main === module) {
  buildOutputs();
  console.log('Build completed: .agents/plugins/marketplace.json, outputs/AgyLive, and outputs/AGENTS.md updated.');
}

module.exports = {
  buildOutputs,
  buildPanelHtml,
};
