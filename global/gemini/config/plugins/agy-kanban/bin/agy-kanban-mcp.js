#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const https = require('https');
const { URL } = require('url');

const isWin = process.platform === 'win32';
const USER_HOME =
  process.env.HOME || os.homedir() || (isWin ? process.env.USERPROFILE || 'C:\\Users\\Default' : '/home/nick');
const GEMINI_CONFIG_DIR = path.join(USER_HOME, '.gemini', 'config');
const APP_URI = 'ui://agy-kanban/board.html';

const INLINE_AND_PANE_META = {
  ui: { resourceUri: APP_URI },
  'com.google.antigravity/ui': {
    entrypoints: [
      { type: 'aux_pane', title: 'AGY Kanban' },
      { type: 'global', title: 'AGY Kanban' },
    ],
  },
};

const APP_ONLY_META = {
  ui: { visibility: ['app'] },
};

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

function loadAuthToken() {
  if (process.env.AGY_KANBAN_TOKEN) return process.env.AGY_KANBAN_TOKEN.trim();
  const kanbanCfg = readJsonSafe(path.join(GEMINI_CONFIG_DIR, 'agy-kanban.json'));
  if (kanbanCfg?.token) return String(kanbanCfg.token).trim();
  const fleetCfg = readJsonSafe(process.env.AGY_FLEET_SYNC_FILE || path.join(GEMINI_CONFIG_DIR, 'fleet-sync.json'));
  if (fleetCfg?.fleetToken) return String(fleetCfg.fleetToken).trim();
  const hubCfg = readJsonSafe(path.join(USER_HOME, '.config', 'agy-fleet', 'hub-config.json'));
  if (hubCfg?.fleetToken) return String(hubCfg.fleetToken).trim();
  return '';
}

let cachedBaseUrl = null;

function probeUrl(urlStr, timeoutMs = 600) {
  return new Promise((resolve) => {
    try {
      const target = new URL(urlStr);
      const client = target.protocol === 'https:' ? https : http;
      const req = client.request(
        {
          hostname: target.hostname,
          port: target.port || (target.protocol === 'https:' ? 443 : 80),
          path: '/api/health',
          method: 'GET',
          timeout: timeoutMs,
        },
        (res) => {
          res.resume();
          resolve(res.statusCode >= 200 && res.statusCode < 400);
        }
      );
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
      req.on('error', () => resolve(false));
      req.end();
    } catch {
      resolve(false);
    }
  });
}

async function resolveBaseUrl() {
  if (process.env.AGY_KANBAN_URL) return process.env.AGY_KANBAN_URL.replace(/\/+$/, '');
  const kanbanCfg = readJsonSafe(path.join(GEMINI_CONFIG_DIR, 'agy-kanban.json'));
  if (kanbanCfg?.url) return String(kanbanCfg.url).replace(/\/+$/, '');
  if (cachedBaseUrl) return cachedBaseUrl;
  const localOk = await probeUrl('http://127.0.0.1:18110', 450);
  cachedBaseUrl = localOk ? 'http://127.0.0.1:18110' : 'https://kanban.globalnetservices.net';
  return cachedBaseUrl;
}

function httpJson(method, urlStr, token, bodyObj = null, extraHeaders = {}, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const target = new URL(urlStr);
    const client = target.protocol === 'https:' ? https : http;
    const payload = bodyObj !== null && bodyObj !== undefined ? JSON.stringify(bodyObj) : null;
    const headers = {
      Accept: 'application/json',
      ...extraHeaders,
    };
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
          let parsed = {};
          try {
            parsed = raw ? JSON.parse(raw) : {};
          } catch {
            return reject(new Error(`Invalid JSON (HTTP ${res.statusCode})`));
          }
          if (res.statusCode >= 400) {
            return reject(new Error(parsed.error || `HTTP ${res.statusCode}`));
          }
          resolve(parsed);
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      reject(new Error(`Request timed out: ${urlStr}`));
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function kanbanApi(method, apiPath, bodyObj = null) {
  const baseUrl = await resolveBaseUrl();
  const token = loadAuthToken();
  return httpJson(method, `${baseUrl}${apiPath}`, token, bodyObj);
}

const ENRICH_MODEL_CANDIDATES = {
  'gemini-4-carbon-high': ['gemini-4-carbon-high', 'pro'],
  'gemini-4-neon-high': ['gemini-4-neon-high', 'gemini-4-carbon-high', 'pro'],
  'claude-opus-5-5-high': ['claude-opus-5-5-high', 'claude-sonnet-5-5-high', 'pro'],
  'claude-sonnet-5-5-high': ['claude-sonnet-5-5-high', 'pro'],
};

async function createAntigravityConversation({ title, prompt, tags = ['agy-kanban'], model = 'pro' }) {
  const lsAddr = process.env.ANTIGRAVITY_LS_ADDRESS;
  const csrf = process.env.ANTIGRAVITY_CSRF_TOKEN;
  if (!lsAddr || !csrf) return null;

  const baseCandidates = ENRICH_MODEL_CANDIDATES[model] || [model, 'pro'];
  const candidates = [];
  for (const m of baseCandidates) {
    if (m && !candidates.includes(m)) candidates.push(m);
  }
  const projectModes = process.env.ANTIGRAVITY_PROJECT_ID
    ? [process.env.ANTIGRAVITY_PROJECT_ID, null]
    : [null];

  for (const candidateModel of candidates) {
    for (const projId of projectModes) {
      const body = {
        title,
        model: candidateModel,
        tags,
        prompt: [{ text: prompt }],
      };
      if (projId) {
        body.projectId = projId;
      }
      try {
        const res = await httpJson(
          'POST',
          `http://${lsAddr}/product.v1.ConversationService/CreateConversation`,
          null,
          body,
          {
            'Connect-Protocol-Version': '1',
            'x-antigravity-csrf-token': csrf,
          },
          10000
        );
        const convId = res?.conversation?.id || res?.conversation?.conversationId || null;
        if (convId) return convId;
      } catch {
        // Try next projectId mode or fallback model candidate
      }
    }
  }
  return null;
}

function readAppHtml() {
  if (process.env.AGY_KANBAN_APP_HTML && fs.existsSync(process.env.AGY_KANBAN_APP_HTML)) {
    return fs.readFileSync(process.env.AGY_KANBAN_APP_HTML, 'utf8');
  }
  const candidates = [
    path.resolve(__dirname, '..', 'ui', 'board.html'),
    path.resolve(__dirname, '..', 'ui', 'mcp.html'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8');
  }
  return '<!doctype html><html><body><h3>AGY Kanban UI bundle missing</h3></body></html>';
}

const TOOLS = [
  {
    name: 'kanban_open_board',
    title: 'AGY Kanban',
    description: 'Open the interactive AGY Kanban board in Antigravity (side pane, sidebar, or inline) and return live summary counts.',
    _meta: INLINE_AND_PANE_META,
    inputSchema: {
      type: 'object',
      properties: {
        projectKey: { type: 'string', description: 'Optional project key filter (e.g. MA, SMPP, LOGOS, DEVBOX).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'kanban_upsert_from_chat',
    description:
      'Idempotently create or update a Kanban feature/bugfix card from the current Antigravity chat conversation. Never duplicates cards for the same conversationId.',
    inputSchema: {
      type: 'object',
      properties: {
        projectKey: { type: 'string', description: 'Project key (MA, SMPP, LOGOS, ORCH, DEVBOX, SS7, GEN).' },
        workspacePath: { type: 'string', description: 'Workspace directory path for automatic project resolution.' },
        conversationId: { type: 'string', description: 'Current Antigravity conversation ID ($ANTIGRAVITY_CONVERSATION_ID).' },
        code: { type: 'string', description: 'Existing card code if known (e.g. MA-12).' },
        title: { type: 'string', description: 'Concise feature/bugfix title.' },
        description: { type: 'string', description: 'Technical context or user requirement.' },
        type: { type: 'string', enum: ['story', 'feature', 'bug', 'idea', 'chore'] },
        status: { type: 'string', enum: ['ideas', 'todo', 'ready', 'in_progress', 'in_review', 'done', 'archived'] },
        priority: { type: 'string', enum: ['P0', 'P1', 'P2', 'P3'] },
        labels: { type: 'array', items: { type: 'string' } },
        acceptanceCriteria: { type: 'array', items: { type: 'string' } },
        implementationSummary: { type: 'string' },
        gitCommits: { type: 'array', items: { type: 'string' } },
        separateCard: { type: 'boolean', description: 'Set true when intentionally capturing a separate card in the same conversation.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'kanban_capture_idea',
    description: 'Quickly capture a side idea mentioned during chat into the Ideas column without interrupting current work.',
    inputSchema: {
      type: 'object',
      properties: {
        projectKey: { type: 'string', description: 'Project key (defaults to workspace match or GEN).' },
        workspacePath: { type: 'string' },
        conversationId: { type: 'string' },
        title: { type: 'string' },
        description: { type: 'string' },
        priority: { type: 'string', enum: ['P0', 'P1', 'P2', 'P3'] },
        labels: { type: 'array', items: { type: 'string' } },
      },
      required: ['title'],
      additionalProperties: false,
    },
  },
  {
    name: 'kanban_update_card',
    description: 'Update an existing Kanban card status, acceptance criteria, implementation summary, git commits, or linked conversations.',
    inputSchema: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'Card code (e.g. MA-12) or card ID.' },
        status: { type: 'string', enum: ['ideas', 'todo', 'ready', 'in_progress', 'in_review', 'done', 'archived'] },
        type: { type: 'string', enum: ['story', 'feature', 'bug', 'idea', 'chore'] },
        title: { type: 'string' },
        description: { type: 'string' },
        priority: { type: 'string', enum: ['P0', 'P1', 'P2', 'P3'] },
        labels: { type: 'array', items: { type: 'string' } },
        acceptanceCriteria: { type: 'array', items: { type: 'string' } },
        user_story_role: { type: 'string' },
        user_story_want: { type: 'string' },
        user_story_so_that: { type: 'string' },
        dispatch_state: { type: 'string', enum: ['idle', 'queued', 'dispatched', 'running', 'completed', 'failed'] },
        implementationSummary: { type: 'string' },
        gitCommits: { type: 'array', items: { type: 'string' } },
        appendConversationId: { type: 'string' },
        comment: { type: 'string', description: 'Optional progress note added as a card comment.' },
      },
      required: ['code'],
      additionalProperties: false,
    },
  },
  {
    name: 'kanban_list_cards',
    description: 'List Kanban cards filtered by project, status, priority, or search query.',
    inputSchema: {
      type: 'object',
      properties: {
        projectKey: { type: 'string' },
        status: { type: 'string' },
        priority: { type: 'string' },
        q: { type: 'string' },
        includeArchived: { type: 'boolean' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'kanban_get_card',
    description: 'Fetch full details, acceptance criteria, comments, and event history for a Kanban card.',
    inputSchema: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'Card code (e.g. MA-12) or card ID.' },
      },
      required: ['code'],
      additionalProperties: false,
    },
  },
  // App-only UI tools
  {
    name: 'app_load_state',
    description: 'Load projects and cards for the MCP App UI.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: {
        projectKey: { type: 'string' },
        includeArchived: { type: 'boolean' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'app_get_card_detail',
    description: 'Load card comments and events for the MCP App UI.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: { code: { type: 'string' } },
      required: ['code'],
      additionalProperties: false,
    },
  },
  {
    name: 'app_save_card',
    description: 'Create or update a card from the MCP App UI.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: {
        code: { type: 'string' },
        payload: { type: 'object' },
      },
      required: ['payload'],
      additionalProperties: false,
    },
  },
  {
    name: 'app_move_card',
    description: 'Move a card between columns from the MCP App UI.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: {
        code: { type: 'string' },
        status: { type: 'string' },
        comment: { type: 'string' },
      },
      required: ['code', 'status'],
      additionalProperties: false,
    },
  },
  {
    name: 'app_add_comment',
    description: 'Add a comment from the MCP App UI.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: {
        code: { type: 'string' },
        body: { type: 'string' },
      },
      required: ['code', 'body'],
      additionalProperties: false,
    },
  },
  {
    name: 'app_import_stories',
    description: 'Preview or commit User Story import from the MCP App UI.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: {
        projectKey: { type: 'string' },
        format: { type: 'string' },
        content: { type: 'string' },
        stories: { type: 'array' },
        defaultStatus: { type: 'string' },
        preview: { type: 'boolean' },
      },
      required: ['projectKey'],
      additionalProperties: false,
    },
  },
  {
    name: 'app_toggle_autopilot',
    description: 'Toggle Auto-Pilot on a project from the MCP App UI.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: {
        projectKey: { type: 'string' },
        enabled: { type: 'boolean' },
        maxWip: { type: 'number' },
      },
      required: ['projectKey', 'enabled'],
      additionalProperties: false,
    },
  },
  {
    name: 'app_dispatch_card',
    description: 'Dispatch a card for implementation from the MCP App UI.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: {
        code: { type: 'string' },
        preferServerSpawn: { type: 'boolean' },
      },
      required: ['code'],
      additionalProperties: false,
    },
  },
  {
    name: 'app_enrich_card',
    description: 'Trigger read-only Deep Research & Story Enrichment for a card from the MCP App UI.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: {
        code: { type: 'string' },
        model: { type: 'string' },
        preferServerSpawn: { type: 'boolean' },
      },
      required: ['code'],
      additionalProperties: false,
    },
  },
  {
    name: 'app_archive_done',
    description: 'Bulk archive completed (done) cards from the MCP App UI.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: {
        projectKey: { type: 'string' },
        codes: { type: 'array', items: { type: 'string' } },
      },
      additionalProperties: false,
    },
  },
];

async function handleToolCall(name, args = {}) {
  try {
    if (name === 'kanban_open_board' || name === 'app_load_state') {
      const [meRes, cardsRes] = await Promise.all([
        kanbanApi('GET', '/api/auth/me'),
        kanbanApi('GET', `/api/cards?includeArchived=${args.includeArchived === false ? 'false' : 'true'}`),
      ]);
      const payload = {
        user: meRes.user,
        projects: meRes.projects || [],
        cards: cardsRes.cards || [],
        selectedProject: args.projectKey || 'all',
      };
      const summary = `AGY Kanban loaded (${payload.projects.length} projects, ${payload.cards.length} cards).`;
      return {
        content: [{ type: 'text', text: name === 'kanban_open_board' ? summary : JSON.stringify(payload) }],
        structuredContent: payload,
      };
    }

    if (name === 'kanban_upsert_from_chat') {
      const res = await kanbanApi('POST', '/api/cards/upsert-from-chat', {
        ...args,
        conversationId: args.conversationId || process.env.ANTIGRAVITY_CONVERSATION_ID || '',
      });
      return {
        content: [{ type: 'text', text: `📌 ${res.card.code} (${res.action} · ${res.card.status}): ${res.card.title}` }],
        structuredContent: res,
      };
    }

    if (name === 'kanban_capture_idea') {
      const res = await kanbanApi('POST', '/api/cards/upsert-from-chat', {
        ...args,
        conversationId: args.conversationId || process.env.ANTIGRAVITY_CONVERSATION_ID || '',
        type: 'idea',
        status: 'ideas',
        separateCard: true,
      });
      return {
        content: [{ type: 'text', text: `💡 ${res.card.code} (Ideas): ${res.card.title}` }],
        structuredContent: res,
      };
    }

    if (name === 'kanban_update_card') {
      const { code, comment, ...patch } = args;
      const res = await kanbanApi('PATCH', `/api/cards/${encodeURIComponent(code)}`, patch);
      if (comment) {
        await kanbanApi('POST', `/api/cards/${encodeURIComponent(code)}/comments`, { body: comment });
      }
      return {
        content: [{ type: 'text', text: `Updated ${res.card.code} -> ${res.card.status}` }],
        structuredContent: res,
      };
    }

    if (name === 'kanban_list_cards') {
      const params = new URLSearchParams();
      if (args.projectKey) params.set('project', args.projectKey);
      if (args.status) params.set('status', args.status);
      if (args.priority) params.set('priority', args.priority);
      if (args.q) params.set('q', args.q);
      if (args.includeArchived) params.set('includeArchived', 'true');
      const res = await kanbanApi('GET', `/api/cards?${params.toString()}`);
      return {
        content: [{ type: 'text', text: JSON.stringify(res, null, 2) }],
        structuredContent: res,
      };
    }

    if (name === 'kanban_get_card' || name === 'app_get_card_detail') {
      const res = await kanbanApi('GET', `/api/cards/${encodeURIComponent(args.code)}`);
      return {
        content: [{ type: 'text', text: JSON.stringify(res) }],
        structuredContent: res,
      };
    }

    if (name === 'app_save_card') {
      const res = args.code
        ? await kanbanApi('PATCH', `/api/cards/${encodeURIComponent(args.code)}`, args.payload || {})
        : await kanbanApi('POST', '/api/cards', args.payload || {});
      return { content: [{ type: 'text', text: JSON.stringify(res) }], structuredContent: res };
    }

    if (name === 'app_move_card') {
      const res = await kanbanApi('POST', `/api/cards/${encodeURIComponent(args.code)}/move`, {
        status: args.status,
        comment: args.comment,
      });
      return { content: [{ type: 'text', text: JSON.stringify(res) }], structuredContent: res };
    }

    if (name === 'app_add_comment') {
      const res = await kanbanApi('POST', `/api/cards/${encodeURIComponent(args.code)}/comments`, {
        body: args.body,
      });
      return { content: [{ type: 'text', text: JSON.stringify(res) }], structuredContent: res };
    }

    if (name === 'app_import_stories') {
      const res = await kanbanApi('POST', `/api/projects/${encodeURIComponent(args.projectKey)}/import`, {
        format: args.format,
        content: args.content,
        stories: args.stories,
        defaultStatus: args.defaultStatus,
        preview: Boolean(args.preview),
      });
      return { content: [{ type: 'text', text: JSON.stringify(res) }], structuredContent: res };
    }

    if (name === 'app_toggle_autopilot') {
      const res = await kanbanApi('PATCH', `/api/projects/${encodeURIComponent(args.projectKey)}`, {
        autopilot_enabled: Boolean(args.enabled),
        autopilot_max_wip: args.maxWip,
      });
      return { content: [{ type: 'text', text: JSON.stringify(res) }], structuredContent: res };
    }

    if (name === 'app_dispatch_card') {
      const res = await kanbanApi('POST', `/api/cards/${encodeURIComponent(args.code)}/dispatch`, {});
      let conversationId = null;
      if (args.preferServerSpawn !== false) {
        try {
          conversationId = await createAntigravityConversation({
            title: `${res.card.code}: ${res.card.title}`,
            prompt: res.prompt,
            tags: ['agy-kanban', res.project.key, res.card.code],
            model: 'pro',
          });
          if (conversationId) {
            await kanbanApi('PATCH', `/api/cards/${encodeURIComponent(res.card.code)}`, {
              appendConversationId: conversationId,
            });
          }
        } catch {}
      }
      const out = { ...res, conversationId };
      return { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out };
    }

    if (name === 'app_enrich_card') {
      const res = await kanbanApi('POST', `/api/cards/${encodeURIComponent(args.code)}/enrich`, {
        model: args.model,
      });
      let conversationId = null;
      if (args.preferServerSpawn !== false) {
        try {
          const targetModel = res.model || args.model || 'gemini-4-carbon-high';
          conversationId = await createAntigravityConversation({
            title: `🔬 Enrich ${res.card.code}: ${res.card.title}`,
            prompt: res.prompt,
            tags: ['agy-kanban', 'enrich', res.project.key, res.card.code],
            model: targetModel,
          });
          if (conversationId) {
            const patched = await kanbanApi('PATCH', `/api/cards/${encodeURIComponent(res.card.code)}`, {
              appendConversationId: conversationId,
              dispatch_state: 'running',
            });
            if (patched?.card) res.card = patched.card;
          }
        } catch {}
      }
      const out = { ...res, conversationId };
      return { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out };
    }

    if (name === 'app_archive_done') {
      const res = await kanbanApi('POST', '/api/cards/archive-done', {
        project: args.projectKey,
        codes: args.codes,
      });
      return { content: [{ type: 'text', text: JSON.stringify(res) }], structuredContent: res };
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

// Optional background Enrich + Auto-Pilot poller inside MCP server when LS env vars are available
let autopilotInFlight = false;
let pollTick = 0;
if (process.env.ANTIGRAVITY_LS_ADDRESS && process.env.ANTIGRAVITY_CSRF_TOKEN && process.env.AGY_KANBAN_DISABLE_AUTOPILOT !== '1') {
  const timer = setInterval(async () => {
    if (autopilotInFlight) return;
    autopilotInFlight = true;
    pollTick += 1;
    try {
      const enrichClaimed = await kanbanApi('POST', '/api/enrich/claim', {});
      if (enrichClaimed?.claimed && enrichClaimed.card && enrichClaimed.prompt) {
        const convId = await createAntigravityConversation({
          title: `🔬 Enrich ${enrichClaimed.card.code}: ${enrichClaimed.card.title}`,
          prompt: enrichClaimed.prompt,
          tags: ['agy-kanban', 'enrich', enrichClaimed.project.key, enrichClaimed.card.code],
          model: enrichClaimed.model || 'gemini-4-carbon-high',
        });
        if (convId) {
          await kanbanApi('PATCH', `/api/cards/${encodeURIComponent(enrichClaimed.card.code)}`, {
            appendConversationId: convId,
            dispatch_state: 'running',
          });
        }
      }

      if (pollTick % 3 === 0) {
        const claimed = await kanbanApi('POST', '/api/autopilot/claim', {});
        if (claimed?.claimed && claimed.card && claimed.prompt) {
          const convId = await createAntigravityConversation({
            title: `${claimed.card.code}: ${claimed.card.title}`,
            prompt: claimed.prompt,
            tags: ['agy-kanban', 'autopilot', claimed.project.key, claimed.card.code],
            model: 'pro',
          });
          if (convId) {
            await kanbanApi('PATCH', `/api/cards/${encodeURIComponent(claimed.card.code)}`, {
              appendConversationId: convId,
            });
          }
        }
      }
    } catch {
      // Quietly ignore transient network/LS errors
    } finally {
      autopilotInFlight = false;
    }
  }, 6000);
  timer.unref?.();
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
          serverInfo: { name: 'agy-kanban', version: '1.0.0' },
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
              name: 'AGY Kanban Board',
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
      handleMessage(JSON.parse(line));
    } catch {}
  }
});
