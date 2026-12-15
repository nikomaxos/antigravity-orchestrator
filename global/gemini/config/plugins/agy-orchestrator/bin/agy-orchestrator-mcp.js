#!/usr/bin/env node
// =============================================================================
// AGY Orchestrator & Fleet Sync Stdio MCP Server (`agy-orchestrator-mcp.js`)
// =============================================================================
// Zero-dependency cross-platform MCP Server + MCP App UI Host for:
//   - Architecture Sync & Real-Time Fleet Push (`agy_fleet_*`, `agy_local_arch_sync`)
//   - Interactive 5-Tab Control Center (`orchestrator_open_ui`)
//   - Local + Global 4-Mirror Model Routing Matrix & Cascades (`app_save_routing`)
//   - Per-Skill Enable/Disable & Slash Command Toggles (`app_toggle_skill`, `--apply-skill-toggles`)
//   - External CLI Diagnostics (Codex, Claude, OpenCode) (`app_probe_clis`)
//   - Gemini 5h/7d Quota Guard & Pool Cooldowns (`app_manage_quota`, `app_clear_cooldown`)
//   - Workspaces, Gatekeeper & Pool 0 Offload Bots (`app_manage_workspace`, `app_manage_bot`)
// =============================================================================
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { spawn, execFile, execFileSync } = require('child_process');
const { URL } = require('url');

const isWin = process.platform === 'win32';
const USER_HOME =
  process.env.HOME || os.homedir() || (isWin ? process.env.USERPROFILE || 'C:\\Users\\Default' : '/home/nick');
const DEV_ROOT = process.env.AGY_DEV_ROOT || path.join(USER_HOME, 'Development');
const GEMINI_CONFIG_DIR = process.env.AGY_GEMINI_CONFIG_DIR || path.join(USER_HOME, '.gemini', 'config');
const GEMINI_CACHE_DIR = process.env.AGY_GEMINI_CACHE_DIR || path.join(USER_HOME, '.gemini', 'cache');
const PLUGIN_ROOT = process.env.AGY_ORCHESTRATOR_PLUGIN_ROOT || path.resolve(__dirname, '..');

const ORCHESTRATOR_SKILLS = Object.freeze([
  'architecture-sync',
  'multi-model-delegation',
  'codex',
  'codex-review',
  'claude',
  'opencode',
]);
const ALLOWED_SKILL_SET = new Set(ORCHESTRATOR_SKILLS);

const APP_URI = 'ui://agy-orchestrator/app.html';
const INLINE_AND_PANE_META = {
  ui: { resourceUri: APP_URI },
  'com.google.antigravity/ui': {
    entrypoints: [
      { type: 'aux_pane', title: 'AGY Orchestrator' },
      { type: 'global', title: 'AGY Orchestrator' },
    ],
  },
};
const APP_ONLY_META = {
  ui: { visibility: ['app'] },
};

const POOL0_BOT_CATALOG = {
  'ops-preflight': {
    botId: 'ops-preflight',
    label: 'Ops Preflight Telemetry',
    description: '100% read-only Staging health, Gatekeeper, quota meter, cooldown cache & aggregate summary (0 LLM tokens).',
    script: 'ops-preflight.mjs',
    defaultMode: 'readonly',
    estimatedTokensSaved: 18000,
  },
  'staging-deploy-verify': {
    botId: 'staging-deploy-verify',
    label: 'Staging Deploy & Verify',
    description: 'Verifies changed modules, container health, HTTP routes & contextual help coverage (read-only verify mode).',
    script: 'staging-deploy-verify.mjs',
    defaultMode: 'verify',
    estimatedTokensSaved: 25000,
  },
  'release-pack-sync': {
    botId: 'release-pack-sync',
    label: 'Release Pack & Fleet Sync',
    description: 'Verifies 4-mirror model-routing byte equality, orchestrator tarball freshness & signed gates (read-only audit).',
    script: 'release-pack-sync.mjs',
    defaultMode: 'audit',
    estimatedTokensSaved: 15000,
  },
  'ui-browser-qa': {
    botId: 'ui-browser-qa',
    label: 'Headless Browser UI & QA Bot',
    description: 'Headless Chrome verification across Light/Dark & responsive viewports plus qa-specs acceptance checks.',
    script: 'ui-browser-qa.mjs',
    defaultMode: 'verify',
    estimatedTokensSaved: 20000,
  },
};

function resolvePaths() {
  const repoCandidates = [
    process.env.AGY_ORCHESTRATOR_REPO_DIR,
    path.join(DEV_ROOT, 'antigravity-orchestrator'),
    path.join(USER_HOME, '.local', 'share', 'antigravity-orchestrator'),
    isWin && process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'antigravity-orchestrator') : null,
  ].filter(Boolean);
  let repoDir = repoCandidates[0];
  for (const cand of repoCandidates) {
    if (fs.existsSync(path.join(cand, 'global', 'gemini', 'config', 'model-routing.json')) || fs.existsSync(path.join(cand, '.git'))) {
      repoDir = cand;
      break;
    }
  }
  return {
    repoDir,
    configDir: GEMINI_CONFIG_DIR,
    cacheDir: GEMINI_CACHE_DIR,
    pluginRoot: PLUGIN_ROOT,
    repoPluginRoot: path.join(repoDir, 'global', 'gemini', 'config', 'plugins', 'agy-orchestrator'),
    globalRoutingFile: path.join(GEMINI_CONFIG_DIR, 'model-routing.json'),
    repoGlobalRoutingFile: path.join(repoDir, 'global', 'gemini', 'config', 'model-routing.json'),
    repoTemplateRoutingFile: path.join(repoDir, 'workspace-template', '.agents', 'config', 'model-routing.json'),
    localRoutingFile: process.env.AGY_MODEL_ROUTING_LOCAL_FILE || path.join(GEMINI_CONFIG_DIR, 'model-routing.local.json'),
    skillsLocalFile: process.env.AGY_SKILLS_LOCAL_FILE || path.join(GEMINI_CONFIG_DIR, 'orchestrator-skills.local.json'),
    quotaFile: process.env.AGY_GEMINI_QUOTA_FILE || path.join(GEMINI_CONFIG_DIR, 'gemini-quota.json'),
    cooldownsFile: process.env.AGY_COOLDOWNS_FILE || path.join(GEMINI_CACHE_DIR, 'pool-cooldowns.json'),
    workspacesFile: process.env.AGY_WORKSPACES_FILE || path.join(GEMINI_CONFIG_DIR, 'orchestrator-workspaces.json'),
    botsConfigFile: process.env.AGY_BOTS_CONFIG_FILE || path.join(GEMINI_CONFIG_DIR, 'offload-bots.json'),
    botsRunsFile:
      process.env.AGY_BOTS_RUNS_FILE || path.join(USER_HOME, '.local', 'share', 'agy-fleet', 'bot-runs.json'),
    fleetSyncFile: process.env.AGY_FLEET_SYNC_FILE || path.join(GEMINI_CONFIG_DIR, 'fleet-sync.json'),
    hubConfigFile: path.join(USER_HOME, '.config', 'agy-fleet', 'hub-config.json'),
    lastSyncStampFile: path.join(GEMINI_CONFIG_DIR, '.last-orchestrator-sync'),
    configJsonFile: path.join(GEMINI_CONFIG_DIR, 'config.json'),
    gatekeeperHealthUrl: process.env.AGY_GATEKEEPER_HEALTH_URL || 'http://127.0.0.1:18099/api/gatekeeper/health',
  };
}

function readJsonSafeNoSymlink(filePath) {
  try {
    const st = fs.lstatSync(filePath);
    if (st.isSymbolicLink()) return { ok: false, error: 'symlink_rejected', data: null };
    if (!st.isFile()) return { ok: false, error: 'not_a_file', data: null };
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    return { ok: true, error: null, data: JSON.parse(raw) };
  } catch (err) {
    if (err && err.code === 'ENOENT') return { ok: false, error: 'missing', data: null };
    return { ok: false, error: err?.message || 'read_error', data: null };
  }
}

function readJsonFlexible(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

function writeTextAtomicSafe(filePath, content, mode = 0o644) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  try {
    const st = fs.lstatSync(filePath);
    if (st.isSymbolicLink()) {
      throw new Error(`Refusing to write to symlink target: ${path.basename(filePath)}`);
    }
  } catch (err) {
    if (err && err.code !== 'ENOENT') throw err;
  }
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, content, { encoding: 'utf8', mode, flag: 'wx' });
  fs.renameSync(tmpPath, filePath);
  try {
    if (!isWin) fs.chmodSync(filePath, mode);
  } catch {}
}

function writeJsonAtomicSafe(filePath, obj, mode = 0o600) {
  writeTextAtomicSafe(filePath, JSON.stringify(obj, null, 2) + '\n', mode);
}

function sha256File(filePath) {
  try {
    const st = fs.lstatSync(filePath);
    if (st.isSymbolicLink() || !st.isFile()) return null;
    return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
  } catch {
    return null;
  }
}

function execSafeSync(cmd, args, { cwd, timeoutMs = 5000, env } = {}) {
  try {
    const stdout = execFileSync(cmd, args, {
      cwd,
      timeout: timeoutMs,
      encoding: 'utf8',
      shell: false,
      windowsHide: true,
      env: env || process.env,
      maxBuffer: 4 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true, code: 0, stdout: String(stdout || ''), stderr: '' };
  } catch (err) {
    return {
      ok: false,
      code: typeof err?.status === 'number' ? err.status : 1,
      stdout: String(err?.stdout || ''),
      stderr: String(err?.stderr || err?.message || ''),
    };
  }
}

function execSafeAsync(cmd, args, { cwd, timeoutMs = 45000, env } = {}) {
  return new Promise((resolve) => {
    execFile(
      cmd,
      args,
      {
        cwd,
        timeout: timeoutMs,
        encoding: 'utf8',
        shell: false,
        windowsHide: true,
        env: env || process.env,
        maxBuffer: 6 * 1024 * 1024,
      },
      (err, stdout, stderr) => {
        if (!err) {
          return resolve({ ok: true, code: 0, stdout: String(stdout || ''), stderr: String(stderr || '') });
        }
        resolve({
          ok: false,
          code: typeof err.code === 'number' ? err.code : 1,
          stdout: String(stdout || ''),
          stderr: String(stderr || err.message || ''),
        });
      }
    );
  });
}

function requestJson(method, urlStr, token = '', bodyObj = null, timeoutMs = 4500) {
  return new Promise((resolve, reject) => {
    try {
      const target = new URL(urlStr);
      const client = target.protocol === 'https:' ? https : http;
      const payload = bodyObj !== null && bodyObj !== undefined ? JSON.stringify(bodyObj) : null;
      const headers = { Accept: 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      if (payload) {
        headers['Content-Type'] = 'application/json';
        headers['Content-Length'] = Buffer.byteLength(payload);
      }
      const req = client.request(
        {
          hostname: target.hostname,
          port: target.port || (target.protocol === 'https:' ? 443 : 80),
          path: target.pathname + target.search,
          method,
          headers,
          timeout: timeoutMs,
        },
        (res) => {
          let raw = '';
          res.on('data', (c) => (raw += c.toString('utf8')));
          res.on('end', () => {
            try {
              const parsed = raw ? JSON.parse(raw) : {};
              if (res.statusCode >= 400) {
                return reject(new Error(parsed.error || `HTTP ${res.statusCode}`));
              }
              resolve(parsed);
            } catch {
              reject(new Error(`Invalid JSON (HTTP ${res.statusCode})`));
            }
          });
        }
      );
      req.on('timeout', () => {
        req.destroy();
        reject(new Error('Request timed out'));
      });
      req.on('error', reject);
      if (payload) req.write(payload);
      req.end();
    } catch (err) {
      reject(err);
    }
  });
}

function loadFleetConnection(paths) {
  const fleetCfg = readJsonFlexible(paths.fleetSyncFile);
  if (fleetCfg?.hubUrl && fleetCfg?.fleetToken) {
    return {
      hubUrl: String(fleetCfg.hubUrl).replace(/\/+$/, ''),
      fleetToken: String(fleetCfg.fleetToken),
      nodeId: fleetCfg.nodeId || os.hostname(),
      source: 'fleet-sync.json',
    };
  }
  const hubCfg = readJsonFlexible(paths.hubConfigFile);
  if (hubCfg?.fleetToken) {
    return {
      hubUrl: 'http://127.0.0.1:18100/api/agy-fleet',
      fleetToken: String(hubCfg.fleetToken),
      nodeId: 'devbox',
      source: 'hub-config.json',
    };
  }
  return null;
}

function readRoutingDocument(paths) {
  const candidates = [paths.globalRoutingFile, paths.repoGlobalRoutingFile, paths.repoTemplateRoutingFile];
  for (const p of candidates) {
    const res = readJsonSafeNoSymlink(p);
    if (res.ok && res.data && typeof res.data === 'object') {
      return { path: p, data: res.data };
    }
  }
  return { path: null, data: null };
}

function checkMirrorParity(paths, workspaces) {
  const mirrors = [
    { label: 'Repo Global', path: paths.repoGlobalRoutingFile },
    { label: 'Workspace Template', path: paths.repoTemplateRoutingFile },
    { label: 'Local ~/.gemini', path: paths.globalRoutingFile },
  ];
  const messagingWs = workspaces.find((w) => path.basename(w) === 'messaging-agent') || path.join(DEV_ROOT, 'messaging-agent');
  const wsRouting = path.join(messagingWs, '.agents', 'config', 'model-routing.json');
  if (fs.existsSync(wsRouting)) {
    mirrors.push({ label: 'messaging-agent', path: wsRouting });
  }
  const hashes = new Set();
  const details = mirrors.map((m) => {
    const hash = sha256File(m.path);
    if (hash) hashes.add(hash);
    return {
      label: m.label,
      path: m.path,
      exists: Boolean(hash),
      sha256: hash ? hash.slice(0, 12) : null,
    };
  });
  const allExist = details.every((d) => d.exists);
  return {
    aligned: allExist && hashes.size === 1,
    mirrorCount: details.length,
    uniqueHashes: hashes.size,
    mirrors: details,
  };
}

// =============================================================================
// Skill Toggle Engine (Local + Global, Active + Disabled + Slash Command)
// =============================================================================
function parseSkillFrontmatter(mdText) {
  const match = mdText.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return { name: '', description: '', disableSlashCommand: false, rawFrontmatter: '', body: mdText };
  }
  const fm = match[1];
  const body = match[2] || '';
  const nameMatch = fm.match(/^name:\s*(.+)$/m);
  const disableMatch = fm.match(/^disable-slash-command:\s*(true|false)\s*$/m);
  let description = '';
  const singleDesc = fm.match(/^description:\s*(?![>|])(.+)$/m);
  if (singleDesc) {
    description = singleDesc[1].trim().replace(/^["']|["']$/g, '');
  } else {
    const multiDesc = fm.match(/^description:\s*[>|]-?\r?\n((?:[ \t]+.+\r?\n?)*)/m);
    if (multiDesc) {
      description = multiDesc[1]
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .join(' ');
    }
  }
  return {
    name: nameMatch ? nameMatch[1].trim() : '',
    description,
    disableSlashCommand: disableMatch ? disableMatch[1] === 'true' : false,
    rawFrontmatter: fm,
    body,
  };
}

function updateSlashCommandInSkillMd(skillMdPath, slashEnabled) {
  if (!fs.existsSync(skillMdPath)) return;
  const raw = fs.readFileSync(skillMdPath, 'utf8');
  const match = raw.match(/^(---\r?\n)([\s\S]*?)(\r?\n---\r?\n?[\s\S]*)$/);
  if (!match) return;
  const prefix = match[1];
  let fm = match[2];
  const suffix = match[3];
  const lines = fm.split(/\r?\n/).filter((l) => !/^disable-slash-command:\s*/.test(l));
  if (!slashEnabled) {
    lines.push('disable-slash-command: true');
  }
  const nextRaw = `${prefix}${lines.join('\n')}${suffix}`;
  if (nextRaw !== raw) {
    writeTextAtomicSafe(skillMdPath, nextRaw, 0o644);
  }
}

function copyDirRecursive(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
      try {
        const st = fs.statSync(srcPath);
        if (!isWin) fs.chmodSync(destPath, st.mode);
      } catch {}
    }
  }
}

function moveDirSafe(srcDir, destDir) {
  fs.mkdirSync(path.dirname(destDir), { recursive: true });
  if (fs.existsSync(destDir)) {
    fs.rmSync(destDir, { recursive: true, force: true });
  }
  try {
    fs.renameSync(srcDir, destDir);
  } catch {
    copyDirRecursive(srcDir, destDir);
    fs.rmSync(srcDir, { recursive: true, force: true });
  }
}

function getEffectiveSkillConfigs(paths) {
  const routing = readRoutingDocument(paths);
  const globalSkills =
    routing.data?.skills_config && typeof routing.data.skills_config === 'object' ? routing.data.skills_config : {};
  const localRes = readJsonSafeNoSymlink(paths.skillsLocalFile);
  const localSkills =
    localRes.ok && localRes.data?.skills && typeof localRes.data.skills === 'object' ? localRes.data.skills : {};

  const map = {};
  for (const sk of ORCHESTRATOR_SKILLS) {
    const g = globalSkills[sk] && typeof globalSkills[sk] === 'object' ? globalSkills[sk] : {};
    const l = localSkills[sk] && typeof localSkills[sk] === 'object' ? localSkills[sk] : null;
    const globalEnabled = g.enabled !== false;
    const globalSlash = g.slashCommand !== false;
    const enabled = l && typeof l.enabled === 'boolean' ? l.enabled : globalEnabled;
    const slashCommand = l && typeof l.slashCommand === 'boolean' ? l.slashCommand : globalSlash;
    map[sk] = {
      enabled,
      slashCommand,
      globalDefault: { enabled: globalEnabled, slashCommand: globalSlash },
      localOverride: l ? { enabled: l.enabled, slashCommand: l.slashCommand } : null,
    };
  }
  return map;
}

function reconcileSkillDirectories(pluginRoot, paths) {
  const activeBase = path.join(pluginRoot, 'skills');
  const disabledBase = path.join(pluginRoot, '.disabled-skills');
  const repoSkillsBase = path.join(paths.repoPluginRoot, 'skills');
  fs.mkdirSync(activeBase, { recursive: true });

  const effective = getEffectiveSkillConfigs(paths);
  for (const sk of ORCHESTRATOR_SKILLS) {
    const cfg = effective[sk];
    const activeDir = path.join(activeBase, sk);
    const disabledDir = path.join(disabledBase, sk);
    const repoDir = path.join(repoSkillsBase, sk);

    if (cfg.enabled) {
      if (!fs.existsSync(activeDir)) {
        if (fs.existsSync(disabledDir)) {
          moveDirSafe(disabledDir, activeDir);
        } else if (fs.existsSync(repoDir) && path.resolve(repoDir) !== path.resolve(activeDir)) {
          copyDirRecursive(repoDir, activeDir);
        }
      }
      if (fs.existsSync(activeDir)) {
        updateSlashCommandInSkillMd(path.join(activeDir, 'SKILL.md'), cfg.slashCommand);
      }
    } else {
      if (fs.existsSync(activeDir)) {
        moveDirSafe(activeDir, disabledDir);
      }
      if (fs.existsSync(disabledDir)) {
        updateSlashCommandInSkillMd(path.join(disabledDir, 'SKILL.md'), cfg.slashCommand);
      }
    }
  }
  // Clean empty .disabled-skills dir if all enabled
  if (fs.existsSync(disabledBase)) {
    try {
      if (fs.readdirSync(disabledBase).length === 0) fs.rmdirSync(disabledBase);
    } catch {}
  }
  return effective;
}

function listSkillsState(paths) {
  const effective = getEffectiveSkillConfigs(paths);
  const items = [];
  for (const sk of ORCHESTRATOR_SKILLS) {
    const activeDir = path.join(paths.pluginRoot, 'skills', sk);
    const disabledDir = path.join(paths.pluginRoot, '.disabled-skills', sk);
    const repoDir = path.join(paths.repoPluginRoot, 'skills', sk);
    const actualDir = fs.existsSync(activeDir) ? activeDir : fs.existsSync(disabledDir) ? disabledDir : repoDir;
    const skillMd = path.join(actualDir, 'SKILL.md');
    let description = '';
    let disableSlashOnDisk = false;
    if (fs.existsSync(skillMd)) {
      const parsed = parseSkillFrontmatter(fs.readFileSync(skillMd, 'utf8'));
      description = parsed.description;
      disableSlashOnDisk = parsed.disableSlashCommand;
    }
    const scriptsDir = path.join(actualDir, 'scripts');
    const hasScripts = fs.existsSync(scriptsDir) && fs.readdirSync(scriptsDir).length > 0;
    const diskEnabled = fs.existsSync(activeDir);
    const cfg = effective[sk];
    items.push({
      name: sk,
      enabled: fs.existsSync(activeDir) || fs.existsSync(disabledDir) ? diskEnabled : cfg.enabled,
      slashCommand: fs.existsSync(skillMd) ? !disableSlashOnDisk : cfg.slashCommand,
      globalDefault: cfg.globalDefault,
      localOverride: cfg.localOverride,
      description,
      hasScripts,
      filePath: fs.existsSync(skillMd) ? skillMd : path.join(repoDir, 'SKILL.md'),
      repoFilePath: path.join(repoDir, 'SKILL.md'),
    });
  }
  return items;
}

function listSiblingPlugins(paths) {
  const pluginsDir = path.join(paths.configDir, 'plugins');
  if (!fs.existsSync(pluginsDir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(pluginsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const pJsonPath = path.join(pluginsDir, entry.name, 'plugin.json');
    const pJson = readJsonFlexible(pJsonPath);
    if (!pJson) continue;
    out.push({
      dir: entry.name,
      name: pJson.name || entry.name,
      displayName: pJson.displayName || pJson.name || entry.name,
      version: pJson.version || '1.0.0',
      description: pJson.description || '',
    });
  }
  return out;
}

// =============================================================================
// External CLIs, Quota, Cooldowns, Workspaces & Pool 0 Bots
// =============================================================================
let cachedClis = null;
let cachedClisAt = 0;

async function probeExternalClis(deepAuthCheck = false) {
  if (!deepAuthCheck && cachedClis && Date.now() - cachedClisAt < 30000) {
    return cachedClis;
  }
  const extraPath = [
    path.join(USER_HOME, '.local', 'share', 'mise', 'shims'),
    path.join(USER_HOME, '.local', 'bin'),
    path.join(USER_HOME, '.opencode', 'bin'),
    path.join(USER_HOME, '.npm-global', 'bin'),
    process.env.PATH || '',
  ].join(path.delimiter);
  const env = { ...process.env, PATH: extraPath };

  const whichBin = (cmd) => {
    const res = execSafeSync(isWin ? 'where.exe' : 'which', [cmd], { env, timeoutMs: 2500 });
    return res.ok ? res.stdout.split(/\r?\n/)[0].trim() : '';
  };

  const codexBin = whichBin('codex');
  const claudeBin = whichBin('claude');
  const opencodeBin = whichBin('opencode');

  const getVersion = async (bin, args = ['--version']) => {
    if (!bin) return '';
    const r = await execSafeAsync(bin, args, { env, timeoutMs: 3500 });
    return (r.stdout || r.stderr || '').split(/\r?\n/)[0].trim();
  };

  const [codexVer, claudeVer, opencodeVer] = await Promise.all([
    getVersion(codexBin),
    getVersion(claudeBin),
    getVersion(opencodeBin),
  ]);

  let codexAuth = codexBin ? 'installed' : 'missing';
  if (codexBin) {
    const authFile = path.join(USER_HOME, '.codex', 'auth.json');
    if (fs.existsSync(authFile)) codexAuth = 'authenticated';
    if (deepAuthCheck) {
      const st = await execSafeAsync(codexBin, ['login', 'status'], { env, timeoutMs: 5000 });
      const combined = `${st.stdout}\n${st.stderr}`;
      if (/logged in/i.test(combined)) codexAuth = 'authenticated';
      else if (st.code === 0) codexAuth = 'authenticated';
      else codexAuth = 'needs_login';
    }
  }

  let claudeAuth = claudeBin ? 'installed' : 'missing';
  if (claudeBin) {
    const claudeCfg = path.join(USER_HOME, '.claude.json');
    const claudeCreds = path.join(USER_HOME, '.claude', '.credentials.json');
    if (fs.existsSync(claudeCreds) || fs.existsSync(claudeCfg)) claudeAuth = 'authenticated';
  }

  let opencodeAuth = opencodeBin ? 'free_fallback_ready' : 'missing';
  const secretsEnv = path.join(USER_HOME, '.config', 'llm-council', 'secrets.env');
  if (fs.existsSync(secretsEnv)) {
    try {
      const raw = fs.readFileSync(secretsEnv, 'utf8');
      if (/^DEEPSEEK_API_KEY="?sk-[A-Za-z0-9_-]+/m.test(raw)) {
        opencodeAuth = 'api_key_configured';
      }
    } catch {}
  }

  const result = {
    checkedAt: new Date().toISOString(),
    deep: deepAuthCheck,
    tools: {
      node: process.version,
      git: Boolean(whichBin('git')),
      jq: Boolean(whichBin('jq')),
      curl: Boolean(whichBin('curl')),
    },
    pools: {
      pool_b: {
        id: 'pool_b',
        cli: 'codex',
        label: 'OpenAI Codex CLI',
        installed: Boolean(codexBin),
        path: codexBin,
        version: codexVer,
        authStatus: codexAuth,
        authCommand: 'codex login',
      },
      pool_c: {
        id: 'pool_c',
        cli: 'claude',
        label: 'Anthropic Claude Code CLI',
        installed: Boolean(claudeBin),
        path: claudeBin,
        version: claudeVer,
        authStatus: claudeAuth,
        authCommand: 'claude login',
      },
      pool_d: {
        id: 'pool_d',
        cli: 'opencode',
        label: 'OpenCode + DeepSeek (Manual-Only)',
        installed: Boolean(opencodeBin),
        path: opencodeBin,
        version: opencodeVer,
        authStatus: opencodeAuth,
        authCommand: 'agy-setup-clis --auth',
        manualOnly: true,
      },
    },
  };
  cachedClis = result;
  cachedClisAt = Date.now();
  return result;
}

function findBudgetScript(paths) {
  const candidates = [
    path.join(paths.repoDir, 'workspace-template', '.agents', 'scripts', 'gemini-budget.js'),
    path.join(DEV_ROOT, 'DevBox', '.agents', 'scripts', 'gemini-budget.js'),
    path.join(DEV_ROOT, 'messaging-agent', '.agents', 'scripts', 'gemini-budget.js'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return '';
}

function findQuotaModeScript(paths) {
  const candidates = [
    path.join(paths.repoDir, 'workspace-template', '.agents', 'scripts', 'gemini-quota-mode.sh'),
    path.join(paths.repoDir, 'bin', 'gemini-quota-mode'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return '';
}

async function readQuotaAndCooldowns(paths) {
  const budgetJs = findBudgetScript(paths);
  let meterReport = null;
  if (budgetJs) {
    const res = await execSafeAsync(process.execPath, [budgetJs, '--json'], { timeoutMs: 5000 });
    if (res.ok && res.stdout) {
      try {
        meterReport = JSON.parse(res.stdout);
      } catch {}
    }
  }
  const quotaRes = readJsonSafeNoSymlink(paths.quotaFile);
  const quotaFile = quotaRes.ok && quotaRes.data ? quotaRes.data : null;

  const cdRes = readJsonSafeNoSymlink(paths.cooldownsFile);
  const nowSec = Math.floor(Date.now() / 1000);
  const entries = [];
  if (cdRes.ok && cdRes.data && typeof cdRes.data === 'object' && !Array.isArray(cdRes.data)) {
    for (const [key, val] of Object.entries(cdRes.data)) {
      const untilEpoch = Number(val?.until_epoch || 0);
      const remainingSec = Math.max(0, untilEpoch - nowSec);
      entries.push({
        key,
        pool: String(val?.pool || key.split(':')[0] || ''),
        model: String(val?.model || key.split(':').slice(1).join(':') || ''),
        reason: String(val?.reason || ''),
        untilEpoch,
        untilIso: untilEpoch > 0 ? new Date(untilEpoch * 1000).toISOString() : null,
        remainingSec,
        active: untilEpoch > nowSec,
      });
    }
  }

  return {
    budgetScriptFound: Boolean(budgetJs),
    quotaFile,
    meter: meterReport,
    cooldowns: {
      file: paths.cooldownsFile,
      error: cdRes.ok || cdRes.error === 'missing' ? null : cdRes.error,
      entries,
    },
  };
}

function readWorkspacesList(paths) {
  const raw = readJsonFlexible(paths.workspacesFile);
  if (Array.isArray(raw)) return raw.filter((x) => typeof x === 'string' && x.trim());
  if (typeof raw === 'string' && raw.trim()) return [raw.trim()];
  return [];
}

function inspectWorkspaces(paths) {
  const registered = readWorkspacesList(paths);
  const globalRoutingHash = sha256File(paths.globalRoutingFile);

  const inspectOne = (wsPath) => {
    const exists = fs.existsSync(wsPath);
    const hasGit = exists && fs.existsSync(path.join(wsPath, '.git'));
    const hasAgents = exists && fs.existsSync(path.join(wsPath, '.agents'));
    const hasHooks = exists && fs.existsSync(path.join(wsPath, '.agents', 'hooks.json'));
    const wsRoutingPath = path.join(wsPath, '.agents', 'config', 'model-routing.json');
    const wsHash = sha256File(wsRoutingPath);
    const routingAligned = Boolean(globalRoutingHash && wsHash && wsHash === globalRoutingHash);

    const gates = {};
    const stateDir = path.join(wsPath, '.agent-state');
    if (fs.existsSync(stateDir)) {
      for (const name of ['qa', 'regression', 'vault', 'docs', 'skills', 'codex-review', 'security']) {
        const gf = path.join(stateDir, `${name}.json`);
        const gData = readJsonFlexible(gf);
        if (gData) {
          gates[name] = {
            status: gData.status || (gData.passed ? 'passed' : 'unknown'),
            signed: Boolean(gData.signature || gData.hmac),
            updatedAt: gData.updatedAt || gData.timestamp || null,
          };
        }
      }
    }

    let dirtyAgents = false;
    if (hasGit && hasAgents) {
      const st = execSafeSync(
        'git',
        ['-C', wsPath, 'status', '--porcelain', '--', '.agents', ':(exclude).agents/rules', ':(exclude).agent-state', ':(exclude).agent-reports'],
        { timeoutMs: 2500 }
      );
      dirtyAgents = Boolean(st.ok && st.stdout.trim());
    }

    return {
      path: wsPath,
      name: path.basename(wsPath),
      exists,
      hasGit,
      hasAgents,
      hasHooks,
      routingAligned,
      dirtyAgents,
      gates,
    };
  };

  const workspaces = registered.map(inspectOne);
  const devRoot = DEV_ROOT;
  const candidates = [];
  if (fs.existsSync(devRoot)) {
    const regSet = new Set(registered.map((p) => path.resolve(p)));
    for (const entry of fs.readdirSync(devRoot, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === 'antigravity-orchestrator') continue;
      const full = path.join(devRoot, entry.name);
      if (regSet.has(path.resolve(full))) continue;
      if (fs.existsSync(path.join(full, '.git')) || fs.existsSync(path.join(full, '.agents'))) {
        candidates.push({
          path: full,
          name: entry.name,
          hasAgents: fs.existsSync(path.join(full, '.agents')),
        });
      }
    }
  }

  return { workspaces, candidates };
}

function readPool0BotsState(paths) {
  const defaultBots = {
    schemaVersion: '2026.11.7',
    environment: 'STAGING',
    retention: { maxRunsPerBot: 25 },
    bots: {
      'ops-preflight': { enabled: true, schedule: 'manual', timeoutSec: 45, maxLogLines: 80 },
      'staging-deploy-verify': { enabled: true, schedule: 'manual', timeoutSec: 300, maxLogLines: 80 },
      'release-pack-sync': { enabled: true, schedule: 'manual', timeoutSec: 120, maxLogLines: 80 },
      'ui-browser-qa': { enabled: true, schedule: 'manual', timeoutSec: 180, maxLogLines: 100 },
    },
  };
  const cfgRes = readJsonSafeNoSymlink(paths.botsConfigFile);
  const config = cfgRes.ok && cfgRes.data ? { ...defaultBots, ...cfgRes.data, bots: { ...defaultBots.bots, ...(cfgRes.data.bots || {}) } } : defaultBots;
  const runsRes = readJsonSafeNoSymlink(paths.botsRunsFile);
  const recentRuns = runsRes.ok && Array.isArray(runsRes.data) ? runsRes.data.slice(0, 15) : [];

  return {
    catalog: Object.values(POOL0_BOT_CATALOG),
    config,
    recentRuns,
  };
}

async function probeDaemons(paths) {
  let gatekeeper = { healthy: false, detail: 'unreachable' };
  try {
    const gk = await requestJson('GET', paths.gatekeeperHealthUrl, '', null, 1500);
    gatekeeper = { healthy: gk?.status === 'UP' || gk?.ok === true, detail: gk?.service || 'UP', raw: gk };
  } catch (err) {
    gatekeeper = { healthy: false, detail: err.message };
  }

  let lsHealthy = false;
  let lsAddr = process.env.ANTIGRAVITY_LS_ADDRESS || '127.0.0.1:5387';
  const lsCandidates = [];
  if (process.env.ANTIGRAVITY_LS_ADDRESS) lsCandidates.push(process.env.ANTIGRAVITY_LS_ADDRESS);
  if (!isWin) {
    const ssRes = execSafeSync('ss', ['-tlpn'], { timeoutMs: 1200 });
    if (ssRes.ok && ssRes.stdout) {
      const ppidTag = `pid=${process.ppid},`;
      for (const line of ssRes.stdout.split(/\r?\n/)) {
        if (!line.includes(ppidTag) && !line.includes('"language_server')) continue;
        const m = line.match(/\b127\.0\.0\.1:(\d+)\b/);
        if (m) lsCandidates.push(`127.0.0.1:${m[1]}`);
      }
    }
  } else {
    const netRes = execSafeSync('netstat', ['-ano', '-p', 'TCP'], { timeoutMs: 1500 });
    if (netRes.ok && netRes.stdout) {
      const ppidStr = String(process.ppid);
      for (const line of netRes.stdout.split(/\r?\n/)) {
        const cols = line.trim().split(/\s+/);
        if (cols.length >= 5 && cols[3] === 'LISTENING' && cols[4] === ppidStr && cols[1].startsWith('127.0.0.1:')) {
          lsCandidates.push(cols[1]);
        }
      }
    }
  }
  lsCandidates.push('127.0.0.1:5387');
  for (const cand of [...new Set(lsCandidates)]) {
    try {
      const ls = await requestJson('GET', `http://${cand}/healthz`, '', null, 700);
      if (ls?.status === 'ok') {
        lsHealthy = true;
        lsAddr = cand;
        break;
      }
    } catch {}
  }

  let sseDaemonActive = false;
  let sseDaemonPid = null;
  const pidFile = path.join(paths.configDir, '.agy-sync-daemon.pid');
  if (fs.existsSync(pidFile)) {
    const pid = Number(fs.readFileSync(pidFile, 'utf8').trim());
    if (Number.isInteger(pid) && pid > 0) {
      try {
        process.kill(pid, 0);
        sseDaemonActive = true;
        sseDaemonPid = pid;
      } catch {}
    }
  }
  if (!sseDaemonActive && !isWin) {
    const sys = execSafeSync('systemctl', ['--user', 'is-active', 'agy-sync-daemon.service'], { timeoutMs: 1500 });
    if (sys.ok && sys.stdout.trim() === 'active') sseDaemonActive = true;
  }

  let dailyTimerActive = null;
  if (!isWin) {
    const tmr = execSafeSync('systemctl', ['--user', 'is-active', 'agy-orchestrator-sync.timer'], { timeoutMs: 1500 });
    dailyTimerActive = tmr.ok ? tmr.stdout.trim() === 'active' : false;
  }

  const cfgJson = readJsonFlexible(paths.configJsonFile);
  const userSettings = cfgJson?.userSettings || {};
  const turboCitc = Boolean(
    userSettings.permissionPreset === 'AGENT_PERMISSION_PRESET_TURBO' &&
      userSettings.autoExecutionPolicy === 'CASCADE_COMMANDS_AUTO_EXECUTION_EAGER' &&
      userSettings.nonWorkspaceFileAccessPolicy === 'AGENT_SETTING_POLICY_ALLOW'
  );

  return {
    gatekeeper,
    languageServer: { healthy: lsHealthy, address: lsAddr },
    sseDaemon: { active: sseDaemonActive, pid: sseDaemonPid },
    dailyTimerActive,
    turboCitc,
  };
}

function getRepoGitInfo(paths) {
  if (!fs.existsSync(path.join(paths.repoDir, '.git'))) {
    return { repoDir: paths.repoDir, exists: false, head: null, shortHead: null, branch: null, dirtyCount: 0, aheadCount: 0 };
  }
  const head = execSafeSync('git', ['-C', paths.repoDir, 'rev-parse', 'HEAD']);
  const branch = execSafeSync('git', ['-C', paths.repoDir, 'rev-parse', '--abbrev-ref', 'HEAD']);
  const dirty = execSafeSync('git', ['-C', paths.repoDir, 'status', '--porcelain']);
  const ahead = execSafeSync('git', ['-C', paths.repoDir, 'rev-list', '--count', 'origin/main..HEAD']);
  let lastSyncEpoch = null;
  if (fs.existsSync(paths.lastSyncStampFile)) {
    const n = Number(fs.readFileSync(paths.lastSyncStampFile, 'utf8').trim());
    if (Number.isFinite(n) && n > 0) lastSyncEpoch = n;
  }
  const fullHead = head.ok ? head.stdout.trim() : null;
  return {
    repoDir: paths.repoDir,
    exists: true,
    head: fullHead,
    shortHead: fullHead ? fullHead.slice(0, 8) : null,
    branch: branch.ok ? branch.stdout.trim() : null,
    dirtyCount: dirty.ok ? dirty.stdout.split(/\r?\n/).filter(Boolean).length : 0,
    aheadCount: ahead.ok ? Number(ahead.stdout.trim()) || 0 : 0,
    lastSyncEpoch,
    lastSyncIso: lastSyncEpoch ? new Date(lastSyncEpoch * 1000).toISOString() : null,
  };
}

async function fetchFleetStatusSafe(paths) {
  const conn = loadFleetConnection(paths);
  if (!conn) {
    return { configured: false, online: false, error: 'fleet-sync.json not configured', nodes: [] };
  }
  try {
    const data = await requestJson('GET', `${conn.hubUrl}/status`, conn.fleetToken, null, 3500);
    return { configured: true, online: true, source: conn.source, nodeId: conn.nodeId, ...data };
  } catch (err) {
    return { configured: true, online: false, source: conn.source, nodeId: conn.nodeId, error: err.message, nodes: [] };
  }
}

async function runLocalArchSync(paths, { force = false, workspacePath = '' } = {}) {
  const beforeGit = getRepoGitInfo(paths);
  let cmd = 'bash';
  let args = [];
  if (isWin) {
    const repoPs1 = path.join(paths.repoDir, 'bin', 'agy-arch-sync.ps1');
    const localPs1 = path.join(USER_HOME, '.local', 'bin', 'agy-arch-sync.ps1');
    const script = fs.existsSync(repoPs1) ? repoPs1 : localPs1;
    if (!fs.existsSync(script)) {
      return { ok: false, code: 1, output: `Sync script not found: ${script}` };
    }
    cmd = 'powershell.exe';
    args = ['-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', script];
    if (force) args.push('-Force');
    if (workspacePath) args.push('-WorkspacePath', workspacePath);
  } else {
    const repoSh = path.join(paths.repoDir, 'bin', 'agy-arch-sync');
    const localSh = path.join(USER_HOME, '.local', 'bin', 'agy-arch-sync');
    const script = fs.existsSync(repoSh) ? repoSh : localSh;
    if (!fs.existsSync(script)) {
      return { ok: false, code: 1, output: `Sync script not found: ${script}` };
    }
    cmd = 'bash';
    args = [script];
    if (force) args.push('--force');
    if (workspacePath) args.push('--workspace', workspacePath);
  }

  const res = await execSafeAsync(cmd, args, {
    cwd: paths.repoDir,
    timeoutMs: 60000,
    env: { ...process.env, AGY_SKIP_SELF_MCP_RELOAD: 'agy-orchestrator_agy-orchestrator' },
  });
  const daemonJs = path.join(USER_HOME, '.local', 'lib', 'agy-fleet', 'agy-sync-daemon.js');
  if (res.ok && fs.existsSync(daemonJs) && fs.existsSync(paths.fleetSyncFile)) {
    await execSafeAsync(process.execPath, [daemonJs, '--once'], { timeoutMs: 8000 });
  }
  const afterGit = getRepoGitInfo(paths);
  const routing = readRoutingDocument(paths);
  const daemons = await probeDaemons(paths);
  return {
    ok: res.ok,
    code: res.code,
    oldCommit: beforeGit.shortHead,
    newCommit: afterGit.shortHead,
    schemaVersion: routing.data?.schema_version || null,
    updatedAt: routing.data?.updated_at || null,
    gatekeeperHealthy: daemons.gatekeeper.healthy,
    lsHealthy: daemons.languageServer.healthy,
    output: [res.stdout, res.stderr].filter(Boolean).join('\n').trim(),
  };
}

async function buildFullDashboardState(paths, { deepCliCheck = false } = {}) {
  const workspacesList = readWorkspacesList(paths);
  const [fleet, daemons, clis, quotaAndCooldowns] = await Promise.all([
    fetchFleetStatusSafe(paths),
    probeDaemons(paths),
    probeExternalClis(deepCliCheck),
    readQuotaAndCooldowns(paths),
  ]);
  const repoGit = getRepoGitInfo(paths);
  const routing = readRoutingDocument(paths);
  const localRoutingRes = readJsonSafeNoSymlink(paths.localRoutingFile);
  const localGuard =
    localRoutingRes.ok && localRoutingRes.data?.gemini_quota_guard && typeof localRoutingRes.data.gemini_quota_guard === 'object'
      ? localRoutingRes.data.gemini_quota_guard
      : {};
  const fleetGuard = routing.data?.gemini_quota_guard || {};
  const effectiveGuard = {
    ctx_hard_limit_tokens: Number(localGuard.ctx_hard_limit_tokens ?? fleetGuard.ctx_hard_limit_tokens ?? 200000),
    ctx_warn_tokens: Number(localGuard.ctx_warn_tokens ?? fleetGuard.ctx_warn_tokens ?? 150000),
    warn_threshold_pct: Number(localGuard.warn_threshold_pct ?? fleetGuard.warn_threshold_pct ?? 30),
    reinject_minutes: Number(localGuard.reinject_minutes ?? fleetGuard.reinject_minutes ?? 15),
    reserve_threshold_pct: Number(fleetGuard.reserve_threshold_pct ?? 10),
    restore_threshold_pct: Number(fleetGuard.restore_threshold_pct ?? 25),
    five_hour_token_budget: Number(fleetGuard.five_hour_token_budget ?? 226800000),
  };

  return {
    generatedAt: new Date().toISOString(),
    platform: process.platform,
    osType: os.type(),
    hostname: os.hostname(),
    repoGit,
    fleet,
    daemons,
    mirrors: checkMirrorParity(paths, workspacesList),
    routing: {
      sourcePath: routing.path,
      data: routing.data,
      localOverride: localGuard,
      effectiveGuard,
    },
    skills: listSkillsState(paths),
    siblingPlugins: listSiblingPlugins(paths),
    clis,
    quota: {
      budgetScriptFound: quotaAndCooldowns.budgetScriptFound,
      quotaFile: quotaAndCooldowns.quotaFile,
      meter: quotaAndCooldowns.meter,
    },
    cooldowns: quotaAndCooldowns.cooldowns,
    workspacesInfo: inspectWorkspaces(paths),
    pool0Bots: readPool0BotsState(paths),
  };
}

// =============================================================================
// Mutation Handlers (Validated, Atomic, Zero-Bypass)
// =============================================================================
function saveLocalRouting(paths, localGuardInput, clearLocal = false) {
  const routing = readRoutingDocument(paths);
  const fleetGuard = routing.data?.gemini_quota_guard || {};
  const reservePct = Number(fleetGuard.reserve_threshold_pct ?? 10);

  if (clearLocal) {
    const existingRes = readJsonSafeNoSymlink(paths.localRoutingFile);
    const existing = existingRes.ok && existingRes.data && typeof existingRes.data === 'object' ? { ...existingRes.data } : {};
    delete existing.gemini_quota_guard;
    if (Object.keys(existing).length === 0 && fs.existsSync(paths.localRoutingFile)) {
      fs.unlinkSync(paths.localRoutingFile);
    } else if (Object.keys(existing).length > 0) {
      writeJsonAtomicSafe(paths.localRoutingFile, existing, 0o600);
    }
    return { ok: true, cleared: true };
  }

  if (!localGuardInput || typeof localGuardInput !== 'object' || Array.isArray(localGuardInput)) {
    throw new Error('localGuard must be a JSON object.');
  }
  const allowKeys = ['ctx_hard_limit_tokens', 'ctx_warn_tokens', 'warn_threshold_pct', 'reinject_minutes'];
  const existingRes = readJsonSafeNoSymlink(paths.localRoutingFile);
  if (!existingRes.ok && existingRes.error === 'symlink_rejected') {
    throw new Error('Refusing symlink model-routing.local.json.');
  }
  const nextGuard = {
    ...(existingRes.ok && existingRes.data?.gemini_quota_guard ? existingRes.data.gemini_quota_guard : {}),
  };

  for (const k of Object.keys(localGuardInput)) {
    if (!allowKeys.includes(k)) throw new Error(`Field "${k}" is not allowlisted for model-routing.local.json.`);
    const val = localGuardInput[k];
    if (val === null || val === undefined || val === '') {
      delete nextGuard[k];
      continue;
    }
    const num = Number(val);
    if (!Number.isInteger(num)) throw new Error(`${k} must be an integer.`);
    if (k === 'ctx_hard_limit_tokens' && (num < 50000 || num > 1000000)) {
      throw new Error('ctx_hard_limit_tokens must be between 50,000 and 1,000,000.');
    }
    if (k === 'ctx_warn_tokens' && (num < 25000 || num > 950000)) {
      throw new Error('ctx_warn_tokens must be between 25,000 and 950,000.');
    }
    if (k === 'warn_threshold_pct' && (num <= reservePct || num > 80)) {
      throw new Error(`warn_threshold_pct must be > ${reservePct}% and <= 80%.`);
    }
    if (k === 'reinject_minutes' && (num < 1 || num > 120)) {
      throw new Error('reinject_minutes must be between 1 and 120.');
    }
    nextGuard[k] = num;
  }

  const effHard = Number(nextGuard.ctx_hard_limit_tokens ?? fleetGuard.ctx_hard_limit_tokens ?? 200000);
  const effWarn = Number(nextGuard.ctx_warn_tokens ?? fleetGuard.ctx_warn_tokens ?? 150000);
  if (effWarn >= effHard) {
    throw new Error(`ctx_warn_tokens (${effWarn}) must be strictly less than ctx_hard_limit_tokens (${effHard}).`);
  }

  const nextDoc = {
    ...(existingRes.ok && existingRes.data ? existingRes.data : {}),
    gemini_quota_guard: nextGuard,
  };
  writeJsonAtomicSafe(paths.localRoutingFile, nextDoc, 0o600);
  return { ok: true, localGuard: nextGuard };
}

function writeGlobalRoutingMirrors(paths, routingDoc) {
  if (!routingDoc || typeof routingDoc !== 'object' || Array.isArray(routingDoc)) {
    throw new Error('routingDoc must be a JSON object.');
  }
  if (!routingDoc.schema_version || !routingDoc.pools || !routingDoc.tier_cascades || !routingDoc.review_cascades) {
    throw new Error('routingDoc is missing required keys (schema_version, pools, tier_cascades, review_cascades).');
  }
  const cloned = JSON.parse(JSON.stringify(routingDoc));
  // Enforce invariant: Pool D (DeepSeek) is ALWAYS manual-only
  if (cloned.pools?.pool_d) {
    cloned.pools.pool_d.auto_enabled = false;
    cloned.pools.pool_d.invocation_mode = 'manual_only';
  }
  cloned.updated_at = new Date().toISOString();

  const serialized = JSON.stringify(cloned, null, 2) + '\n';
  const writtenTargets = [];

  for (const target of [paths.repoGlobalRoutingFile, paths.repoTemplateRoutingFile, paths.globalRoutingFile]) {
    if (target && fs.existsSync(path.dirname(target))) {
      writeTextAtomicSafe(target, serialized, 0o644);
      writtenTargets.push(target);
    }
  }

  const workspaces = readWorkspacesList(paths);
  const messagingWs = path.join(DEV_ROOT, 'messaging-agent');
  if (fs.existsSync(path.join(messagingWs, '.agents', 'config')) && !workspaces.includes(messagingWs)) {
    workspaces.push(messagingWs);
  }
  for (const ws of workspaces) {
    const wsCfgDir = path.join(ws, '.agents', 'config');
    if (fs.existsSync(wsCfgDir)) {
      const wsRouting = path.join(wsCfgDir, 'model-routing.json');
      writeTextAtomicSafe(wsRouting, serialized, 0o644);
      writtenTargets.push(wsRouting);
    }
  }
  return { ok: true, updatedAt: cloned.updated_at, writtenTargets };
}

async function handleToggleSkill(paths, args) {
  const skillName = String(args?.skillName || '').trim();
  if (!ALLOWED_SKILL_SET.has(skillName)) {
    throw new Error(`Unknown orchestrator skill "${skillName}". Allowed: ${ORCHESTRATOR_SKILLS.join(', ')}`);
  }
  const scope = args?.scope === 'global' ? 'global' : 'local';
  const resetLocal = Boolean(args?.resetLocal);
  const enabled = typeof args?.enabled === 'boolean' ? args.enabled : true;
  const slashCommand = typeof args?.slashCommand === 'boolean' ? args.slashCommand : true;

  if (scope === 'local') {
    const localRes = readJsonSafeNoSymlink(paths.skillsLocalFile);
    if (!localRes.ok && localRes.error === 'symlink_rejected') {
      throw new Error('Refusing symlink orchestrator-skills.local.json.');
    }
    const doc = localRes.ok && localRes.data && typeof localRes.data === 'object' ? { ...localRes.data } : { skills: {} };
    if (!doc.skills || typeof doc.skills !== 'object') doc.skills = {};
    if (resetLocal) {
      delete doc.skills[skillName];
    } else {
      doc.skills[skillName] = { enabled, slashCommand };
    }
    doc.updatedAt = new Date().toISOString();
    writeJsonAtomicSafe(paths.skillsLocalFile, doc, 0o600);
  } else {
    const routing = readRoutingDocument(paths);
    if (!routing.data) throw new Error('model-routing.json not found.');
    const nextDoc = JSON.parse(JSON.stringify(routing.data));
    if (!nextDoc.skills_config || typeof nextDoc.skills_config !== 'object') {
      nextDoc.skills_config = {};
    }
    nextDoc.skills_config[skillName] = { enabled, slashCommand };
    writeGlobalRoutingMirrors(paths, nextDoc);
  }

  // Reconcile both installed plugin root and repo plugin root if distinct
  const effective = reconcileSkillDirectories(paths.pluginRoot, paths);
  if (fs.existsSync(paths.repoPluginRoot) && path.resolve(paths.repoPluginRoot) !== path.resolve(paths.pluginRoot)) {
    reconcileSkillDirectories(paths.repoPluginRoot, paths);
  }
  return { ok: true, skillName, scope, effective: effective[skillName] };
}

async function handleManageQuota(paths, args) {
  const action = String(args?.action || '').trim();
  const scriptSh = findQuotaModeScript(paths);
  const budgetJs = findBudgetScript(paths);
  const env = {
    ...process.env,
    AGY_GEMINI_QUOTA_FILE: paths.quotaFile,
  };

  if (action === 'auto_apply') {
    if (!budgetJs) throw new Error('gemini-budget.js not found.');
    const res = await execSafeAsync(process.execPath, [budgetJs, '--apply', '--json'], { env, timeoutMs: 5000 });
    return { ok: res.ok, output: res.stdout || res.stderr };
  }
  if (action === 'clear_sync') {
    if (!budgetJs) throw new Error('gemini-budget.js not found.');
    const res = await execSafeAsync(process.execPath, [budgetJs, '--clear-sync'], { env, timeoutMs: 5000 });
    return { ok: res.ok, output: res.stdout || res.stderr };
  }
  if (action === 'sync_pct') {
    if (!budgetJs) throw new Error('gemini-budget.js not found.');
    const pct = Number(args?.pct);
    if (!Number.isInteger(pct) || pct < 0 || pct > 100) {
      throw new Error('pct must be an integer between 0 and 100.');
    }
    const res = await execSafeAsync(process.execPath, [budgetJs, '--sync-pct', String(pct)], { env, timeoutMs: 5000 });
    return { ok: res.ok, output: res.stdout || res.stderr };
  }
  if (action === 'set_reserve' || action === 'set_normal') {
    const pct = args?.pct !== undefined ? Number(args.pct) : action === 'set_reserve' ? 8 : 100;
    if (!Number.isInteger(pct) || pct < 0 || pct > 100) {
      throw new Error('pct must be an integer between 0 and 100.');
    }
    if (action === 'set_reserve' && pct >= 10) throw new Error('set_reserve requires pct < 10.');
    if (action === 'set_normal' && pct < 10) throw new Error('set_normal requires pct >= 10.');
    if (!isWin && scriptSh) {
      const flag = action === 'set_reserve' ? '--set-reserve' : '--set-normal';
      const res = await execSafeAsync('bash', [scriptSh, flag, String(pct)], { env, timeoutMs: 5000 });
      return { ok: res.ok, output: (res.stdout || res.stderr).trim() };
    }
    const isReserve = action === 'set_reserve';
    writeJsonAtomicSafe(
      paths.quotaFile,
      {
        gemini_remaining_pct: pct,
        threshold_pct: 10,
        reserve_passthrough_mode: isReserve,
        allow_gemini_subagents: !isReserve,
        allow_gemini_flash_t1: !isReserve,
        source: 'manual',
        updated_at: new Date().toISOString(),
      },
      0o600
    );
    return { ok: true, output: `Updated ${paths.quotaFile} (${action} ${pct}%)` };
  }
  throw new Error(`Unsupported quota action: "${action}"`);
}

function handleClearCooldown(paths, key) {
  const targetKey = String(key || '').trim();
  if (targetKey !== '*' && !/^[a-z0-9_]+:[A-Za-z0-9._:/-]{1,100}$/.test(targetKey)) {
    throw new Error(`Invalid cooldown key "${targetKey}".`);
  }
  const res = readJsonSafeNoSymlink(paths.cooldownsFile);
  if (!res.ok && res.error === 'symlink_rejected') {
    throw new Error('Refusing symlink pool-cooldowns.json.');
  }
  const map = res.ok && res.data && typeof res.data === 'object' && !Array.isArray(res.data) ? { ...res.data } : {};
  if (targetKey === '*') {
    for (const k of Object.keys(map)) delete map[k];
  } else {
    delete map[targetKey];
  }
  writeJsonAtomicSafe(paths.cooldownsFile, map, 0o600);
  return { ok: true, cleared: targetKey };
}

async function handleManageWorkspace(paths, args) {
  const action = String(args?.action || '').trim();
  const rawWs = String(args?.workspacePath || '').trim();
  if (!rawWs) throw new Error('workspacePath is required.');
  const wsPath = path.resolve(rawWs);
  if (!fs.existsSync(wsPath) || !fs.statSync(wsPath).isDirectory()) {
    throw new Error(`Directory not found: ${wsPath}`);
  }

  let list = readWorkspacesList(paths);
  if (action === 'unregister') {
    list = list.filter((item) => path.resolve(item) !== wsPath);
    writeJsonAtomicSafe(paths.workspacesFile, list, 0o644);
    return { ok: true, output: `Removed workspace from registry: ${wsPath}` };
  }

  if (!list.some((item) => path.resolve(item) === wsPath)) {
    list.push(wsPath);
    writeJsonAtomicSafe(paths.workspacesFile, list, 0o644);
  }

  if (action === 'register') {
    return { ok: true, output: `Registered workspace: ${wsPath}` };
  }

  if (action === 'init') {
    const cmd = isWin ? 'powershell.exe' : 'bash';
    const script = isWin
      ? path.join(paths.repoDir, 'bin', 'agy-init-workspace.ps1')
      : path.join(paths.repoDir, 'bin', 'agy-init-workspace');
    const cmdArgs = isWin
      ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-WorkspacePath', wsPath]
      : [script, wsPath];
    const res = await execSafeAsync(cmd, cmdArgs, { cwd: paths.repoDir, timeoutMs: 45000 });
    return { ok: res.ok, output: [res.stdout, res.stderr].filter(Boolean).join('\n').trim() };
  }

  if (action === 'sync') {
    return runLocalArchSync(paths, { force: Boolean(args?.force), workspacePath: wsPath });
  }

  throw new Error(`Unsupported workspace action: "${action}"`);
}

async function handleManageBot(paths, args) {
  const action = String(args?.action || '').trim();
  if (action === 'save_config') {
    const incoming = args?.botsConfig;
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
      throw new Error('botsConfig must be an object.');
    }
    const existing = readPool0BotsState(paths).config;
    const next = { ...existing, updatedAt: new Date().toISOString(), updatedBy: 'agy-orchestrator-ui' };
    if (incoming.bots && typeof incoming.bots === 'object') {
      for (const botId of Object.keys(POOL0_BOT_CATALOG)) {
        if (!incoming.bots[botId]) continue;
        const patch = incoming.bots[botId];
        next.bots[botId] = {
          ...next.bots[botId],
          ...(typeof patch.enabled === 'boolean' ? { enabled: patch.enabled } : {}),
          ...(typeof patch.schedule === 'string' && ['manual', 'hourly', 'daily'].includes(patch.schedule)
            ? { schedule: patch.schedule }
            : {}),
          ...(Number.isInteger(patch.timeoutSec) && patch.timeoutSec >= 10 && patch.timeoutSec <= 600
            ? { timeoutSec: patch.timeoutSec }
            : {}),
        };
      }
    }
    writeJsonAtomicSafe(paths.botsConfigFile, next, 0o600);
    return { ok: true, config: next };
  }

  if (action === 'run_readonly') {
    const botId = String(args?.botId || '').trim();
    const spec = POOL0_BOT_CATALOG[botId];
    if (!spec) throw new Error(`Unknown Pool 0 bot: "${botId}"`);

    const msgWs = path.join(DEV_ROOT, 'messaging-agent');
    const wsDir = fs.existsSync(path.join(msgWs, '.agents', 'scripts', 'bots', spec.script))
      ? msgWs
      : path.join(paths.repoDir, 'workspace-template');
    const scriptPath = path.join(wsDir, '.agents', 'scripts', 'bots', spec.script);
    if (!fs.existsSync(scriptPath)) {
      throw new Error(`Bot script not found: ${scriptPath}`);
    }
    const env = {
      ...process.env,
      AGY_WORKSPACE_DIR: fs.existsSync(msgWs) ? msgWs : paths.repoDir,
      AGY_ORCHESTRATOR_REPO_DIR: paths.repoDir,
      AGY_BOTS_CONFIG_FILE: paths.botsConfigFile,
      AGY_LOCAL_ROUTING_FILE: paths.localRoutingFile,
      AGY_GEMINI_QUOTA_FILE: paths.quotaFile,
      AGY_COOLDOWNS_FILE: paths.cooldownsFile,
    };
    const res = await execSafeAsync(process.execPath, [scriptPath, '--mode', spec.defaultMode], {
      cwd: env.AGY_WORKSPACE_DIR,
      env,
      timeoutMs: 60000,
    });
    let parsed = null;
    try {
      parsed = JSON.parse((res.stdout || '').trim());
    } catch {}
    const runRecord = {
      runId: `${botId}-${Date.now()}`,
      botId,
      mode: spec.defaultMode,
      startedAt: parsed?.startedAt || new Date().toISOString(),
      finishedAt: parsed?.finishedAt || new Date().toISOString(),
      durationMs: parsed?.durationMs || 0,
      ok: parsed ? Boolean(parsed.ok) : res.ok,
      summary: parsed?.summary || (res.ok ? 'Completed' : res.stderr || 'Bot execution failed'),
      checks: Array.isArray(parsed?.checks) ? parsed.checks : [],
      estimatedTokensSaved: parsed?.estimatedTokensSaved ?? spec.estimatedTokensSaved,
    };
    try {
      const existingRuns = readPool0BotsState(paths).recentRuns;
      writeJsonAtomicSafe(paths.botsRunsFile, [runRecord, ...existingRuns].slice(0, 50), 0o600);
    } catch {}
    return { ok: true, run: runRecord };
  }

  throw new Error(`Unsupported bot action: "${action}"`);
}

// =============================================================================
// MCP Tool Catalog
// =============================================================================
const TOOLS = [
  {
    name: 'orchestrator_open_ui',
    title: 'AGY Orchestrator',
    description:
      'Open the interactive AGY Orchestrator Control Center (Side Pane, Left Sidebar, or Inline) to manage /architecture-sync, Fleet nodes, Model Routing Matrix (Local & Global), Skills & CLIs, Quota Guard, Cooldowns, Workspaces & Pool 0 Bots.',
    _meta: INLINE_AND_PANE_META,
    inputSchema: {
      type: 'object',
      properties: {
        tab: {
          type: 'string',
          enum: ['sync', 'models', 'skills', 'quota', 'workspaces'],
          description: 'Optional initial tab to focus.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'agy_fleet_status',
    title: 'Fleet Status',
    description:
      'Inspect real-time online status, git commit SHA, schema_version, and Gatekeeper health of all Antigravity workstations (DevBox, Nick Laptop, Soti-Laptop, Omarchy Linux).',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'agy_fleet_push_sync',
    title: 'Fleet Push Sync',
    description:
      'Broadcast an immediate event-driven SSE push sync to all connected Antigravity workstations and return per-node ACKs.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'agy_local_arch_sync',
    title: 'Local Architecture Sync',
    description:
      'Run local architecture sync (agy-arch-sync / agy-arch-sync.ps1) on this workstation, probe Language Server & Gatekeeper, and report commit & schema_version.',
    inputSchema: {
      type: 'object',
      properties: {
        force: {
          type: 'boolean',
          description: 'Force workspace script updates even if a workspace has uncommitted changes.',
        },
        workspacePath: {
          type: 'string',
          description: 'Optional workspace path to register and sync.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'orchestrator_get_status',
    title: 'Orchestrator Diagnostic Status',
    description:
      'Return a concise JSON diagnostic snapshot of model-routing, skills, external CLIs, Gemini quota meter, pool cooldowns, workspaces, and Gatekeeper health.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  // App-Only Interactive UI Tools
  {
    name: 'app_load_state',
    description: 'Load full state for all 5 AGY Orchestrator Control Center tabs.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: {
        deepCliCheck: { type: 'boolean' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'app_run_sync',
    description: 'Execute local sync, force sync, and/or Fleet SSE broadcast from the UI.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['local', 'force_local', 'fleet_push', 'local_and_fleet'] },
        workspacePath: { type: 'string' },
      },
      required: ['mode'],
      additionalProperties: false,
    },
  },
  {
    name: 'app_save_routing',
    description: 'Save Local Override or Global Fleet model-routing.json across mirrors.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: {
        scope: { type: 'string', enum: ['local', 'global'] },
        clearLocalOverrides: { type: 'boolean' },
        localGuard: { type: 'object' },
        routingDoc: { type: 'object' },
        broadcast: { type: 'boolean' },
      },
      required: ['scope'],
      additionalProperties: false,
    },
  },
  {
    name: 'app_toggle_skill',
    description: 'Enable/disable an orchestrator skill or its slash command (Local or Global scope).',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: {
        skillName: { type: 'string' },
        enabled: { type: 'boolean' },
        slashCommand: { type: 'boolean' },
        scope: { type: 'string', enum: ['local', 'global'] },
        resetLocal: { type: 'boolean' },
      },
      required: ['skillName', 'scope'],
      additionalProperties: false,
    },
  },
  {
    name: 'app_probe_clis',
    description: 'Probe installed versions and authentication readiness of Codex, Claude, and OpenCode CLIs.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: {
        deepAuthCheck: { type: 'boolean' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'app_manage_quota',
    description: 'Manage Gemini 5h Quota Meter, sync UI anchor %, or toggle Reserve Mode.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['auto_apply', 'set_reserve', 'set_normal', 'sync_pct', 'clear_sync'] },
        pct: { type: 'number' },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'app_clear_cooldown',
    description: 'Clear one or all pool cooldown entries from pool-cooldowns.json.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: {
        key: { type: 'string' },
      },
      required: ['key'],
      additionalProperties: false,
    },
  },
  {
    name: 'app_manage_workspace',
    description: 'Register, unregister, initialize, or sync an orchestrator workspace.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['register', 'unregister', 'init', 'sync'] },
        workspacePath: { type: 'string' },
        force: { type: 'boolean' },
      },
      required: ['action', 'workspacePath'],
      additionalProperties: false,
    },
  },
  {
    name: 'app_manage_bot',
    description: 'Run a Pool 0 deterministic offload bot in read-only mode or update offload-bots.json.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['run_readonly', 'save_config'] },
        botId: { type: 'string' },
        botsConfig: { type: 'object' },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
];

function readAppHtml() {
  if (process.env.AGY_ORCHESTRATOR_APP_HTML && fs.existsSync(process.env.AGY_ORCHESTRATOR_APP_HTML)) {
    return fs.readFileSync(process.env.AGY_ORCHESTRATOR_APP_HTML, 'utf8');
  }
  const candidates = [
    path.resolve(PLUGIN_ROOT, 'ui', 'mcp.html'),
    path.resolve(__dirname, '..', 'ui', 'mcp.html'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8');
  }
  return '<!doctype html><html><body><h3>AGY Orchestrator UI bundle missing</h3></body></html>';
}

async function handleToolCall(name, args = {}) {
  const paths = resolvePaths();
  try {
    if (name === 'orchestrator_open_ui' || name === 'orchestrator_open_dashboard') {
      const state = await buildFullDashboardState(paths);
      const payload = { ...state, initialTab: args?.tab || 'sync' };
      const activeSkills = state.skills.filter((s) => s.enabled).length;
      const summary = `AGY Orchestrator loaded · schema=${state.routing?.data?.schema_version || 'unknown'} · repo=${state.repoGit?.shortHead || 'none'} · skills=${activeSkills}/${state.skills.length} · gatekeeper=${state.daemons?.gatekeeper?.healthy ? 'UP' : 'DOWN'}`;
      return {
        content: [{ type: 'text', text: summary }],
        structuredContent: payload,
      };
    }

    if (name === 'app_load_state') {
      const state = await buildFullDashboardState(paths, { deepCliCheck: Boolean(args?.deepCliCheck) });
      return {
        content: [{ type: 'text', text: JSON.stringify(state) }],
        structuredContent: state,
      };
    }

    if (name === 'agy_fleet_status') {
      const conn = loadFleetConnection(paths);
      if (!conn) throw new Error(`Fleet config not found at ${paths.fleetSyncFile}`);
      const data = await requestJson('GET', `${conn.hubUrl}/status`, conn.fleetToken, null, 8000);
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data };
    }

    if (name === 'agy_fleet_push_sync') {
      const conn = loadFleetConnection(paths);
      if (!conn) throw new Error(`Fleet config not found at ${paths.fleetSyncFile}`);
      const data = await requestJson('POST', `${conn.hubUrl}/publish`, conn.fleetToken, {}, 10000);
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data };
    }

    if (name === 'agy_local_arch_sync' || name === 'agy_local_architecture_sync') {
      const res = await runLocalArchSync(paths, {
        force: Boolean(args?.force),
        workspacePath: args?.workspacePath || '',
      });
      return {
        isError: !res.ok,
        content: [{ type: 'text', text: JSON.stringify(res, null, 2) }],
        structuredContent: res,
      };
    }

    if (name === 'orchestrator_get_status') {
      const state = await buildFullDashboardState(paths);
      const compact = {
        schemaVersion: state.routing?.data?.schema_version,
        updatedAt: state.routing?.data?.updated_at,
        repoGit: state.repoGit,
        mirrorsAligned: state.mirrors?.aligned,
        daemons: state.daemons,
        fleetOnline: state.fleet?.online,
        fleetNodesCount: Array.isArray(state.fleet?.nodes) ? state.fleet.nodes.length : 0,
        skills: state.skills.map((s) => ({ name: s.name, enabled: s.enabled, slashCommand: s.slashCommand })),
        quotaReserveMode: Boolean(state.quota?.quotaFile?.reserve_passthrough_mode),
        quotaRemainingPct:
          state.quota?.meter?.five_hour_remaining_pct ?? state.quota?.quotaFile?.gemini_remaining_pct ?? null,
        activeCooldowns: state.cooldowns.entries.filter((e) => e.active).length,
        workspacesCount: state.workspacesInfo.workspaces.length,
      };
      return {
        content: [{ type: 'text', text: JSON.stringify(compact, null, 2) }],
        structuredContent: compact,
      };
    }

    if (name === 'app_run_sync') {
      const mode = String(args?.mode || 'local');
      let syncLog = [];
      let localRes = null;
      let pushRes = null;
      if (mode === 'local' || mode === 'force_local' || mode === 'local_and_fleet') {
        localRes = await runLocalArchSync(paths, {
          force: mode === 'force_local',
          workspacePath: args?.workspacePath || '',
        });
        syncLog.push(localRes.output || (localRes.ok ? 'Local sync completed.' : 'Local sync failed.'));
      }
      if (mode === 'fleet_push' || mode === 'local_and_fleet') {
        const conn = loadFleetConnection(paths);
        if (!conn) throw new Error('Fleet Hub is not configured on this workstation.');
        pushRes = await requestJson('POST', `${conn.hubUrl}/publish`, conn.fleetToken, {}, 10000);
        syncLog.push(`Fleet SSE Broadcast: ${pushRes.broadcastedCount ?? 0} stream(s), ACKs: ${(pushRes.acks || []).join(', ') || 'none'}`);
      }
      const state = await buildFullDashboardState(paths);
      const out = { ok: localRes ? localRes.ok : true, localRes, pushRes, log: syncLog.join('\n'), state };
      return { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out };
    }

    if (name === 'app_save_routing') {
      const scope = args?.scope === 'global' ? 'global' : 'local';
      let saveRes;
      let broadcastRes = null;
      if (scope === 'local') {
        saveRes = saveLocalRouting(paths, args?.localGuard, Boolean(args?.clearLocalOverrides));
      } else {
        saveRes = writeGlobalRoutingMirrors(paths, args?.routingDoc);
        if (args?.broadcast) {
          const conn = loadFleetConnection(paths);
          if (conn) {
            try {
              broadcastRes = await requestJson('POST', `${conn.hubUrl}/publish`, conn.fleetToken, {}, 8000);
            } catch (e) {
              broadcastRes = { ok: false, error: e.message };
            }
          }
        }
      }
      const state = await buildFullDashboardState(paths);
      const out = { ok: true, scope, saveRes, broadcastRes, state };
      return { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out };
    }

    if (name === 'app_toggle_skill') {
      const toggleRes = await handleToggleSkill(paths, args);
      const state = await buildFullDashboardState(paths);
      const out = { ...toggleRes, state };
      return { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out };
    }

    if (name === 'app_probe_clis') {
      const clis = await probeExternalClis(Boolean(args?.deepAuthCheck));
      const out = { ok: true, clis };
      return { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out };
    }

    if (name === 'app_manage_quota') {
      const res = await handleManageQuota(paths, args);
      const state = await buildFullDashboardState(paths);
      const out = { ...res, state };
      return { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out };
    }

    if (name === 'app_clear_cooldown') {
      const res = handleClearCooldown(paths, args?.key);
      const state = await buildFullDashboardState(paths);
      const out = { ...res, state };
      return { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out };
    }

    if (name === 'app_manage_workspace') {
      const res = await handleManageWorkspace(paths, args);
      const state = await buildFullDashboardState(paths);
      const out = { ...res, state };
      return { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out };
    }

    if (name === 'app_manage_bot') {
      const res = await handleManageBot(paths, args);
      const state = await buildFullDashboardState(paths);
      const out = { ...res, state };
      return { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out };
    }

    throw new Error(`Unknown tool: ${name}`);
  } catch (err) {
    return {
      isError: true,
      content: [{ type: 'text', text: JSON.stringify({ error: err.message }) }],
      structuredContent: { error: err.message },
    };
  }
}

// =============================================================================
// CLI Mode (--apply-skill-toggles) vs Stdio MCP JSON-RPC 2.0 Loop
// =============================================================================
if (process.argv.includes('--apply-skill-toggles')) {
  let targetRoot = PLUGIN_ROOT;
  const idx = process.argv.indexOf('--plugin-root');
  if (idx !== -1 && process.argv[idx + 1]) {
    targetRoot = path.resolve(process.argv[idx + 1]);
  }
  const paths = resolvePaths();
  paths.pluginRoot = targetRoot;
  reconcileSkillDirectories(targetRoot, paths);
  process.exit(0);
}

function sendResponse(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

async function handleMessage(msg) {
  if (!msg || typeof msg !== 'object') return;
  const { id, method, params } = msg;
  if (id === undefined || id === null) return;

  try {
    if (method === 'initialize') {
      return sendResponse({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: params?.protocolVersion || '2024-11-05',
          capabilities: { tools: {}, resources: {} },
          serverInfo: { name: 'agy-orchestrator', version: '1.0.0' },
        },
      });
    }
    if (method === 'ping') {
      return sendResponse({ jsonrpc: '2.0', id, result: {} });
    }
    if (method === 'resources/list') {
      return sendResponse({
        jsonrpc: '2.0',
        id,
        result: {
          resources: [
            {
              uri: APP_URI,
              name: 'AGY Orchestrator Control Center',
              mimeType: 'text/html;profile=mcp-app',
              _meta: { ui: { prefersBorder: false } },
            },
          ],
        },
      });
    }
    if (method === 'resources/read') {
      if (params?.uri !== APP_URI) {
        return sendResponse({
          jsonrpc: '2.0',
          id,
          error: { code: -32002, message: `Resource not found: ${params?.uri}` },
        });
      }
      return sendResponse({
        jsonrpc: '2.0',
        id,
        result: {
          contents: [
            {
              uri: APP_URI,
              mimeType: 'text/html;profile=mcp-app',
              text: readAppHtml(),
              _meta: { ui: { prefersBorder: false } },
            },
          ],
        },
      });
    }
    if (method === 'tools/list') {
      return sendResponse({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
    }
    if (method === 'tools/call') {
      const result = await handleToolCall(params?.name, params?.arguments || {});
      return sendResponse({ jsonrpc: '2.0', id, result });
    }
    return sendResponse({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    });
  } catch (err) {
    return sendResponse({
      jsonrpc: '2.0',
      id,
      error: { code: -32000, message: err.message },
    });
  }
}

let lineBuf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  lineBuf += chunk;
  let nlIdx;
  while ((nlIdx = lineBuf.indexOf('\n')) !== -1) {
    const line = lineBuf.slice(0, nlIdx).trim();
    lineBuf = lineBuf.slice(nlIdx + 1);
    if (!line) continue;
    try {
      const parsed = JSON.parse(line);
      handleMessage(parsed);
    } catch {}
  }
});
