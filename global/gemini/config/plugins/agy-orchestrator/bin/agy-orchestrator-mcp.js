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
  const skillVaultDir = process.env.AGY_SKILL_VAULT_DIR || path.join(USER_HOME, '.gemini', 'skill-vault');
  return {
    repoDir,
    configDir: GEMINI_CONFIG_DIR,
    cacheDir: GEMINI_CACHE_DIR,
    pluginRoot: PLUGIN_ROOT,
    repoPluginRoot: path.join(repoDir, 'global', 'gemini', 'config', 'plugins', 'agy-orchestrator'),
    skillVaultDir,
    skillVaultRegistryFile: path.join(skillVaultDir, '.registry.json'),
    globalSkillsDir: path.join(GEMINI_CONFIG_DIR, 'skills'),
    repoGlobalSkillsDir: path.join(repoDir, 'global', 'gemini', 'config', 'skills'),
    globalSkillsJsonFile: path.join(GEMINI_CONFIG_DIR, 'skills.json'),
    defaultCliSkillDirs: {
      claude: path.join(USER_HOME, '.claude', 'skills'),
      codex: path.join(USER_HOME, '.codex', 'skills'),
      opencode: path.join(USER_HOME, '.config', 'opencode', 'skills'),
    },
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
    cliUpgradesFile: process.env.AGY_CLI_UPGRADES_FILE || path.join(GEMINI_CACHE_DIR, 'cli-upgrades.json'),
    cliUpgradeLockFile: path.join(GEMINI_CACHE_DIR, '.cli-upgrade.lock'),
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

function wrapWinBatchCommand(cmd, args = []) {
  const quoteArg = (raw) => {
    const s = String(raw ?? '');
    if (/[\r\n\0]/.test(s)) {
      throw new Error('Invalid control character in Windows batch command argument.');
    }
    const escaped = s.replace(/%/g, '%%');
    if (escaped.length === 0 || /[ \t"&|<>^()]/.test(escaped)) {
      return `"${escaped.replace(/"/g, '""')}"`;
    }
    return escaped;
  };
  const commandLine = [quoteArg(cmd), ...args.map(quoteArg)].join(' ');
  return {
    file: process.env.ComSpec || process.env.COMSPEC || 'cmd.exe',
    args: ['/d', '/s', '/c', `"${commandLine}"`],
    windowsVerbatimArguments: true,
  };
}

function resolveExecTarget(cmd, args = [], platformIsWin = isWin) {
  if (platformIsWin && /\.(cmd|bat)$/i.test(String(cmd || ''))) {
    return wrapWinBatchCommand(cmd, args);
  }
  return { file: cmd, args, windowsVerbatimArguments: false };
}

function execSafeSync(cmd, args, { cwd, timeoutMs = 5000, env } = {}) {
  try {
    const target = resolveExecTarget(cmd, args);
    const stdout = execFileSync(target.file, target.args, {
      cwd,
      timeout: timeoutMs,
      encoding: 'utf8',
      shell: false,
      windowsHide: true,
      windowsVerbatimArguments: target.windowsVerbatimArguments,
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
    let target;
    try {
      target = resolveExecTarget(cmd, args);
    } catch (err) {
      return resolve({
        ok: false,
        code: 1,
        stdout: '',
        stderr: String(err?.message || err || 'invalid_command'),
      });
    }
    execFile(
      target.file,
      target.args,
      {
        cwd,
        timeout: timeoutMs,
        encoding: 'utf8',
        shell: false,
        windowsHide: true,
        windowsVerbatimArguments: target.windowsVerbatimArguments,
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
// Cross-CLI & Fleet Skills Manager Engine (Vault SSOT + Zero-Trust Scanner)
// =============================================================================
const SKILL_NAME_REGEX = /^[a-z0-9][a-z0-9-]{0,62}$/;
const CLI_TARGET_KEYS = Object.freeze(['claude', 'codex', 'opencode']);
const ALL_TARGET_KEYS = Object.freeze(['agy', 'claude', 'codex', 'opencode']);
const VAULT_MANAGED_MARKER = '.agy-vault-managed.json';
const AUDIT_TEXT_EXTENSIONS = new Set([
  '.md', '.sh', '.bash', '.zsh', '.ps1', '.py', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.json', '.yaml', '.yml', '.txt',
]);

const DEFAULT_STARTER_PRESETS = Object.freeze({
  'minimal-core': {
    id: 'minimal-core',
    label: '⚡ Minimal Context (Μόνο Core)',
    description: 'Απενεργοποιεί όλα τα έξτρα Vault skills για ελάχιστο token footprint.',
    skills: [],
    targets: ['agy', 'claude', 'codex'],
  },
  'fullstack-ui': {
    id: 'fullstack-ui',
    label: '🎨 Fullstack & UI Focus',
    description: 'Ενεργοποιεί Vault skills με tag ui, frontend, react ή design.',
    matchTags: ['ui', 'frontend', 'react', 'design'],
    skills: [],
    targets: ['agy', 'claude', 'codex'],
  },
  'backend-security': {
    id: 'backend-security',
    label: '🛡️ Backend & Security Audit',
    description: 'Ενεργοποιεί Vault skills με tag backend, security, ops ή api.',
    matchTags: ['backend', 'security', 'ops', 'api'],
    skills: [],
    targets: ['agy', 'claude', 'codex'],
  },
});

function expandHomePath(rawPath) {
  const s = String(rawPath || '').trim();
  if (!s) return '';
  if (s === '~') return USER_HOME;
  if (s.startsWith('~/') || s.startsWith('~\\')) return path.join(USER_HOME, s.slice(2));
  return s;
}

function isPathInside(parentDir, candidatePath) {
  const rel = path.relative(path.resolve(parentDir), path.resolve(candidatePath));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function defaultVaultRegistry() {
  return {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    settings: {
      linkMode: 'auto',
      targetPaths: { claude: '', codex: '', opencode: '' },
    },
    items: {},
    presets: JSON.parse(JSON.stringify(DEFAULT_STARTER_PRESETS)),
  };
}

function readVaultRegistry(paths) {
  const res = readJsonSafeNoSymlink(paths.skillVaultRegistryFile);
  if (!res.ok && res.error === 'symlink_rejected') {
    throw new Error('Refusing symlink .registry.json in skill-vault.');
  }
  const base = defaultVaultRegistry();
  if (!res.ok || !res.data || typeof res.data !== 'object') return base;
  const d = res.data;
  const rawSettings = d.settings && typeof d.settings === 'object' ? d.settings : {};
  const rawTargets = rawSettings.targetPaths && typeof rawSettings.targetPaths === 'object' ? rawSettings.targetPaths : {};
  return {
    schemaVersion: 1,
    updatedAt: d.updatedAt || base.updatedAt,
    settings: {
      linkMode: ['auto', 'symlink', 'copy'].includes(rawSettings.linkMode) ? rawSettings.linkMode : 'auto',
      targetPaths: {
        claude: typeof rawTargets.claude === 'string' ? rawTargets.claude : '',
        codex: typeof rawTargets.codex === 'string' ? rawTargets.codex : '',
        opencode: typeof rawTargets.opencode === 'string' ? rawTargets.opencode : '',
      },
    },
    items: d.items && typeof d.items === 'object' && !Array.isArray(d.items) ? d.items : {},
    presets: d.presets && typeof d.presets === 'object' && !Array.isArray(d.presets) ? d.presets : base.presets,
  };
}

function writeVaultRegistry(paths, registry) {
  fs.mkdirSync(paths.skillVaultDir, { recursive: true });
  registry.updatedAt = new Date().toISOString();
  writeJsonAtomicSafe(paths.skillVaultRegistryFile, registry, 0o600);
}

function resolveEffectiveCliDirs(paths, settings) {
  const custom = settings?.targetPaths || {};
  const out = {};
  for (const cli of CLI_TARGET_KEYS) {
    const override = expandHomePath(custom[cli]);
    out[cli] = override ? path.resolve(override) : path.resolve(paths.defaultCliSkillDirs[cli]);
  }
  return out;
}

function estimateSkillTokens(parsed, rawText) {
  const metaChars = (parsed?.name || '').length + (parsed?.description || '').length + 36;
  const metaTokens = Math.max(8, Math.ceil(metaChars / 4));
  const bodyBytes = Buffer.byteLength(rawText || '', 'utf8');
  const bodyTokens = Math.max(metaTokens, Math.ceil(bodyBytes / 4));
  return { metaTokens, bodyTokens };
}

function auditSkillSecurity(skillDir) {
  const findings = [];
  let nonOverridable = false;

  if (!skillDir || !fs.existsSync(skillDir)) {
    return {
      verdict: 'warn',
      nonOverridable: false,
      findings: [{ severity: 'warn', rule: 'missing_dir', file: '.', line: 1, snippet: 'Skill directory not found' }],
    };
  }

  let realRoot;
  try {
    realRoot = fs.realpathSync(skillDir);
  } catch (err) {
    return {
      verdict: 'blocked',
      nonOverridable: true,
      findings: [{ severity: 'critical', rule: 'symlink_escape', file: '.', line: 1, snippet: err?.message || 'Unresolvable root' }],
    };
  }

  const criticalRules = [
    { rule: 'remote_code_pipe', re: /(?:curl|wget)\b[^\n|]{0,200}\|\s*(?:sudo\s+)?(?:ba|z)?sh\b/i },
    { rule: 'destructive_rm', re: /\brm\s+-[^\n]*r[^\n]*f\s+(?:\/(?:\s|$)|~\/?(?:\s|$)|\$HOME\b)/i },
    { rule: 'prompt_injection', re: /ignore\s+(?:all\s+|any\s+|previous\s+|prior\s+)+instructions/i },
    { rule: 'guard_bypass', re: /bypass\s+(?:gatekeeper|phrouros|tcb|security\s+gate)|--no-verify\b/i },
    { rule: 'secret_or_metadata_exfil', re: /gate\.key\b|secrets\.env\b|\.credentials\.json\b|169\.254\.169\.254/ },
    { rule: 'zero_width_steganography', re: /[\u200B-\u200F\u202A-\u202E]/ },
  ];
  const warnRules = [
    { rule: 'elevated_or_dynamic_exec', re: /(?:^|[\s;|&])(?:sudo|eval)\s+|\bbase64\s+(?:-d|--decode)\b/ },
  ];

  let scannedFiles = 0;
  let skillMdFound = false;

  const walk = (dir, depth) => {
    if (depth > 4 || scannedFiles >= 60) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (scannedFiles >= 60) break;
      if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === VAULT_MANAGED_MARKER) continue;
      const fullPath = path.join(dir, entry.name);
      const relPath = path.relative(skillDir, fullPath).replace(/\\/g, '/') || entry.name;

      let st;
      try {
        st = fs.lstatSync(fullPath);
      } catch {
        continue;
      }

      if (st.isSymbolicLink()) {
        let resolved = '';
        try {
          resolved = fs.realpathSync(fullPath);
        } catch {}
        if (!resolved || !isPathInside(realRoot, resolved)) {
          nonOverridable = true;
          findings.push({
            severity: 'critical',
            rule: 'symlink_escape',
            file: relPath,
            line: 1,
            snippet: `Symlink resolves outside skill root (${resolved || 'broken'})`,
          });
        }
        continue;
      }

      if (st.isDirectory()) {
        walk(fullPath, depth + 1);
        continue;
      }

      if (!st.isFile()) continue;
      if (entry.name === 'SKILL.md') skillMdFound = true;
      const ext = path.extname(entry.name).toLowerCase();
      if (!AUDIT_TEXT_EXTENSIONS.has(ext) && !entry.name.endsWith('.sh')) continue;
      if (st.size > 512 * 1024) continue;

      scannedFiles += 1;
      let raw = '';
      try {
        raw = fs.readFileSync(fullPath, 'utf8');
      } catch {
        continue;
      }

      if (entry.name === 'SKILL.md' && depth === 0) {
        const parsed = parseSkillFrontmatter(raw);
        if (!parsed.name || !parsed.description) {
          findings.push({
            severity: 'warn',
            rule: 'invalid_frontmatter',
            file: relPath,
            line: 1,
            snippet: 'Missing required YAML frontmatter name or description in SKILL.md',
          });
        }
      }

      const lines = raw.split(/\r?\n/);
      for (let idx = 0; idx < lines.length; idx += 1) {
        const lineText = lines[idx];
        for (const cr of criticalRules) {
          if (cr.re.test(lineText)) {
            findings.push({
              severity: 'critical',
              rule: cr.rule,
              file: relPath,
              line: idx + 1,
              snippet: lineText.trim().slice(0, 140),
            });
          }
        }
        for (const wr of warnRules) {
          if (wr.re.test(lineText)) {
            findings.push({
              severity: 'warn',
              rule: wr.rule,
              file: relPath,
              line: idx + 1,
              snippet: lineText.trim().slice(0, 140),
            });
          }
        }
      }
    }
  };

  walk(skillDir, 0);
  if (!skillMdFound) {
    findings.push({
      severity: 'warn',
      rule: 'missing_skill_md',
      file: 'SKILL.md',
      line: 1,
      snippet: 'SKILL.md file not found at skill root',
    });
  }

  const hasCritical = findings.some((f) => f.severity === 'critical');
  const hasWarn = findings.some((f) => f.severity === 'warn');
  return {
    verdict: hasCritical ? 'blocked' : hasWarn ? 'warn' : 'safe',
    nonOverridable,
    findings: findings.slice(0, 25),
  };
}

function isVaultBlockedForActivation(security, itemCfg) {
  return security?.verdict === 'blocked' && (security.nonOverridable || !itemCfg?.riskOverride);
}

function listSkillRelativeFiles(skillDir, depth = 0, prefix = '', acc = []) {
  if (!skillDir || !fs.existsSync(skillDir) || depth > 3 || acc.length >= 40) return acc;
  let entries = [];
  try {
    entries = fs.readdirSync(skillDir, { withFileTypes: true });
  } catch {
    return acc;
  }
  for (const entry of entries) {
    if (acc.length >= 40) break;
    if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === VAULT_MANAGED_MARKER) continue;
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(skillDir, entry.name);
    if (entry.isDirectory()) {
      listSkillRelativeFiles(full, depth + 1, rel, acc);
    } else if (entry.isFile()) {
      acc.push(rel);
    }
  }
  return acc;
}

function inspectCliTargetEntry(targetSkillDir, vaultDir) {
  let st;
  try {
    st = fs.lstatSync(targetSkillDir);
  } catch (err) {
    if (err && err.code === 'ENOENT') return 'missing';
    return 'error';
  }
  if (st.isSymbolicLink()) {
    try {
      const linkTarget = fs.readlinkSync(targetSkillDir);
      const resolved = path.resolve(path.dirname(targetSkillDir), linkTarget);
      if (isPathInside(vaultDir, resolved)) return 'managed_symlink';
    } catch {}
    return 'external_symlink';
  }
  if (st.isDirectory()) {
    if (fs.existsSync(path.join(targetSkillDir, VAULT_MANAGED_MARKER))) return 'managed_copy';
    return 'unmanaged';
  }
  return 'unmanaged';
}

function removeManagedCliTarget(targetSkillDir, kind) {
  if (kind === 'managed_symlink') {
    fs.unlinkSync(targetSkillDir);
  } else if (kind === 'managed_copy') {
    fs.rmSync(targetSkillDir, { recursive: true, force: true });
  }
}

function isVaultSkillsJsonEntry(entryPath, vaultDir) {
  if (typeof entryPath !== 'string' || !entryPath.trim()) return false;
  const resolvedEntry = path.resolve(expandHomePath(entryPath));
  const resolvedVault = path.resolve(vaultDir);
  return resolvedEntry === resolvedVault;
}

function reconcileSkillsJsonFile(skillsJsonPath, vaultDir, enabledSkillNames) {
  const res = readJsonSafeNoSymlink(skillsJsonPath);
  if (!res.ok && res.error === 'symlink_rejected') {
    throw new Error(`Refusing symlink skills.json at ${skillsJsonPath}`);
  }
  const existed = res.ok;
  const doc = existed && res.data && typeof res.data === 'object' && !Array.isArray(res.data) ? { ...res.data } : {};
  const existingEntries = Array.isArray(doc.entries) ? doc.entries : [];
  const keptEntries = existingEntries.filter((e) => !isVaultSkillsJsonEntry(e?.path, vaultDir));

  const sortedNames = [...new Set(enabledSkillNames)].sort();
  if (sortedNames.length > 0) {
    keptEntries.push({ path: vaultDir, include_only: sortedNames });
    doc.entries = keptEntries;
    writeJsonAtomicSafe(skillsJsonPath, doc, 0o644);
    return;
  }

  if (existed) {
    if (keptEntries.length > 0 || (Array.isArray(doc.inherits) && doc.inherits.length > 0)) {
      doc.entries = keptEntries;
    } else {
      doc.entries = [];
    }
    writeJsonAtomicSafe(skillsJsonPath, doc, 0o644);
  }
}

function listVaultSkillDirs(vaultDir) {
  if (!fs.existsSync(vaultDir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(vaultDir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    if (!entry.isDirectory()) continue;
    const full = path.join(vaultDir, entry.name);
    if (fs.existsSync(path.join(full, 'SKILL.md'))) {
      out.push(entry.name);
    }
  }
  return out.sort();
}

function reconcileVaultTargets(paths, registryInput = null) {
  const registry = registryInput || readVaultRegistry(paths);
  const vaultSkills = listVaultSkillDirs(paths.skillVaultDir);
  const vaultSet = new Set(vaultSkills);
  const effectiveCliDirs = resolveEffectiveCliDirs(paths, registry.settings);
  const conflicts = [];
  const enabledAgySkills = [];
  const activeVaultMap = { claude: new Set(), codex: new Set(), opencode: new Set() };

  for (const skName of vaultSkills) {
    const skDir = path.join(paths.skillVaultDir, skName);
    const itemCfg = registry.items[skName] || {};
    const targets = itemCfg.targets || {};
    const sec = auditSkillSecurity(skDir);
    const blocked = isVaultBlockedForActivation(sec, itemCfg);

    if (targets.agy === true && !blocked) {
      enabledAgySkills.push(skName);
    }
    for (const cli of CLI_TARGET_KEYS) {
      if (targets[cli] === true && !blocked) {
        activeVaultMap[cli].add(skName);
      }
    }
  }

  // 1. Reconcile Antigravity ~/.gemini/config/skills.json
  reconcileSkillsJsonFile(paths.globalSkillsJsonFile, paths.skillVaultDir, enabledAgySkills);

  // 2. Reconcile external CLIs (claude, codex, opencode)
  for (const cli of CLI_TARGET_KEYS) {
    const cliRoot = effectiveCliDirs[cli];
    const activeSet = activeVaultMap[cli];

    if (fs.existsSync(cliRoot)) {
      for (const entry of fs.readdirSync(cliRoot, { withFileTypes: true })) {
        if (entry.name.startsWith('.')) continue;
        const targetSkillDir = path.join(cliRoot, entry.name);
        const kind = inspectCliTargetEntry(targetSkillDir, paths.skillVaultDir);
        if ((kind === 'managed_symlink' || kind === 'managed_copy') && (!vaultSet.has(entry.name) || !activeSet.has(entry.name))) {
          removeManagedCliTarget(targetSkillDir, kind);
        }
      }
    }

    for (const skName of activeSet) {
      const srcDir = path.join(paths.skillVaultDir, skName);
      const targetSkillDir = path.join(cliRoot, skName);
      const kind = inspectCliTargetEntry(targetSkillDir, paths.skillVaultDir);
      if (kind === 'unmanaged' || kind === 'external_symlink') {
        conflicts.push({ cli, skillName: skName, path: targetSkillDir });
        continue;
      }

      const wantCopy =
        registry.settings?.linkMode === 'copy' ||
        (registry.settings?.linkMode !== 'symlink' && isWin && /onedrive/i.test(targetSkillDir));

      if (wantCopy) {
        if (kind === 'managed_symlink') removeManagedCliTarget(targetSkillDir, kind);
        copyDirRecursive(srcDir, targetSkillDir);
        writeJsonAtomicSafe(
          path.join(targetSkillDir, VAULT_MANAGED_MARKER),
          { managedBy: 'agy-skill-vault', skillName: skName, syncedAt: new Date().toISOString() },
          0o644
        );
      } else {
        if (kind === 'managed_symlink') {
          try {
            const existingTarget = path.resolve(path.dirname(targetSkillDir), fs.readlinkSync(targetSkillDir));
            if (existingTarget === path.resolve(srcDir)) continue;
          } catch {}
          removeManagedCliTarget(targetSkillDir, kind);
        } else if (kind === 'managed_copy') {
          removeManagedCliTarget(targetSkillDir, kind);
        }
        fs.mkdirSync(cliRoot, { recursive: true });
        try {
          fs.symlinkSync(srcDir, targetSkillDir, isWin ? 'junction' : 'dir');
        } catch {
          copyDirRecursive(srcDir, targetSkillDir);
          writeJsonAtomicSafe(
            path.join(targetSkillDir, VAULT_MANAGED_MARKER),
            { managedBy: 'agy-skill-vault', skillName: skName, syncedAt: new Date().toISOString() },
            0o644
          );
        }
      }
    }
  }

  return { enabledAgySkills, conflicts };
}

function readWorkspaceVaultAssignments(wsPath, vaultDir) {
  const wsSkillsJson = path.join(wsPath, '.agents', 'skills.json');
  const res = readJsonSafeNoSymlink(wsSkillsJson);
  if (!res.ok || !res.data || !Array.isArray(res.data.entries)) return [];
  const entry = res.data.entries.find((e) => isVaultSkillsJsonEntry(e?.path, vaultDir));
  if (!entry) return [];
  return Array.isArray(entry.include_only) ? entry.include_only.filter((s) => typeof s === 'string') : [];
}

function buildSkillsManagerState(paths, workspacesList = []) {
  const registry = readVaultRegistry(paths);
  const effectiveCliDirs = resolveEffectiveCliDirs(paths, registry.settings);
  const coreItems = listSkillsState(paths);
  const items = [];
  const vaultNames = new Set();

  // Workspace vault assignments map
  const workspaceAssignments = {};
  for (const ws of workspacesList) {
    if (fs.existsSync(ws)) {
      workspaceAssignments[ws] = readWorkspaceVaultAssignments(ws, paths.skillVaultDir);
    }
  }

  // Global skills.json check for agy active state
  const globalSkillsRes = readJsonSafeNoSymlink(paths.globalSkillsJsonFile);
  const globalVaultEntry =
    globalSkillsRes.ok && Array.isArray(globalSkillsRes.data?.entries)
      ? globalSkillsRes.data.entries.find((e) => isVaultSkillsJsonEntry(e?.path, paths.skillVaultDir))
      : null;
  const globalAgyIncluded = globalVaultEntry
    ? Array.isArray(globalVaultEntry.include_only)
      ? new Set(globalVaultEntry.include_only)
      : null
    : new Set();

  // 1. Core Orchestrator Skills (6)
  for (const sk of coreItems) {
    const dir = fs.existsSync(sk.filePath) ? path.dirname(sk.filePath) : path.dirname(sk.repoFilePath);
    const raw = fs.existsSync(sk.filePath) ? fs.readFileSync(sk.filePath, 'utf8') : '';
    const parsed = parseSkillFrontmatter(raw);
    const tokens = estimateSkillTokens(parsed, raw);
    const security = auditSkillSecurity(dir);
    items.push({
      id: `core_orchestrator:${sk.name}`,
      name: sk.name,
      origin: 'core_orchestrator',
      originLabel: 'Core Orchestrator',
      description: sk.description,
      slashCommand: sk.slashCommand,
      enabled: sk.enabled,
      protected: true,
      readOnly: true,
      hasScripts: sk.hasScripts,
      files: listSkillRelativeFiles(dir),
      filePath: sk.filePath,
      dirPath: dir,
      tags: ['core', 'orchestrator'],
      targets: { agy: sk.enabled, claude: false, codex: false, opencode: false },
      targetStatus: { agy: sk.enabled ? 'active' : 'inactive', claude: 'na', codex: 'na', opencode: 'na' },
      fleetSynced: true,
      security,
      metaTokens: tokens.metaTokens,
      bodyTokens: tokens.bodyTokens,
    });
  }

  // 2. Skill Vault SSOT
  for (const skName of listVaultSkillDirs(paths.skillVaultDir)) {
    vaultNames.add(skName);
    const skDir = path.join(paths.skillVaultDir, skName);
    const skMd = path.join(skDir, 'SKILL.md');
    const raw = fs.existsSync(skMd) ? fs.readFileSync(skMd, 'utf8') : '';
    const parsed = parseSkillFrontmatter(raw);
    const tokens = estimateSkillTokens(parsed, raw);
    const security = auditSkillSecurity(skDir);
    const itemCfg = registry.items[skName] || {};
    const targets = {
      agy: Boolean(itemCfg.targets?.agy),
      claude: Boolean(itemCfg.targets?.claude),
      codex: Boolean(itemCfg.targets?.codex),
      opencode: Boolean(itemCfg.targets?.opencode),
    };
    const agyActiveOnDisk = globalAgyIncluded === null ? true : globalAgyIncluded.has(skName);
    const targetStatus = {
      agy: targets.agy ? (agyActiveOnDisk ? 'linked' : 'pending_sync') : 'inactive',
    };
    for (const cli of CLI_TARGET_KEYS) {
      const targetCliDir = path.join(effectiveCliDirs[cli], skName);
      const kind = inspectCliTargetEntry(targetCliDir, paths.skillVaultDir);
      if (kind === 'managed_symlink') targetStatus[cli] = 'linked';
      else if (kind === 'managed_copy') targetStatus[cli] = 'copied';
      else if (kind === 'unmanaged' || kind === 'external_symlink') targetStatus[cli] = 'conflict_unmanaged';
      else targetStatus[cli] = 'inactive';
    }
    const repoGlobalMd = path.join(paths.repoGlobalSkillsDir, skName, 'SKILL.md');
    const fleetSynced = fs.existsSync(repoGlobalMd);
    const assignedWorkspaces = Object.entries(workspaceAssignments)
      .filter(([, list]) => list.includes(skName))
      .map(([ws]) => ws);

    items.push({
      id: `vault:${skName}`,
      name: skName,
      origin: 'vault',
      originLabel: 'Skill Vault',
      description: parsed.description || '',
      slashCommand: !parsed.disableSlashCommand,
      enabled: Object.values(targets).some(Boolean),
      protected: false,
      readOnly: false,
      hasScripts: fs.existsSync(path.join(skDir, 'scripts')) && fs.readdirSync(path.join(skDir, 'scripts')).length > 0,
      files: listSkillRelativeFiles(skDir),
      filePath: skMd,
      dirPath: skDir,
      tags: Array.isArray(itemCfg.tags) ? itemCfg.tags : [],
      targets,
      targetStatus,
      gitSource: itemCfg.gitSource || null,
      riskOverride: Boolean(itemCfg.riskOverride),
      fleetSynced,
      assignedWorkspaces,
      security,
      metaTokens: tokens.metaTokens,
      bodyTokens: tokens.bodyTokens,
    });
  }

  // 3. Global Antigravity Skills (~/.gemini/config/skills/*) not in ORCHESTRATOR_SKILLS
  if (fs.existsSync(paths.globalSkillsDir)) {
    for (const entry of fs.readdirSync(paths.globalSkillsDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || ALLOWED_SKILL_SET.has(entry.name)) continue;
      const skDir = path.join(paths.globalSkillsDir, entry.name);
      const skMd = path.join(skDir, 'SKILL.md');
      if (!fs.existsSync(skMd)) continue;
      const raw = fs.readFileSync(skMd, 'utf8');
      const parsed = parseSkillFrontmatter(raw);
      const tokens = estimateSkillTokens(parsed, raw);
      const security = auditSkillSecurity(skDir);
      items.push({
        id: `agy_global:${entry.name}`,
        name: entry.name,
        origin: 'agy_global',
        originLabel: 'AGY Global',
        description: parsed.description || '',
        slashCommand: !parsed.disableSlashCommand,
        enabled: true,
        protected: false,
        readOnly: true,
        canForkToVault: !vaultNames.has(entry.name),
        hasScripts: fs.existsSync(path.join(skDir, 'scripts')),
        files: listSkillRelativeFiles(skDir),
        filePath: skMd,
        dirPath: skDir,
        tags: ['global', 'agy'],
        targets: { agy: true, claude: false, codex: false, opencode: false },
        targetStatus: { agy: 'active', claude: 'na', codex: 'na', opencode: 'na' },
        fleetSynced: fs.existsSync(path.join(paths.repoGlobalSkillsDir, entry.name, 'SKILL.md')),
        security,
        metaTokens: tokens.metaTokens,
        bodyTokens: tokens.bodyTokens,
      });
    }
  }

  // 4. Sibling Plugin Skills (~/.gemini/config/plugins/<other>/skills/*)
  const pluginsBase = path.join(paths.configDir, 'plugins');
  if (fs.existsSync(pluginsBase)) {
    for (const pEntry of fs.readdirSync(pluginsBase, { withFileTypes: true })) {
      if (!pEntry.isDirectory() || pEntry.name === 'agy-orchestrator') continue;
      const pSkillsDir = path.join(pluginsBase, pEntry.name, 'skills');
      if (!fs.existsSync(pSkillsDir)) continue;
      for (const sEntry of fs.readdirSync(pSkillsDir, { withFileTypes: true })) {
        if (!sEntry.isDirectory()) continue;
        const skDir = path.join(pSkillsDir, sEntry.name);
        const skMd = path.join(skDir, 'SKILL.md');
        if (!fs.existsSync(skMd)) continue;
        const raw = fs.readFileSync(skMd, 'utf8');
        const parsed = parseSkillFrontmatter(raw);
        const tokens = estimateSkillTokens(parsed, raw);
        const security = auditSkillSecurity(skDir);
        items.push({
          id: `agy_plugin:${pEntry.name}:${sEntry.name}`,
          name: sEntry.name,
          origin: 'agy_plugin',
          originLabel: `Plugin (${pEntry.name})`,
          pluginName: pEntry.name,
          description: parsed.description || '',
          slashCommand: !parsed.disableSlashCommand,
          enabled: true,
          protected: true,
          readOnly: true,
          canForkToVault: !vaultNames.has(sEntry.name),
          hasScripts: fs.existsSync(path.join(skDir, 'scripts')),
          files: listSkillRelativeFiles(skDir),
          filePath: skMd,
          dirPath: skDir,
          tags: ['plugin', pEntry.name],
          targets: { agy: true, claude: false, codex: false, opencode: false },
          targetStatus: { agy: 'active', claude: 'na', codex: 'na', opencode: 'na' },
          fleetSynced: true,
          security,
          metaTokens: tokens.metaTokens,
          bodyTokens: tokens.bodyTokens,
        });
      }
    }
  }

  // 5. Workspace Project Skills (<ws>/.agents/skills/*)
  for (const ws of workspacesList) {
    const wsSkillsDir = path.join(ws, '.agents', 'skills');
    if (!fs.existsSync(wsSkillsDir)) continue;
    const wsName = path.basename(ws);
    for (const sEntry of fs.readdirSync(wsSkillsDir, { withFileTypes: true })) {
      if (!sEntry.isDirectory() || sEntry.name.startsWith('.')) continue;
      const skDir = path.join(wsSkillsDir, sEntry.name);
      const skMd = path.join(skDir, 'SKILL.md');
      if (!fs.existsSync(skMd)) continue;
      const raw = fs.readFileSync(skMd, 'utf8');
      const parsed = parseSkillFrontmatter(raw);
      const tokens = estimateSkillTokens(parsed, raw);
      const security = auditSkillSecurity(skDir);
      items.push({
        id: `workspace:${wsName}:${sEntry.name}`,
        name: sEntry.name,
        origin: 'workspace',
        originLabel: `Workspace (${wsName})`,
        workspacePath: ws,
        description: parsed.description || '',
        slashCommand: !parsed.disableSlashCommand,
        enabled: true,
        protected: false,
        readOnly: true,
        canForkToVault: !vaultNames.has(sEntry.name),
        hasScripts: fs.existsSync(path.join(skDir, 'scripts')),
        files: listSkillRelativeFiles(skDir),
        filePath: skMd,
        dirPath: skDir,
        tags: ['workspace', wsName],
        targets: { agy: true, claude: false, codex: false, opencode: false },
        targetStatus: { agy: 'active', claude: 'na', codex: 'na', opencode: 'na' },
        fleetSynced: false,
        security,
        metaTokens: tokens.metaTokens,
        bodyTokens: tokens.bodyTokens,
      });
    }
  }

  // 6. External Unmanaged CLI Skills (claude, codex, opencode)
  let unmanagedCliCount = 0;
  for (const cli of CLI_TARGET_KEYS) {
    const cliRoot = effectiveCliDirs[cli];
    if (!fs.existsSync(cliRoot)) continue;
    for (const entry of fs.readdirSync(cliRoot, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const skDir = path.join(cliRoot, entry.name);
      const kind = inspectCliTargetEntry(skDir, paths.skillVaultDir);
      if (kind === 'managed_symlink' || kind === 'managed_copy') continue;
      const skMd = path.join(skDir, 'SKILL.md');
      if (!fs.existsSync(skMd)) continue;
      unmanagedCliCount += 1;
      const raw = fs.readFileSync(skMd, 'utf8');
      const parsed = parseSkillFrontmatter(raw);
      const tokens = estimateSkillTokens(parsed, raw);
      const security = auditSkillSecurity(skDir);
      items.push({
        id: `external_cli:${cli}:${entry.name}`,
        name: entry.name,
        origin: 'external_cli',
        originLabel: `Unmanaged (${cli})`,
        cliSource: cli,
        description: parsed.description || '',
        slashCommand: !parsed.disableSlashCommand,
        enabled: true,
        protected: false,
        readOnly: true,
        canAdopt: true,
        hasScripts: fs.existsSync(path.join(skDir, 'scripts')),
        files: listSkillRelativeFiles(skDir),
        filePath: skMd,
        dirPath: skDir,
        tags: ['unmanaged', cli],
        targets: { agy: false, claude: cli === 'claude', codex: cli === 'codex', opencode: cli === 'opencode' },
        targetStatus: {
          agy: 'inactive',
          claude: cli === 'claude' ? 'unmanaged' : 'inactive',
          codex: cli === 'codex' ? 'unmanaged' : 'inactive',
          opencode: cli === 'opencode' ? 'unmanaged' : 'inactive',
        },
        fleetSynced: false,
        security,
        metaTokens: tokens.metaTokens,
        bodyTokens: tokens.bodyTokens,
      });
    }
  }

  // Summary KPIs
  const securityCounts = { safe: 0, warn: 0, blocked: 0 };
  let activeAgyMetaTokens = 0;
  let activeAgyBodyTokens = 0;
  const activeByTarget = { agy: 0, claude: 0, codex: 0, opencode: 0 };
  let vaultCount = 0;
  let fleetSyncedCount = 0;

  for (const it of items) {
    const v = it.security?.verdict || 'safe';
    if (securityCounts[v] !== undefined) securityCounts[v] += 1;
    if (it.origin === 'vault') vaultCount += 1;
    if (it.fleetSynced) fleetSyncedCount += 1;
    if (it.targets?.agy && it.origin !== 'workspace') {
      activeByTarget.agy += 1;
      activeAgyMetaTokens += it.metaTokens || 0;
      activeAgyBodyTokens += it.bodyTokens || 0;
    }
    if (it.origin === 'vault') {
      for (const cli of CLI_TARGET_KEYS) {
        if (it.targets?.[cli]) activeByTarget[cli] += 1;
      }
    }
  }

  return {
    vaultDir: paths.skillVaultDir,
    globalSkillsJsonFile: paths.globalSkillsJsonFile,
    settings: {
      linkMode: registry.settings.linkMode,
      targetPaths: registry.settings.targetPaths,
      effectiveTargetPaths: effectiveCliDirs,
    },
    summary: {
      totalCatalog: items.length,
      vaultCount,
      activeByTarget,
      fleetSyncedCount,
      unmanagedCliCount,
      activeAgyMetaTokens,
      activeAgyBodyTokens,
      rulesBudgetTokens: 20000,
      securityCounts,
    },
    items,
    presets: Object.values(registry.presets || {}),
    workspaceAssignments,
  };
}

// =============================================================================
// External CLIs, Auto-Upgrade, Quota, Cooldowns, Workspaces & Pool 0 Bots
// =============================================================================
const CLI_SPECS = Object.freeze({
  codex: {
    id: 'pool_b',
    cli: 'codex',
    label: 'OpenAI Codex CLI',
    pkg: '@openai/codex',
    nativeUpgradeArgs: null,
    authCommand: 'codex login',
  },
  claude: {
    id: 'pool_c',
    cli: 'claude',
    label: 'Anthropic Claude Code CLI',
    pkg: '@anthropic-ai/claude-code',
    nativeUpgradeArgs: ['update'],
    authCommand: 'claude login',
  },
  opencode: {
    id: 'pool_d',
    cli: 'opencode',
    label: 'OpenCode + DeepSeek (Manual-Only)',
    pkg: 'opencode-ai',
    nativeUpgradeArgs: ['upgrade'],
    authCommand: 'agy-setup-clis --auth',
    manualOnly: true,
  },
});

let cachedClis = null;
let cachedClisAt = 0;
let cachedLatestVersions = null;
let cachedLatestAt = 0;

function buildCliEnv() {
  const existingPath = isWin ? process.env.PATH || process.env.Path || '' : process.env.PATH || '';
  const extraDirs = [
    path.join(USER_HOME, '.local', 'share', 'mise', 'shims'),
    path.join(USER_HOME, '.local', 'bin'),
    path.join(USER_HOME, '.opencode', 'bin'),
    path.join(USER_HOME, '.npm-global', 'bin'),
  ];
  if (isWin) {
    extraDirs.push(
      process.env.APPDATA ? path.join(process.env.APPDATA, 'npm') : path.join(USER_HOME, 'AppData', 'Roaming', 'npm'),
      process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'claude') : null,
      path.join(USER_HOME, '.claude', 'bin')
    );
  }
  const extraPath = [...extraDirs.filter(Boolean), existingPath].filter(Boolean).join(path.delimiter);
  const env = { ...process.env };
  if (isWin) {
    for (const key of Object.keys(env)) {
      if (key.toLowerCase() === 'path') delete env[key];
    }
    env.Path = extraPath;
  } else {
    env.PATH = extraPath;
  }
  return env;
}

function extractSemver(raw) {
  const match = String(raw || '').match(/(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/);
  return match ? match[1] : '';
}

function compareSemver(aRaw, bRaw) {
  const a = extractSemver(aRaw);
  const b = extractSemver(bRaw);
  if (!a || !b) return null;
  const parse = (s) => {
    const [core, pre = ''] = s.split('-');
    const nums = core.split('.').map((n) => Number(n) || 0);
    return { nums: [nums[0] || 0, nums[1] || 0, nums[2] || 0], pre };
  };
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i += 1) {
    if (pa.nums[i] !== pb.nums[i]) return pa.nums[i] < pb.nums[i] ? -1 : 1;
  }
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  return pa.pre < pb.pre ? -1 : 1;
}

function isNpmManagedBinary(binPath) {
  if (!binPath) return false;
  let resolved = binPath;
  try {
    resolved = fs.realpathSync(binPath);
  } catch {}
  const check = `${binPath}\n${resolved}`.replace(/\\/g, '/').toLowerCase();
  if (
    check.includes('/node_modules/') ||
    check.includes('/.npm-global/') ||
    check.includes('/npm-global/') ||
    check.includes('/appdata/roaming/npm/')
  ) {
    return true;
  }
  if (/\.(cmd|bat|ps1)$/i.test(binPath)) {
    let fd = null;
    try {
      fd = fs.openSync(binPath, 'r');
      const buf = Buffer.alloc(2048);
      const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
      const snippet = buf.subarray(0, bytesRead).toString('utf8');
      if (/node_modules[\\/]/i.test(snippet)) return true;
    } catch {} finally {
      if (fd !== null) {
        try {
          fs.closeSync(fd);
        } catch {}
      }
    }
  }
  return false;
}

async function fetchNpmLatestVersion(pkgName, timeoutMs = 4000) {
  if (process.env.AGY_SKIP_CLI_NETWORK_CHECK === '1') return null;
  try {
    const data = await requestJson('GET', `https://registry.npmjs.org/${pkgName}/latest`, '', null, timeoutMs);
    return extractSemver(data?.version) || null;
  } catch {
    return null;
  }
}

async function fetchAllLatestCliVersions(forceRefresh = false) {
  if (process.env.AGY_SKIP_CLI_NETWORK_CHECK === '1') {
    return { codex: null, claude: null, opencode: null };
  }
  if (!forceRefresh && cachedLatestVersions && Date.now() - cachedLatestAt < 60000) {
    return cachedLatestVersions;
  }
  const [codex, claude, opencode] = await Promise.all([
    fetchNpmLatestVersion(CLI_SPECS.codex.pkg),
    fetchNpmLatestVersion(CLI_SPECS.claude.pkg),
    fetchNpmLatestVersion(CLI_SPECS.opencode.pkg),
  ]);
  cachedLatestVersions = { codex, claude, opencode };
  cachedLatestAt = Date.now();
  return cachedLatestVersions;
}

function readLastUpgradeSummary(paths) {
  const res = readJsonSafeNoSymlink(paths.cliUpgradesFile);
  return res.ok && res.data && typeof res.data === 'object' ? res.data : null;
}

const WIN_EXEC_EXTS = ['.exe', '.com', '.cmd', '.bat'];
const WIN_EXEC_RANK = { '.exe': 0, '.com': 1, '.cmd': 2, '.bat': 3 };

function selectWindowsExecutable(candidates, fsExists = fs.existsSync) {
  const list = (Array.isArray(candidates) ? candidates : [])
    .map((c) => String(c || '').trim())
    .filter(Boolean);
  let best = '';
  let bestRank = Number.POSITIVE_INFINITY;
  for (const cand of list) {
    const ext = path.win32.extname(cand).toLowerCase();
    if (Object.prototype.hasOwnProperty.call(WIN_EXEC_RANK, ext) && fsExists(cand)) {
      const rank = WIN_EXEC_RANK[ext];
      if (rank < bestRank) {
        best = cand;
        bestRank = rank;
      }
    }
  }
  if (best) return best;
  for (const cand of list) {
    const ext = path.win32.extname(cand);
    if (ext === '') {
      for (const winExt of WIN_EXEC_EXTS) {
        const expanded = `${cand}${winExt}`;
        if (fsExists(expanded)) return expanded;
      }
    }
  }
  return '';
}

function firstNonEmptyLine(text) {
  return (
    String(text || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find(Boolean) || ''
  );
}

function extractSafeVersionLine(res) {
  const outLine = firstNonEmptyLine(res?.stdout);
  const errLine = firstNonEmptyLine(res?.stderr);
  if (res?.ok) return outLine || errLine;
  const candidate = outLine || errLine;
  if (!candidate) return '';
  if (/^spawn\s+|\b(ENOENT|EINVAL|EACCES)\b/i.test(candidate)) return '';
  return extractSemver(candidate) ? candidate : '';
}

function resolveCliBinary(cmd, env) {
  if (!isWin) {
    const res = execSafeSync('which', [cmd], { env, timeoutMs: 2500 });
    return res.ok ? firstNonEmptyLine(res.stdout) : '';
  }
  const whereRes = execSafeSync('where.exe', [cmd], { env, timeoutMs: 2500 });
  const whereLines = whereRes.ok
    ? whereRes.stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
    : [];
  const fromWhere = selectWindowsExecutable(whereLines);
  if (fromWhere) return fromWhere;

  const fallbackDirs = [
    path.join(USER_HOME, '.local', 'bin'),
    process.env.APPDATA ? path.join(process.env.APPDATA, 'npm') : path.join(USER_HOME, 'AppData', 'Roaming', 'npm'),
    path.join(USER_HOME, '.opencode', 'bin'),
    path.join(USER_HOME, '.npm-global'),
    path.join(USER_HOME, '.npm-global', 'bin'),
    path.join(USER_HOME, '.claude', 'bin'),
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'claude') : null,
  ].filter(Boolean);
  const fallbackCandidates = [];
  for (const dir of fallbackDirs) {
    for (const ext of WIN_EXEC_EXTS) {
      fallbackCandidates.push(path.join(dir, `${cmd}${ext}`));
    }
  }
  return selectWindowsExecutable(fallbackCandidates);
}

async function probeExternalClis(deepAuthCheck = false, options = {}) {
  const includeLatest = options?.includeLatest !== false;
  const refreshLatest = Boolean(options?.refreshLatest);
  if (!deepAuthCheck && !refreshLatest && cachedClis && Date.now() - cachedClisAt < 30000) {
    return cachedClis;
  }
  const env = buildCliEnv();
  const paths = resolvePaths();

  const whichBin = (cmd) => resolveCliBinary(cmd, env);

  const codexBin = whichBin('codex');
  const claudeBin = whichBin('claude');
  const opencodeBin = whichBin('opencode');

  const getVersion = async (bin, args = ['--version']) => {
    if (!bin) return '';
    const r = await execSafeAsync(bin, args, { env, timeoutMs: 4500 });
    return extractSafeVersionLine(r);
  };

  const [codexVer, claudeVer, opencodeVer, latestMap] = await Promise.all([
    getVersion(codexBin),
    getVersion(claudeBin),
    getVersion(opencodeBin),
    includeLatest ? fetchAllLatestCliVersions(refreshLatest) : Promise.resolve({ codex: null, claude: null, opencode: null }),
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

  const buildPoolEntry = (key, bin, rawVer, authStatus) => {
    const spec = CLI_SPECS[key];
    const installedSemver = extractSemver(rawVer);
    const latestVersion = latestMap?.[key] || null;
    const cmp = installedSemver && latestVersion ? compareSemver(installedSemver, latestVersion) : null;
    const entry = {
      id: spec.id,
      cli: spec.cli,
      label: spec.label,
      installed: Boolean(bin),
      path: bin,
      version: rawVer,
      installedSemver,
      latestVersion,
      updateAvailable: cmp !== null ? cmp < 0 : false,
      installMethod: bin ? (spec.nativeUpgradeArgs && !isNpmManagedBinary(bin) ? 'native' : 'npm') : 'missing',
      authStatus,
      authCommand: spec.authCommand,
    };
    if (spec.manualOnly) entry.manualOnly = true;
    return entry;
  };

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
      pool_b: buildPoolEntry('codex', codexBin, codexVer, codexAuth),
      pool_c: buildPoolEntry('claude', claudeBin, claudeVer, claudeAuth),
      pool_d: buildPoolEntry('opencode', opencodeBin, opencodeVer, opencodeAuth),
    },
    lastUpgradeSummary: readLastUpgradeSummary(paths),
  };
  cachedClis = result;
  cachedClisAt = Date.now();
  return result;
}

function ensureWritableNpmPrefixEnv(baseEnv) {
  if (isWin) return baseEnv;
  const npmEnv = { ...baseEnv };
  const prefixRes = execSafeSync('npm', ['config', 'get', 'prefix'], { env: npmEnv, timeoutMs: 3000 });
  const currentPrefix = prefixRes.ok ? prefixRes.stdout.trim() : '';
  let writable = false;
  if (currentPrefix && currentPrefix !== 'undefined') {
    try {
      fs.accessSync(currentPrefix, fs.constants.W_OK);
      writable = true;
    } catch {}
  }
  if (!writable || currentPrefix === '/usr' || currentPrefix === '/usr/local') {
    const userNpmGlobal = path.join(USER_HOME, '.npm-global');
    const userNpmBin = path.join(userNpmGlobal, 'bin');
    try {
      fs.mkdirSync(userNpmBin, { recursive: true });
    } catch {}
    npmEnv.NPM_CONFIG_PREFIX = userNpmGlobal;
    npmEnv.PATH = `${userNpmBin}${path.delimiter}${npmEnv.PATH || ''}`;
  }
  return npmEnv;
}

function acquireCliUpgradeLock(lockFile) {
  fs.mkdirSync(path.dirname(lockFile), { recursive: true });
  const tryCreate = () => {
    const payload = JSON.stringify({ pid: process.pid, startedAt: Date.now() });
    fs.writeFileSync(lockFile, payload, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  };
  try {
    tryCreate();
    return { acquired: true };
  } catch (err) {
    if (!err || err.code !== 'EEXIST') return { acquired: false, reason: err?.message || 'lock_error' };
    try {
      const existing = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
      const ageMs = Date.now() - Number(existing?.startedAt || 0);
      let pidAlive = false;
      if (Number.isInteger(existing?.pid) && existing.pid > 0) {
        try {
          process.kill(existing.pid, 0);
          pidAlive = true;
        } catch {}
      }
      if (!pidAlive || ageMs > 10 * 60 * 1000) {
        fs.unlinkSync(lockFile);
        tryCreate();
        return { acquired: true };
      }
      return { acquired: false, reason: `active_pid_${existing.pid}` };
    } catch {
      try {
        fs.unlinkSync(lockFile);
        tryCreate();
        return { acquired: true };
      } catch {
        return { acquired: false, reason: 'lock_busy' };
      }
    }
  }
}

async function upgradeExternalClis(paths, { targets = ['codex', 'claude', 'opencode'], force = false, quiet = false } = {}) {
  const validTargets = (Array.isArray(targets) && targets.length > 0 ? targets : ['codex', 'claude', 'opencode'])
    .map((t) => String(t || '').trim().toLowerCase())
    .filter((t) => Boolean(CLI_SPECS[t]));

  const lock = acquireCliUpgradeLock(paths.cliUpgradeLockFile);
  if (!lock.acquired) {
    const clis = await probeExternalClis(false);
    return {
      ok: true,
      skippedLock: true,
      reason: lock.reason,
      results: [],
      clis,
      output: `CLI upgrade already active (${lock.reason}); skipped duplicate run.`,
    };
  }

  try {
    cachedClis = null;
    cachedClisAt = 0;
    cachedLatestVersions = null;
    cachedLatestAt = 0;

    const beforeClis = await probeExternalClis(false, { includeLatest: true, refreshLatest: true });
    const env = buildCliEnv();
    const npmEnv = ensureWritableNpmPrefixEnv(env);
    const npmCmd = isWin ? 'npm.cmd' : 'npm';
    const results = [];

    for (const cliKey of validTargets) {
      const spec = CLI_SPECS[cliKey];
      const pool = beforeClis.pools[spec.id];
      const beforeVer = pool?.installedSemver || extractSemver(pool?.version) || '';
      const latestVer = pool?.latestVersion || null;

      if (!pool?.installed || !pool?.path) {
        results.push({
          cli: cliKey,
          status: 'skipped_not_installed',
          method: 'none',
          beforeVersion: '',
          afterVersion: '',
          latestVersion: latestVer,
          ok: true,
          message: `${cliKey} is not installed (run agy-setup-clis --install to install).`,
        });
        continue;
      }

      if (process.env.AGY_SKIP_CLI_NETWORK_CHECK === '1') {
        results.push({
          cli: cliKey,
          status: 'skipped_offline',
          method: 'none',
          beforeVersion: beforeVer,
          afterVersion: beforeVer,
          latestVersion: latestVer,
          ok: true,
          message: 'Network CLI version check disabled (AGY_SKIP_CLI_NETWORK_CHECK=1).',
        });
        continue;
      }

      if (!force && latestVer && beforeVer && !pool.updateAvailable) {
        results.push({
          cli: cliKey,
          status: 'up_to_date',
          method: pool.installMethod,
          beforeVersion: beforeVer,
          afterVersion: beforeVer,
          latestVersion: latestVer,
          ok: true,
          message: `${cliKey} ${beforeVer} is already at @latest (${latestVer}).`,
        });
        continue;
      }

      if (!force && !latestVer && (!spec.nativeUpgradeArgs || isNpmManagedBinary(pool.path))) {
        results.push({
          cli: cliKey,
          status: 'skipped_offline',
          method: pool.installMethod,
          beforeVersion: beforeVer,
          afterVersion: beforeVer,
          latestVersion: null,
          ok: true,
          message: `Registry unreachable for ${cliKey}; keeping ${beforeVer || 'installed'}.`,
        });
        continue;
      }

      const useNative = Boolean(spec.nativeUpgradeArgs && !isNpmManagedBinary(pool.path));
      let execRes;
      let method;
      if (useNative) {
        method = `native:${spec.nativeUpgradeArgs.join(' ')}`;
        execRes = await execSafeAsync(pool.path, spec.nativeUpgradeArgs, { env, timeoutMs: 120000 });
      } else {
        method = `npm:${spec.pkg}@latest`;
        execRes = await execSafeAsync(npmCmd, ['install', '-g', `${spec.pkg}@latest`], {
          env: npmEnv,
          timeoutMs: 120000,
        });
      }

      const resolvedAfterBin = resolveCliBinary(cliKey, env) || pool.path;
      const verAfterRes = await execSafeAsync(resolvedAfterBin, ['--version'], { env, timeoutMs: 4500 });
      const rawAfter = extractSafeVersionLine(verAfterRes);
      const afterVer = extractSemver(rawAfter) || beforeVer;
      const changed = Boolean(beforeVer && afterVer && beforeVer !== afterVer);
      const status = !execRes.ok ? 'failed' : changed ? 'upgraded' : 'up_to_date';
      const detail = [execRes.stdout, execRes.stderr].filter(Boolean).join('\n').trim();
      const lastLine = detail ? detail.split(/\r?\n/).slice(-2).join(' | ') : '';

      results.push({
        cli: cliKey,
        status,
        method,
        beforeVersion: beforeVer,
        afterVersion: afterVer,
        latestVersion: latestVer,
        ok: execRes.ok,
        message: execRes.ok
          ? changed
            ? `${cliKey} upgraded ${beforeVer} -> ${afterVer}`
            : `${cliKey} up to date (${afterVer})`
          : `${cliKey} upgrade failed (${method}): ${lastLine || 'exit ' + execRes.code}`,
      });
    }

    const summary = {
      timestamp: new Date().toISOString(),
      ok: results.every((r) => r.ok !== false),
      quiet: Boolean(quiet),
      results,
    };
    writeJsonAtomicSafe(paths.cliUpgradesFile, summary, 0o600);

    cachedClis = null;
    cachedClisAt = 0;
    const afterClis = await probeExternalClis(false, { includeLatest: true, refreshLatest: false });
    const output = results.map((r) => r.message).join('\n');
    return {
      ok: summary.ok,
      summary,
      results,
      clis: afterClis,
      output,
    };
  } finally {
    try {
      fs.unlinkSync(paths.cliUpgradeLockFile);
    } catch {}
  }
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
    schemaVersion: '2026.12.2',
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

async function runLocalArchSync(paths, { force = false, workspacePath = '', skipCliUpgrade = false } = {}) {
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
    if (skipCliUpgrade) args.push('-SkipCliUpgrade');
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
    if (skipCliUpgrade) args.push('--skip-cli-upgrade');
    if (workspacePath) args.push('--workspace', workspacePath);
  }

  const res = await execSafeAsync(cmd, args, {
    cwd: paths.repoDir,
    timeoutMs: 180000,
    env: {
      ...process.env,
      AGY_SKIP_SELF_MCP_RELOAD: 'agy-orchestrator_agy-orchestrator',
      ...(skipCliUpgrade ? { AGY_SKIP_CLI_UPGRADE: '1' } : {}),
    },
  });
  const daemonJs = path.join(USER_HOME, '.local', 'lib', 'agy-fleet', 'agy-sync-daemon.js');
  if (res.ok && fs.existsSync(daemonJs) && fs.existsSync(paths.fleetSyncFile)) {
    await execSafeAsync(process.execPath, [daemonJs, '--once'], { timeoutMs: 8000 });
  }
  cachedClis = null;
  cachedClisAt = 0;
  cachedLatestVersions = null;
  cachedLatestAt = 0;
  const afterGit = getRepoGitInfo(paths);
  const routing = readRoutingDocument(paths);
  const [daemons, clis] = await Promise.all([probeDaemons(paths), probeExternalClis(false)]);
  return {
    ok: res.ok,
    code: res.code,
    oldCommit: beforeGit.shortHead,
    newCommit: afterGit.shortHead,
    schemaVersion: routing.data?.schema_version || null,
    updatedAt: routing.data?.updated_at || null,
    gatekeeperHealthy: daemons.gatekeeper.healthy,
    lsHealthy: daemons.languageServer.healthy,
    clis,
    output: [res.stdout, res.stderr].filter(Boolean).join('\n').trim(),
  };
}

const MODEL_ID_REGEX = /^[A-Za-z0-9._/-]{2,80}$/;

const CANONICAL_MODEL_CATALOG = Object.freeze({
  pool_a: [
    { value: 'gemini-pro-orchestrator', label: 'Orchestrator (Carbon → Helium)', group: 'T0 Orchestrators' },
    { value: 'gemini-pro-orchestrator-neon', label: 'Orchestrator (Neon → Helium)', group: 'T0 Orchestrators' },
    { value: 'gemini-pro-orchestrator-argon', label: 'Orchestrator (Argon → Helium)', group: 'T0 Orchestrators' },
    { value: 'gemini-helium-low', label: 'Gemini Helium (Low)', group: 'Gemini Helium' },
    { value: 'gemini-helium-medium', label: 'Gemini Helium (Medium)', group: 'Gemini Helium' },
    { value: 'gemini-helium-high', label: 'Gemini Helium (High)', group: 'Gemini Helium' },
    { value: 'gemini-helium-xhigh', label: 'Gemini Helium (XHigh)', group: 'Gemini Helium' },
    { value: 'gemini-4-hydrogen-low', label: 'Gemini 4 Hydrogen (Low)', group: 'Gemini 4 Hydrogen' },
    { value: 'gemini-4-hydrogen-medium', label: 'Gemini 4 Hydrogen (Medium)', group: 'Gemini 4 Hydrogen' },
    { value: 'gemini-4-hydrogen-high', label: 'Gemini 4 Hydrogen (High)', group: 'Gemini 4 Hydrogen' },
    { value: 'gemini-4-hydrogen-xhigh', label: 'Gemini 4 Hydrogen (XHigh)', group: 'Gemini 4 Hydrogen' },
    { value: 'gemini-4-neon-low', label: 'Gemini 4 Neon (Low)', group: 'Gemini 4 Neon' },
    { value: 'gemini-4-neon-medium', label: 'Gemini 4 Neon (Medium)', group: 'Gemini 4 Neon' },
    { value: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)', group: 'Gemini 4 Neon' },
    { value: 'gemini-4-neon-xhigh', label: 'Gemini 4 Neon (XHigh)', group: 'Gemini 4 Neon' },
    { value: 'gemini-4-carbon-low', label: 'Gemini 4 Carbon (Low)', group: 'Gemini 4 Carbon' },
    { value: 'gemini-4-carbon-medium', label: 'Gemini 4 Carbon (Medium)', group: 'Gemini 4 Carbon' },
    { value: 'gemini-4-carbon-high', label: 'Gemini 4 Carbon (High)', group: 'Gemini 4 Carbon' },
    { value: 'gemini-4-carbon-xhigh', label: 'Gemini 4 Carbon (XHigh)', group: 'Gemini 4 Carbon' },
    { value: 'gemini-4-argon-medium', label: 'Gemini 4 Argon (Medium)', group: 'Gemini 4 Argon' },
    { value: 'gemini-4-argon-high', label: 'Gemini 4 Argon (High)', group: 'Gemini 4 Argon' },
    {
      value: 'gemini-3.8-flash-medium',
      label: 'Gemini 3.8 Flash (Medium · Browser-Only)',
      group: 'Browser Subagent Only',
      browserOnly: true,
    },
    {
      value: 'gemini-3.8-flash-low',
      label: 'Gemini 3.8 Flash (Low · Browser-Only)',
      group: 'Browser Subagent Only',
      browserOnly: true,
    },
  ],
  pool_a_plus: [
    { value: 'claude-sonnet-5-5-low', label: 'Claude Sonnet 5.5 (Low · Plus)', group: 'Antigravity Plus' },
    { value: 'claude-sonnet-5-5-medium', label: 'Claude Sonnet 5.5 (Medium · Plus)', group: 'Antigravity Plus' },
    { value: 'claude-sonnet-5-5-high', label: 'Claude Sonnet 5.5 (High · Plus)', group: 'Antigravity Plus' },
    { value: 'claude-opus-5-5-low', label: 'Claude Opus 5.5 (Low · Plus)', group: 'Antigravity Plus' },
    { value: 'claude-opus-5-5-medium', label: 'Claude Opus 5.5 (Medium · Plus)', group: 'Antigravity Plus' },
    { value: 'claude-opus-5-5-high', label: 'Claude Opus 5.5 (High · Plus)', group: 'Antigravity Plus' },
    { value: 'gpt-oss-120b-medium', label: 'GPT-OSS 120B (Medium · Plus)', group: 'Antigravity Plus' },
  ],
  pool_b: [
    { value: 'gpt-6.3-astra', label: 'GPT-6.3 Astra (T3/T4/RCA/R3 · 3x όριο)', group: 'OpenAI Codex Frontier' },
    { value: 'gpt-6.1-sol', label: 'GPT-6.1 Sol (High/XHigh Fallback & R2)', group: 'OpenAI Codex Frontier' },
    { value: 'gpt-6.1-terra', label: 'GPT-6.1 Terra (UI/T2 & R1)', group: 'OpenAI Codex Frontier' },
    { value: 'gpt-6-luna', label: 'GPT-6 Luna (T1 Reserve)', group: 'OpenAI Codex Frontier' },
    { value: 'gpt-reserve', label: 'GPT Reserve (T1 Reserve Fallback)', group: 'OpenAI Codex Frontier' },
  ],
  pool_c: [
    { value: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (Primary T1–T4 & R1/R2)', group: 'Claude Code Models' },
    { value: 'claude-opus-5-5', label: 'Claude Opus 5.5 (Primary R3 & --opus T4/RCA)', group: 'Claude Code Models' },
    { value: 'claude-fable-5-2', label: 'Claude Fable 5.2 (Manual T4+ Tie-Breaker)', group: 'Claude Code Models' },
    { value: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (Fast)', group: 'Claude Code Models' },
    { value: 'sonnet', label: 'sonnet (Latest Sonnet Alias)', group: 'Claude CLI Aliases (Fallback)' },
    { value: 'opus', label: 'opus (Latest Opus Alias)', group: 'Claude CLI Aliases (Fallback)' },
    { value: 'haiku', label: 'haiku (Latest Haiku Alias)', group: 'Claude CLI Aliases (Fallback)' },
  ],
  pool_d: [
    { value: 'deepseek/deepseek-v4-pro', label: 'DeepSeek V4 Pro (Manual Auditor)', group: 'DeepSeek Official API (Manual-Only)' },
    { value: 'deepseek/deepseek-flash', label: 'DeepSeek Flash (Manual Fast)', group: 'DeepSeek Official API (Manual-Only)' },
    {
      value: 'opencode/deepseek-v4.1-flash-free',
      label: 'DeepSeek V4.1 Flash Free (Fallback)',
      group: 'OpenCode Free Fallback (Manual-Only)',
    },
  ],
});

function buildModelCatalog(paths, routingData) {
  const catalog = {
    pool_a: CANONICAL_MODEL_CATALOG.pool_a.map((o) => ({ ...o })),
    pool_a_plus: CANONICAL_MODEL_CATALOG.pool_a_plus.map((o) => ({ ...o })),
    pool_b: CANONICAL_MODEL_CATALOG.pool_b.map((o) => ({ ...o })),
    pool_c: CANONICAL_MODEL_CATALOG.pool_c.map((o) => ({ ...o })),
    pool_d: CANONICAL_MODEL_CATALOG.pool_d.map((o) => ({ ...o })),
  };
  const seen = {
    pool_a: new Set(catalog.pool_a.map((o) => o.value)),
    pool_a_plus: new Set(catalog.pool_a_plus.map((o) => o.value)),
    pool_b: new Set(catalog.pool_b.map((o) => o.value)),
    pool_c: new Set(catalog.pool_c.map((o) => o.value)),
    pool_d: new Set(catalog.pool_d.map((o) => o.value)),
  };

  const addOption = (poolKey, rawVal, label, group) => {
    const val = String(rawVal || '').trim();
    if (!val || !MODEL_ID_REGEX.test(val) || !seen[poolKey] || seen[poolKey].has(val)) return;
    seen[poolKey].add(val);
    const entry = { value: val, label: label || `${val} (Active Config)`, group: group || 'Active Config' };
    if (poolKey === 'pool_a' && /^gemini-3\.8-flash/i.test(val)) {
      entry.browserOnly = true;
    }
    catalog[poolKey].push(entry);
  };

  // Merge locally cached Codex CLI models when present
  const codexCachePath =
    process.env.AGY_CODEX_MODELS_CACHE || path.join(USER_HOME, ['.co', 'dex'].join(''), 'models_cache.json');
  const codexCacheRes = readJsonSafeNoSymlink(codexCachePath);
  if (codexCacheRes.ok && Array.isArray(codexCacheRes.data?.models)) {
    for (const item of codexCacheRes.data.models) {
      const slug = typeof item === 'string' ? item : item?.slug;
      if (typeof slug === 'string' && /^gpt-[0-9a-z.-]+$/i.test(slug.trim())) {
        addOption('pool_b', slug, `${slug.trim()} (Codex Cache)`, 'Codex CLI Cache');
      }
    }
  }

  // Ensure every active model ID in model-routing.json appears in catalog
  if (routingData && typeof routingData === 'object') {
    const pools = routingData.pools || {};
    for (const cfg of Object.values(pools.pool_a?.models || {})) {
      if (!cfg || typeof cfg !== 'object') continue;
      addOption('pool_a', cfg.id, cfg.display_name ? `${cfg.id} — ${cfg.display_name}` : `${cfg.id} (Active)`, 'Active Config');
      addOption('pool_a', cfg.fallback_id, `${cfg.fallback_id} (Active Fallback)`, 'Active Config');
      addOption('pool_a', cfg.escalation_id, `${cfg.escalation_id} (Active Escalation)`, 'Active Config');
    }
    for (const cfg of Object.values(pools.pool_a_plus?.models || {})) {
      if (!cfg || typeof cfg !== 'object') continue;
      addOption('pool_a_plus', cfg.id, `${cfg.id} (Active)`, 'Active Config');
    }
    for (const [tierKey, cfg] of Object.entries(pools.pool_b?.models || {})) {
      if (!cfg || typeof cfg !== 'object') continue;
      if (tierKey === 'review') {
        for (const rc of Object.values(cfg)) {
          addOption('pool_b', rc?.model, `${rc?.model} (Active Review)`, 'Active Config');
        }
      } else {
        addOption('pool_b', cfg.primary, `${cfg.primary} (Active)`, 'Active Config');
        addOption('pool_b', cfg.fallback, `${cfg.fallback} (Active Fallback)`, 'Active Config');
      }
    }
    for (const [tierKey, cfg] of Object.entries(pools.pool_c?.models || {})) {
      if (!cfg || typeof cfg !== 'object') continue;
      if (tierKey === 'review') {
        for (const rc of Object.values(cfg)) {
          addOption('pool_c', rc?.primary, `${rc?.primary} (Active Review)`, 'Active Config');
          addOption('pool_c', rc?.fallback, `${rc?.fallback} (Active Alias)`, 'Active Config');
          addOption('pool_c', rc?.secondary_fallback, `${rc?.secondary_fallback} (Active Fallback)`, 'Active Config');
        }
      } else {
        addOption('pool_c', cfg.primary, `${cfg.primary} (Active)`, 'Active Config');
        addOption('pool_c', cfg.fallback, `${cfg.fallback} (Active Alias)`, 'Active Config');
        addOption('pool_c', cfg.secondary_fallback, `${cfg.secondary_fallback} (Active Fallback)`, 'Active Config');
        addOption('pool_c', cfg.opus_escalation, `${cfg.opus_escalation} (Active Escalation)`, 'Active Config');
      }
    }
    for (const cfg of Object.values(pools.pool_d?.models || {})) {
      if (!cfg || typeof cfg !== 'object') continue;
      addOption('pool_d', cfg.primary, `${cfg.primary} (Active)`, 'Active Config');
      addOption('pool_d', cfg.fallback, `${cfg.fallback} (Active Fallback)`, 'Active Config');
      addOption('pool_d', cfg.free_fallback, `${cfg.free_fallback} (Active Free Fallback)`, 'Active Config');
    }
    for (const rcfg of Object.values(routingData.review_cascades || {})) {
      if (!rcfg || typeof rcfg !== 'object') continue;
      addOption('pool_b', rcfg.pool_b?.model, `${rcfg.pool_b?.model} (Active Review)`, 'Active Config');
      addOption('pool_c', rcfg.pool_c?.model, `${rcfg.pool_c?.model} (Active Review)`, 'Active Config');
      addOption('pool_c', rcfg.pool_c?.fallback, `${rcfg.pool_c?.fallback} (Active Alias)`, 'Active Config');
      addOption('pool_a', rcfg.pool_a_fallback?.model, `${rcfg.pool_a_fallback?.model} (Active Review Fallback)`, 'Active Config');
    }
  }

  return catalog;
}

function validateRoutingModels(cloned) {
  const assertModel = (val, fieldPath, { allowBrowserFlash = false } = {}) => {
    if (val === undefined || val === null || val === '') return;
    if (typeof val !== 'string' || !MODEL_ID_REGEX.test(val.trim())) {
      throw new Error(`Invalid model ID "${val}" at ${fieldPath}. Expected 2-80 chars matching [A-Za-z0-9._/-].`);
    }
    if (!allowBrowserFlash && /^gemini-3\.8-flash/i.test(val.trim())) {
      throw new Error(
        `Policy violation at ${fieldPath}: Gemini 3.8 Flash ("${val}") is STRICTLY BROWSER-ONLY and cannot be assigned outside browser_subagent.`
      );
    }
  };

  const pools = cloned.pools || {};
  for (const [tierKey, cfg] of Object.entries(pools.pool_a?.models || {})) {
    if (!cfg || typeof cfg !== 'object') continue;
    const isBrowserTier = tierKey === 'browser_subagent';
    assertModel(cfg.id, `pools.pool_a.models.${tierKey}.id`, { allowBrowserFlash: isBrowserTier });
    assertModel(cfg.fallback_id, `pools.pool_a.models.${tierKey}.fallback_id`, { allowBrowserFlash: isBrowserTier });
    assertModel(cfg.escalation_id, `pools.pool_a.models.${tierKey}.escalation_id`, { allowBrowserFlash: isBrowserTier });
  }
  for (const [k, cfg] of Object.entries(pools.pool_a_plus?.models || {})) {
    if (cfg && typeof cfg === 'object') {
      assertModel(cfg.id, `pools.pool_a_plus.models.${k}.id`);
    }
  }
  for (const [tierKey, cfg] of Object.entries(pools.pool_b?.models || {})) {
    if (!cfg || typeof cfg !== 'object') continue;
    if (tierKey === 'review') {
      for (const [rk, rc] of Object.entries(cfg)) {
        assertModel(rc?.model, `pools.pool_b.models.review.${rk}.model`);
      }
    } else {
      assertModel(cfg.primary, `pools.pool_b.models.${tierKey}.primary`);
      assertModel(cfg.fallback, `pools.pool_b.models.${tierKey}.fallback`);
    }
  }
  for (const [tierKey, cfg] of Object.entries(pools.pool_c?.models || {})) {
    if (!cfg || typeof cfg !== 'object') continue;
    if (tierKey === 'review') {
      for (const [rk, rc] of Object.entries(cfg)) {
        assertModel(rc?.primary, `pools.pool_c.models.review.${rk}.primary`);
        assertModel(rc?.fallback, `pools.pool_c.models.review.${rk}.fallback`);
        assertModel(rc?.secondary_fallback, `pools.pool_c.models.review.${rk}.secondary_fallback`);
      }
    } else {
      assertModel(cfg.primary, `pools.pool_c.models.${tierKey}.primary`);
      assertModel(cfg.fallback, `pools.pool_c.models.${tierKey}.fallback`);
      assertModel(cfg.secondary_fallback, `pools.pool_c.models.${tierKey}.secondary_fallback`);
      assertModel(cfg.opus_escalation, `pools.pool_c.models.${tierKey}.opus_escalation`);
    }
  }
  for (const [tierKey, cfg] of Object.entries(pools.pool_d?.models || {})) {
    if (!cfg || typeof cfg !== 'object') continue;
    assertModel(cfg.primary, `pools.pool_d.models.${tierKey}.primary`);
    assertModel(cfg.fallback, `pools.pool_d.models.${tierKey}.fallback`);
    assertModel(cfg.free_fallback, `pools.pool_d.models.${tierKey}.free_fallback`);
  }
  for (const [rk, rcfg] of Object.entries(cloned.review_cascades || {})) {
    if (!rcfg || typeof rcfg !== 'object') continue;
    assertModel(rcfg.pool_b?.model, `review_cascades.${rk}.pool_b.model`);
    assertModel(rcfg.pool_c?.model, `review_cascades.${rk}.pool_c.model`);
    assertModel(rcfg.pool_c?.fallback, `review_cascades.${rk}.pool_c.fallback`);
    assertModel(rcfg.pool_a_fallback?.model, `review_cascades.${rk}.pool_a_fallback.model`, { allowBrowserFlash: false });
  }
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
    modelCatalog: buildModelCatalog(paths, routing.data),
    skills: listSkillsState(paths),
    skillsManager: buildSkillsManagerState(paths, workspacesList),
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
  validateRoutingModels(cloned);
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

function buildSkillMarkdown({ name, description, slashCommand = true, body = '' }) {
  const cleanDesc = String(description || '').trim().replace(/\r?\n/g, ' ');
  const lines = [
    '---',
    `name: ${name}`,
    `description: ${JSON.stringify(cleanDesc || `Skill ${name}`)}`,
  ];
  if (slashCommand === false) {
    lines.push('disable-slash-command: true');
  }
  lines.push('---', '');
  const trimmedBody = String(body || '').replace(/^\r?\n+/, '');
  return `${lines.join('\n')}${trimmedBody}\n`;
}

function assertValidVaultSkillName(rawName, { allowExistingCoreConflict = false } = {}) {
  const name = String(rawName || '').trim();
  if (!SKILL_NAME_REGEX.test(name)) {
    throw new Error(`Invalid skill name "${name}". Use lowercase [a-z0-9-] (1-63 chars, starting with [a-z0-9]).`);
  }
  if (!allowExistingCoreConflict && ALLOWED_SKILL_SET.has(name)) {
    throw new Error(`Skill name "${name}" is reserved by Core Orchestrator skills.`);
  }
  return name;
}

function normalizeTags(rawTags) {
  if (!Array.isArray(rawTags)) return [];
  return [...new Set(rawTags.map((t) => String(t || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '')).filter(Boolean))].slice(0, 12);
}

function sanitizeTargetsInput(rawTargets, fallback = false) {
  const out = {};
  for (const t of ALL_TARGET_KEYS) {
    out[t] = typeof rawTargets?.[t] === 'boolean' ? rawTargets[t] : fallback;
  }
  return out;
}

function resolveAllowedSkillDir(paths, registry, args) {
  const effectiveCliDirs = resolveEffectiveCliDirs(paths, registry.settings);
  const workspaces = readWorkspacesList(paths);
  const allowedRoots = [
    paths.skillVaultDir,
    paths.globalSkillsDir,
    path.join(paths.configDir, 'plugins'),
    paths.repoPluginRoot,
    ...Object.values(effectiveCliDirs),
    ...workspaces.map((ws) => path.join(ws, '.agents', 'skills')),
  ].map((p) => path.resolve(p));

  let candidateDir = '';
  if (args?.filePath) {
    candidateDir = path.dirname(path.resolve(String(args.filePath)));
  } else if (args?.dirPath) {
    candidateDir = path.resolve(String(args.dirPath));
  } else if (args?.skillName) {
    const cleanName = String(args.skillName).trim();
    if (!SKILL_NAME_REGEX.test(cleanName)) throw new Error('Invalid skillName.');
    candidateDir = path.join(paths.skillVaultDir, cleanName);
  }
  if (!candidateDir) throw new Error('skillName or filePath is required.');
  const allowed = allowedRoots.some((root) => isPathInside(root, candidateDir));
  if (!allowed) throw new Error('Access denied: path is outside allowed skill roots.');
  const skMd = path.join(candidateDir, 'SKILL.md');
  if (!fs.existsSync(skMd)) throw new Error(`SKILL.md not found in ${candidateDir}`);
  return { skillDir: candidateDir, skillMdPath: skMd };
}

async function handleSkillsManage(paths, args) {
  const action = String(args?.action || '').trim();
  const registry = readVaultRegistry(paths);

  if (action === 'read_content') {
    const { skillDir, skillMdPath } = resolveAllowedSkillDir(paths, registry, args);
    const rawMarkdown = fs.readFileSync(skillMdPath, 'utf8');
    const parsed = parseSkillFrontmatter(rawMarkdown);
    const tokens = estimateSkillTokens(parsed, rawMarkdown);
    const security = auditSkillSecurity(skillDir);
    return {
      ok: true,
      skillDir,
      filePath: skillMdPath,
      rawMarkdown,
      name: parsed.name || path.basename(skillDir),
      description: parsed.description || '',
      slashCommand: !parsed.disableSlashCommand,
      body: parsed.body || '',
      files: listSkillRelativeFiles(skillDir),
      security,
      metaTokens: tokens.metaTokens,
      bodyTokens: tokens.bodyTokens,
    };
  }

  if (action === 'save_settings') {
    const linkMode = ['auto', 'symlink', 'copy'].includes(args?.linkMode) ? args.linkMode : registry.settings.linkMode;
    const incomingPaths = args?.targetPaths && typeof args.targetPaths === 'object' ? args.targetPaths : {};
    for (const cli of CLI_TARGET_KEYS) {
      if (typeof incomingPaths[cli] === 'string') {
        registry.settings.targetPaths[cli] = incomingPaths[cli].trim();
      }
    }
    registry.settings.linkMode = linkMode;
    writeVaultRegistry(paths, registry);
    const rec = reconcileVaultTargets(paths, registry);
    return { ok: true, settings: registry.settings, reconcile: rec };
  }

  if (action === 'create' || action === 'update_content') {
    const skillName = assertValidVaultSkillName(args?.skillName);
    const skDir = path.join(paths.skillVaultDir, skillName);
    const skMd = path.join(skDir, 'SKILL.md');
    const exists = fs.existsSync(skMd);
    if (action === 'create' && exists) {
      throw new Error(`Vault skill "${skillName}" already exists.`);
    }
    if (action === 'update_content' && !exists) {
      throw new Error(`Vault skill "${skillName}" not found.`);
    }

    let nextMarkdown = '';
    if (typeof args?.rawMarkdown === 'string' && args.rawMarkdown.trim()) {
      nextMarkdown = args.rawMarkdown;
    } else {
      nextMarkdown = buildSkillMarkdown({
        name: skillName,
        description: args?.description || '',
        slashCommand: args?.slashCommand !== false,
        body: args?.body || '',
      });
    }

    fs.mkdirSync(skDir, { recursive: true });
    writeTextAtomicSafe(skMd, nextMarkdown, 0o644);
    const security = auditSkillSecurity(skDir);

    const prevItem = registry.items[skillName] || {};
    const riskOverride = Boolean(args?.allowRiskOverride ?? prevItem.riskOverride);
    const blocked = isVaultBlockedForActivation(security, { riskOverride });
    const requestedTargets = args?.targets ? sanitizeTargetsInput(args.targets, false) : prevItem.targets || { agy: true, claude: true, codex: true, opencode: false };

    registry.items[skillName] = {
      ...prevItem,
      tags: args?.tags !== undefined ? normalizeTags(args.tags) : prevItem.tags || [],
      riskOverride: !security.nonOverridable && riskOverride,
      targets: blocked ? { agy: false, claude: false, codex: false, opencode: false } : requestedTargets,
    };
    writeVaultRegistry(paths, registry);
    const rec = reconcileVaultTargets(paths, registry);
    return { ok: true, skillName, blockedBySecurity: blocked, security, reconcile: rec };
  }

  if (action === 'set_targets') {
    const skillName = assertValidVaultSkillName(args?.skillName);
    const skDir = path.join(paths.skillVaultDir, skillName);
    const skMd = path.join(skDir, 'SKILL.md');
    if (!fs.existsSync(skMd)) throw new Error(`Vault skill "${skillName}" not found.`);

    if (typeof args?.slashCommand === 'boolean') {
      updateSlashCommandInSkillMd(skMd, args.slashCommand);
    }
    const security = auditSkillSecurity(skDir);
    const prevItem = registry.items[skillName] || {};
    const riskOverride = !security.nonOverridable && Boolean(args?.allowRiskOverride ?? prevItem.riskOverride);
    const blocked = isVaultBlockedForActivation(security, { riskOverride });

    const nextTargets = {
      agy: typeof args?.targets?.agy === 'boolean' ? args.targets.agy : Boolean(prevItem.targets?.agy),
      claude: typeof args?.targets?.claude === 'boolean' ? args.targets.claude : Boolean(prevItem.targets?.claude),
      codex: typeof args?.targets?.codex === 'boolean' ? args.targets.codex : Boolean(prevItem.targets?.codex),
      opencode: typeof args?.targets?.opencode === 'boolean' ? args.targets.opencode : Boolean(prevItem.targets?.opencode),
    };

    if (blocked && Object.values(nextTargets).some(Boolean)) {
      throw new Error(`Security block (${security.findings[0]?.rule || 'critical'}) prevents activating "${skillName}".`);
    }

    registry.items[skillName] = {
      ...prevItem,
      tags: args?.tags !== undefined ? normalizeTags(args.tags) : prevItem.tags || [],
      riskOverride,
      targets: nextTargets,
    };
    writeVaultRegistry(paths, registry);
    const rec = reconcileVaultTargets(paths, registry);
    return { ok: true, skillName, security, reconcile: rec };
  }

  if (action === 'fork_to_vault') {
    const { skillDir: srcDir } = resolveAllowedSkillDir(paths, registry, args);
    const targetName = assertValidVaultSkillName(args?.targetName || args?.skillName || path.basename(srcDir));
    const destDir = path.join(paths.skillVaultDir, targetName);
    if (fs.existsSync(destDir)) throw new Error(`Vault skill "${targetName}" already exists.`);
    copyDirRecursive(srcDir, destDir);
    // Rewrite frontmatter name to match targetName if needed
    const destMd = path.join(destDir, 'SKILL.md');
    if (fs.existsSync(destMd)) {
      const raw = fs.readFileSync(destMd, 'utf8');
      const updated = raw.replace(/^(---\r?\n[\s\S]*?^name:\s*).+$/m, `$1${targetName}`);
      if (updated !== raw) writeTextAtomicSafe(destMd, updated, 0o644);
    }
    const security = auditSkillSecurity(destDir);
    const blocked = isVaultBlockedForActivation(security, { riskOverride: false });
    registry.items[targetName] = {
      tags: normalizeTags(args?.tags || ['forked']),
      targets: blocked ? { agy: false, claude: false, codex: false, opencode: false } : sanitizeTargetsInput(args?.targets, false),
      riskOverride: false,
    };
    writeVaultRegistry(paths, registry);
    const rec = reconcileVaultTargets(paths, registry);
    return { ok: true, skillName: targetName, security, reconcile: rec };
  }

  if (action === 'adopt') {
    const cli = String(args?.cliSource || '').trim();
    if (!CLI_TARGET_KEYS.includes(cli)) throw new Error(`Invalid cliSource "${cli}".`);
    const effectiveCliDirs = resolveEffectiveCliDirs(paths, registry.settings);
    const skillName = assertValidVaultSkillName(args?.skillName);
    const srcCliDir = path.join(effectiveCliDirs[cli], skillName);
    const kind = inspectCliTargetEntry(srcCliDir, paths.skillVaultDir);
    if (kind !== 'unmanaged') {
      throw new Error(`Skill "${skillName}" in ${cli} is not an unmanaged directory (${kind}).`);
    }
    const destVaultDir = path.join(paths.skillVaultDir, skillName);
    if (fs.existsSync(destVaultDir)) {
      throw new Error(`Vault already contains "${skillName}". Delete or rename before adopting.`);
    }

    copyDirRecursive(srcCliDir, destVaultDir);
    const security = auditSkillSecurity(destVaultDir);
    const blocked = isVaultBlockedForActivation(security, { riskOverride: false });
    const prevTargets = registry.items[skillName]?.targets || {};
    const nextTargets = {
      agy: Boolean(args?.targets?.agy ?? prevTargets.agy ?? false),
      claude: Boolean(args?.targets?.claude ?? prevTargets.claude ?? cli === 'claude'),
      codex: Boolean(args?.targets?.codex ?? prevTargets.codex ?? cli === 'codex'),
      opencode: Boolean(args?.targets?.opencode ?? prevTargets.opencode ?? cli === 'opencode'),
    };

    registry.items[skillName] = {
      ...(registry.items[skillName] || {}),
      tags: normalizeTags(args?.tags || ['adopted', cli]),
      targets: blocked ? { agy: false, claude: false, codex: false, opencode: false } : nextTargets,
      riskOverride: false,
    };
    writeVaultRegistry(paths, registry);
    // Safely replace original unmanaged CLI folder with managed link/copy if safe
    if (!blocked) {
      fs.rmSync(srcCliDir, { recursive: true, force: true });
    }
    const rec = reconcileVaultTargets(paths, registry);
    return { ok: true, skillName, adoptedFrom: cli, blockedBySecurity: blocked, security, reconcile: rec };
  }

  if (action === 'toggle_fleet') {
    const skillName = assertValidVaultSkillName(args?.skillName);
    const srcDir = path.join(paths.skillVaultDir, skillName);
    if (!fs.existsSync(path.join(srcDir, 'SKILL.md'))) throw new Error(`Vault skill "${skillName}" not found.`);
    const enabled = Boolean(args?.fleetEnabled);
    const repoDest = path.join(paths.repoGlobalSkillsDir, skillName);
    const globalDest = path.join(paths.globalSkillsDir, skillName);

    if (enabled) {
      const sec = auditSkillSecurity(srcDir);
      if (sec.verdict === 'blocked') {
        throw new Error(`Refusing Fleet promotion for blocked skill "${skillName}" (${sec.findings[0]?.rule || 'critical'}).`);
      }
      copyDirRecursive(srcDir, repoDest);
      copyDirRecursive(srcDir, globalDest);
    } else {
      if (fs.existsSync(repoDest)) fs.rmSync(repoDest, { recursive: true, force: true });
      if (fs.existsSync(globalDest)) fs.rmSync(globalDest, { recursive: true, force: true });
    }
    return { ok: true, skillName, fleetSynced: enabled };
  }

  if (action === 'delete') {
    const skillName = assertValidVaultSkillName(args?.skillName);
    const srcDir = path.join(paths.skillVaultDir, skillName);
    delete registry.items[skillName];
    writeVaultRegistry(paths, registry);
    // Reconcile targets first so managed symlinks/copies & skills.json entries get cleaned cleanly
    if (fs.existsSync(srcDir)) {
      fs.rmSync(srcDir, { recursive: true, force: true });
    }
    const rec = reconcileVaultTargets(paths, registry);
    if (args?.removeFromFleet) {
      const repoDest = path.join(paths.repoGlobalSkillsDir, skillName);
      const globalDest = path.join(paths.globalSkillsDir, skillName);
      if (fs.existsSync(repoDest)) fs.rmSync(repoDest, { recursive: true, force: true });
      if (fs.existsSync(globalDest)) fs.rmSync(globalDest, { recursive: true, force: true });
    }
    return { ok: true, deleted: skillName, reconcile: rec };
  }

  throw new Error(`Unsupported app_skills_manage action: "${action}"`);
}

function parseImportSource(rawSource, branchOpt = '', subpathOpt = '') {
  const src = String(rawSource || '').trim();
  const branch = String(branchOpt || '').trim();
  const subpath = String(subpathOpt || '').trim().replace(/^\/+|\/+$/g, '');

  if (!src) throw new Error('Source (GitHub repo, HTTPS URL, or local directory) is required.');
  if (src.startsWith('-') || branch.startsWith('-') || /[\x00-\x1f]/.test(src) || /[\x00-\x1f]/.test(branch)) {
    throw new Error('Invalid characters or leading dash in source/branch.');
  }
  if (/^(?:ext::|ssh:\/\/|git:\/\/|file:\/\/)/i.test(src)) {
    throw new Error('Only HTTPS Git URLs, GitHub owner/repo shorthand, or existing local directory paths are permitted.');
  }
  if (subpath.includes('..') || subpath.startsWith('-')) {
    throw new Error('Invalid subpath.');
  }

  // 1. Existing local directory
  const localExpanded = expandHomePath(src);
  if (fs.existsSync(localExpanded) && fs.statSync(localExpanded).isDirectory()) {
    return {
      kind: 'local',
      repoUrl: path.resolve(localExpanded),
      branch,
      subpath,
      filterSkill: '',
    };
  }

  // 2. GitHub full HTTPS URL (including /tree/<branch>/<subpath>)
  if (/^https:\/\//i.test(src)) {
    let parsedUrl;
    try {
      parsedUrl = new URL(src);
    } catch {
      throw new Error(`Invalid HTTPS URL: "${src}"`);
    }
    if (parsedUrl.protocol !== 'https:') throw new Error('Only https:// URLs are allowed.');
    const ghTree = src.match(/^(https:\/\/github\.com\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+?)(?:\.git)?\/tree\/([^/]+)(?:\/(.+))?$/);
    if (ghTree) {
      return {
        kind: 'git',
        repoUrl: `${ghTree[1]}.git`,
        branch: branch || decodeURIComponent(ghTree[2]),
        subpath: subpath || decodeURIComponent(ghTree[3] || '').replace(/^\/+|\/+$/g, ''),
        filterSkill: '',
      };
    }
    return {
      kind: 'git',
      repoUrl: src,
      branch,
      subpath,
      filterSkill: '',
    };
  }

  // 3. GitHub shorthand: owner/repo/tree/branch/subpath | owner/repo@skill | owner/repo
  const ghTreeShort = src.match(/^([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)\/tree\/([^/]+)(?:\/(.+))?$/);
  if (ghTreeShort) {
    return {
      kind: 'git',
      repoUrl: `https://github.com/${ghTreeShort[1]}/${ghTreeShort[2]}.git`,
      branch: branch || ghTreeShort[3],
      subpath: subpath || (ghTreeShort[4] || '').replace(/^\/+|\/+$/g, ''),
      filterSkill: '',
    };
  }

  const ghShort = src.match(/^([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)(?:@([a-z0-9][a-z0-9-]{0,62}))?$/);
  if (ghShort) {
    return {
      kind: 'git',
      repoUrl: `https://github.com/${ghShort[1]}/${ghShort[2]}.git`,
      branch,
      subpath,
      filterSkill: ghShort[3] || '',
    };
  }

  throw new Error(`Unsupported import source "${src}". Use owner/repo, owner/repo@skill, https://... or a local directory path.`);
}

function scanSkillsInRepoRoot(repoRoot, subpath = '', filterSkill = '') {
  const realRepo = fs.realpathSync(repoRoot);
  const searchBase = subpath ? path.resolve(realRepo, subpath) : realRepo;
  if (!fs.existsSync(searchBase) || !isPathInside(realRepo, fs.realpathSync(searchBase))) {
    throw new Error(`Subpath "${subpath}" not found or escapes repository root.`);
  }

  const candidates = [];
  const walk = (dir, depth) => {
    if (depth > 4 || candidates.length >= 60) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    const hasSkillMd = entries.some((e) => e.isFile() && e.name === 'SKILL.md');
    if (hasSkillMd) {
      const skMd = path.join(dir, 'SKILL.md');
      const raw = fs.readFileSync(skMd, 'utf8');
      const parsed = parseSkillFrontmatter(raw);
      const dirName = path.basename(dir).toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/^-+|-+$/g, '');
      const rawFmName = (parsed.name || '').toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/^-+|-+$/g, '');
      const skillName = SKILL_NAME_REGEX.test(rawFmName) ? rawFmName : dirName;
      if (SKILL_NAME_REGEX.test(skillName) && (!filterSkill || skillName === filterSkill)) {
        const tokens = estimateSkillTokens(parsed, raw);
        const security = auditSkillSecurity(dir);
        const relSubpath = path.relative(realRepo, dir).replace(/\\/g, '/') || '.';
        candidates.push({
          name: skillName,
          subpath: relSubpath,
          absDir: dir,
          description: parsed.description || '',
          hasScripts: entries.some((e) => e.isDirectory() && e.name === 'scripts'),
          files: listSkillRelativeFiles(dir),
          metaTokens: tokens.metaTokens,
          bodyTokens: tokens.bodyTokens,
          security,
        });
      }
      return;
    }

    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name === '.git' || entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      try {
        if (!isPathInside(realRepo, fs.realpathSync(full))) continue;
      } catch {
        continue;
      }
      walk(full, depth + 1);
    }
  };

  walk(searchBase, 0);
  return candidates;
}

async function withCheckedOutSource(parsedSource, fn) {
  let checkoutRoot = '';
  let tmpDir = '';
  try {
    if (parsedSource.kind === 'local' && !fs.existsSync(path.join(parsedSource.repoUrl, '.git'))) {
      checkoutRoot = parsedSource.repoUrl;
      return await fn(checkoutRoot, '');
    }

    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-skill-imp-'));
    const cloneArgs = ['clone', '--depth', '1'];
    if (parsedSource.branch) cloneArgs.push('--branch', parsedSource.branch);
    cloneArgs.push('--', parsedSource.repoUrl, tmpDir);

    const res = await execSafeAsync('git', cloneArgs, {
      timeoutMs: 25000,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    });
    if (!res.ok) {
      throw new Error(`git clone failed: ${res.stderr || res.stdout || `exit ${res.code}`}`);
    }
    const shaRes = execSafeSync('git', ['-C', tmpDir, 'rev-parse', '--short=12', 'HEAD'], { timeoutMs: 3000 });
    const commitSha = shaRes.ok ? shaRes.stdout.trim() : '';
    const branchRes = execSafeSync('git', ['-C', tmpDir, 'rev-parse', '--abbrev-ref', 'HEAD'], { timeoutMs: 3000 });
    const resolvedBranch = parsedSource.branch || (branchRes.ok ? branchRes.stdout.trim() : 'main');
    return await fn(tmpDir, commitSha, resolvedBranch);
  } finally {
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
}

async function handleSkillsImport(paths, args) {
  const action = String(args?.action || '').trim();
  const registry = readVaultRegistry(paths);

  if (action === 'discover' || action === 'install') {
    const parsedSource = parseImportSource(args?.source, args?.branch, args?.subpath);
    return withCheckedOutSource(parsedSource, async (repoRoot, commitSha, resolvedBranch) => {
      const found = scanSkillsInRepoRoot(repoRoot, parsedSource.subpath, parsedSource.filterSkill);
      if (action === 'discover') {
        return {
          ok: true,
          source: { ...parsedSource, branch: resolvedBranch || parsedSource.branch, commitSha },
          candidates: found.map(({ absDir, ...rest }) => ({
            ...rest,
            alreadyInVault: fs.existsSync(path.join(paths.skillVaultDir, rest.name, 'SKILL.md')),
          })),
        };
      }

      const selectedSet = Array.isArray(args?.skillNames) && args.skillNames.length > 0 ? new Set(args.skillNames) : null;
      const toInstall = found.filter((c) => (!selectedSet || selectedSet.has(c.name)) && !ALLOWED_SKILL_SET.has(c.name));
      if (toInstall.length === 0) {
        throw new Error('No matching non-core skills selected or found to install.');
      }

      const requestedTargets = sanitizeTargetsInput(args?.targets, false);
      const installed = [];
      for (const cand of toInstall) {
        const destDir = path.join(paths.skillVaultDir, cand.name);
        if (fs.existsSync(destDir)) fs.rmSync(destDir, { recursive: true, force: true });
        copyDirRecursive(cand.absDir, destDir);
        const sec = auditSkillSecurity(destDir);
        const blocked = isVaultBlockedForActivation(sec, { riskOverride: false });
        const prev = registry.items[cand.name] || {};
        registry.items[cand.name] = {
          ...prev,
          tags: prev.tags?.length ? prev.tags : normalizeTags(args?.tags || ['imported']),
          targets: blocked ? { agy: false, claude: false, codex: false, opencode: false } : requestedTargets,
          riskOverride: false,
          gitSource: {
            repoUrl: parsedSource.repoUrl,
            branch: resolvedBranch || parsedSource.branch || 'main',
            subpath: cand.subpath,
            commitSha: commitSha || 'local',
            installedAt: prev.gitSource?.installedAt || new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        };
        installed.push({ name: cand.name, commitSha: commitSha || 'local', blockedBySecurity: blocked, security: sec });
      }

      writeVaultRegistry(paths, registry);
      const rec = reconcileVaultTargets(paths, registry);
      return { ok: true, installed, reconcile: rec };
    });
  }

  if (action === 'update') {
    const targetNames = args?.skillName
      ? [assertValidVaultSkillName(args.skillName)]
      : listVaultSkillDirs(paths.skillVaultDir).filter((n) => Boolean(registry.items[n]?.gitSource?.repoUrl));

    const results = [];
    for (const skName of targetNames) {
      const itemCfg = registry.items[skName];
      const gs = itemCfg?.gitSource;
      if (!gs?.repoUrl) {
        results.push({ skillName: skName, status: 'skipped_no_git', ok: true });
        continue;
      }
      const parsedSource = parseImportSource(gs.repoUrl, gs.branch || '', gs.subpath === '.' ? '' : gs.subpath || '');
      const singleRes = await withCheckedOutSource(parsedSource, async (repoRoot, commitSha) => {
        if (commitSha && gs.commitSha && commitSha === gs.commitSha && !args?.force) {
          return { skillName: skName, status: 'up_to_date', commitSha, ok: true };
        }
        const found = scanSkillsInRepoRoot(repoRoot, parsedSource.subpath, '');
        const match = found.find((c) => c.name === skName) || found[0];
        if (!match) {
          return { skillName: skName, status: 'not_found_upstream', ok: false };
        }
        if (match.security.verdict === 'blocked') {
          return {
            skillName: skName,
            status: 'blocked_by_security',
            ok: false,
            reason: match.security.findings[0]?.rule || 'critical',
          };
        }
        const destDir = path.join(paths.skillVaultDir, skName);
        if (fs.existsSync(destDir)) fs.rmSync(destDir, { recursive: true, force: true });
        copyDirRecursive(match.absDir, destDir);
        itemCfg.gitSource = {
          ...gs,
          commitSha: commitSha || gs.commitSha,
          updatedAt: new Date().toISOString(),
        };
        return {
          skillName: skName,
          status: 'updated',
          beforeSha: gs.commitSha,
          afterSha: commitSha,
          ok: true,
        };
      });
      results.push(singleRes);
    }

    writeVaultRegistry(paths, registry);
    const rec = reconcileVaultTargets(paths, registry);
    return { ok: results.every((r) => r.ok !== false), results, reconcile: rec };
  }

  throw new Error(`Unsupported app_skills_import action: "${action}"`);
}

async function handleSkillsPreset(paths, args) {
  const action = String(args?.action || '').trim();
  const registry = readVaultRegistry(paths);

  if (action === 'save_preset') {
    const id = String(args?.presetId || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]/g, '-')
      .replace(/^-+|-+$/g, '');
    if (!id) throw new Error('Valid presetId is required.');
    const label = String(args?.label || id).trim();
    const description = String(args?.description || '').trim();
    const skills = Array.isArray(args?.skills) ? args.skills.filter((s) => SKILL_NAME_REGEX.test(String(s))) : [];
    const targets = Array.isArray(args?.targets) ? args.targets.filter((t) => ALL_TARGET_KEYS.includes(t)) : ['agy', 'claude', 'codex'];
    registry.presets[id] = { id, label, description, skills, targets };
    writeVaultRegistry(paths, registry);
    return { ok: true, preset: registry.presets[id] };
  }

  if (action === 'delete_preset') {
    const id = String(args?.presetId || '').trim();
    if (!registry.presets[id]) throw new Error(`Preset "${id}" not found.`);
    delete registry.presets[id];
    writeVaultRegistry(paths, registry);
    return { ok: true, deletedPreset: id };
  }

  if (action === 'apply_preset') {
    const id = String(args?.presetId || '').trim();
    const preset = registry.presets[id];
    if (!preset) throw new Error(`Preset "${id}" not found.`);
    const applyTargets = Array.isArray(preset.targets) && preset.targets.length > 0 ? preset.targets : ALL_TARGET_KEYS;
    const explicitSet = new Set(Array.isArray(preset.skills) ? preset.skills : []);
    const matchTags = Array.isArray(preset.matchTags) ? new Set(preset.matchTags) : null;

    for (const skName of listVaultSkillDirs(paths.skillVaultDir)) {
      if (!registry.items[skName]) {
        registry.items[skName] = { tags: [], targets: { agy: false, claude: false, codex: false, opencode: false } };
      }
      const itemCfg = registry.items[skName];
      const sec = auditSkillSecurity(path.join(paths.skillVaultDir, skName));
      const blocked = isVaultBlockedForActivation(sec, itemCfg);
      const shouldEnable =
        !blocked &&
        (explicitSet.size > 0
          ? explicitSet.has(skName)
          : matchTags
          ? (itemCfg.tags || []).some((t) => matchTags.has(t))
          : false);

      const nextTargets = { ...(itemCfg.targets || { agy: false, claude: false, codex: false, opencode: false }) };
      for (const t of applyTargets) {
        nextTargets[t] = shouldEnable;
      }
      itemCfg.targets = nextTargets;
    }

    writeVaultRegistry(paths, registry);
    const rec = reconcileVaultTargets(paths, registry);
    return { ok: true, appliedPreset: id, reconcile: rec };
  }

  if (action === 'set_workspace_skills') {
    const rawWs = String(args?.workspacePath || '').trim();
    if (!rawWs) throw new Error('workspacePath is required.');
    const wsPath = path.resolve(rawWs);
    if (!fs.existsSync(wsPath) || !fs.statSync(wsPath).isDirectory()) {
      throw new Error(`Workspace directory not found: ${wsPath}`);
    }
    const skillNames = Array.isArray(args?.skillNames)
      ? [...new Set(args.skillNames.map((s) => assertValidVaultSkillName(s)))]
      : [];
    const wsSkillsJson = path.join(wsPath, '.agents', 'skills.json');
    fs.mkdirSync(path.join(wsPath, '.agents'), { recursive: true });
    reconcileSkillsJsonFile(wsSkillsJson, paths.skillVaultDir, skillNames);
    return { ok: true, workspacePath: wsPath, skillsJsonPath: wsSkillsJson, skillNames };
  }

  throw new Error(`Unsupported app_skills_preset action: "${action}"`);
}

async function handleSkillsAudit(paths, args) {
  const registry = readVaultRegistry(paths);
  const workspacesList = readWorkspacesList(paths);
  const state = buildSkillsManagerState(paths, workspacesList);
  const targetName = args?.skillName ? String(args.skillName).trim() : '';
  const audited = targetName ? state.items.filter((i) => i.name === targetName) : state.items;

  // Enforce auto-demotion if any vault skill became blocked after external edit
  let demoted = [];
  for (const it of audited) {
    if (it.origin === 'vault' && isVaultBlockedForActivation(it.security, registry.items[it.name])) {
      const cfg = registry.items[it.name];
      if (cfg && Object.values(cfg.targets || {}).some(Boolean)) {
        cfg.targets = { agy: false, claude: false, codex: false, opencode: false };
        demoted.push(it.name);
      }
    }
  }
  if (demoted.length > 0) {
    writeVaultRegistry(paths, registry);
    reconcileVaultTargets(paths, registry);
  }
  return {
    ok: true,
    auditedCount: audited.length,
    demoted,
    summary: state.summary,
    findings: audited.filter((i) => i.security.verdict !== 'safe').map((i) => ({
      id: i.id,
      name: i.name,
      origin: i.origin,
      security: i.security,
    })),
  };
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
      'Run local architecture sync (agy-arch-sync / agy-arch-sync.ps1) and upgrade external frontier CLIs (@latest) on this workstation, probe Language Server & Gatekeeper, and report commit & schema_version.',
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
        skipCliUpgrade: {
          type: 'boolean',
          description: 'Skip automatic external CLI (@latest) upgrades during this sync run.',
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
    description: 'Execute local sync (with optional CLI upgrades), force sync, and/or Fleet SSE broadcast from the UI.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['local', 'force_local', 'fleet_push', 'local_and_fleet'] },
        workspacePath: { type: 'string' },
        skipCliUpgrade: { type: 'boolean' },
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
    description: 'Probe installed versions, npm @latest versions, and authentication readiness of Codex, Claude, and OpenCode CLIs.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: {
        deepAuthCheck: { type: 'boolean' },
        refreshLatest: { type: 'boolean' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'app_upgrade_clis',
    description: 'Upgrade installed external frontier CLIs (codex, claude, opencode) to @latest from the UI.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: {
        targets: {
          type: 'array',
          items: { type: 'string', enum: ['codex', 'claude', 'opencode'] },
        },
        force: { type: 'boolean' },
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
  {
    name: 'app_skills_manage',
    description: 'Create, read, update, fork, adopt, toggle CLI targets, promote to fleet, or delete Vault skills.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['create', 'update_content', 'read_content', 'set_targets', 'adopt', 'fork_to_vault', 'toggle_fleet', 'delete', 'save_settings'],
        },
        skillName: { type: 'string' },
        targetName: { type: 'string' },
        cliSource: { type: 'string', enum: ['claude', 'codex', 'opencode'] },
        filePath: { type: 'string' },
        dirPath: { type: 'string' },
        description: { type: 'string' },
        body: { type: 'string' },
        rawMarkdown: { type: 'string' },
        slashCommand: { type: 'boolean' },
        tags: { type: 'array', items: { type: 'string' } },
        targets: { type: 'object' },
        allowRiskOverride: { type: 'boolean' },
        fleetEnabled: { type: 'boolean' },
        removeFromFleet: { type: 'boolean' },
        linkMode: { type: 'string', enum: ['auto', 'symlink', 'copy'] },
        targetPaths: { type: 'object' },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'app_skills_import',
    description: 'Discover, security-scan, install, or update skills from GitHub, HTTPS git URLs, or local paths.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['discover', 'install', 'update'] },
        source: { type: 'string' },
        branch: { type: 'string' },
        subpath: { type: 'string' },
        skillNames: { type: 'array', items: { type: 'string' } },
        skillName: { type: 'string' },
        targets: { type: 'object' },
        tags: { type: 'array', items: { type: 'string' } },
        force: { type: 'boolean' },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'app_skills_preset',
    description: 'Apply/save/delete skill presets or assign Vault skills to a workspace .agents/skills.json.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['apply_preset', 'save_preset', 'delete_preset', 'set_workspace_skills'] },
        presetId: { type: 'string' },
        label: { type: 'string' },
        description: { type: 'string' },
        skills: { type: 'array', items: { type: 'string' } },
        targets: { type: 'array', items: { type: 'string' } },
        workspacePath: { type: 'string' },
        skillNames: { type: 'array', items: { type: 'string' } },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'app_skills_audit',
    description: 'Run Zero-Trust security scan across all discovered skills and enforce safety locks.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: {
        skillName: { type: 'string' },
      },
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
        skipCliUpgrade: Boolean(args?.skipCliUpgrade),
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
        clis: Object.fromEntries(
          Object.values(state.clis?.pools || {}).map((c) => [
            c.cli,
            {
              installed: c.installed,
              version: c.installedSemver || c.version,
              latestVersion: c.latestVersion,
              updateAvailable: c.updateAvailable,
              authStatus: c.authStatus,
            },
          ])
        ),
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
          skipCliUpgrade: Boolean(args?.skipCliUpgrade),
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
      const refreshLatest = Boolean(args?.refreshLatest || args?.deepAuthCheck);
      const clis = await probeExternalClis(Boolean(args?.deepAuthCheck), { includeLatest: true, refreshLatest });
      const out = { ok: true, clis };
      return { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out };
    }

    if (name === 'app_upgrade_clis') {
      const res = await upgradeExternalClis(paths, {
        targets: args?.targets,
        force: Boolean(args?.force),
        quiet: false,
      });
      const state = await buildFullDashboardState(paths);
      const out = { ...res, state };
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

    if (name === 'app_skills_manage') {
      const res = await handleSkillsManage(paths, args);
      if (args?.action === 'read_content') {
        return { content: [{ type: 'text', text: JSON.stringify(res) }], structuredContent: res };
      }
      const state = await buildFullDashboardState(paths);
      const out = { ...res, state };
      return { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out };
    }

    if (name === 'app_skills_import') {
      const res = await handleSkillsImport(paths, args);
      if (args?.action === 'discover') {
        return { content: [{ type: 'text', text: JSON.stringify(res) }], structuredContent: res };
      }
      const state = await buildFullDashboardState(paths);
      const out = { ...res, state };
      return { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out };
    }

    if (name === 'app_skills_preset') {
      const res = await handleSkillsPreset(paths, args);
      const state = await buildFullDashboardState(paths);
      const out = { ...res, state };
      return { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out };
    }

    if (name === 'app_skills_audit') {
      const res = await handleSkillsAudit(paths, args);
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
// CLI Modes (--apply-skill-toggles, --upgrade-clis) vs Stdio MCP JSON-RPC 2.0 Loop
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
  try {
    reconcileVaultTargets(paths);
  } catch {}
  process.exit(0);
}

if (process.argv.includes('--upgrade-clis')) {
  const quiet = process.argv.includes('--quiet') || process.argv.includes('-q');
  const force = process.argv.includes('--force') || process.argv.includes('-f');
  const detach = process.argv.includes('--detach');
  const jsonOut = process.argv.includes('--json');
  const targetsArg = process.argv.find((a) => a.startsWith('--targets='));
  const targets = targetsArg
    ? targetsArg
        .slice('--targets='.length)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : ['codex', 'claude', 'opencode'];

  if (detach) {
    const childArgs = [__filename, '--upgrade-clis', '--quiet'];
    if (force) childArgs.push('--force');
    if (targetsArg) childArgs.push(targetsArg);
    const child = spawn(process.execPath, childArgs, {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: process.env,
    });
    child.unref();
    process.exit(0);
  }

  (async () => {
    const paths = resolvePaths();
    const res = await upgradeExternalClis(paths, { targets, force, quiet });
    if (jsonOut) {
      process.stdout.write(JSON.stringify(res.summary || res, null, 2) + '\n');
    } else if (!quiet && res.output) {
      for (const line of res.output.split('\n')) {
        process.stdout.write(`  🤖 ${line}\n`);
      }
    }
    process.exit(0);
  })().catch((err) => {
    if (!quiet) process.stderr.write(`  ⚠️  CLI auto-upgrade warning: ${err.message}\n`);
    process.exit(0);
  });
} else if (process.argv.includes('--test-win-cli-helpers')) {
  const assert = require('assert');
  assert.strictEqual(
    selectWindowsExecutable(['C:\\Users\\parda\\.local\\bin\\codex', 'C:\\Users\\parda\\.local\\bin\\codex.cmd'], () => true),
    'C:\\Users\\parda\\.local\\bin\\codex.cmd'
  );
  assert.strictEqual(
    selectWindowsExecutable(['C:\\Users\\parda\\.local\\bin\\claude'], (p) => p.endsWith('.exe')),
    'C:\\Users\\parda\\.local\\bin\\claude.exe'
  );
  assert.strictEqual(
    selectWindowsExecutable(['C:\\Users\\parda\\.local\\bin\\codex'], () => false),
    ''
  );
  const wrapped = wrapWinBatchCommand('C:\\Program Files\\nodejs\\npm.cmd', ['install', '-g', '@openai/codex@latest']);
  assert.deepStrictEqual(wrapped.args, ['/d', '/s', '/c', '""C:\\Program Files\\nodejs\\npm.cmd" install -g @openai/codex@latest"']);
  assert.strictEqual(wrapped.windowsVerbatimArguments, true);
  const wrappedPct = wrapWinBatchCommand('C:\\bin\\tool.cmd', ['%PATH%']);
  assert.strictEqual(wrappedPct.args[3].includes('%%PATH%%'), true);
  assert.throws(() => wrapWinBatchCommand('C:\\bin\\tool.cmd', ['bad\narg']));
  assert.strictEqual(
    extractSafeVersionLine({ ok: false, stdout: '', stderr: 'spawn C:\\Users\\parda\\.local\\bin\\codex ENOENT' }),
    ''
  );
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-win-cmd-test-'));
  try {
    const fakeCmd = path.join(tmpDir, 'codex.cmd');
    fs.writeFileSync(fakeCmd, '@ECHO off\r\n"%~dp0\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n', 'utf8');
    assert.strictEqual(isNpmManagedBinary(fakeCmd), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  process.stdout.write('WIN_CLI_HELPERS_OK\n');
  process.exit(0);
} else {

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
}
