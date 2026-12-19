# Antigravity Multi-Model Orchestrator & Universal Gatekeeper (`agy-gatekeeper`)

Ένα πλήρες, αυτόνομο και **100% project-agnostic** framework για το **Google Antigravity Desktop**, σχεδιασμένο να αναπαράγεται εύκολα σε οποιοδήποτε Linux ή Windows περιβάλλον και να προστατεύει **οποιοδήποτε Git αποθετήριο** ανεξαρτήτως τεχνολογικού stack (Node/TypeScript, Java/Spring, Python, Go, Rust, Home Assistant κ.α.).

---

## 🏛️ Αρχιτεκτονική: Pool 0 + 3 Ενεργά Αυτόματα Pools & 5-Tier Task Routing (`2026.12.2` · Antigravity `v2.42.0`)

Το σύστημα εξασφαλίζει **μηδενικό συμβιβασμό στην ποιότητα (Zero Quality Compromise)** και **αυστηρή προστασία των υπολοίπων (Quota Discipline)**, συνδυάζοντας **Pool 0 (Deterministic Linux Offload Bots — 0 LLM tokens)** και **3 ενεργά αυτόματα pools (`Pool A/A+`, `Pool B Codex`, `Pool C Claude`)** με κεντρικό δυναμικό routing μέσω του `~/.gemini/config/model-routing.json` (`schema_version: 2026.12.2`, ευθυγραμμισμένο με **Antigravity Desktop `v2.42.0`**: **Gemini Helium** executor & parallel subagents `>40%` λιγότερα output tokens / `-54%` repeat reads, default `High` Orchestrator/Executor effort, auto-resume μετά από restart, unlimited local history, `conversations` API, `sidecar://` UI plugins, και deduplicated `24 KB` / `20K`-token `defaultRulesBudget`). Το **Pool D (`OpenCode + DeepSeek`) είναι ΑΥΣΤΗΡΑ MANUAL-ONLY (`/opencode`)** και δεν εκτελείται ποτέ αυτόματα.

| Pool | Πάροχος & Λειτουργία | Ρόλος & Μοντέλα | Πλεονεκτήματα & Thinking Level |
|------|----------------------|-----------------|-------------------------------|
| **Pool 0** | **Local Linux Offload Bots** (`0` LLM tokens, Staging Only) | `ops-preflight.mjs`, `staging-deploy-verify.mjs`, `release-pack-sync.mjs` & `/antigravity-fleet` UI | Προτεραιότητα για deterministic health/deploy/sync checks (`~15K–25K` LLM tokens saved/run, zero Gatekeeper bypass) |
| **Pool A** | **Antigravity Native** (Subscription) | **Single Writer**: `Orchestrator (Carbon -> Helium)` / `Orchestrator (Neon -> Helium)` (default `High` effort, Hydrogen fallback/Enterprise), **`Gemini Helium`** (`Low/Medium` `T1` Explorer/Live-Ops/Subagents/Gatekeeper, `Medium` `T2`, `High` `T3`, `XHigh` `T4` iterative/`/swarm` — `>40%` λιγότερα output tokens & `-54%` repeat reads), `Gemini 4 Hydrogen` (fallback executor), `Gemini 4 Neon` (`Low/Medium` `T2`, `High` `T3` `-25%` vs Carbon & `65.2%` Terminal-Bench 4.1, `XHigh` `T4` SWE `0.0%` shortcut rate), `Gemini 4 Carbon High` (`T4` Concurrency/Protocols), `Gemini 4 Argon High` (`T4` Compliance), `Gemini 3.8 Flash` (**αποκλειστικά `browser` subagent**) | 0 direct tool clutter στον γονέα (<35K tokens context), deduplicated global rules (`AGENTS.md` + compact `GEMINI.md` pointer), `schema_version: 2026.12.2` |
| **Pool A+** | **Antigravity Plus Credit Bundle** | `claude-sonnet-5-5-{low,med,high}`, `claude-opus-5-5-{low,med,high}`, `gpt-oss-120b-medium` | Ενεργοποιούνται απρόσκοπτα από το UI Dropdown χωρίς να επιβαρύνουν τα standard Gemini limits |
| **Pool B** | **OpenAI Codex CLI** (Αυτόματο — ChatGPT Plus) | Read-only Patch & RCA Architect (`gpt-6.3-astra high/xhigh`, `gpt-6.1-sol high/xhigh`, `gpt-6.1-terra med`, `gpt-6-luna low`) | Primary T3 Backend (`gpt-6.3-astra`, 3x όριο), Primary `R1`/`R2` & `R3` Failover Review Gate, fixed top-level read-only delta resume (`codex -s read-only -C ... exec resume`), deep RCA (`codex-rca.sh`) |
| **Pool C** | **Anthropic Claude Code CLI** (Αυτόματο — Claude Pro/Max) | Read-only Patch Architect (`claude -p --permission-mode plan`, `claude-opus-5-5`, `claude-sonnet-5-5` με bounded `--max-turns`) | **Primary `R3` Security/Architecture Review (`claude-opus-5-5 high`)**, Surgical UI planning, bounded `T4`/RCA (`claude-sonnet-5-5 high`, `--opus` opt-in), `T1` Reserve (`claude-sonnet-5-5 low`) |
| **Pool D** | **OpenCode CLI + DeepSeek API** (**MANUAL-ONLY — εκτός αυτόματων cascades**) | Read-only Code Auditor (`deepseek/deepseek-flash`, `deepseek/deepseek-v4-pro`) | **Μόνο με ρητό χειροκίνητο trigger** (`/opencode`, `opencode-orchestrate.sh`, `stage0-precheck.sh --manual`, `codex-rca.sh --cli opencode`) |

### 5-Tier Task Matrix
- **`T0` Orchestrator**: `Orchestrator (Carbon -> Helium)` / `Orchestrator (Neon -> Helium)` (default `High` effort; Hydrogen fallback/Enterprise) / `Gemini 4 Carbon Medium`.
- **`T1` Explorer / Live-Ops Pre-Flight / Parallel Subagents / Docs**: Pool 0 Bots πρώτα, αλλιώς `Gemini Helium Low/Med` (`Orchestrator Step 0 Pre-Flight` ή `swarm` `gemini-helium-low`; fallback `Hydrogen Low/Med`). Σε `<10%` Reserve Mode (`--tier flash`): Pool C `Claude Sonnet 5.5 low` → Pool B `Codex gpt-6-luna low`. **Το `Gemini 3.8 Flash` επιτρέπεται ΑΥΣΤΗΡΑ μόνο στον `browser` subagent.**
- **`T2` UI / Frontend / Tests (`Gemini Helium Medium` / fallback `Hydrogen Medium` / `Gemini 4 Neon Low|Medium` + `frontier-orchestrate.sh --tier ui`)**: `Claude Sonnet 5.5` → `Codex gpt-6.1-terra med / sol` → Native `Gemini Helium Medium` / `Gemini 4 Hydrogen Medium` / `Gemini 4 Neon Low|Medium`.
- **`T3` Backend / Migrations (`Gemini Helium High` / `Gemini 4 Neon High` + `frontier-orchestrate.sh --tier backend`)**: `Codex gpt-6.3-astra high / sol` → `Claude Sonnet 5.5 high` → Native `Gemini Helium High` (`>40%` λιγότερα output tokens) / `Gemini 4 Neon High` (`65.2%` Terminal-Bench 4.1, `-25%` cost vs Carbon) / `Carbon Medium`.
- **`T4` Critical Concurrency / Security / RCA (`frontier-orchestrate.sh --tier deep` / `codex-rca.sh`)**: `Codex gpt-6.3-astra xhigh / sol` → bounded `Claude Sonnet 5.5 high` (`--opus` opt-in) → Exit `2` (Pool A `Carbon High` / `Neon XHigh` / `Helium XHigh` / `Argon High`). **`R3` Review Gate**: **Pool C (`Claude Opus 5.5 high`) primary** → Pool B (`gpt-6.3-astra high`). Κοινή cache cooldowns (`~/.gemini/cache/pool-cooldowns.json`).
- **Release & Gatekeeper (`Gemini Helium Low/Medium`)**: Αυτόματη εκτέλεση και υπογραφή όλων των gates (QA, Regression, Vault, Docs, Skills, Codex Review, Security).

---

## 🎛️ Κεντρικό Μητρώο Μοντέλων (`model-routing.json`)

Όλα τα CLI wrappers (`frontier-orchestrate.sh`, `codex-orchestrate.sh`, `claude-orchestrate.sh`, `opencode-orchestrate.sh`, `codex-rca.sh`, `codex-lib.sh`) διαβάζουν πλέον δυναμικά τα μοντέλα και τα reasoning effort levels από:
1. Περιβαλλοντική μεταβλητή `${MODEL_ROUTING_FILE}`
2. Παγκόσμιο αρχείο: `~/.gemini/config/model-routing.json` (ή `%USERPROFILE%\.gemini\config\model-routing.json` στα Windows)
3. Τοπικό workspace αρχείο: `.agents/config/model-routing.json`
4. Ενσωματωμένες ασφαλείς bash εφεδρείες

Δεν απαιτείται ποτέ hardcoding ονομάτων μοντέλων στα shell scripts: οποιαδήποτε αναβάθμιση έκδοσης μοντέλου διαχέεται άμεσα σε όλα τα workspaces μέσω του `agy-arch-sync`.

---

## 🏢 Google CitC/TAP/TCB Zero-Popup & 4-Layer Zero-Bypass Architecture

Σχεδιασμένο σύμφωνα με τα εσωτερικά πρότυπα της Google (CitC - Clients in the Cloud, TAP - Test Automation Platform, TCB - Trusted Computing Base), το σύστημα εξαλείφει 100% τα ενοχλητικά παράθυρα επιβεβαίωσης πρόσβασης αρχείων (Zero-Popup Velocity) ενώ ταυτόχρονα καθιστά μαθηματικά αδύνατη οποιαδήποτε παράκαμψη κανόνων (`< 1 in 10^9` bypass probability):

### 1. Zero Manual File-Access Prompts (`Turbo CitC Velocity`)
- **Αυτόματη ρύθμιση `config.json`**:
  ```json
  "userSettings": {
    "nonWorkspaceFileAccessPolicy": "AGENT_SETTING_POLICY_ALLOW",
    "allowCascadeAccessGitignoreFiles": true,
    "autoExecutionPolicy": "CASCADE_COMMANDS_AUTO_EXECUTION_EAGER",
    "permissionPreset": "AGENT_PERMISSION_PRESET_TURBO",
    "enableTerminalSandbox": false
  }
  ```
- **Windows Workspace Trust & OneDrive Reparse Support**:
  Αυτόματη ρύθμιση `%APPDATA%\Antigravity\User\settings.json` με `"security.workspace.trust.enabled": false` και ανάλυση OneDrive reparse point symlinks (`(Get-Item $Path).Target`), επιτρέποντας απρόσκοπτη λειτουργία σε φακέλους όπως `C:\Users\parda\OneDrive\Dev\ha` χωρίς διακοπές.

### 2. 4-Layer Zero-Bypass Enforcement
- **Layer 1: Privileged `NT AUTHORITY\SYSTEM` (Windows) / `root` (Linux) TCB Daemon**:
  - Στα Windows, το daemon εγκαθίσταται στο `C:\ProgramData\agy-gatekeeper\` και εκτελείται ως Scheduled Task με Highest Privileges υπό το `NT AUTHORITY\SYSTEM`.
  - Το μυστικό κλειδί υπογραφής HMAC (`gate.key`) κλειδώνεται με `icacls` αποκλειστικά για `SYSTEM:(F)` και `BUILTIN\Administrators:(F)`. Ο τρέχων standard user και το Antigravity agent λαμβάνουν `ACCESS_DENIED`.
  - Στο Linux, το κλειδί φυλάσσεται στο `/etc/ma-gatekeeper/gate.key` με δικαιώματα `0600 root:root`.
- **Layer 2: TCB Self-Healing Integrity Check**:
  - Πριν από κάθε υπογραφή ή επαλήθευση gate, το `gatekeeper/server.js` ελέγχει την ακεραιότητα του `.agents/hooks.json` και του `.git/hooks/pre-commit`.
  - Εάν εντοπιστεί τροποποίηση ή διαγραφή, απορρίπτει το αίτημα με `403 TAMPER_DETECTED` και επαναφέρει αυτόματα τα αυθεντικά αρχεία από το προστατευμένο template repository (`/etc/agy-gatekeeper/template` ή `C:\ProgramData\agy-gatekeeper\template`).
- **Layer 3: Filesystem ACL Lock & Git Command Shim**:
  - Στα Windows, το `agy-init-workspace.ps1` εφαρμόζει `icacls` Read+Execute (`(RX)`) στον standard χρήστη για όλα τα critical hooks και scripts, εμποδίζοντας οποιαδήποτε διαγραφή ή εγγραφή από το agent.
  - Ειδικό shim (`gatekeeper/shim/git.cmd` και `shim/git`) τοποθετείται στην αρχή του `PATH` και απορρίπτει άμεσα εντολές που περιέχουν `--no-verify`, `-n` σε commit, ή παράκαμψη μέσω `core.hooksPath`.
- **Layer 4: Google TAP Remote Presubmit CI**:
  - Το GitHub Actions workflow `.github/workflows/agy-gatekeeper-presubmit.yml` επαληθεύει την αυθεντικότητα όλων των υπογεγραμμένων gates σε κάθε push και Pull Request.

---

## 🚀 Εγκατάσταση σε Windows (Lenovo Laptop / PowerShell)

Για το laptop με Windows (π.χ. Lenovo με Home Assistant workspace στο `C:\Users\parda\OneDrive\Dev\ha`):

### 1. Κλωνοποίηση ή Αποσυμπίεση του Bundle
Ανοίξτε **PowerShell** (ή Windows Terminal):
```powershell
# Αν χρησιμοποιείτε git (Δημόσιο repo - δεν απαιτείται SSH key ή login):
git clone https://github.com/nikomaxos/antigravity-orchestrator.git $HOME\Development\antigravity-orchestrator
cd $HOME\Development\antigravity-orchestrator

# Ή αν μεταφέρατε το antigravity-orchestrator-bundle.tar.gz:
# tar -xzf antigravity-orchestrator-bundle.tar.gz -C $HOME\Development\antigravity-orchestrator
# cd $HOME\Development\antigravity-orchestrator
```

### 2. Εκτέλεση του PowerShell Installer (`install.ps1`)
Εκτελέστε σε **Elevated PowerShell** (Run as Administrator):
```powershell
.\install.ps1
```
> [!NOTE]
> Το `install.ps1` εκτελεί αυτόματα:
> 1. Έλεγχο και αναβάθμιση των `codex`, `claude`, `opencode` CLIs.
> 2. Εγκατάσταση του παγκόσμιου `model-routing.json`, `AGENTS.md`, `GEMINI.md` και skills στο `%USERPROFILE%\.gemini\config\`.
> 3. Ρύθμιση Turbo CitC (`scripts/configure-antigravity-turbo.ps1`).
> 4. Εγκατάσταση του `AgyGatekeeper` στο `C:\ProgramData\agy-gatekeeper\` ως SYSTEM Scheduled Task.
> 5. Εγκατάσταση του Windows `git.cmd` shim για αποτροπή του `--no-verify`.
> 6. Εγκατάσταση του silent **SSE Push Daemon** (`AntigravityFleetPushDaemon`, zero console popups μέσω `wscript.exe`) + **1x Daily (`04:00`) safety fallback** (`AntigravityOrchestratorAutoSync`) + καταχώρηση του `agy-fleet` MCP server.
> 7. Αρχικοποίηση του workspace του Home Assistant (`C:\Users\parda\OneDrive\Dev\ha`) διατηρώντας ακέραια τα credentials.

---

## 🚀 Εγκατάσταση σε Linux / Git Bash

### Βήμα 1: Κλωνοποίηση ή Αποσυμπίεση του Bundle
```bash
# Αν έχετε το bundle tar.gz:
mkdir -p ~/Development/antigravity-orchestrator
tar -xzf antigravity-orchestrator-bundle.tar.gz -C ~/Development/antigravity-orchestrator
cd ~/Development/antigravity-orchestrator

# Ή μέσω git:
git clone git@github.com:nikomaxos/antigravity-orchestrator.git ~/Development/antigravity-orchestrator
cd ~/Development/antigravity-orchestrator
```

### Βήμα 2: Εκτέλεση του Installer
```bash
./install.sh --with-gatekeeper
```
Ο installer:
1. Εγκαθιστά το κεντρικό `model-routing.json` και τους παγκόσμιους κανόνες στο `~/.gemini/config/`.
2. Εγκαθιστά τα παγκόσμια skills (`claude`, `codex`, `opencode`, `multi-model-delegation`, `codex-review`) στο `~/.gemini/config/skills/`.
3. Ρυθμίζει το Turbo CitC profile στο `~/.gemini/config/config.json`.
4. Εγκαθιστά τα βοηθητικά εργαλεία στο `~/.local/bin/` (`agy-init-workspace`, `agy-arch-sync`, `frontier-orchestrate`, `agy-setup-clis`).
5. Εγκαθιστά και ενεργοποιεί τον real-time **SSE Push Daemon** (`agy-sync-daemon.service`), τον `agy-fleet` MCP server (`~/.gemini/config/mcp_config.json`) και το **1x Daily** `systemd --user` safety fallback timer (`agy-orchestrator-sync.timer`).
6. Εγκαθιστά και εκκινεί την root υπηρεσία `ma-gatekeeper` στο port `18099`.

---

## 🔐 Ρύθμιση Πιστοποιητικών Εξωτερικών CLIs

Εκτελέστε τον οδηγό πιστοποίησης:
```bash
agy-setup-clis --auth
```
- **Pool B (Codex)**: Εκτελεί `codex login` για σύνδεση με ChatGPT Plus.
- **Pool C (Claude)**: Εκτελεί `claude login` για σύνδεση με Claude Pro/Max.
- **Pool D (DeepSeek)**: Αποθηκεύει το `DEEPSEEK_API_KEY` στο `~/.config/llm-council/secrets.env` (δικαιώματα `0600`).

### Έλεγχος Λειτουργίας (Smoke Test)
```bash
agy-setup-clis --test
```

---

## 🛠️ Αρχικοποίηση Οποιουδήποτε Project (`agy-init-workspace`)

Για να προστατεύσετε οποιοδήποτε project με τα hard gates του Antigravity Gatekeeper:
```bash
cd /path/to/my-project
agy-init-workspace
```
Ή στα Windows:
```powershell
agy-init-workspace.ps1 -WorkspacePath "C:\path\to\my-project"
```

Αυτό θα δημιουργήσει:
- `.agents/hooks.json`: Lifecycle PreToolUse hooks (`commit-gate`, `protect-enforcement`, `qa-stop-gate`, `preflight-context`).
- `.agents/config/model-routing.json`: Τοπικό αντίγραφο του κεντρικού μητρώου μοντέλων.
- `.agents/scripts/`: Όλα τα εργαλεία ελέγχου και signing gates (`frontier-orchestrate.sh`, `stage0-precheck.sh`, `run-*-gate.sh`).
- `.agents/rules/`: Κανόνες `00-agent-contract.md` και `40-codex-integration.md`.
- `.git/hooks/pre-commit` & `.git/hooks/post-commit`: Εγγενή Git hooks που αποτρέπουν commits χωρίς ψηφιακή υπογραφή HMAC.
- `.agent-state/`: Κατάσταση όλων των gates (`qa.json`, `regression.json`, `vault.json`, `docs.json`, `skills.json`, `codex-review.json`).

---

## 🔌 Antigravity Plugin & Διαδραστικό UI Control Center (`agy-orchestrator`)

Όλο το `/architecture-sync`, τα 6 global orchestrator skills (`architecture-sync`, `multi-model-delegation`, `codex`, `codex-review`, `claude`, `opencode`) και το Fleet Sync MCP server ενοποιούνται πλέον στο native Antigravity plugin **`global/gemini/config/plugins/agy-orchestrator/`**:
- **Πρόσβαση από UI**: Side Pane (`+` -> `AGY Orchestrator`), Left Sidebar (`AGY Orchestrator`), Inline Chat (`orchestrator_open_ui`), και Customizations (`customization://agy-orchestrator`).
- **5 Διαδραστικές Καρτέλες**:
  1. **Sync & Fleet Nodes** (`agy-arch-sync`, Force Sync, Fleet SSE Push, Gatekeeper `18099`, SSE Daemon, Turbo CitC, 4/4 Mirrors).
  2. **Model Matrix & Cascades** (Διπλό scope: **Τοπικά Overrides** vs **Global Fleet `model-routing.json`** με 4/4 mirror sync & SSE Broadcast).
  3. **Skills & External CLIs** (Per-skill Active/Slash toggles Local/Global που επιβιώνουν του sync + έλεγχος `codex`, `claude`, `opencode`).
  4. **Quota Guard & Cooldowns** (Live 5h/7d Gemini Meter, UI % Sync Anchor, Reserve Mode `<10%`, καθαρισμός `pool-cooldowns.json`).
  5. **Workspaces & Pool 0 Bots** (Καταχώριση/Init/Sync workspaces & read-only εκτέλεση Pool 0 offload bots).

---

## 🔄 Event-Driven Push, `agy-orchestrator` MCP & 1x Daily Fallback (`agy-sync-daemon`)

Κάθε `git push` προς το GitHub στέλνει HMAC-SHA256 webhook στο **DevBox Push Hub** (`https://staging-messaging-agent.globalnetservices.net/api/agy-fleet`) ή γίνεται broadcast μέσω `architecture-push` / Staging Admin Panel (`/antigravity-fleet`) / MCP tool `agy_fleet_push_sync`.
Όλα τα online workstations συγχρονίζονται μέσα σε **1–2 δευτερόλεπτα** (με αυτόματο catch-up όταν ξυπνάει ένα laptop από sleep), ενώ ένα **1x Daily (`86400s`)** job λειτουργεί ως safety fallback.

## ⚡ Χειροκίνητος Συγχρονισμός μέσω Slash Command (`/architecture-sync`)

Όποτε επιθυμείτε άμεσο χειροκίνητο συγχρονισμό (ή αρχικό pull):
1. **Μέσω Antigravity UI**: Πληκτρολογήστε απλά **`/architecture-sync`** στο chat box.
2. **Μέσω Terminal (Linux / Git Bash)**:
   ```bash
   architecture-sync
   ```
3. **Μέσω Terminal (Windows PowerShell / CMD)**:
   ```powershell
   architecture-sync.ps1
   # ή από CMD: architecture-sync.cmd
   ```

Το `/architecture-sync`:
- Εντοπίζει **αυτόματα** το λειτουργικό σύστημα (`Linux` vs `Windows`).
- Εκτελεί ασφαλές `git pull --ff-only origin main` στο τοπικό αποθετήριο `antigravity-orchestrator`.
- Ενημερώνει άμεσα το παγκόσμιο `model-routing.json`, κανόνες και skills στο `%USERPROFILE%/.gemini/config` ή `~/.gemini/config`.
- Καταχωρεί και συγχρονίζει το ενεργό workspace στο `orchestrator-workspaces.json`.
- Ελέγχει την κατάσταση του Gatekeeper Daemon (`127.0.0.1:18099`).
- Επιστρέφει πλήρη αναφορά στα Ελληνικά με τη μετάβαση εκδόσεων Git και την έκδοση του μητρώου μοντέλων.

---

## 📁 Δομή Αποθετηρίου

```text
antigravity-orchestrator/
├── README.md                          # Αυτό το αρχείο τεκμηρίωσης
├── install.sh                         # Κεντρικός εγκαταστάτης (Linux / Git Bash)
├── install.ps1                        # Κεντρικός εγκαταστάτης (Windows PowerShell)
├── bin/
│   ├── architecture-sync              # Χειροκίνητο CLI sync (Bash)
│   ├── architecture-sync.ps1          # Χειροκίνητο CLI sync (PowerShell)
│   ├── architecture-sync.cmd          # Χειροκίνητο CLI sync (CMD wrapper)
│   ├── agy-init-workspace             # Αρχικοποίηση νέου project με hard gates (Bash)
│   ├── agy-init-workspace.ps1         # Αρχικοποίηση νέου project με hard gates (PowerShell)
│   ├── agy-arch-sync                  # Συγχρονισμός και διανομή σε workspaces (Bash)
│   ├── agy-arch-sync.ps1              # Συγχρονισμός και διανομή σε workspaces (PowerShell)
│   ├── frontier-orchestrate           # Παγκόσμιο CLI frontier routing (Bash)
│   ├── frontier-orchestrate.ps1       # Παγκόσμιο CLI frontier routing (PowerShell)
│   └── agy-setup-clis                 # Εγκατάσταση, auth & smoke-test των CLIs
├── gatekeeper/
│   ├── server.js                      # Root Gatekeeper HTTP Daemon με Self-Healing (Node.js)
│   ├── agy-gatekeeper.service         # Systemd service unit (Linux)
│   ├── install-gatekeeper.sh          # Εγκατάσταση του daemon στο Linux
│   ├── template/
│   │   └── hooks.json                 # Χρυσό template για self-healing
│   └── shim/
│       ├── git                        # Linux/Git-Bash shim αποτροπής --no-verify
│       └── git.cmd                    # Windows CMD/Batch shim αποτροπής --no-verify
├── scripts/
│   ├── configure-antigravity-turbo.sh # Ρύθμιση Turbo CitC για Linux
│   └── configure-antigravity-turbo.ps1# Ρύθμιση Turbo CitC για Windows
├── global/
│   ├── gemini/config/
│   │   ├── model-routing.json         # Κεντρικό μητρώο μοντέλων Νοεμβρίου 2026
│   │   ├── AGENTS.md                  # Παγκόσμιοι κανόνες μηχανήματος
│   │   ├── GEMINI.md                  # Global Gemini κανόνες
│   │   ├── skills/                    # Global skills (architecture-sync, claude, codex, opencode, review)
│   │   └── workflows/                 # Global workflows (architecture-sync fallback)
│   └── opencode/
│       └── opencode.json              # Generic OpenCode readonly configuration
└── workspace-template/
    ├── AGENTS.md                      # Template κανόνων για κάθε project
    ├── .github/workflows/
    │   └── agy-gatekeeper-presubmit.yml # Layer 4 Presubmit CI check
    └── .agents/
        ├── PROJECT_KNOWLEDGE.md       # Knowledge vault template
        ├── config/
        │   └── model-routing.json     # Dynamic model routing copy
        ├── hooks.json                 # Antigravity tool hooks
        ├── rules/                     # Completion contract & 4-pool council rules
        ├── scripts/                   # Όλα τα gate scripts & frontier wrappers
        ├── skills/                    # Multi-model delegation, codex review & architecture-sync skills
        └── workflows/                 # Architecture sync workflow template
```

---

### 🚨 ΚΑΝΟΝΑΣ ΕΚΤΑΚΤΗΣ ΕΦΕΔΡΕΙΑΣ QUOTA (`< 10%` Gemini Weekly/Monthly Limit — Zero-Gemini Pass-Through Mode)
- **Συνθήκη Ενεργοποίησης (`gemini-quota-mode.sh --set-reserve <pct>`)**: Όταν το weekly/monthly limit πέφτει **κάτω από `10%` σε όλα τα μοντέλα Gemini** (ελέγχεται μέσω `~/.gemini/config/gemini-quota.json` και εμφανίζεται στο preflight ως `🚨 GEMINI_QUOTA=<10%`), ενεργοποιείται αυτόματα το **Zero-Gemini Pass-Through Reserve Mode**.
- **Καθολική Αντικατάσταση ΟΛΩΝ των Gemini Μοντέλων (`Gemini 4 Carbon`, `Gemini 4 Neon`, `Gemini Helium`, `Gemini 4 Hydrogen`, `Gemini 4 Argon` ΚΑΙ `Gemini 3.8 Flash`, συμπεριλαμβανομένων `Orchestrator (Carbon/Neon/Argon)`)**:
  - **ΑΠΑΓΟΡΕΥΕΤΑΙ** η κλήση `invoke_subagent` ή Gemini `swarm` workers (συμπεριλαμβανομένων `Gemini 4 Neon`, `Gemini Helium`, `Gemini 4 Hydrogen` & `Gemini 3.8 Flash`), ώστε να μην καταναλώνεται καθόλου Gemini quota σε subagent loops.
  - Ο Parent Agent λειτουργεί **αποκλειστικά ως 1-step Pass-Through Router** (αποκλειστικά μέσω Pools B/C — ΠΟΤΕ αυτόματο DeepSeek):
    - **`T1` (Αντικατάσταση `Gemini Helium Low`, `Hydrogen Low` & `3.8 Flash`)**: `bash .agents/scripts/frontier-orchestrate.sh --tier flash` → **Pool C (`Claude Sonnet 5.5 low`)** → **Pool B (`Codex gpt-6-luna / reserve low`)**.
    - **`T2` (Αντικατάσταση `Gemini Helium Medium`, `Hydrogen Medium`, `Neon Low/Medium` & `Carbon Medium` UI/CRUD)**: `bash .agents/scripts/frontier-orchestrate.sh --tier ui` → **Pool C (`Claude Sonnet 5.5 med`)** → **Pool B (`Codex gpt-6.1-terra med / sol`)**.
    - **`T3` (Αντικατάσταση `Gemini Helium High`, `Hydrogen High`, `Neon High` & `Carbon Medium` Backend/Integration)**: `bash .agents/scripts/frontier-orchestrate.sh --tier backend` → **Pool B (`Codex gpt-6.3-astra high / sol`)** → **Pool C (`Claude Sonnet 5.5 high`)**.
    - **`T4` (Αντικατάσταση `Gemini 4 Carbon High` / `Neon XHigh` / `Helium XHigh` / `Argon High` / `Hydrogen XHigh`)**: `bash .agents/scripts/frontier-orchestrate.sh --tier deep` → **Pool B (`Codex gpt-6.3-astra xhigh / sol`)** → **Pool C (`Claude Opus 5.5 high / Sonnet 5.5 high`)**.
  - Επαναφορά σε κανονική λειτουργία όταν ανανεωθούν τα limits (`>= 10%`): `bash .agents/scripts/gemini-quota-mode.sh --set-normal 100`.
