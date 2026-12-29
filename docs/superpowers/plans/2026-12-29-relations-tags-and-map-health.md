# Relations, Tags, and Map Health Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make map structure more expressive and visible through richer link relations, node tags, and a deterministic map-health report for contradictions and orphaned nodes.

**Architecture:** Extend the existing `Store` validation and Markdown frontmatter for `tags` on nodes and new `LINK_RELS`. Add a pure `Store.map_health(map_id)` calculation over an existing map graph, expose it over REST and MCP, and render it in a lightweight dialog opened from the project top bar.

**Tech Stack:** Python/FastAPI/pytest, existing frontmatter store, React/TypeScript/Vitest.

**Spec:** `docs/superpowers/specs/2026-12-29-feature-roadmap-design.md` (stage 2: Structures beyond a tree, contradiction/orphan detection, themes/tags).

## Global Constraints

- Existing map/node Markdown files without `tags` must load as `tags: []`; no migration required.
- New link relations must be accepted by REST, store validation, MCP `link_nodes`, and frontend relation buttons; unknown relations still fail with 400.
- Node tags are trimmed, deduplicated, case-preserved, max 12 tags of max 32 chars each.
- Keep Primer tokens and existing dialog patterns; no new dependencies.

## Review Focus

- A node with missing or malformed `tags` in an old file must not crash listing or loading its map.
- Bidirectional duplicates (A supports B and B supports A) must not double-count contradictions or health entries.
- Health must ignore the center node when computing orphaned branches and must include rejected nodes only in the graveyard path, not active health.
- Editing tags to an empty string must clear tags rather than persisting `[""]`.
- Link relation buttons must render every `LINK_RELS` value and remain keyboard operable.

---

### Task 1: Extend link relations everywhere

**Files:**
- Modify: `app/store.py` (`LINK_RELS`)
- Modify: `frontend/src/types.ts` (`LINK_RELS`)
- Create: `frontend/src/lib/links.ts`
- Test: `tests/test_api.py` (new `test_link_supports_richer_relations`)
- Test: `frontend/src/components/SidePanel.test.tsx`

**Interfaces:**
- Produces: `LINK_RELS` gains `"opposes"`, `"assumes"`, `"alternative"`, `"questions"`, `"related"`.
- Produces: `frontend/src/lib/links.ts` exports `LINK_REL_LABELS: Record<LinkRel, string>` with sentence-case labels: `leads to`, `depends on`, `blocks`, `supports`, `answers`, `source of`, `opposes`, `assumes`, `alternative to`, `questions`, `related to`.
- Consumes: existing `link_nodes`/`unlink_nodes` and SidePanel relation buttons.

- [ ] **Step 1: Write the failing tests**

In `tests/test_api.py`, create a map with two nodes and assert `POST /api/links` with `rel: "opposes"` returns 200 and includes `{"to": target, "rel": "opposes"}`; assert `rel: "not-a-rel"` still returns 400. In `SidePanel.test.tsx`, start link mode and assert a button named `Opposes` exists and clicking it calls `api.linkNodes` with `"opposes"`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/bin/python -m pytest tests/test_api.py::test_link_supports_richer_relations -q` and `npm --prefix frontend test -- src/components/SidePanel.test.tsx`
Expected: FAIL on relation validation/button label.

- [ ] **Step 3: Implement relation expansion**

Append the five values to `LINK_RELS` in both constants. In SidePanel, replace any hard-coded relation list with `LINK_RELS.map((rel) => ...)` using `LINK_REL_LABELS[rel]` for labels and `rel` for the API call. Keep existing relation-specific styling/order stable for current relations and append new ones at the end.

- [ ] **Step 4: Run tests to verify they pass**

Run the two commands from Step 2.
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/store.py frontend/src/types.ts frontend/src/lib/links.ts \
  frontend/src/components/SidePanel.tsx tests/test_api.py frontend/src/components/SidePanel.test.tsx
git commit -m "feat: expand link relation vocabulary"
```

---

### Task 2: Node tags in storage, REST, and side panel

**Files:**
- Modify: `app/store.py` (`NODE_KEYS`, `_validate_node`, `add_node`, `update_node`, `_summary`, `get_node`)
- Modify: `app/mcp_server.py` (`add_node`, `update_node` optional `tags`)
- Modify: `frontend/src/types.ts` (`NodeSummary.tags: string[]`)
- Modify: `frontend/src/components/SidePanel.tsx`
- Test: `tests/test_store.py`
- Test: `frontend/src/components/SidePanel.test.tsx`

**Interfaces:**
- `NodeSummary` gains `tags: string[]`; old files default to `[]`.
- `add_node(map_id, node_type, title, body="", parent=None, edges=None, draft=True, tags=None)`.
- `update_node(node_id, changes, *, ui_save=False)` allows `"tags"`.
- REST `PATCH /api/nodes/{id}` accepts `tags`; invalid shapes return 400.
- SidePanel shows current tags and an edit input labelled `Tags` (comma separated) saved with `api.patchNode(node.id, { tags })`.

- [ ] **Step 1: Write the failing tests**

`tests/test_store.py`: create a node with `tags=["work", " work ", "Urgent"]`, load the map, expect `["work", "Urgent"]`; update tags to `[]` and expect `[]`; create a legacy node Markdown file without `tags` key, then `get_map` should return `tags: []`. Add API test that `PATCH /api/nodes/{id}` with `{"tags": "bad"}` returns 400.
`SidePanel.test.tsx`: render a node with `tags: ["work"]`, click `Edit tags`, fill `work, urgent`, save, expect `api.patchNode(id, { tags: ["work", "urgent"] })` and refresh.

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/bin/python -m pytest tests/test_store.py -q` and `npm --prefix frontend test -- src/components/SidePanel.test.tsx`
Expected: FAIL because tags are stripped/unknown or field missing.

- [ ] **Step 3: Implement tags**

Add `tags` to `NODE_KEYS`; in `_validate_node` normalize missing/None to `[]`, reject non-list/non-string entries, trim/dedupe, enforce limits. Include `tags` in `_summary` and `get_node`. Pass `tags` through `add_node`, `update_node`, and MCP wrappers. In SidePanel add a compact tags row near the node title/type with an edit toggle and inline input; submit parses comma-separated values through a small helper and calls `run(() => api.patchNode(...))`.

- [ ] **Step 4: Run tests and full suites**

Run: `.venv/bin/python -m pytest -q && npm --prefix frontend test && npm --prefix frontend run build`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add app/store.py app/mcp_server.py frontend/src/types.ts frontend/src/components/SidePanel.tsx \
  tests/test_store.py frontend/src/components/SidePanel.test.tsx
git commit -m "feat: add tags to nodes"
```

---

### Task 3: Map health report and dialog

**Files:**
- Modify: `app/store.py` (new `map_health`)
- Modify: `app/main.py` (`GET /api/maps/{map_id}/health`)
- Modify: `app/mcp_server.py` (new `map_health` tool)
- Modify: `frontend/src/api.ts` (`getMapHealth`)
- Create: `frontend/src/components/MapHealthDialog.tsx`
- Modify: `frontend/src/components/ProjectMode.tsx`
- Test: `tests/test_api.py`
- Test: `frontend/src/components/MapHealthDialog.test.tsx`

**Interfaces:**
- `Store.map_health(map_id) -> {"open_questions": list[dict], "orphans": list[dict], "contradictions": list[{"left": dict, "right": dict, "reason": str}]}`. Each node dict includes `id`, `title`, `type`, `status`, `snippet`. Only non-rejected nodes are considered.
- Contradiction definition: a pair of distinct nodes has both a `supports` and an `opposes` edge between them in either direction.
- Orphan definition: non-center, non-rejected node with no children and no cross-links (parent link still exists).
- `GET /api/maps/{map_id}/health` returns that object; MCP tool `map_health(map_id)` wraps it.
- `api.getMapHealth(mapId)` returns typed `MapHealth`.
- `MapHealthDialog({ mapId, open, onOpenChange, onSelectNode })` renders counts and sections; clicking a node calls `onSelectNode(id)` and closes.

- [ ] **Step 1: Write the failing tests**

`tests/test_api.py` new `test_map_health_detects_contradictions_and_orphans`: build a map with center, child `n1`, two linked nodes A/B with supports+opposes, and an unlinked leaf; assert health returns contradiction pair once, orphan list includes the unlinked leaf, and open_questions includes an active question; assert rejected question excluded. `MapHealthDialog.test.tsx`: mock `api.getMapHealth`, open dialog, expect heading `Map health`, a contradiction row, click a node button, expect `onSelectNode(id)`. 

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/bin/python -m pytest tests/test_api.py::test_map_health_detects_contradictions_and_orphans -q` and `npm --prefix frontend test -- src/components/MapHealthDialog.test.tsx`
Expected: FAIL because endpoint/component does not exist.

- [ ] **Step 3: Implement health**

Store helper `_health_entry(node)` reuses `_summary` and returns only needed fields. Use adjacency sets over active/answered/parked non-rejected nodes. Build contradiction keys as sorted node-id pairs from links where `(a,b)` has `supports` and `opposes` in any direction; emit one entry per pair with reason `Supports and opposes each other`. Orphans are non-center nodes with no children and no cross-links. Sort each list by title. Add route/MCP/API/dialog. In `ProjectMode`, add a `Map health` button beside the other topbar tools that opens the dialog; selecting a node closes it and calls `selectNode(id)`.

- [ ] **Step 4: Run tests and full suites**

Run: `.venv/bin/python -m pytest -q && npm --prefix frontend test && npm --prefix frontend run build`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add app/store.py app/main.py app/mcp_server.py frontend/src/api.ts \
  frontend/src/components/MapHealthDialog.tsx frontend/src/components/ProjectMode.tsx \
  tests/test_api.py frontend/src/components/MapHealthDialog.test.tsx
git commit -m "feat: add map health report"
```
