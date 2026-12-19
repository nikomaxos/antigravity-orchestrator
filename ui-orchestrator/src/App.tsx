import React, { useCallback, useEffect, useState } from 'react';
import { App as McpApp, applyDocumentTheme, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps';
import { z } from 'zod';
import { CallToolFn, DashboardState, TabId } from './types';
import { SyncFleetTab } from './components/SyncFleetTab';
import { ModelMatrixTab } from './components/ModelMatrixTab';
import { SkillsClisTab } from './components/SkillsClisTab';
import { QuotaCooldownsTab } from './components/QuotaCooldownsTab';
import { WorkspacesBotsTab } from './components/WorkspacesBotsTab';

const mcpApp = new McpApp({ name: 'AGY Orchestrator', version: '1.0.0' }, {});
const TogglePaneSchema = z.object({ isError: z.boolean().optional() }).passthrough();

function unwrapToolJson(result: { structuredContent?: unknown; content?: Array<{ type?: string; text?: string }> }) {
  if (result?.structuredContent && typeof result.structuredContent === 'object') {
    return result.structuredContent as Record<string, any>;
  }
  const textPart = result?.content?.find((c) => c.type === 'text' && c.text);
  if (textPart?.text) {
    try {
      return JSON.parse(textPart.text) as Record<string, any>;
    } catch {}
  }
  return {};
}

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'sync', label: '🔄 Sync & Fleet' },
  { id: 'models', label: '🎛️ Model Matrix & Cascades' },
  { id: 'skills', label: '🧠 Skills & CLIs' },
  { id: 'quota', label: '⚡ Quota & Cooldowns' },
  { id: 'workspaces', label: '📁 Workspaces & Bots' },
];

export const App: React.FC = () => {
  const [state, setState] = useState<DashboardState | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>('sync');
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [toast, setToast] = useState<{ kind: 'ok' | 'bad' | 'warn'; text: string } | null>(null);
  const [caps, setCaps] = useState<{ canSendMessage: boolean; canUpdateModelContext: boolean }>({
    canSendMessage: false,
    canUpdateModelContext: false,
  });

  const callTool: CallToolFn = useCallback(async (name, args = {}) => {
    const res = await mcpApp.callServerTool({ name, arguments: args });
    if (res.isError) {
      const parsed = unwrapToolJson(res);
      const errText =
        (parsed.error as string) ||
        res.content?.find((c) => c.type === 'text')?.text ||
        'MCP tool error';
      throw new Error(errText);
    }
    return unwrapToolJson(res);
  }, []);

  const refreshState = useCallback(async () => {
    const next = (await callTool('app_load_state', {})) as DashboardState;
    setState(next);
    return next;
  }, [callTool]);

  const handleAction = useCallback(async (label: string, fn: () => Promise<void>) => {
    setBusy(true);
    setToast(null);
    try {
      await fn();
      setToast({ kind: 'ok', text: `✓ ${label} ολοκληρώθηκε.` });
    } catch (err) {
      setToast({ kind: 'bad', text: `✗ ${label}: ${err instanceof Error ? err.message : String(err)}` });
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    mcpApp.ontoolinput = ({ arguments: args }) => {
      if (args && typeof args === 'object' && typeof (args as Record<string, unknown>).tab === 'string') {
        const t = (args as Record<string, TabId>).tab;
        if (TABS.some((x) => x.id === t)) setActiveTab(t);
      }
    };

    mcpApp.ontoolresult = (result) => {
      const data = unwrapToolJson(result as { structuredContent?: unknown; content?: Array<{ type?: string; text?: string }> });
      if (data && data.routing && data.repoGit) {
        setState(data as DashboardState);
        if (data.initialTab && TABS.some((x) => x.id === data.initialTab)) {
          setActiveTab(data.initialTab as TabId);
        }
      }
    };

    mcpApp.onhostcontextchanged = (ctx) => {
      if (ctx?.theme) {
        applyDocumentTheme(ctx.theme);
        document.documentElement.setAttribute('data-theme', ctx.theme);
      }
      if (ctx?.styles?.variables) {
        applyHostStyleVariables(ctx.styles.variables);
      }
    };

    mcpApp
      .connect()
      .then(async () => {
        const ctx = mcpApp.getHostContext();
        if (ctx?.theme) {
          applyDocumentTheme(ctx.theme);
          document.documentElement.setAttribute('data-theme', ctx.theme);
        }
        if (ctx?.styles?.variables) {
          applyHostStyleVariables(ctx.styles.variables);
        }
        const hostCaps = mcpApp.getHostCapabilities();
        setCaps({
          canSendMessage: Boolean(hostCaps?.message),
          canUpdateModelContext: Boolean(hostCaps?.updateModelContext),
        });
        await refreshState();
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Αποτυχία σύνδεσης με Antigravity host');
      });
  }, [refreshState]);

  const sendSummaryToChat = async () => {
    if (!state || !caps.canSendMessage) return;
    const onlineNodes = state.fleet.nodes.filter((n) => n.online).length;
    const activeSkills = state.skills.filter((s) => s.enabled).map((s) => s.name).join(', ');
    const text =
      `Σύνοψη AGY Orchestrator (${state.hostname}):\n` +
      `- Schema: ${state.routing.data?.schema_version || '—'} · Repo SHA: ${state.repoGit.shortHead || '—'}\n` +
      `- Fleet: ${onlineNodes}/${state.fleet.nodes.length} online · Gatekeeper: ${state.daemons.gatekeeper.healthy ? 'UP' : 'DOWN'}\n` +
      `- Ενεργά Skills: ${activeSkills}\n` +
      `- Quota Reserve Mode: ${state.quota.quotaFile?.reserve_passthrough_mode ? 'ON (<10%)' : 'OFF (Normal)'}`;
    await handleAction('Αποστολή στο Chat', async () => {
      await mcpApp.sendMessage({ role: 'user', content: [{ type: 'text', text }] });
    });
  };

  const attachContextToChat = async () => {
    if (!state || !caps.canUpdateModelContext) return;
    const summary = JSON.stringify({
      schema_version: state.routing.data?.schema_version,
      repo_head: state.repoGit.shortHead,
      mirrors_aligned: state.mirrors.aligned,
      gatekeeper_healthy: state.daemons.gatekeeper.healthy,
      skills: state.skills.map((s) => ({ name: s.name, enabled: s.enabled, slashCommand: s.slashCommand })),
      quota_reserve_mode: Boolean(state.quota.quotaFile?.reserve_passthrough_mode),
      active_cooldowns: state.cooldowns.entries.filter((e) => e.active).map((e) => e.key),
    });
    await handleAction('Επισύναψη Context', async () => {
      await mcpApp.updateModelContext({ content: [{ type: 'text', text: `AGY Orchestrator State: ${summary}` }] });
    });
  };

  const openFileInAuxPane = async (filePath: string) => {
    try {
      const normalized = filePath.replace(/\\/g, '/');
      const uri = normalized.startsWith('/') ? `file://${normalized}` : `file:///${normalized}`;
      await mcpApp.request(
        {
          method: 'com.google.antigravity/toggle-aux-pane',
          params: { tabType: 'fileView', uri },
        },
        TogglePaneSchema
      );
    } catch {}
  };

  if (error) {
    return (
      <div className="app-shell">
        <div className="banner bad">
          <strong>Σφάλμα σύνδεσης MCP App:</strong> {error}
        </div>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="app-shell">
        <div className="card">
          <div className="card-title">⏳ Φόρτωση AGY Orchestrator Control Center...</div>
        </div>
      </div>
    );
  }

  const onlineNodes = state.fleet.nodes.filter((n) => n.online).length;
  const activeSkills = state.skills.filter((s) => s.enabled).length;
  const activeCooldowns = state.cooldowns.entries.filter((e) => e.active).length;
  const reserveMode = Boolean(state.quota.quotaFile?.reserve_passthrough_mode);
  const remPct =
    state.quota.meter?.five_hour?.remaining_pct ??
    state.quota.meter?.five_hour_remaining_pct ??
    state.quota.quotaFile?.gemini_remaining_pct ??
    100;

  return (
    <div className="app-shell">
      <div className="hdr">
        <div className="hdr-title">
          <span>⚙️ AGY Orchestrator Control Center</span>
          <span className="pill info mono">{state.routing.data?.schema_version || '—'}</span>
          <span className="pill mono">{state.repoGit.shortHead || 'no-git'}</span>
        </div>
        <div className="hdr-actions">
          <button disabled={busy} onClick={() => handleAction('Ανανέωση', async () => { await refreshState(); })}>
            🔄 Ανανέωση
          </button>
          {caps.canUpdateModelContext && (
            <button disabled={busy} onClick={attachContextToChat}>
              📎 Context
            </button>
          )}
          {caps.canSendMessage && (
            <button disabled={busy} onClick={sendSummaryToChat}>
              💬 Στο Chat
            </button>
          )}
        </div>
      </div>

      {toast && <div className={`banner ${toast.kind}`}>{toast.text}</div>}

      <div className="kpi-grid">
        <div className="kpi">
          <div className="kpi-k">Fleet Κόμβοι</div>
          <div className="kpi-v">
            {state.fleet.configured ? `${onlineNodes}/${state.fleet.nodes.length} Online` : 'Local Only'}
          </div>
        </div>
        <div className="kpi">
          <div className="kpi-k">Gatekeeper 18099</div>
          <div className="kpi-v" style={{ color: state.daemons.gatekeeper.healthy ? 'var(--ok)' : 'var(--bad)' }}>
            {state.daemons.gatekeeper.healthy ? 'ACTIVE' : 'DOWN'}
          </div>
        </div>
        <div className="kpi">
          <div className="kpi-k">Mirrors (routing)</div>
          <div className="kpi-v" style={{ color: state.mirrors.aligned ? 'var(--ok)' : 'var(--warn)' }}>
            {state.mirrors.aligned ? `${state.mirrors.mirrorCount}/${state.mirrors.mirrorCount} OK` : 'DRIFT'}
          </div>
        </div>
        <div className="kpi">
          <div className="kpi-k">Skills Ενεργά</div>
          <div className="kpi-v">
            {activeSkills}/{state.skills.length}
            {state.skillsManager?.summary?.vaultCount
              ? ` · ${state.skillsManager.summary.vaultCount} Vault`
              : ''}
          </div>
        </div>
        <div className="kpi">
          <div className="kpi-k">Gemini Quota (5h)</div>
          <div className="kpi-v" style={{ color: reserveMode ? 'var(--bad)' : 'var(--ok)' }}>
            {remPct}% {reserveMode ? '(RESERVE)' : ''}
          </div>
        </div>
        <div className="kpi">
          <div className="kpi-k">Cooldowns</div>
          <div className="kpi-v">{activeCooldowns} Ενεργά</div>
        </div>
      </div>

      <div className="tabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={`tab ${activeTab === t.id ? 'active' : ''}`}
            onClick={() => setActiveTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activeTab === 'sync' && (
        <SyncFleetTab state={state} busy={busy} onAction={handleAction} callTool={callTool} onStateUpdated={setState} />
      )}
      {activeTab === 'models' && (
        <ModelMatrixTab state={state} busy={busy} onAction={handleAction} callTool={callTool} onStateUpdated={setState} />
      )}
      {activeTab === 'skills' && (
        <SkillsClisTab
          state={state}
          busy={busy}
          onAction={handleAction}
          callTool={callTool}
          onStateUpdated={setState}
          onOpenFile={openFileInAuxPane}
        />
      )}
      {activeTab === 'quota' && (
        <QuotaCooldownsTab state={state} busy={busy} onAction={handleAction} callTool={callTool} onStateUpdated={setState} />
      )}
      {activeTab === 'workspaces' && (
        <WorkspacesBotsTab state={state} busy={busy} onAction={handleAction} callTool={callTool} onStateUpdated={setState} />
      )}
    </div>
  );
};
