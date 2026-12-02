---
name: agy-kanban
description: >-
  Manage and auto-capture features, bugs, user stories, and side ideas in the
  central AGY Kanban board (`https://kanban.globalnetservices.net` / DevBox
  `127.0.0.1:18110`) via the `agy-kanban` MCP plugin.
---

# AGY Kanban Skill (Chat ↔ Board Orchestration)

Use the `agy-kanban` MCP tools (`kanban_upsert_from_chat`, `kanban_capture_idea`, `kanban_update_card`, `kanban_list_cards`, `kanban_get_card`, `kanban_open_board`) to keep every feature, bugfix, and side idea organized automatically without asking the user to open a separate board.

## Project Key Mapping
| Project Key | Workspace / Name | PO Review Required |
|---|---|---|
| `MA` | `/home/nick/Development/messaging-agent` | Yes (`in_review`) |
| `SMPP` | `/home/nick/Development/smpp-proxy` | Yes (`in_review`) |
| `LOGOS` | `/home/nick/Development/LOGOS` | No (`done`) |
| `ORCH` | `/home/nick/Development/antigravity-orchestrator` | No (`done`) |
| `DEVBOX` | `/home/nick/Development/DevBox` | No (`done`) |
| `SS7` | `/home/nick/Development/ss7-explorer` | No (`done`) |
| `GEN` | Cross-project / General Ideas | No (`done`) |

## Chat → Board Auto-Capture Rules
1. **When to skip**: Pure read-only Q&A, code explanations, weather/status checks, or file lookups do NOT create Kanban cards.
2. **Feature / Bugfix Start**: When the user asks to build a feature, change behavior, or fix a bug, call `kanban_upsert_from_chat` once at the start (`status: "in_progress"`, `conversationId` from `$ANTIGRAVITY_CONVERSATION_ID`, `workspacePath`, concise Greek or English `title`, `type`: `feature`/`bug`). Print a single subtle line once, e.g. `📌 MA-14 · In Progress`.
3. **Side Idea Capture**: When the user drops a future idea mid-chat (e.g. *"κάποια στιγμή να βάλουμε..."*), immediately call `kanban_capture_idea` (`status: "ideas"`) without interrupting the active task.
4. **Completion Sync**: When implementation & verification finish (or after commit), call `kanban_update_card` with `implementationSummary`, `gitCommits`, and `status: "in_review"` (for `MA` and `SMPP` where the Product Owner reviews) or `status: "done"` (for all other projects).
