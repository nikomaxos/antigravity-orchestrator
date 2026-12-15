import React, { useEffect, useState } from 'react';
import { CallToolFn, DashboardState } from '../types';

interface Props {
  state: DashboardState;
  busy: boolean;
  onAction: (label: string, fn: () => Promise<void>) => Promise<void>;
  callTool: CallToolFn;
  onStateUpdated: (next: DashboardState) => void;
}

const EFFORTS = ['low', 'medium', 'high', 'xhigh'];
const POOLS_OPT = ['pool_b', 'pool_c', 'pool_a'];

export const ModelMatrixTab: React.FC<Props> = ({ state, busy, onAction, callTool, onStateUpdated }) => {
  const [scope, setScope] = useState<'local' | 'global'>('local');
  const [broadcast, setBroadcast] = useState<boolean>(false);
  const [showRawJson, setShowRawJson] = useState<boolean>(false);

  // Local overrides state
  const [localHard, setLocalHard] = useState<string>('');
  const [localWarn, setLocalWarn] = useState<string>('');
  const [localWarnPct, setLocalWarnPct] = useState<string>('');
  const [localReinject, setLocalReinject] = useState<string>('');

  // Global draft state
  const [draft, setDraft] = useState<Record<string, any> | null>(null);

  useEffect(() => {
    const ov = state.routing.localOverride || {};
    setLocalHard(ov.ctx_hard_limit_tokens !== undefined ? String(ov.ctx_hard_limit_tokens) : '');
    setLocalWarn(ov.ctx_warn_tokens !== undefined ? String(ov.ctx_warn_tokens) : '');
    setLocalWarnPct(ov.warn_threshold_pct !== undefined ? String(ov.warn_threshold_pct) : '');
    setLocalReinject(ov.reinject_minutes !== undefined ? String(ov.reinject_minutes) : '');
    if (state.routing.data) {
      setDraft(JSON.parse(JSON.stringify(state.routing.data)));
    }
  }, [state.routing]);

  const updatePath = (pathParts: string[], val: any) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const clone = JSON.parse(JSON.stringify(prev));
      let cur = clone;
      for (let i = 0; i < pathParts.length - 1; i += 1) {
        if (!cur[pathParts[i]] || typeof cur[pathParts[i]] !== 'object') cur[pathParts[i]] = {};
        cur = cur[pathParts[i]];
      }
      cur[pathParts[pathParts.length - 1]] = val;
      return clone;
    });
  };

  const saveLocal = () =>
    onAction('Αποθήκευση Τοπικών Overrides', async () => {
      const localGuard: Record<string, number | null> = {
        ctx_hard_limit_tokens: localHard.trim() ? Number(localHard) : null,
        ctx_warn_tokens: localWarn.trim() ? Number(localWarn) : null,
        warn_threshold_pct: localWarnPct.trim() ? Number(localWarnPct) : null,
        reinject_minutes: localReinject.trim() ? Number(localReinject) : null,
      };
      const res = await callTool('app_save_routing', { scope: 'local', localGuard });
      if (res.state) onStateUpdated(res.state as DashboardState);
    });

  const resetLocal = () =>
    onAction('Καθαρισμός Τοπικών Overrides', async () => {
      const res = await callTool('app_save_routing', { scope: 'local', clearLocalOverrides: true });
      if (res.state) onStateUpdated(res.state as DashboardState);
    });

  const saveGlobal = () =>
    onAction('Αποθήκευση Global Fleet model-routing.json', async () => {
      if (!draft) return;
      const res = await callTool('app_save_routing', { scope: 'global', routingDoc: draft, broadcast });
      if (res.state) onStateUpdated(res.state as DashboardState);
    });

  const eff = state.routing.effectiveGuard;
  const poolA = draft?.pools?.pool_a?.models || {};
  const poolB = draft?.pools?.pool_b || {};
  const poolC = draft?.pools?.pool_c || {};
  const poolD = draft?.pools?.pool_d || {};
  const tierCascades = draft?.tier_cascades || {};
  const reviewCascades = draft?.review_cascades || {};

  return (
    <>
      <div className="card">
        <div className="card-hdr">
          <div>
            <div className="card-title">🎛️ Εύρος Αποθήκευσης Μοντέλων &amp; Κανόνων Routing</div>
            <div className="muted">
              Επίλεξε μεταξύ <strong>Τοπικών Overrides</strong> (`model-routing.local.json`) ή <strong>Global Fleet</strong> (4/4 mirrors `model-routing.json`)
            </div>
          </div>
          <div className="row-start">
            <button className={scope === 'local' ? 'primary' : ''} onClick={() => setScope('local')}>
              🖥️ Τοπικά Overrides (Μηχάνημα)
            </button>
            <button className={scope === 'global' ? 'primary' : ''} onClick={() => setScope('global')}>
              🌐 Global Fleet (`model-routing.json`)
            </button>
          </div>
        </div>
      </div>

      {scope === 'local' ? (
        <div className="card">
          <div className="card-hdr">
            <div className="card-title">🖥️ Τοπικά Overrides Σταθμού (`~/.gemini/config/model-routing.local.json`)</div>
            <div className="row-start">
              <button disabled={busy} onClick={resetLocal}>
                ↺ Επαναφορά σε Fleet Defaults
              </button>
              <button className="primary" disabled={busy} onClick={saveLocal}>
                💾 Αποθήκευση Τοπικά
              </button>
            </div>
          </div>
          <div className="banner info">
            Τα τοπικά overrides δεν αγγίζονται ποτέ από το <span className="mono">agy-arch-sync</span>. Άφησε κενό ένα πεδίο για να ισχύει η κεντρική τιμή του fleet.
          </div>
          <div className="field-grid">
            <div className="field">
              <label>Context Hard Limit Tokens (Fleet: {draft?.gemini_quota_guard?.ctx_hard_limit_tokens ?? 200000})</label>
              <input
                type="number"
                placeholder={String(eff.ctx_hard_limit_tokens)}
                value={localHard}
                onChange={(e) => setLocalHard(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Context Warn Tokens (Fleet: {draft?.gemini_quota_guard?.ctx_warn_tokens ?? 150000})</label>
              <input
                type="number"
                placeholder={String(eff.ctx_warn_tokens)}
                value={localWarn}
                onChange={(e) => setLocalWarn(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Quota Warn Threshold % (Fleet: {draft?.gemini_quota_guard?.warn_threshold_pct ?? 30}%)</label>
              <input
                type="number"
                placeholder={String(eff.warn_threshold_pct)}
                value={localWarnPct}
                onChange={(e) => setLocalWarnPct(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Preflight Reinject Minutes (Fleet: {draft?.gemini_quota_guard?.reinject_minutes ?? 15}m)</label>
              <input
                type="number"
                placeholder={String(eff.reinject_minutes)}
                value={localReinject}
                onChange={(e) => setLocalReinject(e.target.value)}
              />
            </div>
          </div>
          <div className="row-start muted">
            <span>Ενεργά Effective Όρια:</span>
            <span className="pill info">Hard: {eff.ctx_hard_limit_tokens.toLocaleString()}</span>
            <span className="pill info">Warn: {eff.ctx_warn_tokens.toLocaleString()}</span>
            <span className="pill info">Warn %: {eff.warn_threshold_pct}%</span>
            <span className="pill info">Reinject: {eff.reinject_minutes}m</span>
          </div>
        </div>
      ) : (
        draft && (
          <>
            <div className="card">
              <div className="card-hdr">
                <div>
                  <div className="card-title">🌐 Global Fleet `model-routing.json` (4-Mirror Sync)</div>
                  <div className="muted mono">
                    schema_version: {draft.schema_version} · updated_at: {draft.updated_at}
                  </div>
                </div>
                <div className="row-start">
                  <label className="row-start" style={{ cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={broadcast}
                      onChange={(e) => setBroadcast(e.target.checked)}
                    />
                    <span>SSE Push Broadcast μετά την αποθήκευση</span>
                  </label>
                  <button disabled={busy} onClick={() => setShowRawJson((v) => !v)}>
                    {showRawJson ? 'Απόκρυψη JSON' : 'Προβολή JSON'}
                  </button>
                  <button className="primary" disabled={busy} onClick={saveGlobal}>
                    💾 Αποθήκευση Global (4 Mirrors)
                  </button>
                </div>
              </div>
              <div className="field-grid">
                <div className="field">
                  <label>Schema Version</label>
                  <input
                    value={draft.schema_version || ''}
                    onChange={(e) => updatePath(['schema_version'], e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>5h Gemini Token Budget</label>
                  <input
                    type="number"
                    value={draft.gemini_quota_guard?.five_hour_token_budget ?? 226800000}
                    onChange={(e) => updatePath(['gemini_quota_guard', 'five_hour_token_budget'], Number(e.target.value))}
                  />
                </div>
                <div className="field">
                  <label>Reserve Threshold %</label>
                  <input
                    type="number"
                    value={draft.gemini_quota_guard?.reserve_threshold_pct ?? 10}
                    onChange={(e) => updatePath(['gemini_quota_guard', 'reserve_threshold_pct'], Number(e.target.value))}
                  />
                </div>
                <div className="field">
                  <label>Restore Threshold %</label>
                  <input
                    type="number"
                    value={draft.gemini_quota_guard?.restore_threshold_pct ?? 25}
                    onChange={(e) => updatePath(['gemini_quota_guard', 'restore_threshold_pct'], Number(e.target.value))}
                  />
                </div>
              </div>
            </div>

            <div className="card">
              <div className="card-title">🤖 Pool A (Antigravity Native Gemini) — Μοντέλα ανά Tier</div>
              <div className="subgrid">
                {Object.entries(poolA).map(([key, cfg]: [string, any]) => (
                  <div className="item" key={key}>
                    <div className="row">
                      <strong className="mono">{key}</strong>
                      {cfg.browser_only && <span className="pill warn">BROWSER ONLY</span>}
                    </div>
                    <div className="field">
                      <label>Model ID</label>
                      <input
                        value={cfg.id || ''}
                        onChange={(e) => updatePath(['pools', 'pool_a', 'models', key, 'id'], e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label>Default Effort</label>
                      <select
                        value={cfg.default_effort || 'medium'}
                        onChange={(e) => updatePath(['pools', 'pool_a', 'models', key, 'default_effort'], e.target.value)}
                      >
                        {EFFORTS.map((ef) => (
                          <option key={ef} value={ef}>
                            {ef}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="card">
              <div className="card-hdr">
                <div className="card-title">⚡ Pool B (OpenAI Codex CLI) &amp; Pool C (Anthropic Claude Code CLI)</div>
                <div className="row-start">
                  <label className="row-start">
                    <input
                      type="checkbox"
                      checked={Boolean(poolB.auto_enabled)}
                      onChange={(e) => updatePath(['pools', 'pool_b', 'auto_enabled'], e.target.checked)}
                    />
                    <span>Pool B Auto</span>
                  </label>
                  <label className="row-start">
                    <input
                      type="checkbox"
                      checked={Boolean(poolC.auto_enabled)}
                      onChange={(e) => updatePath(['pools', 'pool_c', 'auto_enabled'], e.target.checked)}
                    />
                    <span>Pool C Auto</span>
                  </label>
                </div>
              </div>

              <div className="subgrid">
                <div className="item">
                  <strong>Pool B (Codex CLI)</strong>
                  {['t1_reserve', 't2_ui', 't3_backend', 't4_deep', 'rca'].map((tier) => {
                    const m = poolB.models?.[tier] || {};
                    return (
                      <div className="row" key={tier} style={{ borderTop: '1px solid var(--brd-1)', paddingTop: 6 }}>
                        <span className="mono" style={{ minWidth: 85 }}>
                          {tier}
                        </span>
                        <input
                          style={{ flex: 1, minWidth: 110 }}
                          value={m.primary || ''}
                          onChange={(e) => updatePath(['pools', 'pool_b', 'models', tier, 'primary'], e.target.value)}
                        />
                        <select
                          value={m.primary_effort || 'medium'}
                          onChange={(e) =>
                            updatePath(['pools', 'pool_b', 'models', tier, 'primary_effort'], e.target.value)
                          }
                        >
                          {EFFORTS.map((ef) => (
                            <option key={ef} value={ef}>
                              {ef}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>

                <div className="item">
                  <strong>Pool C (Claude Code CLI)</strong>
                  {['t1_reserve', 't2_ui', 't3_backend', 't4_deep', 'rca'].map((tier) => {
                    const m = poolC.models?.[tier] || {};
                    return (
                      <div className="row" key={tier} style={{ borderTop: '1px solid var(--brd-1)', paddingTop: 6 }}>
                        <span className="mono" style={{ minWidth: 85 }}>
                          {tier}
                        </span>
                        <input
                          style={{ flex: 1, minWidth: 110 }}
                          value={m.primary || ''}
                          onChange={(e) => updatePath(['pools', 'pool_c', 'models', tier, 'primary'], e.target.value)}
                        />
                        <select
                          value={m.primary_effort || 'medium'}
                          onChange={(e) =>
                            updatePath(['pools', 'pool_c', 'models', tier, 'primary_effort'], e.target.value)
                          }
                        >
                          {EFFORTS.map((ef) => (
                            <option key={ef} value={ef}>
                              {ef}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="card">
              <div className="card-hdr">
                <div className="card-title">🔀 Tier Cascades (`ui`, `backend`, `deep`, `flash`) &amp; Review Gates (`R1`–`R3`)</div>
                <span className="pill bad">⛔ Pool D (DeepSeek): STRICTLY MANUAL-ONLY ({poolD.invocation_mode || 'manual_only'})</span>
              </div>
              <div className="subgrid">
                {Object.entries(tierCascades).map(([tier, arr]: [string, any]) => (
                  <div className="item" key={tier}>
                    <strong>--tier {tier}</strong>
                    {Array.isArray(arr) &&
                      arr.map((step: any, idx: number) => (
                        <div className="row" key={idx}>
                          <span className="muted">Βήμα {idx + 1}</span>
                          <select
                            value={step.pool}
                            onChange={(e) => {
                              const nextArr = [...arr];
                              nextArr[idx] = { ...nextArr[idx], pool: e.target.value };
                              updatePath(['tier_cascades', tier], nextArr);
                            }}
                          >
                            {POOLS_OPT.map((p) => (
                              <option key={p} value={p}>
                                {p}
                              </option>
                            ))}
                          </select>
                          <span className="mono muted">{step.tier_key}</span>
                        </div>
                      ))}
                  </div>
                ))}
              </div>

              <div className="subgrid">
                {Object.entries(reviewCascades).map(([rk, rcfg]: [string, any]) => (
                  <div className="item" key={rk}>
                    <div className="row">
                      <strong className="mono">{rk.toUpperCase()} Review Gate</strong>
                      <select
                        value={rcfg.primary_pool || 'pool_b'}
                        onChange={(e) => {
                          const p = e.target.value;
                          updatePath(['review_cascades', rk, 'primary_pool'], p);
                          updatePath(['review_cascades', rk, 'cascade'], p === 'pool_c' ? ['pool_c', 'pool_b'] : ['pool_b', 'pool_c']);
                        }}
                      >
                        <option value="pool_b">Primary: Pool B (Codex)</option>
                        <option value="pool_c">Primary: Pool C (Claude)</option>
                      </select>
                    </div>
                    <div className="row muted mono">
                      <span>Codex: {rcfg.pool_b?.model} ({rcfg.pool_b?.effort})</span>
                      <span>Claude: {rcfg.pool_c?.model} ({rcfg.pool_c?.effort})</span>
                    </div>
                  </div>
                ))}
              </div>

              {showRawJson && <pre className="log">{JSON.stringify(draft, null, 2)}</pre>}
            </div>
          </>
        )
      )}
    </>
  );
};
