import React, { useState } from 'react';
import { CallToolFn, DashboardState } from '../types';

interface Props {
  state: DashboardState;
  busy: boolean;
  onAction: (label: string, fn: () => Promise<void>) => Promise<void>;
  callTool: CallToolFn;
  onStateUpdated: (next: DashboardState) => void;
}

export const QuotaCooldownsTab: React.FC<Props> = ({ state, busy, onAction, callTool, onStateUpdated }) => {
  const [syncPctInput, setSyncPctInput] = useState<string>('80');

  const manageQuota = (action: 'auto_apply' | 'set_reserve' | 'set_normal' | 'sync_pct' | 'clear_sync', pct?: number) =>
    onAction(`Ενέργεια Quota (${action})`, async () => {
      const res = await callTool('app_manage_quota', { action, ...(pct !== undefined ? { pct } : {}) });
      if (res.state) onStateUpdated(res.state as DashboardState);
    });

  const clearCooldown = (key: string) =>
    onAction(`Καθαρισμός cooldown (${key})`, async () => {
      const res = await callTool('app_clear_cooldown', { key });
      if (res.state) onStateUpdated(res.state as DashboardState);
    });

  const meter = state.quota?.meter || {};
  const qFile = state.quota?.quotaFile || {};
  const fiveHourPct =
    meter.five_hour?.remaining_pct ?? meter.five_hour_remaining_pct ?? qFile.gemini_remaining_pct ?? 100;
  const reserveMode = Boolean(qFile.reserve_passthrough_mode);
  const fiveHourUsed = meter.five_hour?.used_tokens ?? 0;
  const fiveHourBudget = meter.five_hour?.budget_tokens ?? state.routing.effectiveGuard.five_hour_token_budget;
  const sevenDayUsed = meter.seven_day?.used_tokens ?? 0;
  const entries = state.cooldowns?.entries || [];

  const barColor = reserveMode || fiveHourPct < 10 ? '#ef4444' : fiveHourPct < 30 ? '#f59e0b' : '#22c55e';

  return (
    <>
      <div className="card">
        <div className="card-hdr">
          <div>
            <div className="card-title">⚡ Gemini 5h/7d Quota Guard Meter</div>
            <div className="muted">
              Πηγή κατάστασης: <span className="mono">{qFile.source || 'auto-meter'}</span> · Ενημέρωση:{' '}
              {qFile.updated_at ? new Date(qFile.updated_at).toLocaleString('el-GR') : '—'}
            </div>
          </div>
          <span className={`pill ${reserveMode ? 'bad' : 'ok'}`}>
            {reserveMode ? '🚨 <10% ZERO-GEMINI RESERVE MODE' : '✅ NORMAL ORCHESTRATOR MODE'}
          </span>
        </div>

        <div className="item">
          <div className="row">
            <strong>Παράθυρο 5 Ωρών (5h Epoch)</strong>
            <strong className="mono">{fiveHourPct}% Υπόλοιπο</strong>
          </div>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{ width: `${Math.max(0, Math.min(100, Number(fiveHourPct) || 0))}%`, background: barColor }}
            />
          </div>
          <div className="row muted mono">
            <span>Χρήση: {Number(fiveHourUsed).toLocaleString()} tokens</span>
            <span>Όριο: {Number(fiveHourBudget).toLocaleString()} tokens</span>
            <span>7d Rolling: {Number(sevenDayUsed).toLocaleString()} tokens</span>
          </div>
        </div>

        <div className="row-start">
          <button className="primary" disabled={busy} onClick={() => manageQuota('auto_apply')}>
            🔄 Auto-Evaluate Meter
          </button>
          <div className="row-start">
            <input
              type="number"
              min={0}
              max={100}
              value={syncPctInput}
              onChange={(e) => setSyncPctInput(e.target.value)}
              style={{ width: 72 }}
            />
            <button disabled={busy} onClick={() => manageQuota('sync_pct', Number(syncPctInput))}>
              🎯 UI % Anchor
            </button>
            <button disabled={busy} onClick={() => manageQuota('clear_sync')}>
              Καθαρισμός Anchor
            </button>
          </div>
          <button className="danger" disabled={busy} onClick={() => manageQuota('set_reserve', 8)}>
            🚨 Force Reserve (&lt;10%)
          </button>
          <button disabled={busy} onClick={() => manageQuota('set_normal', 100)}>
            ✅ Restore Normal (100%)
          </button>
        </div>
      </div>

      <div className="card">
        <div className="card-hdr">
          <div>
            <div className="card-title">🧊 Shared Pool Cooldowns Cache ({entries.filter((e) => e.active).length} Ενεργά)</div>
            <div className="muted mono">{state.cooldowns.file}</div>
          </div>
          <button className="danger sm" disabled={busy || entries.length === 0} onClick={() => clearCooldown('*')}>
            🧹 Καθαρισμός Όλων
          </button>
        </div>

        {entries.length === 0 ? (
          <div className="muted">Δεν υπάρχουν καταγεγραμμένα rate-limit cooldowns στα Pools B / C.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Pool / Model</th>
                <th>Κατάσταση</th>
                <th>Υπόλοιπο</th>
                <th>Αιτία</th>
                <th>Ενέργεια</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.key}>
                  <td className="mono">{entry.key}</td>
                  <td>
                    <span className={`pill ${entry.active ? 'warn' : 'ok'}`}>
                      {entry.active ? 'COOLDOWN' : 'EXPIRED'}
                    </span>
                  </td>
                  <td className="mono">{entry.active ? `${Math.ceil(entry.remainingSec / 60)}m (${entry.remainingSec}s)` : '0s'}</td>
                  <td className="muted">{entry.reason || '—'}</td>
                  <td>
                    <button className="sm" disabled={busy} onClick={() => clearCooldown(entry.key)}>
                      Καθαρισμός
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
};
