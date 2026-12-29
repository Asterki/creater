# Questions, Interviews, Decisions, and Resurfacing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep unresolved questions visible across all maps, let users jump straight to a question, support guided Hermes interviews, and surface decisions and stale work.

**Architecture:** Add read-only Store queries for open questions and decisions, expose REST/MCP endpoints, add a `QuestionsPage` on the landing side, and let map navigation carry an optional focus node into `ProjectMode`. Resurfacing is a small landing section built from existing questions, parked maps, and new query data.

**Tech Stack:** Python/FastAPI/pytest, React/TypeScript/Vitest, existing Hermes prompt registry from plan 01.

**Spec:** `docs/superpowers/specs/2026-12-29-feature-roadmap-design.md` (stage 3: Question-driven workflow).

## Global Constraints

- Open questions are `type == "question"` with `status == "active"` and non-rejected; answered/rejected/parked/committed questions are not open.
- Questions stay stored as node files; no duplicate question storage.
- Navigation to a node must work from both the landing and the questions list and must not mutate the map.
- Use existing Primer surfaces/cards and header patterns; no new dependencies.

## Review Focus

- A map with zero open questions or an empty data root must render an empty state, not an error.
- Opening a map with `focusNodeId` for a deleted/rejected node must fall back to normal selection without crashing.
- Long question titles snippets must wrap/clamp; counts must stay correct with multiple maps.
- Resurfacing must not duplicate a question already shown in the open queue.
- Interview prompts must explicitly require one question at a time and never auto-approve Hermes tool calls.

---

### Task 1: Open-question and decision queries

**Files:**
- Modify: `app/store.py` (`list_open_questions`, `list_decisions`)
- Modify: `app/main.py` (`GET /api/questions`, `GET /api/maps/{map_id}/decisions`)
- Modify: `app/mcp_server.py` (`list_open_questions`, `list_decisions`)
- Modify: `frontend/src/types.ts` (`OpenQuestion`, `DecisionSummary`)
- Modify: `frontend/src/api.ts` (`listQuestions`, `listDecisions`)
- Test: `tests/test_api.py`

**Interfaces:**
- `list_open_questions() -> list[{"id": str, "map_id": str, "map_title": str, "title": str, "snippet": str, "created": str}]` sorted oldest `created` first.
- `list_decisions(map_id) -> list[{"id": str, "title": str, "status": str, "snippet": str, "updated": str}]` for nodes of type `decision`, sorted newest `updated` first, excluding rejected.
- `GET /api/questions -> {"questions": [...]}` and `GET /api/maps/{map_id}/decisions -> {"decisions": [...]}`.
- `api.listQuestions()` and `api.listDecisions(mapId)` return arrays.

- [ ] **Step 1: Write the failing tests**

In `tests/test_api.py` add `test_questions_and_decisions_queries`: create two maps, open questions in each (oldest first), answer one, reject one, add a decision node; assert `/api/questions` returns only active questions from both maps with map titles and oldest first; assert `/api/maps/{id}/decisions` returns decisions newest first and excludes rejected. Add MCP check via `build_mcp` list calling tool names if existing test pattern supports it.

- [ ] **Step 2: Run test to verify it fails**

Run: `.venv/bin/python -m pytest tests/test_api.py::test_questions_and_decisions_queries -q`
Expected: FAIL with 404/unknown route.

- [ ] **Step 3: Implement queries and wrappers**

Add the two Store methods using existing `_read_nodes`/`_summary` helpers and `map_id`/`title` from map metadata. Register routes before the SPA fallback and add FastMCP tools using the existing `result(...)` wrapper. Add TS types and API methods. Keep rejected nodes out of both lists.

- [ ] **Step 4: Run test to verify it passes**

Run: `.venv/bin/python -m pytest tests/test_api.py::test_questions_and_decisions_queries -q`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/store.py app/main.py app/mcp_server.py frontend/src/types.ts frontend/src/api.ts tests/test_api.py
git commit -m "feat: add open question and decision queries"
```

---

### Task 2: Questions page and focus-node navigation

**Files:**
- Create: `frontend/src/components/QuestionsPage.tsx`
- Modify: `frontend/src/App.tsx` (view state + focus node + openMap signature)
- Modify: `frontend/src/components/Home.tsx` (`onOpenQuestions`)
- Modify: `frontend/src/components/ProjectMode.tsx` (`initialNodeId?: string`)
- Modify: `frontend/src/styles.css`
- Test: `frontend/src/components/QuestionsPage.test.tsx`
- Test: `frontend/src/components/ProjectMode.test.tsx`

**Interfaces:**
- `type ActiveProject = { mapId: string; focusNodeId?: string }`; `openMap(mapId, focusNodeId?)`; `Home` gains `onOpenQuestions: () => void` and a topbar `Questions` button.
- `QuestionsPage({ onBack, onOpenQuestion })` loads `api.listQuestions()` on mount and refresh button; each row button calls `onOpenQuestion(map_id, id)`.
- `ProjectMode` accepts `initialNodeId?: string`; after map load, if that node exists and is visible (not graveyard), select it once; otherwise normal selection rules apply.

- [ ] **Step 1: Write the failing tests**

`QuestionsPage.test.tsx`: mock `api.listQuestions` with two rows; render, expect heading `Open questions`, map titles, clicking a row calls `onOpenQuestion(mapId, nodeId)`; empty list shows `No open questions.` `ProjectMode.test.tsx`: render with `initialNodeId` for an existing node, expect `GraphCanvas`/SidePanel selects that node; unknown id leaves selection empty and does not error.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm --prefix frontend test -- src/components/QuestionsPage.test.tsx src/components/ProjectMode.test.tsx`
Expected: FAIL because the page/prop/anchor do not exist.

- [ ] **Step 3: Implement navigation and page**

Add app view state `"home" | "settings" | "questions"` (or extend existing settings state), wire Questions button, and pass `onOpenQuestion={(mapId, nodeId) => { setActive({ mapId, focusNodeId: nodeId }); ... }}`. `ProjectMode` gets `initialNodeId` and an effect after map/tick load that calls `selectNode` once when the id exists; use a ref so refresh does not force re-selection. Build `QuestionsPage` with the same topbar/back pattern as SettingsPage, map title, question title/snippet, and count. Follow Primer card/list styling; wrap snippets and support keyboard row buttons.

- [ ] **Step 4: Run tests and full suites**

Run: `npm --prefix frontend test && npm --prefix frontend run build && .venv/bin/python -m pytest -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/QuestionsPage.tsx frontend/src/components/QuestionsPage.test.tsx \
  frontend/src/App.tsx frontend/src/components/Home.tsx frontend/src/components/ProjectMode.tsx \
  frontend/src/components/ProjectMode.test.tsx frontend/src/styles.css
git commit -m "feat: add global open questions page"
```

---

### Task 3: Interview move, decision log UI, and resurfacing

**Files:**
- Modify: `frontend/src/lib/thinkingMoves.ts` (add map move `interview`)
- Create: `frontend/src/components/DecisionsDialog.tsx`
- Modify: `frontend/src/components/ProjectMode.tsx` (Decisions button)
- Modify: `frontend/src/components/Home.tsx` (Revisit section)
- Modify: `frontend/src/api.ts` (`listDecisions` already from Task 1)
- Modify: `frontend/src/styles.css`
- Test: `frontend/src/lib/thinkingMoves.test.ts`
- Test: `frontend/src/components/DecisionsDialog.test.tsx`
- Test: `frontend/src/components/Home.test.tsx`

**Interfaces:**
- `THINKING_MOVES` gains map-scope `id: "interview", label: "Interview me"` whose prompt says: ask one question at a time, use Creater MCP tools to record/answer nodes, create draft nodes with `draft=True`, and stop for approval before any tool that changes existing nodes.
- `DecisionsDialog({ mapId, open, onOpenChange, onSelectNode })` loads and lists `api.listDecisions(mapId)`.
- `Home` loads `api.listQuestions()` and `api.listMaps()`; renders a `Revisit` section only when there are parked maps or stale open questions (oldest 3), with buttons to open the map or question. It must not duplicate those rows in the maps list.

- [ ] **Step 1: Write the failing tests**

`thinkingMoves.test.ts`: expect map move label `Interview me` and prompt containing `one question at a time`. `DecisionsDialog.test.tsx`: mock listDecisions, open dialog, expect title/status rows and click selects node. `Home.test.tsx`: with a parked map and an open question, expect `Revisit`, a parked map row, and a question row; with none, expect no `Revisit` heading. Also test landing Questions button calls `onOpenQuestions`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm --prefix frontend test -- src/lib/thinkingMoves.test.ts src/components/DecisionsDialog.test.tsx src/components/Home.test.tsx`
Expected: FAIL for missing move/dialog/section.

- [ ] **Step 3: Implement**

Add the interview move prompt. Build `DecisionsDialog` using the existing dialog/layer styles and `NodeTypeIcon`, with status pill and click-to-select; add a `Decisions` topbar button in ProjectMode. In Home, fetch questions in the existing effect (do not block maps loading on questions failure; show a small inline error only if both fail), render `Revisit` below Maps with at most 3 stale questions and parked maps, and reuse `onOpenMap`/new `onOpenQuestion` callback. Keep copy short: `Revisit` and `Open questions`.

- [ ] **Step 4: Run full suites**

Run: `npm --prefix frontend test && npm --prefix frontend run build && .venv/bin/python -m pytest -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/thinkingMoves.ts frontend/src/lib/thinkingMoves.test.ts \
  frontend/src/components/DecisionsDialog.tsx frontend/src/components/DecisionsDialog.test.tsx \
  frontend/src/components/ProjectMode.tsx frontend/src/components/Home.tsx \
  frontend/src/components/Home.test.tsx frontend/src/styles.css
git commit -m "feat: add interview move decision log and revisit list"
```
