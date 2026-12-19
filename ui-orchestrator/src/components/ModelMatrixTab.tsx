import React, { useEffect, useState } from 'react';
import { CallToolFn, DashboardState, ModelCatalog, ModelOption } from '../types';

interface Props {
  state: DashboardState;
  busy: boolean;
  onAction: (label: string, fn: () => Promise<void>) => Promise<void>;
  callTool: CallToolFn;
  onStateUpdated: (next: DashboardState) => void;
}

const EFFORTS = ['low', 'medium', 'high', 'xhigh'];
const POOLS_OPT = ['pool_b', 'pool_c', 'pool_a'];

const DEFAULT_MODEL_CATALOG: ModelCatalog = {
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
};

interface ModelSelectProps {
  value: string;
  options: ModelOption[];
  onChange: (val: string) => void;
  allowBrowserOnly?: boolean;
  allowEmpty?: boolean;
  emptyLabel?: string;
  style?: React.CSSProperties;
  title?: string;
}

const ModelSelect: React.FC<ModelSelectProps> = ({
  value,
  options,
  onChange,
  allowBrowserOnly = false,
  allowEmpty = false,
  emptyLabel = '— Κανένα —',
  style,
  title,
}) => {
  const filtered = options.filter((o) => allowBrowserOnly || !o.browserOnly);
  const hasCurrent = Boolean(value) && filtered.some((o) => o.value === value);
  const ungrouped: ModelOption[] = [];
  const groups = new Map<string, ModelOption[]>();
  for (const opt of filtered) {
    if (opt.group) {
      const list = groups.get(opt.group) || [];
      list.push(opt);
      groups.set(opt.group, list);
    } else {
      ungrouped.push(opt);
    }
  }

  return (
    <select value={value || ''} onChange={(e) => onChange(e.target.value)} style={style} title={title}>
      {allowEmpty && <option value="">{emptyLabel}</option>}
      {Boolean(value) && !hasCurrent && (
        <option value={value}>{value} (τρέχον)</option>
      )}
      {ungrouped.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
      {Array.from(groups.entries()).map(([groupName, groupOpts]) => (
        <optgroup key={groupName} label={groupName}>
          {groupOpts.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
};

function inferClaudeFallbackAlias(modelId: string): string {
  const lower = String(modelId || '').toLowerCase();
  if (lower.includes('opus')) return 'opus';
  if (lower.includes('haiku')) return 'haiku';
  return 'sonnet';
}

function inferEffortSuffix(modelId: string): string | null {
  const m = String(modelId || '').match(/-(low|medium|high|xhigh)$/);
  return m ? m[1] : null;
}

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

  const updatePaths = (updates: Array<{ pathParts: string[]; val: any; deleteWhenEmpty?: boolean }>) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const clone = JSON.parse(JSON.stringify(prev));
      for (const { pathParts, val, deleteWhenEmpty } of updates) {
        let cur = clone;
        for (let i = 0; i < pathParts.length - 1; i += 1) {
          if (!cur[pathParts[i]] || typeof cur[pathParts[i]] !== 'object') cur[pathParts[i]] = {};
          cur = cur[pathParts[i]];
        }
        const leaf = pathParts[pathParts.length - 1];
        if (deleteWhenEmpty && (val === '' || val === null || val === undefined)) {
          delete cur[leaf];
        } else {
          cur[leaf] = val;
        }
      }
      return clone;
    });
  };

  const updatePath = (pathParts: string[], val: any, deleteWhenEmpty = false) =>
    updatePaths([{ pathParts, val, deleteWhenEmpty }]);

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
  const catalog = state.modelCatalog || DEFAULT_MODEL_CATALOG;
  const poolA = draft?.pools?.pool_a?.models || {};
  const poolAPlus = draft?.pools?.pool_a_plus?.models || {};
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
              <div className="card-title">🤖 Pool A (Antigravity Native Gemini) — Επιλογή Μοντέλων ανά Tier</div>
              <div className="subgrid">
                {Object.entries(poolA).map(([key, cfg]: [string, any]) => {
                  const isBrowserTier = key === 'browser_subagent';
                  const secondaryField = cfg.escalation_id !== undefined ? 'escalation_id' : 'fallback_id';
                  const secondaryLabel = secondaryField === 'escalation_id' ? 'Escalation Model' : 'Fallback Model';
                  return (
                    <div className="item" key={key}>
                      <div className="row">
                        <strong className="mono">{key}</strong>
                        {cfg.browser_only && <span className="pill warn">BROWSER ONLY</span>}
                      </div>
                      <div className="field">
                        <label>Primary Model</label>
                        <ModelSelect
                          value={cfg.id || ''}
                          options={catalog.pool_a}
                          allowBrowserOnly={isBrowserTier}
                          onChange={(val) => {
                            const suffix = inferEffortSuffix(val);
                            const updates: Array<{ pathParts: string[]; val: any }> = [
                              { pathParts: ['pools', 'pool_a', 'models', key, 'id'], val },
                            ];
                            if (suffix) {
                              updates.push({ pathParts: ['pools', 'pool_a', 'models', key, 'default_effort'], val: suffix });
                            }
                            updatePaths(updates);
                          }}
                        />
                      </div>
                      <div className="field">
                        <label>{secondaryLabel}</label>
                        <ModelSelect
                          value={cfg[secondaryField] || ''}
                          options={catalog.pool_a}
                          allowBrowserOnly={isBrowserTier}
                          allowEmpty
                          emptyLabel="— Χωρίς fallback —"
                          onChange={(val) =>
                            updatePath(['pools', 'pool_a', 'models', key, secondaryField], val, true)
                          }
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
                  );
                })}
              </div>
            </div>

            {Object.keys(poolAPlus).length > 0 && (
              <div className="card">
                <div className="card-title">✨ Pool A+ (Antigravity Plus Credit Bundle)</div>
                <div className="subgrid">
                  {Object.entries(poolAPlus).map(([key, cfg]: [string, any]) => (
                    <div className="item" key={key}>
                      <strong className="mono">{key}</strong>
                      <div className="field">
                        <label>Plus Model ID</label>
                        <ModelSelect
                          value={cfg.id || ''}
                          options={catalog.pool_a_plus}
                          onChange={(val) => updatePath(['pools', 'pool_a_plus', 'models', key, 'id'], val)}
                        />
                      </div>
                      {cfg.role && <div className="muted">{cfg.role}</div>}
                    </div>
                  ))}
                </div>
              </div>
            )}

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
                      <div
                        key={tier}
                        style={{ borderTop: '1px solid var(--brd-1)', paddingTop: 6, display: 'flex', flexDirection: 'column', gap: 4 }}
                      >
                        <div className="row">
                          <span className="mono" style={{ minWidth: 82 }}>
                            {tier}
                          </span>
                          <ModelSelect
                            style={{ flex: 1, minWidth: 120 }}
                            value={m.primary || ''}
                            options={catalog.pool_b}
                            title="Primary Codex Model"
                            onChange={(val) => updatePath(['pools', 'pool_b', 'models', tier, 'primary'], val)}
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
                        <div className="row">
                          <span className="muted" style={{ minWidth: 82 }}>
                            ↳ Fallback
                          </span>
                          <ModelSelect
                            style={{ flex: 1, minWidth: 120 }}
                            value={m.fallback || ''}
                            options={catalog.pool_b}
                            allowEmpty
                            title="Fallback Codex Model"
                            onChange={(val) => updatePath(['pools', 'pool_b', 'models', tier, 'fallback'], val, true)}
                          />
                          <select
                            value={m.fallback_effort || m.primary_effort || 'medium'}
                            onChange={(e) =>
                              updatePath(['pools', 'pool_b', 'models', tier, 'fallback_effort'], e.target.value)
                            }
                          >
                            {EFFORTS.map((ef) => (
                              <option key={ef} value={ef}>
                                {ef}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="item">
                  <strong>Pool C (Claude Code CLI)</strong>
                  {['t1_reserve', 't2_ui', 't3_backend', 't4_deep', 'rca'].map((tier) => {
                    const m = poolC.models?.[tier] || {};
                    const showOpusEsc = tier === 't4_deep' || tier === 'rca' || Boolean(m.opus_escalation);
                    return (
                      <div
                        key={tier}
                        style={{ borderTop: '1px solid var(--brd-1)', paddingTop: 6, display: 'flex', flexDirection: 'column', gap: 4 }}
                      >
                        <div className="row">
                          <span className="mono" style={{ minWidth: 82 }}>
                            {tier}
                          </span>
                          <ModelSelect
                            style={{ flex: 1, minWidth: 120 }}
                            value={m.primary || ''}
                            options={catalog.pool_c}
                            title="Primary Claude Model"
                            onChange={(val) =>
                              updatePaths([
                                { pathParts: ['pools', 'pool_c', 'models', tier, 'primary'], val },
                                {
                                  pathParts: ['pools', 'pool_c', 'models', tier, 'fallback'],
                                  val: inferClaudeFallbackAlias(val),
                                },
                              ])
                            }
                          />
                          <select
                            value={m.primary_effort || 'medium'}
                            onChange={(e) =>
                              updatePaths([
                                { pathParts: ['pools', 'pool_c', 'models', tier, 'primary_effort'], val: e.target.value },
                                { pathParts: ['pools', 'pool_c', 'models', tier, 'fallback_effort'], val: e.target.value },
                              ])
                            }
                          >
                            {EFFORTS.map((ef) => (
                              <option key={ef} value={ef}>
                                {ef}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="row">
                          <span className="muted" style={{ minWidth: 82 }}>
                            ↳ Fallback
                          </span>
                          <ModelSelect
                            style={{ flex: 1, minWidth: 120 }}
                            value={m.fallback || ''}
                            options={catalog.pool_c}
                            allowEmpty
                            title="Fallback Claude Alias / Model"
                            onChange={(val) => updatePath(['pools', 'pool_c', 'models', tier, 'fallback'], val, true)}
                          />
                          <select
                            value={m.fallback_effort || m.primary_effort || 'medium'}
                            onChange={(e) =>
                              updatePath(['pools', 'pool_c', 'models', tier, 'fallback_effort'], e.target.value)
                            }
                          >
                            {EFFORTS.map((ef) => (
                              <option key={ef} value={ef}>
                                {ef}
                              </option>
                            ))}
                          </select>
                        </div>
                        {showOpusEsc && (
                          <div className="row">
                            <span className="muted" style={{ minWidth: 82 }}>
                              ↳ --opus
                            </span>
                            <ModelSelect
                              style={{ flex: 1, minWidth: 120 }}
                              value={m.opus_escalation || ''}
                              options={catalog.pool_c}
                              allowEmpty
                              title="Bounded --opus Escalation Model"
                              onChange={(val) =>
                                updatePath(['pools', 'pool_c', 'models', tier, 'opus_escalation'], val, true)
                              }
                            />
                            <select
                              value={m.opus_escalation_effort || 'high'}
                              onChange={(e) =>
                                updatePath(['pools', 'pool_c', 'models', tier, 'opus_escalation_effort'], e.target.value)
                              }
                            >
                              {EFFORTS.map((ef) => (
                                <option key={ef} value={ef}>
                                  {ef}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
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
                          updatePaths([
                            { pathParts: ['review_cascades', rk, 'primary_pool'], val: p },
                            {
                              pathParts: ['review_cascades', rk, 'cascade'],
                              val: p === 'pool_c' ? ['pool_c', 'pool_b'] : ['pool_b', 'pool_c'],
                            },
                          ]);
                        }}
                      >
                        <option value="pool_b">Primary: Pool B (Codex)</option>
                        <option value="pool_c">Primary: Pool C (Claude)</option>
                      </select>
                    </div>
                    <div className="row">
                      <span className="muted" style={{ minWidth: 72 }}>
                        Codex
                      </span>
                      <ModelSelect
                        style={{ flex: 1, minWidth: 110 }}
                        value={rcfg.pool_b?.model || ''}
                        options={catalog.pool_b}
                        onChange={(val) =>
                          updatePaths([
                            { pathParts: ['review_cascades', rk, 'pool_b', 'model'], val },
                            { pathParts: ['pools', 'pool_b', 'models', 'review', rk, 'model'], val },
                          ])
                        }
                      />
                      <select
                        value={rcfg.pool_b?.effort || 'medium'}
                        onChange={(e) =>
                          updatePaths([
                            { pathParts: ['review_cascades', rk, 'pool_b', 'effort'], val: e.target.value },
                            { pathParts: ['pools', 'pool_b', 'models', 'review', rk, 'effort'], val: e.target.value },
                          ])
                        }
                      >
                        {EFFORTS.map((ef) => (
                          <option key={ef} value={ef}>
                            {ef}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="row">
                      <span className="muted" style={{ minWidth: 72 }}>
                        Claude
                      </span>
                      <ModelSelect
                        style={{ flex: 1, minWidth: 110 }}
                        value={rcfg.pool_c?.model || ''}
                        options={catalog.pool_c}
                        onChange={(val) => {
                          const alias = inferClaudeFallbackAlias(val);
                          updatePaths([
                            { pathParts: ['review_cascades', rk, 'pool_c', 'model'], val },
                            { pathParts: ['review_cascades', rk, 'pool_c', 'fallback'], val: alias },
                            { pathParts: ['pools', 'pool_c', 'models', 'review', rk, 'primary'], val },
                            { pathParts: ['pools', 'pool_c', 'models', 'review', rk, 'fallback'], val: alias },
                          ]);
                        }}
                      />
                      <select
                        value={rcfg.pool_c?.effort || 'medium'}
                        onChange={(e) =>
                          updatePaths([
                            { pathParts: ['review_cascades', rk, 'pool_c', 'effort'], val: e.target.value },
                            { pathParts: ['pools', 'pool_c', 'models', 'review', rk, 'effort'], val: e.target.value },
                          ])
                        }
                      >
                        {EFFORTS.map((ef) => (
                          <option key={ef} value={ef}>
                            {ef}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="row">
                      <span className="muted" style={{ minWidth: 72 }}>
                        Pool A
                      </span>
                      <ModelSelect
                        style={{ flex: 1, minWidth: 110 }}
                        value={rcfg.pool_a_fallback?.model || ''}
                        options={catalog.pool_a}
                        allowBrowserOnly={false}
                        allowEmpty
                        onChange={(val) => {
                          const suffix = inferEffortSuffix(val);
                          const updates: Array<{ pathParts: string[]; val: any; deleteWhenEmpty?: boolean }> = [
                            { pathParts: ['review_cascades', rk, 'pool_a_fallback', 'model'], val, deleteWhenEmpty: true },
                          ];
                          if (suffix) {
                            updates.push({ pathParts: ['review_cascades', rk, 'pool_a_fallback', 'effort'], val: suffix });
                          }
                          updatePaths(updates);
                        }}
                      />
                      <select
                        value={rcfg.pool_a_fallback?.effort || 'high'}
                        onChange={(e) =>
                          updatePath(['review_cascades', rk, 'pool_a_fallback', 'effort'], e.target.value)
                        }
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

              <div className="item">
                <div className="row">
                  <strong>⛔ Pool D (OpenCode + DeepSeek — Strictly Manual-Only /opencode)</strong>
                  <span className="pill bad">auto_enabled: ΟΧΙ (κλειδωμένο)</span>
                </div>
                <div className="subgrid">
                  {['t1_flash', 'stage0', 'pro_fallback'].map((tier) => {
                    const m = poolD.models?.[tier] || {};
                    return (
                      <div className="field" key={tier}>
                        <label>{tier} (Primary Model)</label>
                        <ModelSelect
                          value={m.primary || ''}
                          options={catalog.pool_d}
                          onChange={(val) => updatePath(['pools', 'pool_d', 'models', tier, 'primary'], val)}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              {showRawJson && <pre className="log">{JSON.stringify(draft, null, 2)}</pre>}
            </div>
          </>
        )
      )}
    </>
  );
};
