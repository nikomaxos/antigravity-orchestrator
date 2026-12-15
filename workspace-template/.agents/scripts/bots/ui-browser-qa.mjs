#!/usr/bin/env node
// Pool 0 Bot: ui-browser-qa (Mandatory Headless Browser UI & Acceptance Criteria Checker, 0 LLM tokens).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import {
  resolvePaths,
  loadBotsConfig,
  parseArgs,
  execSafeSync,
  execSafeAsync,
  httpGetJson,
  scrubSecrets,
  emitResult,
} from './_bot-lib.mjs';

const startedAt = new Date().toISOString();
const startMs = Date.now();
const paths = resolvePaths();
const args = parseArgs(process.argv.slice(2));
const mode = args.mode || 'verify';

const checks = [];
const criteria = [];
const screenshots = [];
const metrics = {};

function failNow(summary, checkId, detail) {
  checks.push({ id: checkId, status: 'FAIL', detail: scrubSecrets(detail) });
  emitResult({
    ok: false,
    botId: 'ui-browser-qa',
    mode,
    startedAt,
    finishedAt: new Date().toISOString(),
    durationMs: Date.now() - startMs,
    summary,
    checks,
    metrics: { ...metrics, criteria },
    estimatedTokensSaved: 20000,
  });
}

if (mode !== 'verify') {
  failNow(`Unsupported mode "${mode}" (only "verify" is supported).`, 'modeCheck', `Unsupported mode: ${mode}`);
}

const origin = (process.env.QA_UI_ORIGIN || paths.backendBaseUrl || 'http://127.0.0.1:8081').replace(/\/+$/, '');
try {
  const u = new URL(origin);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)) {
    failNow(`Refusing non-local UI origin ${origin}`, 'localOriginGuard', `Non-loopback origin rejected: ${origin}`);
  }
} catch (err) {
  failNow(`Invalid UI origin ${origin}`, 'localOriginGuard', err?.message || 'invalid URL');
}

const aboutRes = await httpGetJson(`${origin}/api/system/about`, { timeoutMs: 5000 });
const envName = String(aboutRes.data?.environment || '').toUpperCase();
if (!aboutRes.ok || envName !== 'STAGING') {
  failNow(
    `Refused UI QA: ${origin}/api/system/about did not confirm STAGING (got "${envName || 'unreachable'}" HTTP ${aboutRes.status}).`,
    'stagingEnvironmentGuard',
    `environment=${envName || 'unreachable'} HTTP=${aboutRes.status}`
  );
}
checks.push({ id: 'stagingEnvironmentGuard', status: 'PASS', detail: `STAGING confirmed at ${origin}` });

function resolveStagingCredentials() {
  const envUser = process.env.QA_ADMIN_USER || process.env.STAGING_USER;
  const envPass = process.env.QA_ADMIN_PASS || process.env.STAGING_PASSWORD;
  if (envUser && envPass) return { username: envUser.trim(), password: envPass };

  const credPath = path.join(paths.repoRoot, '.agents', 'knowledge', '.credentials');
  if (!fs.existsSync(credPath)) return null;
  const lines = fs.readFileSync(credPath, 'utf8').split(/\r?\n/);
  let inStaging = false;
  let username = null;
  let password = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (/^##\s+Staging Admin Panel/i.test(line)) {
      inStaging = true;
      continue;
    }
    if (inStaging && /^##\s+/.test(line)) break;
    if (!inStaging) continue;
    const uMatch = line.match(/Username\s*[:=]\s*(.+)$/i);
    if (uMatch) username = uMatch[1].trim();
    const pMatch = line.match(/Password\s*[:=]\s*(.+)$/i);
    if (pMatch) password = pMatch[1].trim();
  }
  return username && password ? { username, password } : null;
}

const credentials = resolveStagingCredentials();
if (!credentials) {
  failNow(
    'Staging UI credentials unavailable (set QA_ADMIN_USER/QA_ADMIN_PASS or configure Staging Admin Panel in .agents/knowledge/.credentials).',
    'stagingCredentials',
    'Missing credentials'
  );
}

const registryPath = path.join(paths.repoRoot, 'admin-panel', 'qa-specs', 'registry.json');
if (!fs.existsSync(registryPath)) {
  failNow('Missing admin-panel/qa-specs/registry.json', 'registryLoad', `Not found: ${registryPath}`);
}
const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
const pagesMap = registry.pages || {};

// Enforce every admin-panel/src/pages/*.tsx (except *.test.tsx) is registered in registry.json
const pagesDir = path.join(paths.repoRoot, 'admin-panel', 'src', 'pages');
const pageFiles = fs
  .readdirSync(pagesDir)
  .filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx'));
const unregistered = pageFiles.filter((f) => !Object.prototype.hasOwnProperty.call(pagesMap, f));
if (unregistered.length > 0) {
  failNow(
    `Unregistered Admin Panel page(s): ${unregistered.join(', ')}. Register them in admin-panel/qa-specs/registry.json.`,
    'unregisteredPageCheck',
    `Missing in registry.json: ${unregistered.join(', ')}`
  );
}
checks.push({
  id: 'unregisteredPageCheck',
  status: 'PASS',
  detail: `All ${pageFiles.length} Admin Panel pages registered in qa-specs/registry.json`,
});

function collectChangedAdminFiles() {
  const files = new Set();
  const cmds = [
    ['diff', '--name-only', 'HEAD'],
    ['diff', '--cached', '--name-only'],
    ['ls-files', '--others', '--exclude-standard', 'admin-panel/src/'],
  ];
  for (const c of cmds) {
    const r = execSafeSync('git', c, { cwd: paths.repoRoot });
    if (r.ok) {
      for (const line of r.stdout.split(/\r?\n/)) {
        const t = line.trim();
        if (t.startsWith('admin-panel/')) files.add(t);
      }
    }
  }
  if (files.size === 0) {
    const r = execSafeSync('git', ['diff', '--name-only', 'HEAD~1', 'HEAD'], { cwd: paths.repoRoot });
    if (r.ok) {
      for (const line of r.stdout.split(/\r?\n/)) {
        const t = line.trim();
        if (t.startsWith('admin-panel/')) files.add(t);
      }
    }
  }
  return Array.from(files);
}

const changedFiles = args.changed ? collectChangedAdminFiles() : [];
const targetRouteSet = new Set(args.routes || []);
const targetSpecSet = new Set(args.spec ? [args.spec] : []);
const externalSpecSet = new Set();

if (targetRouteSet.size === 0 && targetSpecSet.size === 0) {
  if (args.changed && changedFiles.length > 0) {
    let sharedShellTouched = false;
    for (const file of changedFiles) {
      const base = path.basename(file);
      if (Object.prototype.hasOwnProperty.call(pagesMap, base)) {
        const meta = pagesMap[base];
        if (meta.route) targetRouteSet.add(meta.route);
        for (const sp of meta.specs || []) targetSpecSet.add(sp);
        for (const ext of meta.externalSpecs || []) externalSpecSet.add(ext);
      } else if (
        file.startsWith('admin-panel/src/components/') ||
        file.startsWith('admin-panel/src/context/') ||
        file.startsWith('admin-panel/src/api/') ||
        file.startsWith('admin-panel/src/utils/') ||
        file === 'admin-panel/src/App.tsx'
      ) {
        sharedShellTouched = true;
        if (base === 'PamStepUpModal.tsx' || base === 'pamStepUp.ts' || base === 'client.ts') {
          targetSpecSet.add('iam-pam-freeipa.qa.mjs');
        }
      } else if (file.startsWith('admin-panel/qa-specs/') && file.endsWith('.qa.mjs')) {
        targetSpecSet.add(base);
      }
    }
    if (sharedShellTouched || targetRouteSet.size === 0) {
      targetRouteSet.add('/dashboard');
      targetRouteSet.add('/login');
    }
  } else {
    targetRouteSet.add('/dashboard');
    targetRouteSet.add('/login');
  }
}

const targetRoutes = Array.from(targetRouteSet);
const targetSpecs = Array.from(targetSpecSet);
metrics.origin = origin;
metrics.changedFilesCount = changedFiles.length;
metrics.targetRoutes = targetRoutes;
metrics.targetSpecs = targetSpecs;

// Load Puppeteer from admin-panel/node_modules
const requireFromPanel = createRequire(path.join(paths.repoRoot, 'admin-panel', 'package.json'));
const puppeteer = requireFromPanel('puppeteer');

const executablePath =
  process.env.PUPPETEER_EXECUTABLE_PATH ||
  (fs.existsSync('/usr/bin/google-chrome')
    ? '/usr/bin/google-chrome'
    : fs.existsSync('/usr/bin/chromium')
      ? '/usr/bin/chromium'
      : undefined);

const botConfig = loadBotsConfig(paths.botsConfigFile).bots['ui-browser-qa'] || {};
const viewports = (botConfig.viewports || ['1280x720', '1366x768', '1440x900']).map((vp) => {
  const [w, h] = String(vp).split('x').map((n) => Number(n));
  return { label: vp, width: w || 1366, height: h || 768 };
});
const themes = botConfig.themes || ['light', 'dark'];

const artifactsDir = path.join(paths.repoRoot, '.agent-reports', 'ui-qa-screenshots');
fs.mkdirSync(artifactsDir, { recursive: true });

let browser;
try {
  browser = await puppeteer.launch({
    headless: true,
    executablePath,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });

  // 1. Login via real /api/auth/login inside browser context to verify auth works & seed token
  const authPage = await browser.newPage();
  await authPage.setViewport({ width: 1366, height: 768 });
  await authPage.goto(`${origin}/login`, { waitUntil: 'networkidle2', timeout: 25000 });
  await authPage.waitForSelector('#username', { timeout: 10000 });
  await authPage.type('#username', credentials.username);
  await authPage.type('#password', credentials.password);
  await Promise.all([
    authPage.click('#login-btn'),
    authPage.waitForFunction(() => !!localStorage.getItem('jwt'), { timeout: 20000 }),
  ]);
  const authSnapshot = await authPage.evaluate(() => ({
    jwt: localStorage.getItem('jwt'),
    username: localStorage.getItem('username'),
    role: localStorage.getItem('role'),
    email: localStorage.getItem('email'),
    fullName: localStorage.getItem('fullName'),
    timezone: localStorage.getItem('timezone'),
  }));
  await authPage.close();
  checks.push({
    id: 'stagingUiLogin',
    status: authSnapshot.jwt ? 'PASS' : 'FAIL',
    detail: `Logged in as ${authSnapshot.username || credentials.username} (role=${authSnapshot.role || 'unknown'})`,
  });

  // 2. Universal UI Baseline across routes x viewports x themes
  let baselineErrors = 0;
  for (const route of targetRoutes) {
    const matchedMeta = Object.values(pagesMap).find((m) => m.route === route) || {};
    const isPublic = matchedMeta.public === true;
    const isFieldExempt = matchedMeta.fieldHelpExempt === true;
    const isPageHelpExempt = matchedMeta.pageHelpExempt === true;

    for (const theme of themes) {
      for (const vp of viewports) {
        const page = await browser.newPage();
        const pageErrors = [];
        const http5xx = [];
        page.on('pageerror', (err) => pageErrors.push(err.message));
        page.on('response', (res) => {
          if (res.status() >= 500 && res.url().includes('/api/')) {
            http5xx.push(`${res.status()} ${new URL(res.url()).pathname}`);
          }
        });

        await page.setViewport({ width: vp.width, height: vp.height });
        await page.evaluateOnNewDocument(
          (snap, thm, pub) => {
            localStorage.setItem('themePreference', thm);
            localStorage.setItem('pushPromptDismissed', String(Date.now()));
            if (!pub && snap.jwt) {
              localStorage.setItem('jwt', snap.jwt);
              if (snap.username) localStorage.setItem('username', snap.username);
              if (snap.role) localStorage.setItem('role', snap.role);
              if (snap.email) localStorage.setItem('email', snap.email);
              if (snap.fullName) localStorage.setItem('fullName', snap.fullName);
              if (snap.timezone) localStorage.setItem('timezone', snap.timezone);
            } else if (pub) {
              localStorage.removeItem('jwt');
              localStorage.removeItem('username');
              localStorage.removeItem('role');
            }
          },
          authSnapshot,
          theme,
          isPublic
        );

        await page.goto(`${origin}${route}`, { waitUntil: 'networkidle2', timeout: 25000 });
        await page.waitForSelector('#root', { timeout: 10000 });
        await new Promise((r) => setTimeout(r, 350));

        const domCheck = await page.evaluate(
          (expectPageHelp, expectNoFieldHelp) => {
            const rootText = (document.getElementById('root')?.innerText || '').trim();
            const scrollWidth = document.documentElement.scrollWidth;
            const clientWidth = document.documentElement.clientWidth;
            const pageHelpBtn = document.querySelector('[data-testid="page-help-button"]');
            const fieldTriggers = Array.from(document.querySelectorAll('[data-testid="field-help-trigger"]'));
            const visibleTriggerIdx = fieldTriggers.findIndex((el) => {
              const r = el.getBoundingClientRect();
              return r.width > 0 && r.height > 0;
            });
            return {
              rootLength: rootText.length,
              overflowPx: scrollWidth - clientWidth,
              hasPageHelp: !!pageHelpBtn && pageHelpBtn.getBoundingClientRect().width > 0,
              fieldHelpCount: fieldTriggers.length,
              visibleTriggerIdx,
              expectPageHelp,
              expectNoFieldHelp,
            };
          },
          !isPageHelpExempt,
          isFieldExempt
        );

        let tooltipOpaque = true;
        if (!isFieldExempt && domCheck.visibleTriggerIdx >= 0 && vp.label === '1440x900') {
          await page.evaluate((idx) => {
            const els = document.querySelectorAll('[data-testid="field-help-trigger"]');
            els[idx]?.click();
          }, domCheck.visibleTriggerIdx);
          await new Promise((r) => setTimeout(r, 150));
          tooltipOpaque = await page.evaluate(() => {
            const tip = document.querySelector('[role="tooltip"]');
            if (!tip) return false;
            return getComputedStyle(tip).opacity === '1';
          });
        }

        const issues = [];
        if (pageErrors.length > 0) issues.push(`pageerror=${pageErrors.join(' | ')}`);
        if (http5xx.length > 0) issues.push(`5xx=${http5xx.join(', ')}`);
        if (domCheck.rootLength < 20) issues.push('blank root render');
        if (domCheck.overflowPx > 2) issues.push(`horizontal overflow +${domCheck.overflowPx}px`);
        if (domCheck.expectPageHelp && !domCheck.hasPageHelp) issues.push('missing visible PageHelpButton');
        if (domCheck.expectNoFieldHelp && domCheck.fieldHelpCount > 0) {
          issues.push(`unexpected FieldHelpTooltip triggers (${domCheck.fieldHelpCount}) on exempt page`);
        }
        if (!tooltipOpaque) issues.push('FieldHelpTooltip portal did not render with opacity=1');

        if (vp.label === '1440x900') {
          const safeSlug = route.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'root';
          const shotPath = path.join(artifactsDir, `${safeSlug}-${theme}-1440x900.png`);
          await page.screenshot({ path: shotPath, fullPage: true });
          screenshots.push(path.relative(paths.repoRoot, shotPath));
        }

        if (issues.length > 0) baselineErrors += 1;
        checks.push({
          id: `uiBaseline:${route}:${theme}:${vp.label}`,
          status: issues.length === 0 ? 'PASS' : 'FAIL',
          detail: issues.length === 0 ? `OK (root=${domCheck.rootLength}ch, overflow=${domCheck.overflowPx}px)` : issues.join('; '),
        });
        await page.close();
      }
    }
  }

  // 3. Execute matched feature acceptance specs
  for (const specName of targetSpecs) {
    const specPath = path.join(paths.repoRoot, 'admin-panel', 'qa-specs', specName);
    if (!fs.existsSync(specPath)) {
      checks.push({ id: `spec:${specName}`, status: 'FAIL', detail: `Spec file missing: ${specPath}` });
      continue;
    }
    try {
      const mod = await import(pathToFileURL(specPath).href);
      if (typeof mod.runSpec !== 'function') {
        checks.push({ id: `spec:${specName}`, status: 'FAIL', detail: 'Missing exported runSpec(ctx) function' });
        continue;
      }
      const specResult = await mod.runSpec({
        browser,
        origin,
        credentials,
        artifactsDir,
        repoRoot: paths.repoRoot,
      });
      const specCriteria = Array.isArray(specResult?.criteria) ? specResult.criteria : [];
      for (const c of specCriteria) criteria.push(c);
      for (const s of specResult?.screenshots || []) screenshots.push(s);
      const specFail = specCriteria.filter((c) => c.status !== 'PASS').length;
      checks.push({
        id: `spec:${specName}`,
        status: specFail === 0 && specCriteria.length > 0 ? 'PASS' : 'FAIL',
        detail: `${specCriteria.filter((c) => c.status === 'PASS').length}/${specCriteria.length} acceptance criteria passed`,
      });
    } catch (err) {
      checks.push({
        id: `spec:${specName}`,
        status: 'FAIL',
        detail: scrubSecrets(err?.stack || err?.message || 'Spec execution threw error'),
      });
    }
  }

  // 4. Execute legacy/external UI specs when relevant pages change
  for (const extRel of externalSpecSet) {
    const extPath = path.join(paths.repoRoot, extRel);
    if (fs.existsSync(extPath)) {
      const res = await execSafeAsync('node', [extPath], {
        cwd: paths.repoRoot,
        timeoutMs: 90000,
        env: { ...process.env, PORTS_QA_URL: origin },
      });
      checks.push({
        id: `externalSpec:${extRel}`,
        status: res.ok ? 'PASS' : 'FAIL',
        detail: scrubSecrets((res.stdout || res.stderr || '').trim().split(/\r?\n/).pop() || (res.ok ? 'PASS' : `exit=${res.code}`)),
      });
    }
  }
} finally {
  if (browser) await browser.close();
}

const headRes = execSafeSync('git', ['rev-parse', 'HEAD'], { cwd: paths.repoRoot });
const wtRes = execSafeSync('bash', ['-c', 'source .agents/scripts/codex-lib.sh && codex_code_worktree_hash'], { cwd: paths.repoRoot });
const failCount = checks.filter((c) => c.status === 'FAIL').length;
const passCount = checks.filter((c) => c.status === 'PASS').length;

const report = {
  ok: failCount === 0,
  tested_head: headRes.ok ? headRes.stdout.trim() : 'unknown',
  worktree_hash: wtRes.ok ? wtRes.stdout.trim() : 'unknown',
  timestamp: new Date().toISOString(),
  origin,
  targetRoutes,
  targetSpecs,
  checks,
  criteria,
  screenshots,
};
fs.mkdirSync(path.join(paths.repoRoot, '.agent-reports'), { recursive: true });
fs.writeFileSync(path.join(paths.repoRoot, '.agent-reports', 'ui-browser-qa.json'), JSON.stringify(report, null, 2));

metrics.screenshots = screenshots;
metrics.criteria = criteria;
metrics.reportFile = '.agent-reports/ui-browser-qa.json';

emitResult({
  ok: failCount === 0,
  botId: 'ui-browser-qa',
  mode,
  startedAt,
  finishedAt: new Date().toISOString(),
  durationMs: Date.now() - startMs,
  summary: `${passCount} PASS, 0 WARN, ${failCount} FAIL`,
  checks,
  metrics,
  estimatedTokensSaved: 20000,
});
