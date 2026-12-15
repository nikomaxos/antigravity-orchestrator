#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const realRepoDir = path.resolve(__dirname, '..');
const mcpScript = path.join(realRepoDir, 'global', 'gemini', 'config', 'plugins', 'agy-orchestrator', 'bin', 'agy-orchestrator-mcp.js');

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-orch-test-'));
const fakeRepo = path.join(tmpRoot, 'repo');
const fakeCfg = path.join(tmpRoot, 'cfg');
const fakeCache = path.join(tmpRoot, 'cache');
const fakePluginRoot = path.join(fakeCfg, 'plugins', 'agy-orchestrator');

fs.mkdirSync(path.join(fakeRepo, 'global', 'gemini', 'config', 'plugins', 'agy-orchestrator', 'skills'), { recursive: true });
fs.mkdirSync(path.join(fakeRepo, 'workspace-template', '.agents', 'config'), { recursive: true });
fs.mkdirSync(fakeCfg, { recursive: true });
fs.mkdirSync(fakeCache, { recursive: true });
fs.cpSync(path.join(realRepoDir, 'global', 'gemini', 'config', 'plugins', 'agy-orchestrator'), fakePluginRoot, { recursive: true });
fs.cpSync(
  path.join(realRepoDir, 'global', 'gemini', 'config', 'plugins', 'agy-orchestrator', 'skills'),
  path.join(fakeRepo, 'global', 'gemini', 'config', 'plugins', 'agy-orchestrator', 'skills'),
  { recursive: true }
);

const baseRouting = fs.readFileSync(path.join(realRepoDir, 'global', 'gemini', 'config', 'model-routing.json'), 'utf8');
fs.writeFileSync(path.join(fakeRepo, 'global', 'gemini', 'config', 'model-routing.json'), baseRouting);
fs.writeFileSync(path.join(fakeRepo, 'workspace-template', '.agents', 'config', 'model-routing.json'), baseRouting);
fs.writeFileSync(path.join(fakeCfg, 'model-routing.json'), baseRouting);
fs.writeFileSync(path.join(fakeCfg, 'orchestrator-workspaces.json'), '[]\n');

const env = {
  ...process.env,
  HOME: tmpRoot,
  AGY_DEV_ROOT: path.join(tmpRoot, 'dev'),
  AGY_ORCHESTRATOR_REPO_DIR: fakeRepo,
  AGY_GEMINI_CONFIG_DIR: fakeCfg,
  AGY_GEMINI_CACHE_DIR: fakeCache,
  AGY_ORCHESTRATOR_PLUGIN_ROOT: fakePluginRoot,
  AGY_MODEL_ROUTING_LOCAL_FILE: path.join(fakeCfg, 'model-routing.local.json'),
  AGY_SKILLS_LOCAL_FILE: path.join(fakeCfg, 'orchestrator-skills.local.json'),
  AGY_GEMINI_QUOTA_FILE: path.join(fakeCfg, 'gemini-quota.json'),
  AGY_COOLDOWNS_FILE: path.join(fakeCache, 'pool-cooldowns.json'),
  AGY_WORKSPACES_FILE: path.join(fakeCfg, 'orchestrator-workspaces.json'),
  AGY_BOTS_CONFIG_FILE: path.join(fakeCfg, 'offload-bots.json'),
  AGY_BOTS_RUNS_FILE: path.join(tmpRoot, 'bot-runs.json'),
  AGY_FLEET_SYNC_FILE: path.join(fakeCfg, 'fleet-sync.json'),
  AGY_ORCHESTRATOR_APP_HTML: path.join(realRepoDir, 'global', 'gemini', 'config', 'plugins', 'agy-orchestrator', 'ui', 'mcp.html'),
};

const proc = spawn(process.execPath, [mcpScript], { env, stdio: ['pipe', 'pipe', 'pipe'] });
let buf = '';
const waiters = new Map();
proc.stdout.setEncoding('utf8');
proc.stdout.on('data', (chunk) => {
  buf += chunk;
  let idx;
  while ((idx = buf.indexOf('\n')) !== -1) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    if (msg.id && waiters.has(msg.id)) {
      const resolve = waiters.get(msg.id);
      waiters.delete(msg.id);
      resolve(msg);
    }
  }
});

let nextId = 1;
function rpc(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`RPC timeout for ${method}`)), 8000);
    waiters.set(id, (msg) => {
      clearTimeout(timer);
      resolve(msg);
    });
    proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
}

try {
  // 1. Initialize
  const initRes = await rpc('initialize', { protocolVersion: '2024-11-05' });
  assert.equal(initRes.result.serverInfo.name, 'agy-orchestrator');
  assert.ok(initRes.result.capabilities.tools);
  assert.ok(initRes.result.capabilities.resources);

  // 2. Resources
  const resList = await rpc('resources/list');
  assert.equal(resList.result.resources[0].uri, 'ui://agy-orchestrator/app.html');
  assert.equal(resList.result.resources[0].mimeType, 'text/html;profile=mcp-app');

  const resRead = await rpc('resources/read', { uri: 'ui://agy-orchestrator/app.html' });
  const html = resRead.result.contents[0].text;
  assert.ok(html.includes('AGY Orchestrator Control Center'));
  assert.ok(Buffer.byteLength(html, 'utf8') < 1024 * 1024, 'HTML bundle must be < 1 MiB');

  // 3. Tools list
  const toolsRes = await rpc('tools/list');
  const tools = toolsRes.result.tools;
  for (const t of tools) {
    assert.ok(
      `mcp_agy-orchestrator_agy-orchestrator_${t.name}`.length <= 64,
      `Tool name exceeds 64 chars with MCP prefix: ${t.name}`
    );
  }
  const openDash = tools.find((t) => t.name === 'orchestrator_open_ui');
  assert.ok(openDash);
  assert.equal(openDash._meta.ui.resourceUri, 'ui://agy-orchestrator/app.html');
  assert.equal(openDash._meta['com.google.antigravity/ui'].entrypoints.length, 2);
  for (const reqTool of ['agy_fleet_status', 'agy_fleet_push_sync', 'agy_local_arch_sync', 'orchestrator_get_status']) {
    assert.ok(tools.some((t) => t.name === reqTool), `Missing tool ${reqTool}`);
  }
  const appLoad = tools.find((t) => t.name === 'app_load_state');
  assert.deepEqual(appLoad._meta.ui.visibility, ['app']);

  // 4. orchestrator_open_ui with {}
  const dashCall = await rpc('tools/call', { name: 'orchestrator_open_ui', arguments: {} });
  assert.ok(!dashCall.result.isError);
  assert.equal(dashCall.result.structuredContent.skills.length, 6);

  // 5. Skill toggle (local disable + slash off, then restore)
  const togOff = await rpc('tools/call', {
    name: 'app_toggle_skill',
    arguments: { skillName: 'opencode', enabled: false, slashCommand: false, scope: 'local' },
  });
  assert.ok(!togOff.result.isError);
  assert.ok(!fs.existsSync(path.join(fakePluginRoot, 'skills', 'opencode')));
  assert.ok(fs.existsSync(path.join(fakePluginRoot, '.disabled-skills', 'opencode', 'SKILL.md')));
  const disabledMd = fs.readFileSync(path.join(fakePluginRoot, '.disabled-skills', 'opencode', 'SKILL.md'), 'utf8');
  assert.ok(disabledMd.includes('disable-slash-command: true'));

  const togOn = await rpc('tools/call', {
    name: 'app_toggle_skill',
    arguments: { skillName: 'opencode', enabled: true, slashCommand: true, scope: 'local', resetLocal: true },
  });
  assert.ok(!togOn.result.isError);
  assert.ok(fs.existsSync(path.join(fakePluginRoot, 'skills', 'opencode', 'SKILL.md')));
  const restoredMd = fs.readFileSync(path.join(fakePluginRoot, 'skills', 'opencode', 'SKILL.md'), 'utf8');
  assert.ok(!restoredMd.includes('disable-slash-command: true'));

  // 6. Save local routing + global routing (verify 3 mirrors byte-identical + DeepSeek manual_only lock)
  const saveLocal = await rpc('tools/call', {
    name: 'app_save_routing',
    arguments: { scope: 'local', localGuard: { ctx_warn_tokens: 140000, ctx_hard_limit_tokens: 190000 } },
  });
  assert.ok(!saveLocal.result.isError);
  assert.equal(saveLocal.result.structuredContent.state.routing.effectiveGuard.ctx_warn_tokens, 140000);

  const parsedRouting = JSON.parse(baseRouting);
  parsedRouting.pools.pool_d.auto_enabled = true; // Attempt unsafe toggle
  const saveGlobal = await rpc('tools/call', {
    name: 'app_save_routing',
    arguments: { scope: 'global', routingDoc: parsedRouting },
  });
  assert.ok(!saveGlobal.result.isError);

  const h1 = crypto.createHash('sha256').update(fs.readFileSync(path.join(fakeRepo, 'global', 'gemini', 'config', 'model-routing.json'))).digest('hex');
  const h2 = crypto.createHash('sha256').update(fs.readFileSync(path.join(fakeRepo, 'workspace-template', '.agents', 'config', 'model-routing.json'))).digest('hex');
  const h3 = crypto.createHash('sha256').update(fs.readFileSync(path.join(fakeCfg, 'model-routing.json'))).digest('hex');
  assert.equal(h1, h2);
  assert.equal(h2, h3);

  const savedGlobalDoc = JSON.parse(fs.readFileSync(path.join(fakeCfg, 'model-routing.json'), 'utf8'));
  assert.equal(savedGlobalDoc.pools.pool_d.auto_enabled, false, 'Pool D must remain manual-only');
  assert.equal(savedGlobalDoc.pools.pool_d.invocation_mode, 'manual_only');

  console.log('ALL_ORCHESTRATOR_MCP_TESTS_PASSED');
} finally {
  proc.kill();
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
