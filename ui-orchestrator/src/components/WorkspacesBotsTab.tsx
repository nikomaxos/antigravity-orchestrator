import React, { useState } from 'react';
import { CallToolFn, DashboardState, Pool0BotRun } from '../types';

interface Props {
  state: DashboardState;
  busy: boolean;
  onAction: (label: string, fn: () => Promise<void>) => Promise<void>;
  callTool: CallToolFn;
  onStateUpdated: (next: DashboardState) => void;
}

export const WorkspacesBotsTab: React.FC<Props> = ({ state, busy, onAction, callTool, onStateUpdated }) => {
  const [newWsPath, setNewWsPath] = useState<string>('');
  const [wsLog, setWsLog] = useState<string>('');
  const [lastBotRun, setLastBotRun] = useState<Pool0BotRun | null>(null);

  const manageWorkspace = (action: 'register' | 'unregister' | 'init' | 'sync', workspacePath: string, force = false) =>
    onAction(`Workspace ${action}`, async () => {
      const res = await callTool('app_manage_workspace', { action, workspacePath, force });
      if (res.output) setWsLog(String(res.output));
      if (res.state) onStateUpdated(res.state as DashboardState);
    });

  const runBotReadOnly = (botId: string) =>
    onAction(`Εκτέλεση Pool 0 Bot (${botId})`, async () => {
      const res = await callTool('app_manage_bot', { action: 'run_readonly', botId });
      if (res.run) setLastBotRun(res.run as Pool0BotRun);
      if (res.state) onStateUpdated(res.state as DashboardState);
    });

  const toggleBotEnabled = (botId: string, enabled: boolean) =>
    onAction(`Ρύθμιση Bot (${botId})`, async () => {
      const res = await callTool('app_manage_bot', {
        action: 'save_config',
        botsConfig: { bots: { [botId]: { enabled } } },
      });
      if (res.state) onStateUpdated(res.state as DashboardState);
    });

  const workspaces = state.workspacesInfo.workspaces || [];
  const candidates = state.workspacesInfo.candidates || [];
  const bots = state.pool0Bots.catalog || [];
  const botsCfg = state.pool0Bots.config?.bots || {};

  return (
    <>
      <div className="card">
        <div className="card-hdr">
          <div className="card-title">📁 Καταχωρημένα Workspaces ({workspaces.length})</div>
          <div className="row-start">
            {candidates.length > 0 && (
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) manageWorkspace('register', e.target.value);
                }}
              >
                <option value="">+ Επιλογή από ~/Development...</option>
                {candidates.map((c) => (
                  <option key={c.path} value={c.path}>
                    {c.name} {c.hasAgents ? '(.agents ✓)' : '(χωρίς .agents)'}
                  </option>
                ))}
              </select>
            )}
            <input
              placeholder="/διαδρομή/προς/project"
              value={newWsPath}
              onChange={(e) => setNewWsPath(e.target.value)}
              style={{ minWidth: 210 }}
            />
            <button
              className="primary"
              disabled={busy || !newWsPath.trim()}
              onClick={() => {
                manageWorkspace('register', newWsPath.trim());
                setNewWsPath('');
              }}
            >
              + Προσθήκη
            </button>
          </div>
        </div>

        <div className="subgrid">
          {workspaces.map((ws) => (
            <div className="item" key={ws.path}>
              <div className="row">
                <strong>{ws.name}</strong>
                <div className="row-start">
                  <span className={`pill ${ws.hasAgents ? 'ok' : 'warn'}`}>
                    {ws.hasAgents ? '.agents ✓' : 'No .agents'}
                  </span>
                  <span className={`pill ${ws.routingAligned ? 'ok' : 'warn'}`}>
                    {ws.routingAligned ? 'Routing Synced' : 'Drift'}
                  </span>
                </div>
              </div>
              <div className="muted mono">{ws.path}</div>
              {Object.keys(ws.gates).length > 0 && (
                <div className="row-start">
                  {Object.entries(ws.gates).map(([gName, gVal]) => (
                    <span
                      key={gName}
                      className={`pill ${gVal.status === 'passed' ? 'ok' : 'warn'}`}
                    >
                      {gName}: {gVal.status}
                      {gVal.signed ? ' 🔒' : ''}
                    </span>
                  ))}
                </div>
              )}
              <div className="row-start" style={{ marginTop: 4 }}>
                <button className="sm primary" disabled={busy} onClick={() => manageWorkspace('sync', ws.path, false)}>
                  🔄 Sync
                </button>
                <button className="sm" disabled={busy} onClick={() => manageWorkspace('sync', ws.path, true)}>
                  ⚡ Force
                </button>
                <button className="sm" disabled={busy} onClick={() => manageWorkspace('init', ws.path)}>
                  🛡️ Init Gates
                </button>
                <button className="sm danger" disabled={busy} onClick={() => manageWorkspace('unregister', ws.path)}>
                  Αφαίρεση
                </button>
              </div>
            </div>
          ))}
        </div>

        {wsLog && (
          <div>
            <div className="row" style={{ marginBottom: 4 }}>
              <span className="muted">Έξοδος Workspace Ενέργειας</span>
              <button className="sm" onClick={() => setWsLog('')}>
                Κλείσιμο
              </button>
            </div>
            <pre className="log">{wsLog}</pre>
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-hdr">
          <div className="card-title">🤖 Pool 0 Deterministic Linux Offload Bots (0 LLM Tokens)</div>
          <span className="muted">Μη-μεταλλακτικές (read-only / verify / audit) εκτελέσεις τοπικής τηλεμετρίας</span>
        </div>

        <div className="subgrid">
          {bots.map((bot) => {
            const cfg = botsCfg[bot.botId] || { enabled: true, schedule: 'manual', timeoutSec: 60 };
            return (
              <div className="item" key={bot.botId}>
                <div className="row">
                  <strong>{bot.label}</strong>
                  <span className={`pill ${cfg.enabled ? 'ok' : 'bad'}`}>{cfg.enabled ? 'ENABLED' : 'DISABLED'}</span>
                </div>
                <div className="muted">{bot.description}</div>
                <div className="row">
                  <span className="muted mono">
                    mode={bot.defaultMode} · ~{(bot.estimatedTokensSaved / 1000).toFixed(0)}K tokens saved
                  </span>
                  <div className="row-start">
                    <button
                      className="sm"
                      disabled={busy}
                      onClick={() => toggleBotEnabled(bot.botId, !cfg.enabled)}
                    >
                      {cfg.enabled ? 'Απενεργ.' : 'Ενεργ.'}
                    </button>
                    <button
                      className="sm primary"
                      disabled={busy || !cfg.enabled}
                      onClick={() => runBotReadOnly(bot.botId)}
                    >
                      ▶ Run ({bot.defaultMode})
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {lastBotRun && (
          <div className="item">
            <div className="row">
              <strong>
                Αποτέλεσμα: {lastBotRun.botId} ({lastBotRun.mode})
              </strong>
              <span className={`pill ${lastBotRun.ok ? 'ok' : 'bad'}`}>
                {lastBotRun.ok ? 'PASS' : 'FAIL'} · {lastBotRun.durationMs}ms
              </span>
            </div>
            <div className="muted">{lastBotRun.summary}</div>
            {lastBotRun.checks.length > 0 && (
              <table>
                <thead>
                  <tr>
                    <th>Check</th>
                    <th>Status</th>
                    <th>Detail</th>
                  </tr>
                </thead>
                <tbody>
                  {lastBotRun.checks.map((c) => (
                    <tr key={c.id}>
                      <td className="mono">{c.id}</td>
                      <td>
                        <span className={`pill ${c.status === 'PASS' ? 'ok' : c.status === 'WARN' ? 'warn' : 'bad'}`}>
                          {c.status}
                        </span>
                      </td>
                      <td className="muted">{c.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </>
  );
};
