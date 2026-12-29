# Creater — Handoff Package

Personal, single-user idea-shaping app. One idea = one map: a mindmap of atomic concept notes around a
center idea node, stored as plain markdown on disk, shaped in dialogue with an AI agent that reaches the
app over MCP. No built-in LLM. One user (Fer), LAN, hosted on Noble 3 as a Docker container.

Status: design locked 2026-12-29. Package for the build orchestrator (see `PROMPT.md`).

## Locked decisions (from the design interview)

| # | Decision | Choice |
|---|---|---|
| 1 | Single-user, not a product | No accounts, no multi-tenancy, LAN |
| 2 | Primary structure | Center idea node → children → children; typed cross-links between any nodes |
| 3 | Storage | Markdown files on disk = source of truth; one folder per map |
| 4 | Intake | Paste a paragraph; agent splits into nodes and picks the center; no unrelated/invented nodes unless necessary |
| 5 | Node granularity | One concept per node; body is a short markdown note |
| 6 | AI interface | App has no LLM. App exposes an MCP server; a dedicated Hermes profile "creater" is the AI |
| 7 | AI roles | Diverger / Interrogator / Structurer / Critic — agent-side skill, not app code |
| 8 | Who writes | AI drafts node text; Fer red-pens. Agent nodes carry `draft` cleared when Fer saves an edit |
| 9 | Interrogation | Question nodes on the map; answers land inside the node, flip it to `answered`, stay |
| 10 | Rejected branches | Hidden behind graveyard toggle; reason stored; fed to the agent so it never re-proposes dead ideas |
| 11 | Session finish | Brief node exists + open questions parked; agent declares gaps closed, Fer confirms |
| 12 | Commit → output | Brief stays in the map; nothing external fires until Fer hits Package → deterministic compile |
| 13 | Map lifecycle | One idea = one map; opened map takes over the whole app; leaving needs a deliberate confirm |
| 14 | Access | Dedicated Syncthing folder for Creater data; Docker container on Noble 3; tunnel later |
| 15 | History | Git auto-commit by the app; remotes plugged in later |
| 16 | AI moves | Start only from Hermes chat (no in-app AI buttons); agent writes via MCP, UI updates live over SSE |

## Components

1. **creater-app** — Docker container on Noble 3: data store (volume), web UI, REST API, MCP server, git committer.
2. **creater-data** — git repo in a dedicated Syncthing folder: `maps/<map-id>/map.md` + `nodes/<node-id>.md`.
3. **Hermes profile `creater`** — the AI agent (own SOUL, skill, config; MCP client of creater-app). Set up after the app runs — spec in `04-agent-profile.md`.

## Reading order

`01-product-spec.md` → `02-data-model.md` → `03-architecture.md` → `05-package-handoff.md` →
`06-build-acceptance.md` → `07-open-items.md` → `04-agent-profile.md` → `PROMPT.md` (the handoff prompt).

## Non-goals v1

Multi-user/auth system; public exposure; in-app LLM calls; mobile app; Obsidian import/export;
cross-map links; notifications; fancy graph physics.
