import React, { useState } from 'react';
import { CallToolFn, DashboardState } from '../types';

interface Props {
  state: DashboardState;
  busy: boolean;
  onAction: (label: string, fn: () => Promise<void>) => Promise<void>;
  callTool: CallToolFn;
  onStateUpdated: (next: DashboardState) => void;
}

export const SyncFleetTab: React.FC<Props> = ({ state, busy, onAction, callTool, onStateUpdated }) => {
  const [syncLog, setSyncLog] = useState<string>('');
  const [selectedWs, setSelectedWs] = useState<string>('');
  const [autoUpgradeClis, setAutoUpgradeClis] = useState<boolean>(true);

  const runSync = (mode: 'local' | 'force_local' | 'fleet_push' | 'local_and_fleet', label: string) =>
    onAction(label, async () => {
      const res = await callTool('app_run_sync', {
        mode,
        skipCliUpgrade: !autoUpgradeClis,
        ...(selectedWs ? { workspacePath: selectedWs } : {}),
      });
      if (res.log) setSyncLog(String(res.log));
      if (res.state) onStateUpdated(res.state as DashboardState);
    });

  const upgradeAllClis = () =>
    onAction('Αναβάθμιση Εξωτερικών CLIs (@latest)', async () => {
      const res = await callTool('app_upgrade_clis', {});
      if (res.output) setSyncLog(String(res.output));
      if (res.state) onStateUpdated(res.state as DashboardState);
    });

  const cliPools = Object.values(state.clis?.pools || {});
  const updatesPending = cliPools.filter((c) => c.updateAvailable).length;
  const nodes = state.fleet?.nodes || [];
  const mirrors = state.mirrors?.mirrors || [];

  return (
    <>
      <div className="card">
        <div className="card-hdr">
          <div>
            <div className="card-title">🔄 Συγχρονισμός Αρχιτεκτονικής &amp; Fleet Broadcast</div>
            <div className="muted">
              Εκτέλεση <span className="mono">agy-arch-sync</span> τοπικά (με αυτόματη αναβάθμιση CLIs) ή άμεσο SSE Push
            </div>
          </div>
          <div className="row-start">
            <select
              value={selectedWs}
              onChange={(e) => setSelectedWs(e.target.value)}
              title="Προαιρετικό workspace προς καταχώριση/συγχρονισμό"
            >
              <option value="">Όλα τα καταχωρημένα workspaces</option>
              {state.workspacesInfo.workspaces.map((ws) => (
                <option key={ws.path} value={ws.path}>
                  {ws.name}
                </option>
              ))}
            </select>
            <label className="row-start" style={{ fontSize: '12px', gap: '4px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={autoUpgradeClis}
                onChange={(e) => setAutoUpgradeClis(e.target.checked)}
              />
              <span>Αυτόματη αναβάθμιση CLIs (@latest)</span>
            </label>
            <button className="primary" disabled={busy} onClick={() => runSync('local', 'Τοπικός Συγχρονισμός')}>
              ▶ Τοπικό Sync
            </button>
            <button disabled={busy} onClick={() => runSync('force_local', 'Force Sync')}>
              ⚡ Force Sync
            </button>
            <button disabled={busy} onClick={upgradeAllClis} title="Έλεγχος & αναβάθμιση codex, claude, opencode">
              ⬆️ Αναβάθμιση CLIs{updatesPending > 0 ? ` (${updatesPending})` : ''}
            </button>
            <button
              disabled={busy || !state.fleet?.configured}
              onClick={() => runSync('fleet_push', 'Fleet SSE Push')}
            >
              📡 Fleet SSE Push
            </button>
            <button
              disabled={busy || !state.fleet?.configured}
              onClick={() => runSync('local_and_fleet', 'Local Sync + Fleet Push')}
            >
              🚀 Sync + Broadcast
            </button>
          </div>
        </div>

        <div className="row-start">
          <span className={`pill ${state.daemons.gatekeeper.healthy ? 'ok' : 'bad'}`}>
            🛡️ Gatekeeper 18099: {state.daemons.gatekeeper.healthy ? 'ACTIVE' : 'DOWN'}
          </span>
          <span className={`pill ${state.daemons.sseDaemon.active ? 'ok' : 'warn'}`}>
            📡 SSE Daemon: {state.daemons.sseDaemon.active ? `ONLINE${state.daemons.sseDaemon.pid ? ` (PID ${state.daemons.sseDaemon.pid})` : ''}` : 'INACTIVE'}
          </span>
          {state.daemons.dailyTimerActive !== null && (
            <span className={`pill ${state.daemons.dailyTimerActive ? 'ok' : 'warn'}`}>
              ⏱️ Daily Timer: {state.daemons.dailyTimerActive ? 'ACTIVE' : 'INACTIVE'}
            </span>
          )}
          <span className={`pill ${state.daemons.languageServer.healthy ? 'ok' : 'warn'}`}>
            🧠 Language Server: {state.daemons.languageServer.healthy ? 'HEALTHY' : 'OFFLINE'}
          </span>
          <span className={`pill ${state.daemons.turboCitc ? 'ok' : 'warn'}`}>
            ⚡ Turbo CitC: {state.daemons.turboCitc ? 'ENABLED' : 'PARTIAL'}
          </span>
          <span className={`pill ${state.mirrors.aligned ? 'ok' : 'bad'}`}>
            🪞 Mirrors: {state.mirrors.aligned ? `${state.mirrors.mirrorCount}/${state.mirrors.mirrorCount} IDENTICAL` : `DRIFT (${state.mirrors.uniqueHashes} hashes)`}
          </span>
          {cliPools.map((c) => (
            <span
              key={c.id}
              className={`pill ${!c.installed ? 'bad' : c.updateAvailable ? 'warn' : 'ok'}`}
              title={c.latestVersion ? `Installed: ${c.installedSemver || c.version} | Latest: ${c.latestVersion}` : c.version}
            >
              🤖 {c.cli}: {c.installedSemver || (c.installed ? 'OK' : 'MISSING')}
              {c.updateAvailable && c.latestVersion ? ` → ${c.latestVersion}` : ''}
            </span>
          ))}
        </div>

        {syncLog && (
          <div>
            <div className="row" style={{ marginBottom: 4 }}>
              <span className="muted">Έξοδος τελευταίου συγχρονισμού</span>
              <button className="sm" onClick={() => setSyncLog('')}>
                Κλείσιμο
              </button>
            </div>
            <pre className="log">{syncLog}</pre>
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-hdr">
          <div className="card-title">🖥️ Σταθμοί Εργασίας Fleet ({nodes.filter((n) => n.online).length}/{nodes.length} Online)</div>
          <span className="muted mono">
            Hub: {state.fleet.online ? `UP · ${state.fleet.latestCommit?.slice(0, 8) || '—'} · ${state.fleet.schemaVersion || '—'}` : state.fleet.error || 'Offline'}
          </span>
        </div>
        {nodes.length === 0 ? (
          <div className="muted">Δεν υπάρχουν συνδεδεμένοι κόμβοι Fleet (ή το `fleet-sync.json` δεν είναι ρυθμισμένο).</div>
        ) : (
          <div className="subgrid">
            {nodes.map((node) => (
              <div className="item" key={node.nodeId}>
                <div className="row">
                  <strong>{node.label || node.nodeId}</strong>
                  <span className={`pill ${node.online ? (node.inSync ? 'ok' : 'warn') : 'bad'}`}>
                    {node.online ? (node.inSync ? 'ONLINE · IN SYNC' : 'ONLINE · DRIFT') : 'OFFLINE'}
                  </span>
                </div>
                <div className="muted">
                  {node.location} · {node.os}
                </div>
                <div className="row muted mono">
                  <span>SHA: {node.commit ? node.commit.slice(0, 8) : '—'}</span>
                  <span>Schema: {node.schemaVersion || '—'}</span>
                  <span>GK: {node.gatekeeperHealthy === true ? 'OK' : node.gatekeeperHealthy === false ? 'ERR' : '—'}</span>
                </div>
                <div className="row muted">
                  <span>Κατάσταση: {node.lastSyncStatus || '—'}</span>
                  <span>{node.lastSyncAt ? new Date(node.lastSyncAt).toLocaleString('el-GR') : 'Ποτέ'}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-hdr">
          <div className="card-title">🪞 Ισοτιμία Καθρεπτών `model-routing.json` &amp; Τοπικό Git</div>
          <span className="muted mono">
            {state.repoGit.repoDir} ({state.repoGit.branch || '—'} @ {state.repoGit.shortHead || '—'}
            {state.repoGit.dirtyCount > 0 ? `, ${state.repoGit.dirtyCount} αλλαγές` : ''})
          </span>
        </div>
        <table>
          <thead>
            <tr>
              <th>Καθρέπτης</th>
              <th>Κατάσταση</th>
              <th>SHA-256 (12)</th>
              <th>Διαδρομή</th>
            </tr>
          </thead>
          <tbody>
            {mirrors.map((m) => (
              <tr key={m.path}>
                <td>{m.label}</td>
                <td>
                  <span className={`pill ${m.exists ? 'ok' : 'bad'}`}>{m.exists ? 'OK' : 'MISSING'}</span>
                </td>
                <td className="mono">{m.sha256 || '—'}</td>
                <td className="mono muted">{m.path}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
};
