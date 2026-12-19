import React, { useMemo, useState } from 'react';
import {
  CallToolFn,
  CatalogSkillItem,
  DashboardState,
  SkillItem,
  SkillOrigin,
  SkillSecurityReport,
  SkillTargetKey,
} from '../types';

interface Props {
  state: DashboardState;
  busy: boolean;
  skillScope: 'local' | 'global';
  setSkillScope: (scope: 'local' | 'global') => void;
  onAction: (label: string, fn: () => Promise<void>) => Promise<void>;
  callTool: CallToolFn;
  onStateUpdated: (next: DashboardState) => void;
  onToggleCoreSkill: (
    sk: SkillItem,
    patch: { enabled?: boolean; slashCommand?: boolean; resetLocal?: boolean }
  ) => Promise<void>;
  onOpenFile?: (filePath: string) => void;
}

type DrawerKind = 'none' | 'studio' | 'import' | 'presets' | 'settings';
type OriginFilter = 'all' | SkillOrigin;
type TargetFilter = 'all' | SkillTargetKey;

interface ImportCandidate {
  name: string;
  subpath: string;
  description: string;
  hasScripts: boolean;
  files: string[];
  metaTokens: number;
  bodyTokens: number;
  alreadyInVault: boolean;
  security: SkillSecurityReport;
}

const TARGET_LABELS: Record<SkillTargetKey, string> = {
  agy: 'AGY',
  claude: 'Claude',
  codex: 'Codex',
  opencode: 'OpenCode',
};

const ORIGIN_FILTERS: Array<{ id: OriginFilter; label: string }> = [
  { id: 'all', label: 'Όλα' },
  { id: 'vault', label: '🗄️ Vault' },
  { id: 'core_orchestrator', label: '🧠 Core (6)' },
  { id: 'agy_global', label: '🌐 Global/Fleet' },
  { id: 'workspace', label: '📁 Workspaces' },
  { id: 'external_cli', label: '📥 Unmanaged CLIs' },
  { id: 'agy_plugin', label: '🔌 Plugins' },
];

export const SkillsManagerPanel: React.FC<Props> = ({
  state,
  busy,
  skillScope,
  setSkillScope,
  onAction,
  callTool,
  onStateUpdated,
  onToggleCoreSkill,
  onOpenFile,
}) => {
  const mgr = state.skillsManager;
  const [drawer, setDrawer] = useState<DrawerKind>('none');
  const [search, setSearch] = useState('');
  const [originFilter, setOriginFilter] = useState<OriginFilter>('all');
  const [targetFilter, setTargetFilter] = useState<TargetFilter>('all');
  const [expandedFindingsId, setExpandedFindingsId] = useState<string | null>(null);
  const [confirmDeleteName, setConfirmDeleteName] = useState<string | null>(null);

  // Studio Drawer State
  const [studioMode, setStudioMode] = useState<'create' | 'edit' | 'view'>('create');
  const [studioName, setStudioName] = useState('');
  const [studioDesc, setStudioDesc] = useState('');
  const [studioTags, setStudioTags] = useState('');
  const [studioSlash, setStudioSlash] = useState(true);
  const [studioBody, setStudioBody] = useState('');
  const [studioTargets, setStudioTargets] = useState<Record<SkillTargetKey, boolean>>({
    agy: true,
    claude: true,
    codex: true,
    opencode: false,
  });
  const [studioFiles, setStudioFiles] = useState<string[]>([]);
  const [studioSecurity, setStudioSecurity] = useState<SkillSecurityReport | null>(null);
  const [studioPreviewMode, setStudioPreviewMode] = useState<'edit' | 'preview'>('edit');
  const [studioOriginItem, setStudioOriginItem] = useState<CatalogSkillItem | null>(null);

  // Importer Drawer State
  const [importSource, setImportSource] = useState('');
  const [importBranch, setImportBranch] = useState('');
  const [importSubpath, setImportSubpath] = useState('');
  const [importCandidates, setImportCandidates] = useState<ImportCandidate[]>([]);
  const [importSelected, setImportSelected] = useState<Record<string, boolean>>({});
  const [importTargets, setImportTargets] = useState<Record<SkillTargetKey, boolean>>({
    agy: true,
    claude: true,
    codex: true,
    opencode: false,
  });
  const [importMeta, setImportMeta] = useState<{ repoUrl?: string; branch?: string; commitSha?: string } | null>(null);

  // Presets & Workspaces Drawer State
  const [newPresetId, setNewPresetId] = useState('');
  const [newPresetLabel, setNewPresetLabel] = useState('');
  const [selectedWs, setSelectedWs] = useState<string>(() => state.workspacesInfo.workspaces[0]?.path || '');
  const [wsSelectedSkills, setWsSelectedSkills] = useState<Record<string, boolean>>({});

  // Settings Drawer State
  const [linkMode, setLinkMode] = useState<'auto' | 'symlink' | 'copy'>(mgr?.settings.linkMode || 'auto');
  const [pathClaude, setPathClaude] = useState(mgr?.settings.targetPaths.claude || '');
  const [pathCodex, setPathCodex] = useState(mgr?.settings.targetPaths.codex || '');
  const [pathOpencode, setPathOpencode] = useState(mgr?.settings.targetPaths.opencode || '');

  const coreByName = useMemo(() => {
    const m = new Map<string, SkillItem>();
    for (const sk of state.skills) m.set(sk.name, sk);
    return m;
  }, [state.skills]);

  const vaultItems = useMemo(
    () => (mgr?.items || []).filter((i) => i.origin === 'vault'),
    [mgr?.items]
  );

  const filteredItems = useMemo(() => {
    if (!mgr) return [];
    const q = search.trim().toLowerCase();
    return mgr.items.filter((it) => {
      if (originFilter !== 'all' && it.origin !== originFilter) return false;
      if (targetFilter !== 'all' && !it.targets?.[targetFilter]) return false;
      if (!q) return true;
      return (
        it.name.toLowerCase().includes(q) ||
        it.description.toLowerCase().includes(q) ||
        it.originLabel.toLowerCase().includes(q) ||
        it.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [mgr, search, originFilter, targetFilter]);

  if (!mgr) return null;

  const { summary } = mgr;
  const budgetPct = Math.min(100, Math.round((summary.activeAgyMetaTokens / (summary.rulesBudgetTokens || 20000)) * 1000) / 10);
  const budgetColor = budgetPct >= 45 ? 'var(--bad)' : budgetPct >= 25 ? 'var(--warn)' : 'var(--ok)';

  const studioEstMetaTokens = Math.max(8, Math.ceil((studioName.length + studioDesc.length + 36) / 4));
  const studioEstBodyTokens = Math.max(studioEstMetaTokens, Math.ceil((studioDesc.length + studioBody.length + 80) / 4));

  const openNewStudio = () => {
    setStudioMode('create');
    setStudioOriginItem(null);
    setStudioName('');
    setStudioDesc('');
    setStudioTags('');
    setStudioSlash(true);
    setStudioBody('# Οδηγίες Skill\n\n## Βήματα\n1. Περίγραψε το workflow.\n2. Επαλήθευσε το αποτέλεσμα.\n');
    setStudioTargets({ agy: true, claude: true, codex: true, opencode: false });
    setStudioFiles([]);
    setStudioSecurity(null);
    setStudioPreviewMode('edit');
    setDrawer('studio');
  };

  const openItemStudio = async (item: CatalogSkillItem, mode: 'edit' | 'view') => {
    await onAction(`Φόρτωση ${item.name}`, async () => {
      const res = await callTool('app_skills_manage', {
        action: 'read_content',
        filePath: item.filePath,
      });
      setStudioMode(mode);
      setStudioOriginItem(item);
      setStudioName(res.name || item.name);
      setStudioDesc(res.description || item.description);
      setStudioTags(item.tags.join(', '));
      setStudioSlash(typeof res.slashCommand === 'boolean' ? res.slashCommand : item.slashCommand);
      setStudioBody(res.body || '');
      setStudioTargets({ ...item.targets });
      setStudioFiles(Array.isArray(res.files) ? res.files : item.files);
      setStudioSecurity(res.security || item.security);
      setStudioPreviewMode(mode === 'view' ? 'preview' : 'edit');
      setDrawer('studio');
    });
  };

  const saveStudio = () =>
    onAction(studioMode === 'create' ? `Δημιουργία ${studioName}` : `Ενημέρωση ${studioName}`, async () => {
      const tags = studioTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const res = await callTool('app_skills_manage', {
        action: studioMode === 'create' ? 'create' : 'update_content',
        skillName: studioName.trim(),
        description: studioDesc.trim(),
        slashCommand: studioSlash,
        body: studioBody,
        tags,
        targets: studioTargets,
      });
      if (res.state) onStateUpdated(res.state as DashboardState);
      if (res.security) setStudioSecurity(res.security);
      if (!res.blockedBySecurity) setDrawer('none');
    });

  const toggleVaultTarget = (item: CatalogSkillItem, target: SkillTargetKey) =>
    onAction(`${item.name}: ${TARGET_LABELS[target]}`, async () => {
      const nextTargets = { ...item.targets, [target]: !item.targets[target] };
      const res = await callTool('app_skills_manage', {
        action: 'set_targets',
        skillName: item.name,
        targets: nextTargets,
      });
      if (res.state) onStateUpdated(res.state as DashboardState);
    });

  const toggleVaultSlash = (item: CatalogSkillItem) =>
    onAction(`${item.name}: Slash`, async () => {
      const res = await callTool('app_skills_manage', {
        action: 'set_targets',
        skillName: item.name,
        slashCommand: !item.slashCommand,
      });
      if (res.state) onStateUpdated(res.state as DashboardState);
    });

  const toggleVaultFleet = (item: CatalogSkillItem) =>
    onAction(`${item.name}: Fleet Sync`, async () => {
      const res = await callTool('app_skills_manage', {
        action: 'toggle_fleet',
        skillName: item.name,
        fleetEnabled: !item.fleetSynced,
      });
      if (res.state) onStateUpdated(res.state as DashboardState);
    });

  const adoptCliSkill = (item: CatalogSkillItem) =>
    onAction(`Adopt ${item.name} από ${item.cliSource}`, async () => {
      const res = await callTool('app_skills_manage', {
        action: 'adopt',
        skillName: item.name,
        cliSource: item.cliSource,
      });
      if (res.state) onStateUpdated(res.state as DashboardState);
    });

  const forkToVault = (item: CatalogSkillItem) =>
    onAction(`Fork ${item.name} στο Vault`, async () => {
      const res = await callTool('app_skills_manage', {
        action: 'fork_to_vault',
        filePath: item.filePath,
        targetName: item.name,
        targets: { agy: true, claude: false, codex: false, opencode: false },
      });
      if (res.state) onStateUpdated(res.state as DashboardState);
    });

  const deleteVaultSkill = (item: CatalogSkillItem) =>
    onAction(`Διαγραφή ${item.name}`, async () => {
      const res = await callTool('app_skills_manage', {
        action: 'delete',
        skillName: item.name,
        removeFromFleet: item.fleetSynced,
      });
      setConfirmDeleteName(null);
      if (res.state) onStateUpdated(res.state as DashboardState);
    });

  const discoverImport = () =>
    onAction('Σάρωση πηγής skills', async () => {
      const res = await callTool('app_skills_import', {
        action: 'discover',
        source: importSource.trim(),
        branch: importBranch.trim(),
        subpath: importSubpath.trim(),
      });
      const cands = (Array.isArray(res.candidates) ? res.candidates : []) as ImportCandidate[];
      setImportCandidates(cands);
      setImportMeta(res.source || null);
      const sel: Record<string, boolean> = {};
      for (const c of cands) {
        sel[c.name] = c.security.verdict !== 'blocked';
      }
      setImportSelected(sel);
    });

  const installSelectedImports = () =>
    onAction('Εγκατάσταση επιλεγμένων skills', async () => {
      const names = Object.entries(importSelected)
        .filter(([, v]) => v)
        .map(([k]) => k);
      const res = await callTool('app_skills_import', {
        action: 'install',
        source: importSource.trim(),
        branch: importBranch.trim(),
        subpath: importSubpath.trim(),
        skillNames: names,
        targets: importTargets,
      });
      if (res.state) onStateUpdated(res.state as DashboardState);
      setImportCandidates([]);
      setDrawer('none');
    });

  const updateGitSkills = (skillName?: string) =>
    onAction(skillName ? `Update ${skillName}` : 'Update όλων των Git skills', async () => {
      const res = await callTool('app_skills_import', {
        action: 'update',
        ...(skillName ? { skillName } : {}),
      });
      if (res.state) onStateUpdated(res.state as DashboardState);
    });

  const runSecurityAudit = () =>
    onAction('Zero-Trust Security Audit', async () => {
      const res = await callTool('app_skills_audit', {});
      if (res.state) onStateUpdated(res.state as DashboardState);
    });

  const openPresetsDrawer = () => {
    const firstWs = selectedWs || state.workspacesInfo.workspaces[0]?.path || '';
    setSelectedWs(firstWs);
    const assigned = new Set(mgr.workspaceAssignments[firstWs] || []);
    const map: Record<string, boolean> = {};
    for (const v of vaultItems) map[v.name] = assigned.has(v.name);
    setWsSelectedSkills(map);
    setDrawer(drawer === 'presets' ? 'none' : 'presets');
  };

  const onWorkspaceSelectChange = (wsPath: string) => {
    setSelectedWs(wsPath);
    const assigned = new Set(mgr.workspaceAssignments[wsPath] || []);
    const map: Record<string, boolean> = {};
    for (const v of vaultItems) map[v.name] = assigned.has(v.name);
    setWsSelectedSkills(map);
  };

  const applyPreset = (presetId: string) =>
    onAction(`Εφαρμογή Preset ${presetId}`, async () => {
      const res = await callTool('app_skills_preset', { action: 'apply_preset', presetId });
      if (res.state) onStateUpdated(res.state as DashboardState);
    });

  const saveCurrentAsPreset = () =>
    onAction(`Αποθήκευση Preset ${newPresetId}`, async () => {
      const activeNames = vaultItems.filter((v) => Object.values(v.targets).some(Boolean)).map((v) => v.name);
      const res = await callTool('app_skills_preset', {
        action: 'save_preset',
        presetId: newPresetId.trim(),
        label: newPresetLabel.trim() || newPresetId.trim(),
        description: `Custom preset (${activeNames.length} skills)`,
        skills: activeNames,
        targets: ['agy', 'claude', 'codex', 'opencode'],
      });
      setNewPresetId('');
      setNewPresetLabel('');
      if (res.state) onStateUpdated(res.state as DashboardState);
    });

  const saveWorkspaceSkills = () =>
    onAction(`Ανάθεση skills στο ${selectedWs.split('/').pop()}`, async () => {
      const skillNames = Object.entries(wsSelectedSkills)
        .filter(([, on]) => on)
        .map(([k]) => k);
      const res = await callTool('app_skills_preset', {
        action: 'set_workspace_skills',
        workspacePath: selectedWs,
        skillNames,
      });
      if (res.state) onStateUpdated(res.state as DashboardState);
    });

  const openSettingsDrawer = () => {
    setLinkMode(mgr.settings.linkMode);
    setPathClaude(mgr.settings.targetPaths.claude);
    setPathCodex(mgr.settings.targetPaths.codex);
    setPathOpencode(mgr.settings.targetPaths.opencode);
    setDrawer(drawer === 'settings' ? 'none' : 'settings');
  };

  const saveSettings = () =>
    onAction('Αποθήκευση ρυθμίσεων Targets & Sync Mode', async () => {
      const res = await callTool('app_skills_manage', {
        action: 'save_settings',
        linkMode,
        targetPaths: { claude: pathClaude, codex: pathCodex, opencode: pathOpencode },
      });
      if (res.state) onStateUpdated(res.state as DashboardState);
      setDrawer('none');
    });

  const securityBadge = (sec: SkillSecurityReport, id: string) => {
    const cls = sec.verdict === 'safe' ? 'ok' : sec.verdict === 'warn' ? 'warn' : 'bad';
    const icon = sec.verdict === 'safe' ? '🛡️ SAFE' : sec.verdict === 'warn' ? '⚠️ WARN' : '🚨 BLOCKED';
    return (
      <button
        className={`pill ${cls}`}
        style={{ cursor: sec.findings.length > 0 ? 'pointer' : 'default' }}
        onClick={() => sec.findings.length > 0 && setExpandedFindingsId(expandedFindingsId === id ? null : id)}
        title={sec.findings.length > 0 ? 'Κλικ για προβολή ευρημάτων ασφαλείας' : 'Καθαρό'}
      >
        {icon}
        {sec.findings.length > 0 ? ` (${sec.findings.length})` : ''}
      </button>
    );
  };

  return (
    <div className="card">
      <div className="card-hdr">
        <div>
          <div className="card-title">
            🎛️ Ενοποιημένος Cross-CLI Skills Manager ({summary.totalCatalog} Discovered · {summary.vaultCount} Vault SSOT)
          </div>
          <div className="muted">
            Vault: <span className="mono">{mgr.vaultDir}</span> · AGY Discovery: <span className="mono">skills.json</span> · Fleet Synced: {summary.fleetSyncedCount}
          </div>
        </div>
        <div className="row-start">
          <button className="primary sm" disabled={busy} onClick={openNewStudio}>
            ➕ Νέο Skill
          </button>
          <button className="sm" disabled={busy} onClick={() => setDrawer(drawer === 'import' ? 'none' : 'import')}>
            🌐 Εισαγωγή (GitHub / Path)
          </button>
          <button className="sm" disabled={busy} onClick={() => updateGitSkills()}>
            🔄 Update Git
          </button>
          <button className="sm" disabled={busy} onClick={openPresetsDrawer}>
            🗂️ Presets &amp; Workspaces
          </button>
          <button className="sm" disabled={busy} onClick={runSecurityAudit}>
            🔍 Audit
          </button>
          <button className="sm" disabled={busy} onClick={openSettingsDrawer}>
            ⚙️ Targets &amp; Paths
          </button>
        </div>
      </div>

      {/* Context Token Budget & Target Summary */}
      <div className="item" style={{ gap: 8 }}>
        <div className="row">
          <div>
            <strong>📊 Antigravity Context Budget (`&lt;skills&gt;` metadata):</strong>{' '}
            <span className="mono">
              ~{summary.activeAgyMetaTokens.toLocaleString()} / {summary.rulesBudgetTokens.toLocaleString()} tokens ({budgetPct}%)
            </span>
            <span className="muted" style={{ marginLeft: 8 }}>
              (Πλήρες σώμα ενεργών: ~{summary.activeAgyBodyTokens.toLocaleString()} tok)
            </span>
          </div>
          <div className="row-start">
            <span className="pill info">AGY: {summary.activeByTarget.agy}</span>
            <span className="pill info">Claude: {summary.activeByTarget.claude}</span>
            <span className="pill info">Codex: {summary.activeByTarget.codex}</span>
            <span className="pill info">OpenCode: {summary.activeByTarget.opencode}</span>
            <span className="pill ok">🛡️ {summary.securityCounts.safe}</span>
            {summary.securityCounts.warn > 0 && <span className="pill warn">⚠️ {summary.securityCounts.warn}</span>}
            {summary.securityCounts.blocked > 0 && <span className="pill bad">🚨 {summary.securityCounts.blocked}</span>}
          </div>
        </div>
        <div className="progress-track">
          <div className="progress-fill" style={{ width: `${budgetPct}%`, background: budgetColor }} />
        </div>
      </div>

      {/* Inline Drawers */}
      {drawer === 'studio' && (
        <div className="drawer-panel">
          <div className="row">
            <strong>
              {studioMode === 'create'
                ? '✏️ Split-Pane SKILL.md Studio — Νέο Vault Skill'
                : studioMode === 'edit'
                ? `✏️ Split-Pane SKILL.md Studio — /${studioName}`
                : `🔍 Προβολή SKILL.md — /${studioName}`}
            </strong>
            <div className="row-start">
              <button className="sm" onClick={() => setStudioPreviewMode(studioPreviewMode === 'edit' ? 'preview' : 'edit')}>
                {studioPreviewMode === 'edit' ? '👁️ Preview' : '📝 Editor'}
              </button>
              <button className="sm" onClick={() => setDrawer('none')}>✕ Κλείσιμο</button>
            </div>
          </div>

          <div className="studio-split">
            <div className="field-grid" style={{ gridTemplateColumns: '1fr', alignContent: 'start' }}>
              <div className="field">
                <label>Όνομα Skill (slug: a-z, 0-9, -)</label>
                <input
                  value={studioName}
                  disabled={studioMode !== 'create' || busy}
                  placeholder="π.χ. postgres-perf-audit"
                  onChange={(e) => setStudioName(e.target.value)}
                />
              </div>
              <div className="field">
                <label>
                  Description (Trigger στο Prompt) ·{' '}
                  <span className="mono">~{studioEstMetaTokens} meta tok</span>{' '}
                  {studioDesc.trim().length < 25 ? '⚠️ Πολύ σύντομο' : '✓ Καλό trigger'}
                </label>
                <textarea
                  rows={3}
                  disabled={studioMode === 'view' || busy}
                  value={studioDesc}
                  placeholder="Use this skill when the user asks to..."
                  onChange={(e) => setStudioDesc(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Tags (διαχωρισμένα με κόμμα)</label>
                <input
                  disabled={studioMode === 'view' || busy}
                  value={studioTags}
                  placeholder="ui, react, backend, security"
                  onChange={(e) => setStudioTags(e.target.value)}
                />
              </div>
              <div className="row-start">
                <label className="check-row">
                  <input
                    type="checkbox"
                    disabled={studioMode === 'view' || busy}
                    checked={studioSlash}
                    onChange={(e) => setStudioSlash(e.target.checked)}
                  />
                  <span>Slash Command (`/{studioName || 'skill'}`)</span>
                </label>
              </div>
              {studioMode !== 'view' && (
                <div className="field">
                  <label>Ενεργά Targets</label>
                  <div className="row-start">
                    {(['agy', 'claude', 'codex', 'opencode'] as SkillTargetKey[]).map((t) => (
                      <label className="check-row" key={t}>
                        <input
                          type="checkbox"
                          disabled={busy}
                          checked={studioTargets[t]}
                          onChange={(e) => setStudioTargets({ ...studioTargets, [t]: e.target.checked })}
                        />
                        <span>{TARGET_LABELS[t]}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
              {studioFiles.length > 0 && (
                <div className="muted">
                  Αρχεία φακέλου: <span className="mono">{studioFiles.join(', ')}</span>
                </div>
              )}
            </div>

            <div className="field">
              <label>
                {studioPreviewMode === 'edit' ? 'Markdown Body (SKILL.md)' : 'Προεπισκόπηση (Frontmatter + Body)'} ·{' '}
                <span className="mono">~{studioEstBodyTokens} total tok</span>
              </label>
              {studioPreviewMode === 'edit' && studioMode !== 'view' ? (
                <textarea
                  className="code-editor"
                  disabled={busy}
                  value={studioBody}
                  onChange={(e) => setStudioBody(e.target.value)}
                />
              ) : (
                <pre className="preview-box mono">
                  {`---\nname: ${studioName}\ndescription: ${JSON.stringify(studioDesc)}\n${studioSlash ? '' : 'disable-slash-command: true\n'}---\n\n${studioBody}`}
                </pre>
              )}
            </div>
          </div>

          {studioSecurity && studioSecurity.findings.length > 0 && (
            <div className="findings-list">
              <strong>🛡️ Security Findings ({studioSecurity.verdict.toUpperCase()}):</strong>
              {studioSecurity.findings.map((f, i) => (
                <div key={i} className="mono muted">
                  [{f.severity}] {f.rule} ({f.file}:{f.line}) — {f.snippet}
                </div>
              ))}
            </div>
          )}

          <div className="row">
            <div className="row-start">
              {studioOriginItem?.canForkToVault && (
                <button className="sm primary" disabled={busy} onClick={() => forkToVault(studioOriginItem)}>
                  🍴 Fork στο Vault
                </button>
              )}
            </div>
            {studioMode !== 'view' && (
              <button className="primary" disabled={busy || !studioName.trim()} onClick={saveStudio}>
                💾 Αποθήκευση &amp; Sync Targets
              </button>
            )}
          </div>
        </div>
      )}

      {drawer === 'import' && (
        <div className="drawer-panel">
          <div className="row">
            <strong>🌐 Εισαγωγή Skill από GitHub, HTTPS Repo ή Τοπικό Φάκελο</strong>
            <button className="sm" onClick={() => setDrawer('none')}>✕ Κλείσιμο</button>
          </div>
          <div className="field-grid">
            <div className="field" style={{ gridColumn: 'span 2' }}>
              <label>Πηγή (`owner/repo`, `owner/repo@skill`, `owner/repo/tree/branch/subpath`, `https://...`, ή local path)</label>
              <input
                value={importSource}
                placeholder="π.χ. anthropics/skills ή ~/my-local-skills"
                onChange={(e) => setImportSource(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Branch (προαιρετικό)</label>
              <input value={importBranch} placeholder="main" onChange={(e) => setImportBranch(e.target.value)} />
            </div>
            <div className="field">
              <label>Subpath (προαιρετικό)</label>
              <input value={importSubpath} placeholder="skills/react" onChange={(e) => setImportSubpath(e.target.value)} />
            </div>
          </div>
          <div className="row-start">
            <button className="primary" disabled={busy || !importSource.trim()} onClick={discoverImport}>
              🔍 Σάρωση &amp; Έλεγχος Ασφαλείας
            </button>
            {importMeta?.commitSha && (
              <span className="pill info mono">
                {importMeta.branch || 'HEAD'} @ {importMeta.commitSha}
              </span>
            )}
          </div>

          {importCandidates.length > 0 && (
            <>
              <div className="subgrid">
                {importCandidates.map((c) => (
                  <div className="item" key={`${c.name}:${c.subpath}`}>
                    <div className="row">
                      <label className="row-start" style={{ cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          disabled={c.security.verdict === 'blocked'}
                          checked={Boolean(importSelected[c.name])}
                          onChange={(e) => setImportSelected({ ...importSelected, [c.name]: e.target.checked })}
                        />
                        <strong className="mono">/{c.name}</strong>
                      </label>
                      {securityBadge(c.security, `imp:${c.name}`)}
                    </div>
                    <div className="muted">{c.description || '—'}</div>
                    <div className="muted mono">
                      subpath: {c.subpath} · ~{c.metaTokens} meta / ~{c.bodyTokens} body tok
                      {c.alreadyInVault ? ' · (υπάρχει ήδη: θα γίνει overwrite)' : ''}
                    </div>
                    {c.security.findings.length > 0 && (
                      <div className="muted mono" style={{ color: 'var(--warn)' }}>
                        {c.security.findings[0].rule}: {c.security.findings[0].snippet}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <div className="row">
                <div className="row-start">
                  <span className="muted">Ενεργοποίηση στα CLIs:</span>
                  {(['agy', 'claude', 'codex', 'opencode'] as SkillTargetKey[]).map((t) => (
                    <label className="check-row" key={t}>
                      <input
                        type="checkbox"
                        checked={importTargets[t]}
                        onChange={(e) => setImportTargets({ ...importTargets, [t]: e.target.checked })}
                      />
                      <span>{TARGET_LABELS[t]}</span>
                    </label>
                  ))}
                </div>
                <button
                  className="primary"
                  disabled={busy || !Object.values(importSelected).some(Boolean)}
                  onClick={installSelectedImports}
                >
                  ⬇️ Εγκατάσταση Επιλεγμένων
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {drawer === 'presets' && (
        <div className="drawer-panel">
          <div className="row">
            <strong>🗂️ Presets &amp; Per-Workspace `.agents/skills.json` Scoping</strong>
            <button className="sm" onClick={() => setDrawer('none')}>✕ Κλείσιμο</button>
          </div>
          <div className="subgrid">
            <div className="item">
              <strong>⚡ Αποθηκευμένα Presets</strong>
              {mgr.presets.map((p) => (
                <div className="row" key={p.id}>
                  <div>
                    <div><strong>{p.label}</strong></div>
                    <div className="muted">{p.description}</div>
                  </div>
                  <button className="sm primary" disabled={busy} onClick={() => applyPreset(p.id)}>
                    Εφαρμογή
                  </button>
                </div>
              ))}
              <div className="row" style={{ marginTop: 6 }}>
                <input
                  placeholder="preset-id"
                  value={newPresetId}
                  onChange={(e) => setNewPresetId(e.target.value)}
                  style={{ flex: 1 }}
                />
                <input
                  placeholder="Τίτλος Preset"
                  value={newPresetLabel}
                  onChange={(e) => setNewPresetLabel(e.target.value)}
                  style={{ flex: 1.5 }}
                />
                <button className="sm" disabled={busy || !newPresetId.trim()} onClick={saveCurrentAsPreset}>
                  💾 Save Ενεργών
                </button>
              </div>
            </div>

            <div className="item">
              <strong>📁 Per-Workspace Vault Scope (`.agents/skills.json`)</strong>
              <select value={selectedWs} onChange={(e) => onWorkspaceSelectChange(e.target.value)}>
                {state.workspacesInfo.workspaces.map((ws) => (
                  <option key={ws.path} value={ws.path}>
                    {ws.name} ({ws.path})
                  </option>
                ))}
              </select>
              {vaultItems.length === 0 ? (
                <div className="muted">Δεν υπάρχουν ακόμα Vault skills. Δημιούργησε ή εισήγαγε ένα πρώτα.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 160, overflow: 'auto' }}>
                  {vaultItems.map((v) => (
                    <label className="check-row" key={v.name}>
                      <input
                        type="checkbox"
                        checked={Boolean(wsSelectedSkills[v.name])}
                        onChange={(e) => setWsSelectedSkills({ ...wsSelectedSkills, [v.name]: e.target.checked })}
                      />
                      <span className="mono">/{v.name}</span>
                      <span className="muted">~{v.metaTokens} tok</span>
                    </label>
                  ))}
                </div>
              )}
              <button
                className="primary sm"
                disabled={busy || !selectedWs}
                onClick={saveWorkspaceSkills}
              >
                💾 Αποθήκευση Workspace `.agents/skills.json`
              </button>
            </div>
          </div>
        </div>
      )}

      {drawer === 'settings' && (
        <div className="drawer-panel">
          <div className="row">
            <strong>⚙️ Διαδρομές Targets &amp; Στρατηγική Συγχρονισμού (Cross-OS)</strong>
            <button className="sm" onClick={() => setDrawer('none')}>✕ Κλείσιμο</button>
          </div>
          <div className="field-grid">
            <div className="field">
              <label>Μέθοδος Sync εξωτερικών CLIs</label>
              <select value={linkMode} onChange={(e) => setLinkMode(e.target.value as 'auto' | 'symlink' | 'copy')}>
                <option value="auto">Auto (Symlink Linux / Copy σε OneDrive Windows)</option>
                <option value="symlink">Symlink / Junction</option>
                <option value="copy">Copy (Ασφαλές για OneDrive / Sandbox)</option>
              </select>
            </div>
            <div className="field">
              <label>Claude Skills Dir (προεπιλογή: {mgr.settings.effectiveTargetPaths.claude})</label>
              <input value={pathClaude} placeholder="Default ~/.claude/skills" onChange={(e) => setPathClaude(e.target.value)} />
            </div>
            <div className="field">
              <label>Codex Skills Dir (προεπιλογή: {mgr.settings.effectiveTargetPaths.codex})</label>
              <input value={pathCodex} placeholder="Default ~/.codex/skills" onChange={(e) => setPathCodex(e.target.value)} />
            </div>
            <div className="field">
              <label>OpenCode Skills Dir (προεπιλογή: {mgr.settings.effectiveTargetPaths.opencode})</label>
              <input value={pathOpencode} placeholder="Default ~/.config/opencode/skills" onChange={(e) => setPathOpencode(e.target.value)} />
            </div>
          </div>
          <div className="row-start">
            <button className="primary" disabled={busy} onClick={saveSettings}>
              💾 Αποθήκευση &amp; Reconcile All Targets
            </button>
          </div>
        </div>
      )}

      {/* Search & Multi-Filter Strip */}
      <div className="row">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="🔎 Αναζήτηση skill, περιγραφής ή #tag..."
          style={{ flex: '1 1 220px' }}
        />
        <div className="filter-strip">
          {ORIGIN_FILTERS.map((f) => (
            <button
              key={f.id}
              className={`filter-chip ${originFilter === f.id ? 'active' : ''}`}
              onClick={() => setOriginFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>
        <select value={targetFilter} onChange={(e) => setTargetFilter(e.target.value as TargetFilter)}>
          <option value="all">Target: Όλα</option>
          <option value="agy">Target: AGY</option>
          <option value="claude">Target: Claude</option>
          <option value="codex">Target: Codex</option>
          <option value="opencode">Target: OpenCode</option>
        </select>
      </div>

      {/* Core Scope Switch when viewing core skills */}
      {(originFilter === 'all' || originFilter === 'core_orchestrator') && (
        <div className="row">
          <span className="muted">
            Core Orchestrator Scope (6 protected skills · επιβιώνουν του <span className="mono">agy-arch-sync</span>):
          </span>
          <div className="row-start">
            <button className={`sm ${skillScope === 'local' ? 'primary' : ''}`} onClick={() => setSkillScope('local')}>
              🖥️ Local Override
            </button>
            <button className={`sm ${skillScope === 'global' ? 'primary' : ''}`} onClick={() => setSkillScope('global')}>
              🌐 Global Fleet
            </button>
          </div>
        </div>
      )}

      {/* Unified Skill Cards Grid */}
      <div className="subgrid">
        {filteredItems.map((item) => {
          const coreSk = item.origin === 'core_orchestrator' ? coreByName.get(item.name) : undefined;
          return (
            <div className="item" key={item.id}>
              <div className="row">
                <div className="row-start">
                  <strong className="mono">/{item.name}</strong>
                  <span className="pill info">{item.originLabel}</span>
                </div>
                <div className="row-start">
                  {securityBadge(item.security, item.id)}
                  <span className="pill mono" title="Metadata tokens / Full SKILL.md tokens">
                    ~{item.metaTokens}/{item.bodyTokens}t
                  </span>
                </div>
              </div>

              <div className="muted">{item.description || '—'}</div>

              {item.tags.length > 0 && (
                <div className="row-start">
                  {item.tags.map((t) => (
                    <span className="pill" key={t}>#{t}</span>
                  ))}
                  {item.gitSource?.commitSha && (
                    <span className="pill info mono">@{item.gitSource.commitSha.slice(0, 7)}</span>
                  )}
                  {item.assignedWorkspaces && item.assignedWorkspaces.length > 0 && (
                    <span className="pill ok">📁 {item.assignedWorkspaces.length} ws</span>
                  )}
                </div>
              )}

              {expandedFindingsId === item.id && item.security.findings.length > 0 && (
                <div className="findings-list">
                  {item.security.findings.map((f, idx) => (
                    <div key={idx} className="mono muted">
                      <strong style={{ color: f.severity === 'critical' ? 'var(--bad)' : 'var(--warn)' }}>
                        [{f.severity}]
                      </strong>{' '}
                      {f.rule} @ {f.file}:{f.line} — {f.snippet}
                    </div>
                  ))}
                </div>
              )}

              {/* Origin-specific Controls */}
              {item.origin === 'vault' && (
                <>
                  <div className="row-start">
                    {(['agy', 'claude', 'codex', 'opencode'] as SkillTargetKey[]).map((t) => {
                      const isConflict = item.targetStatus?.[t] === 'conflict_unmanaged';
                      const isOn = Boolean(item.targets[t]);
                      return (
                        <button
                          key={t}
                          disabled={busy}
                          className={`target-btn ${isConflict ? 'conflict' : isOn ? 'on' : ''}`}
                          onClick={() => toggleVaultTarget(item, t)}
                          title={isConflict ? 'Υπάρχει unmanaged φάκελος χρήστη στο target dir' : `Toggle ${TARGET_LABELS[t]}`}
                        >
                          {isConflict ? '⚠ ' : isOn ? '✓ ' : ''}
                          {TARGET_LABELS[t]}
                        </button>
                      );
                    })}
                    <button
                      disabled={busy}
                      className={`target-btn ${item.slashCommand ? 'on' : ''}`}
                      onClick={() => toggleVaultSlash(item)}
                    >
                      /{item.slashCommand ? 'ON' : 'OFF'}
                    </button>
                    <button
                      disabled={busy}
                      className={`target-btn ${item.fleetSynced ? 'fleet-on' : ''}`}
                      onClick={() => toggleVaultFleet(item)}
                      title="Προώθηση στο global/gemini/config/skills του orchestrator για Fleet SSE Sync"
                    >
                      🌐 Fleet
                    </button>
                  </div>
                  <div className="row" style={{ marginTop: 2 }}>
                    <div className="row-start">
                      <button className="sm" disabled={busy} onClick={() => openItemStudio(item, 'edit')}>
                        ✏️ Studio
                      </button>
                      {item.gitSource?.repoUrl && (
                        <button className="sm" disabled={busy} onClick={() => updateGitSkills(item.name)}>
                          ⬆️ Update
                        </button>
                      )}
                      {onOpenFile && (
                        <button className="sm" onClick={() => onOpenFile(item.filePath)}>
                          📄 Side Pane
                        </button>
                      )}
                    </div>
                    <div className="row-start">
                      {confirmDeleteName === item.name ? (
                        <>
                          <button className="sm danger" disabled={busy} onClick={() => deleteVaultSkill(item)}>
                            Επιβεβαίωση
                          </button>
                          <button className="sm" onClick={() => setConfirmDeleteName(null)}>Ακύρωση</button>
                        </>
                      ) : (
                        <button className="sm danger" disabled={busy} onClick={() => setConfirmDeleteName(item.name)}>
                          🗑️
                        </button>
                      )}
                    </div>
                  </div>
                </>
              )}

              {item.origin === 'core_orchestrator' && coreSk && (
                <div className="row" style={{ marginTop: 2 }}>
                  <div className="row-start">
                    <button
                      className={`sm ${coreSk.enabled ? 'primary' : ''}`}
                      disabled={busy}
                      onClick={() => onToggleCoreSkill(coreSk, { enabled: !coreSk.enabled })}
                    >
                      {coreSk.enabled ? 'Απενεργοποίηση' : 'Ενεργοποίηση'}
                    </button>
                    <button
                      className="sm"
                      disabled={busy}
                      onClick={() => onToggleCoreSkill(coreSk, { slashCommand: !coreSk.slashCommand })}
                    >
                      Slash: {coreSk.slashCommand ? 'ON' : 'OFF'}
                    </button>
                    {coreSk.localOverride && skillScope === 'local' && (
                      <button className="sm" disabled={busy} onClick={() => onToggleCoreSkill(coreSk, { resetLocal: true })}>
                        ↺ Default
                      </button>
                    )}
                  </div>
                  <div className="row-start">
                    <button className="sm" disabled={busy} onClick={() => openItemStudio(item, 'view')}>
                      🔍 Προβολή
                    </button>
                    {onOpenFile && (
                      <button className="sm" onClick={() => onOpenFile(item.filePath)}>
                        📄 SKILL.md
                      </button>
                    )}
                  </div>
                </div>
              )}

              {item.origin === 'external_cli' && (
                <div className="row" style={{ marginTop: 2 }}>
                  <button className="sm primary" disabled={busy} onClick={() => adoptCliSkill(item)}>
                    📥 Adopt στο Vault
                  </button>
                  <div className="row-start">
                    <button className="sm" disabled={busy} onClick={() => openItemStudio(item, 'view')}>
                      🔍 Προβολή
                    </button>
                    {onOpenFile && (
                      <button className="sm" onClick={() => onOpenFile(item.filePath)}>
                        📄 SKILL.md
                      </button>
                    )}
                  </div>
                </div>
              )}

              {(item.origin === 'agy_global' || item.origin === 'agy_plugin' || item.origin === 'workspace') && (
                <div className="row" style={{ marginTop: 2 }}>
                  <div className="row-start">
                    <button className="sm" disabled={busy} onClick={() => openItemStudio(item, 'view')}>
                      🔍 Προβολή
                    </button>
                    {item.canForkToVault && (
                      <button className="sm primary" disabled={busy} onClick={() => forkToVault(item)}>
                        🍴 Fork στο Vault
                      </button>
                    )}
                  </div>
                  {onOpenFile && (
                    <button className="sm" onClick={() => onOpenFile(item.filePath)}>
                      📄 SKILL.md
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {filteredItems.length === 0 && (
        <div className="muted" style={{ textAlign: 'center', padding: 12 }}>
          Δεν βρέθηκαν skills με τα τρέχοντα φίλτρα.
        </div>
      )}
    </div>
  );
};
