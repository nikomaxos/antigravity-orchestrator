export type TabId = 'sync' | 'models' | 'skills' | 'quota' | 'workspaces';

export interface FleetNode {
  nodeId: string;
  label: string;
  location: string;
  os: string;
  platform: string;
  hostname?: string | null;
  commit?: string | null;
  schemaVersion?: string | null;
  online: boolean;
  inSync?: boolean;
  lastSeenAt?: string | null;
  lastSyncAt?: string | null;
  lastSyncStatus?: string | null;
  lastSyncDurationMs?: number | null;
  workspacesSynced?: number;
  gatekeeperHealthy?: boolean | null;
}

export interface SkillItem {
  name: string;
  enabled: boolean;
  slashCommand: boolean;
  globalDefault: { enabled: boolean; slashCommand: boolean };
  localOverride: { enabled?: boolean; slashCommand?: boolean } | null;
  description: string;
  hasScripts: boolean;
  filePath: string;
  repoFilePath: string;
}

export type SkillOrigin =
  | 'core_orchestrator'
  | 'vault'
  | 'agy_global'
  | 'agy_plugin'
  | 'workspace'
  | 'external_cli';

export type SkillTargetKey = 'agy' | 'claude' | 'codex' | 'opencode';

export interface SkillSecurityFinding {
  severity: 'critical' | 'warn';
  rule: string;
  file: string;
  line: number;
  snippet: string;
}

export interface SkillSecurityReport {
  verdict: 'safe' | 'warn' | 'blocked';
  nonOverridable: boolean;
  findings: SkillSecurityFinding[];
}

export interface SkillGitSource {
  repoUrl: string;
  branch: string;
  subpath: string;
  commitSha: string;
  installedAt: string;
  updatedAt: string;
}

export interface CatalogSkillItem {
  id: string;
  name: string;
  origin: SkillOrigin;
  originLabel: string;
  pluginName?: string;
  workspacePath?: string;
  cliSource?: 'claude' | 'codex' | 'opencode';
  description: string;
  slashCommand: boolean;
  enabled: boolean;
  protected: boolean;
  readOnly: boolean;
  canForkToVault?: boolean;
  canAdopt?: boolean;
  hasScripts: boolean;
  files: string[];
  filePath: string;
  dirPath: string;
  tags: string[];
  targets: Record<SkillTargetKey, boolean>;
  targetStatus: Record<SkillTargetKey, string>;
  gitSource?: SkillGitSource | null;
  riskOverride?: boolean;
  fleetSynced: boolean;
  assignedWorkspaces?: string[];
  security: SkillSecurityReport;
  metaTokens: number;
  bodyTokens: number;
}

export interface SkillPreset {
  id: string;
  label: string;
  description: string;
  skills: string[];
  matchTags?: string[];
  targets: SkillTargetKey[];
}

export interface SkillsManagerState {
  vaultDir: string;
  globalSkillsJsonFile: string;
  settings: {
    linkMode: 'auto' | 'symlink' | 'copy';
    targetPaths: Record<'claude' | 'codex' | 'opencode', string>;
    effectiveTargetPaths: Record<'claude' | 'codex' | 'opencode', string>;
  };
  summary: {
    totalCatalog: number;
    vaultCount: number;
    activeByTarget: Record<SkillTargetKey, number>;
    fleetSyncedCount: number;
    unmanagedCliCount: number;
    activeAgyMetaTokens: number;
    activeAgyBodyTokens: number;
    rulesBudgetTokens: number;
    securityCounts: { safe: number; warn: number; blocked: number };
  };
  items: CatalogSkillItem[];
  presets: SkillPreset[];
  workspaceAssignments: Record<string, string[]>;
}

export interface ModelOption {
  value: string;
  label: string;
  group?: string;
  browserOnly?: boolean;
}

export type ModelCatalog = Record<'pool_a' | 'pool_a_plus' | 'pool_b' | 'pool_c' | 'pool_d', ModelOption[]>;

export interface CliPoolInfo {
  id: string;
  cli: string;
  label: string;
  installed: boolean;
  path: string;
  version: string;
  installedSemver?: string;
  latestVersion?: string | null;
  updateAvailable?: boolean;
  installMethod?: string;
  authStatus: string;
  authCommand: string;
  manualOnly?: boolean;
}

export interface CliUpgradeResultItem {
  cli: string;
  status: string;
  method: string;
  beforeVersion: string;
  afterVersion: string;
  latestVersion?: string | null;
  ok: boolean;
  message: string;
}

export interface CliUpgradeSummary {
  timestamp: string;
  ok: boolean;
  quiet: boolean;
  results: CliUpgradeResultItem[];
}

export interface CooldownEntry {
  key: string;
  pool: string;
  model: string;
  reason: string;
  untilEpoch: number;
  untilIso: string | null;
  remainingSec: number;
  active: boolean;
}

export interface WorkspaceItem {
  path: string;
  name: string;
  exists: boolean;
  hasGit: boolean;
  hasAgents: boolean;
  hasHooks: boolean;
  routingAligned: boolean;
  dirtyAgents: boolean;
  gates: Record<string, { status: string; signed: boolean; updatedAt: string | null }>;
}

export interface Pool0BotRun {
  runId: string;
  botId: string;
  mode: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  ok: boolean;
  summary: string;
  checks: Array<{ id: string; status: string; detail: string }>;
  estimatedTokensSaved?: number;
}

export interface Pool0BotCatalogItem {
  botId: string;
  label: string;
  description: string;
  script: string;
  defaultMode: string;
  estimatedTokensSaved: number;
}

export interface DashboardState {
  generatedAt: string;
  platform: string;
  osType: string;
  hostname: string;
  initialTab?: TabId;
  repoGit: {
    repoDir: string;
    exists: boolean;
    head: string | null;
    shortHead: string | null;
    branch: string | null;
    dirtyCount: number;
    aheadCount: number;
    lastSyncEpoch?: number | null;
    lastSyncIso?: string | null;
  };
  fleet: {
    configured: boolean;
    online: boolean;
    error?: string;
    nodeId?: string;
    latestCommit?: string;
    schemaVersion?: string;
    connectedCount?: number;
    totalNodes?: number;
    lastPushAt?: string;
    nodes: FleetNode[];
  };
  daemons: {
    gatekeeper: { healthy: boolean; detail: string };
    languageServer: { healthy: boolean; address: string };
    sseDaemon: { active: boolean; pid: number | null };
    dailyTimerActive: boolean | null;
    turboCitc: boolean;
  };
  mirrors: {
    aligned: boolean;
    mirrorCount: number;
    uniqueHashes: number;
    mirrors: Array<{ label: string; path: string; exists: boolean; sha256: string | null }>;
  };
  routing: {
    sourcePath: string | null;
    data: Record<string, any> | null;
    localOverride: Record<string, any>;
    effectiveGuard: {
      ctx_hard_limit_tokens: number;
      ctx_warn_tokens: number;
      warn_threshold_pct: number;
      reinject_minutes: number;
      reserve_threshold_pct: number;
      restore_threshold_pct: number;
      five_hour_token_budget: number;
    };
  };
  modelCatalog?: ModelCatalog;
  skills: SkillItem[];
  skillsManager?: SkillsManagerState;
  siblingPlugins: Array<{ dir: string; name: string; displayName: string; version: string; description: string }>;
  clis: {
    checkedAt: string;
    deep: boolean;
    tools: { node: string; git: boolean; jq: boolean; curl: boolean };
    pools: Record<string, CliPoolInfo>;
    lastUpgradeSummary?: CliUpgradeSummary | null;
  };
  quota: {
    budgetScriptFound: boolean;
    quotaFile: Record<string, any> | null;
    meter: Record<string, any> | null;
  };
  cooldowns: {
    file: string;
    error: string | null;
    entries: CooldownEntry[];
  };
  workspacesInfo: {
    workspaces: WorkspaceItem[];
    candidates: Array<{ path: string; name: string; hasAgents: boolean }>;
  };
  pool0Bots: {
    catalog: Pool0BotCatalogItem[];
    config: {
      bots: Record<string, { enabled: boolean; schedule: string; timeoutSec: number; maxLogLines?: number }>;
    };
    recentRuns: Pool0BotRun[];
  };
}

export type CallToolFn = (name: string, args?: Record<string, unknown>) => Promise<Record<string, any>>;
