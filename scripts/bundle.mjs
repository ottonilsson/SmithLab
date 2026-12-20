#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

// Topological module order (leaf dependencies first)
const MODULES = [
  'js/rf-math.js',
  'js/touchstone.js',
  'js/state.js',
  'js/templates.js',
  'js/generator.js',
  'js/smith-canvas.js',
  'js/rect-canvas.js',
  'js/schematic.js',
  'js/ui-components.js',
  'js/fullscreen.js',
  'js/ui-helpers.js',
  'js/markers.js',
  'js/templates-ui.js',
  'js/compare-bar.js',
  'js/resizers.js',
  'js/generator-ui.js',
  'js/feedback.js',
  'js/app.js'
];

function stripModuleSyntax(code) {
  // Remove multi-line and single-line local ES imports
  let out = code.replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '');
  // Strip leading export keywords while preserving declarations
  out = out.replace(/^\s*export\s+(?=(?:async\s+)?(?:function|const|let|var|class)\b)/gm, '');
  return out.trim();
}

const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');

const bundledJs = [
  '(function () {',
  "  'use strict';",
  ...MODULES.map(rel => {
    const src = fs.readFileSync(path.join(root, rel), 'utf8');
    return `\n  // --- ${rel} ---\n${stripModuleSyntax(src)}`;
  }),
  '})();'
].join('\n');

// Sanity-check bundled JS syntax before emitting
new Function(bundledJs);

let singleHtml = html
  .replace(
    /<link\s+rel="stylesheet"\s+href="css\/styles\.css"\s*\/?>/,
    () => `<style>\n${css}\n  </style>`
  )
  .replace(
    /<script\s+type="module"\s+src="js\/app\.js"><\/script>/,
    () => `<script>\n${bundledJs}\n  </script>`
  );

fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
const outPath = path.join(root, 'dist/smithlab.html');
fs.writeFileSync(outPath, singleHtml, 'utf8');
for (const pwaFile of ['manifest.webmanifest', 'sw.js']) {
  const srcPwa = path.join(root, pwaFile);
  if (fs.existsSync(srcPwa)) {
    fs.copyFileSync(srcPwa, path.join(root, 'dist', pwaFile));
  }
}
console.log(`Bundled ${outPath} (${singleHtml.length.toLocaleString()} bytes)`);
