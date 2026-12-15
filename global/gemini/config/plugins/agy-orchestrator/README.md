# AGY Orchestrator Plugin

Ενιαίο Antigravity Plugin & Διαδραστικό MCP App Control Center για:
- **Sync & Fleet Nodes**: 1-κλικ τοπικός συγχρονισμός (`agy-arch-sync`), Force Sync, Fleet SSE Push Broadcast, έλεγχος Gatekeeper (`127.0.0.1:18099`), SSE Daemon (`agy-sync-daemon`), Timer, Language Server, Turbo CitC & 4-Mirror `model-routing.json`.
- **Model Matrix & Cascades**: Διπλή διαχείριση (**Τοπικά Overrides** vs **Global Fleet `model-routing.json`**) για Pools `A`, `A+`, `B (Codex)`, `C (Claude)`, `D (Manual-Only DeepSeek)`, Tier Cascades (`ui`, `backend`, `deep`, `flash`) και Review Cascades (`r1`, `r2`, `r3`, `rca`).
- **Skills & External CLIs**: Διαχείριση των 6 ενοποιημένων orchestrator skills (`architecture-sync`, `multi-model-delegation`, `codex`, `codex-review`, `claude`, `opencode`) με per-skill **Ενεργό** & **Slash Command** switches (Local / Global) και έλεγχο κατάστασης `codex`, `claude`, `opencode`.
- **Quota Guard & Pool Cooldowns**: Live 5h/7d Gemini Budget Meter, Sync Anchor %, χειροκίνητο/αυτόματο `<10%` Zero-Gemini Reserve Pass-Through Mode και καθαρισμός `~/.gemini/cache/pool-cooldowns.json`.
- **Workspaces & Pool 0 Bots**: Καταχώριση/αρχικοποίηση/συγχρονισμός workspaces (`orchestrator-workspaces.json`) και read-only εκτέλεση Pool 0 deterministic bots.

## Πρόσβαση από το Antigravity UI
1. **Side Pane (`+` menu)** -> **AGY Orchestrator**
2. **Left Sidebar** -> **AGY Orchestrator**
3. **Chat** -> `orchestrator_open_ui` ή `/architecture-sync`
4. **Customizations** -> Ενεργοποίηση/Απενεργοποίηση όλου του bundle από το `[AGY Orchestrator](customization://agy-orchestrator)`
