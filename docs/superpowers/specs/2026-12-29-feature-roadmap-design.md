# Creater Feature Roadmap Design

## Purpose

Creater is a personal, single-user idea-shaping studio. One idea becomes one map of atomic concept nodes around a center idea. The user captures a seed, explores it in dialogue with a remote Hermes agent over MCP, red-pens draft nodes, rejects dead ends with reasons, and commits the result into a brief or synthesis.

## Goals

- Turn the canvas from a passive record into an active thinking partner through explicit thinking moves and reviewable Hermes suggestions.
- Make structure legible: richer relations, tags, map health, outline views, and contradiction/orphan signals.
- Keep unresolved questions visible across maps and support interview-style dialogue and decision logs.
- Turn maps into outcomes: selective synthesis in several formats, traceability, outcome notes, and starter templates.
- Make exploration safe: forks, checkpoints, comparison, and undo/redo.
- Capture richer material: attachments, link excerpts, voice memos, and quick capture.
- Help users rediscover ideas: global search, related nodes, random pairing, and revisit queues.
- Make the canvas fast and expressive with keyboard navigation, multi-select, collapse/focus, minimap, presentation mode, and light customization.

## Non-goals

- No built-in LLM. Hermes remains a remote API server behind the Creater proxy.
- No multi-user accounts, public sharing, real-time collaboration, or in-app mobile app.
- No cross-map parent/child links; cross-map connections remain discovery suggestions only.
- No automatic background AI work without an explicit user action.

## Shared constraints

- Backend data stays plain Markdown in the data root with stable frontmatter; existing map and node files remain readable.
- New mutations go through `Store` validation, emit `map_changed`/`node_changed`, and are covered by data-root git autocommit.
- All user-visible HTTP routes sit under `/api/`; agent-facing actions also get MCP tools when useful to Hermes.
- Frontend uses the existing Primer light/dark tokens, Mona Sans/SF Mono typography, 4/6px radii rules, and no new dependencies unless a plan names one.
- Hermes prompts never expose API keys to the browser. Approvals remain `once`/`deny`.
- Every task is TDD: failing test, verify fail, implement, verify targeted + full suites, commit.

## Sequential stages

1. **Thinking moves and draft review** — prebuilt node/map prompts prefilled into Hermes; draft nodes accept/discard from the side panel.
2. **Relations, tags, and map health** — richer link vocabulary, node tags, and a deterministic health report for contradictions/orphans/open structure.
3. **Questions, interviews, and decisions** — global open-questions queue, jump-to-node navigation, interview move, decision log, and landing resurfacing.
4. **Synthesis, outcomes, and templates** — selective map synthesis with traceability, Markdown copy/download, outcome notes, and starter templates.
5. **Forks, snapshots, and history** — fork a map with remapped IDs, checkpoints, snapshot comparison, and in-session undo/redo.
6. **Capture and attachments** — safe attachments, link excerpt capture, voice memos, quick-capture inbox maps, and freeform visual notes via attachments.
7. **Search and rediscovery** — cross-map search with filters, related-node suggestions, random pairing, and revisit lists.
8. **Canvas craft and accessibility** — outline view, branch collapse/focus, keyboard canvas navigation, multi-select/bulk actions, minimap, presentation/read mode, and node color/icon overrides.

Stages are sequential: each plan assumes the previous stage has been reviewed, implemented, and merged. Later plans reuse interfaces introduced earlier, especially jump-to-node navigation from stage 3 and cross-map search from stage 7.

## Stage acceptance

Each stage ships with passing backend tests (`pytest`) and frontend tests (`Vitest`), a passing frontend production build, updated README/DESIGN documentation when behavior or visuals change, and a commit on the active feature branch.
