#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const esbuildPath = '/home/nick/Development/agy-kanban/node_modules/esbuild';
const nodeModulesPaths = ['/home/nick/Development/agy-kanban/node_modules'];

const esbuild = require(esbuildPath);

const entryFile = path.join(repoRoot, 'ui-orchestrator', 'src', 'main.tsx');
const outHtml = path.join(
  repoRoot,
  'global',
  'gemini',
  'config',
  'plugins',
  'agy-orchestrator',
  'ui',
  'mcp.html'
);

const result = await esbuild.build({
  entryPoints: [entryFile],
  bundle: true,
  minify: true,
  write: false,
  format: 'esm',
  target: ['es2022'],
  nodePaths: nodeModulesPaths,
  loader: { '.tsx': 'tsx', '.ts': 'ts', '.css': 'css' },
  outdir: 'out',
});

let jsCode = '';
let cssCode = '';
for (const file of result.outputFiles) {
  if (file.path.endsWith('.js')) jsCode += file.text;
  else if (file.path.endsWith('.css')) cssCode += file.text;
}

const html = `<!doctype html>
<html lang="el">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>AGY Orchestrator Control Center</title>
  <style>${cssCode}</style>
</head>
<body>
  <div id="root"></div>
  <script type="module">${jsCode.replace(/<\/script>/gi, '<\\/script>')}</script>
</body>
</html>
`;

fs.mkdirSync(path.dirname(outHtml), { recursive: true });
fs.writeFileSync(outHtml, html, 'utf8');
console.log(`Built ${outHtml} (${Math.round(Buffer.byteLength(html, 'utf8') / 1024)} KB)`);
