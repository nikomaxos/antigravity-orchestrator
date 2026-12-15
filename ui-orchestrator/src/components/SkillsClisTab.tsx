import React, { useState } from 'react';
import { CallToolFn, DashboardState, SkillItem } from '../types';

interface Props {
  state: DashboardState;
  busy: boolean;
  onAction: (label: string, fn: () => Promise<void>) => Promise<void>;
  callTool: CallToolFn;
  onStateUpdated: (next: DashboardState) => void;
  onOpenFile?: (filePath: string) => void;
}

export const SkillsClisTab: React.FC<Props> = ({ state, busy, onAction, callTool, onStateUpdated, onOpenFile }) => {
  const [skillScope, setSkillScope] = useState<'local' | 'global'>('local');

  const toggleSkill = (sk: SkillItem, patch: { enabled?: boolean; slashCommand?: boolean; resetLocal?: boolean }) =>
    onAction(`Ενημέρωση skill ${sk.name}`, async () => {
      const res = await callTool('app_toggle_skill', {
        skillName: sk.name,
        enabled: patch.enabled ?? sk.enabled,
        slashCommand: patch.slashCommand ?? sk.slashCommand,
        scope: skillScope,
        resetLocal: Boolean(patch.resetLocal),
      });
      if (res.state) onStateUpdated(res.state as DashboardState);
    });

  const probeClis = (deepAuthCheck: boolean) =>
    onAction('Έλεγχος Εξωτερικών CLIs', async () => {
      const res = await callTool('app_probe_clis', { deepAuthCheck });
      if (res.clis) {
        onStateUpdated({ ...state, clis: res.clis });
      }
    });

  const pools = Object.values(state.clis?.pools || {});

  return (
    <>
      <div className="card">
        <div className="card-hdr">
          <div>
            <div className="card-title">🧠 Ενοποιημένα Orchestrator Skills ({state.skills.filter((s) => s.enabled).length}/{state.skills.length} Ενεργά)</div>
            <div className="muted">
              Αποθηκεύονται ενιαία στο plugin <span className="mono">agy-orchestrator</span> · Τα per-skill toggles επιβιώνουν του <span className="mono">agy-arch-sync</span>
            </div>
          </div>
          <div className="row-start">
            <button className={skillScope === 'local' ? 'primary' : ''} onClick={() => setSkillScope('local')}>
              🖥️ Local Override
            </button>
            <button className={skillScope === 'global' ? 'primary' : ''} onClick={() => setSkillScope('global')}>
              🌐 Global Fleet
            </button>
          </div>
        </div>

        <div className="subgrid">
          {state.skills.map((sk) => (
            <div className="item" key={sk.name}>
              <div className="row">
                <strong className="mono">/{sk.name}</strong>
                <div className="row-start">
                  {sk.localOverride && <span className="pill info">Local Override</span>}
                  <span className={`pill ${sk.enabled ? 'ok' : 'bad'}`}>{sk.enabled ? 'ΕΝΕΡΓΟ' : 'ΑΝΕΝΕΡΓΟ'}</span>
                </div>
              </div>
              <div className="muted">{sk.description || '—'}</div>
              <div className="row" style={{ marginTop: 4 }}>
                <div className="row-start">
                  <button
                    className={`sm ${sk.enabled ? 'primary' : ''}`}
                    disabled={busy}
                    onClick={() => toggleSkill(sk, { enabled: !sk.enabled })}
                  >
                    {sk.enabled ? 'Απενεργοποίηση' : 'Ενεργοποίηση'}
                  </button>
                  <button
                    className="sm"
                    disabled={busy}
                    onClick={() => toggleSkill(sk, { slashCommand: !sk.slashCommand })}
                  >
                    Slash: {sk.slashCommand ? 'ON' : 'OFF'}
                  </button>
                </div>
                <div className="row-start">
                  {sk.localOverride && skillScope === 'local' && (
                    <button className="sm" disabled={busy} onClick={() => toggleSkill(sk, { resetLocal: true })}>
                      ↺ Default
                    </button>
                  )}
                  {onOpenFile && sk.filePath && (
                    <button className="sm" onClick={() => onOpenFile(sk.filePath)}>
                      📄 SKILL.md
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <div className="card-hdr">
          <div>
            <div className="card-title">🤖 Εξωτερικά Frontier CLIs (Pools B, C &amp; Manual Pool D)</div>
            <div className="muted">
              Node {state.clis?.tools?.node} · git={state.clis?.tools?.git ? '✓' : '✗'} · jq={state.clis?.tools?.jq ? '✓' : '✗'} · curl={state.clis?.tools?.curl ? '✓' : '✗'}
            </div>
          </div>
          <button className="primary" disabled={busy} onClick={() => probeClis(true)}>
            🔍 Βαθύς Έλεγχος Auth &amp; Εκδόσεων
          </button>
        </div>

        <div className="subgrid">
          {pools.map((cli) => (
            <div className="item" key={cli.id}>
              <div className="row">
                <strong>{cli.label}</strong>
                <span
                  className={`pill ${
                    cli.authStatus === 'authenticated' || cli.authStatus === 'api_key_configured'
                      ? 'ok'
                      : cli.installed
                      ? 'warn'
                      : 'bad'
                  }`}
                >
                  {cli.authStatus}
                </span>
              </div>
              <div className="muted mono">
                CLI: {cli.cli} · {cli.version || 'not installed'}
              </div>
              <div className="muted mono">{cli.path || '—'}</div>
              <div className="row">
                <span className="muted">Auth: <code className="mono">{cli.authCommand}</code></span>
                {cli.manualOnly && <span className="pill bad">Manual-Only (/opencode)</span>}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <div className="card-title">🔌 Εγκατεστημένα Antigravity Plugins (`~/.gemini/config/plugins`)</div>
        <div className="row-start">
          {state.siblingPlugins.map((pl) => (
            <span className="pill info" key={pl.dir} title={pl.description}>
              {pl.displayName} v{pl.version} ({pl.dir})
            </span>
          ))}
        </div>
      </div>
    </>
  );
};
