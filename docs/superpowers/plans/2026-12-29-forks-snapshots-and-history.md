# Forks, Snapshots, and History Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let users safely explore alternatives by forking maps, saving/restoring/comparing checkpoints, and undoing/redoing recent edits.

**Architecture:** Forking copies map and node Markdown while remapping node IDs, parent/edge references, and positions. Checkpoints store a JSON snapshot under `maps/<map-id>/snapshots/` so they travel with data export. Undo/redo keeps bounded in-memory snapshots per map in `Store`; explicit checkpoints cover long-term restore.

**Tech Stack:** Python/FastAPI/pytest, existing `Store`/`GitLayer`, React/TypeScript/Vitest.

**Spec:** `docs/superpowers/specs/2026-12-29-feature-roadmap-design.md` (stage 5: Exploration, forks, snapshots, history).

## Global Constraints

- Forked node IDs must be globally unique new IDs; edges/parent references must point to the remapped IDs and copied `pos` values preserved.
- Snapshots must not include `.creater/`, secrets, or files outside the map; snapshot files are internal metadata under the map folder and ignored by node/map readers.
- Restoring a snapshot must not delete the snapshot history itself and must emit `map_changed`.
- Undo/redo is in-session only (not persisted across restarts); explicit snapshots are persistent.
- No new dependencies.

## Review Focus

- Forking a map with cross-links, multiple levels, missing positions, rejected nodes, and graveyard nodes must preserve graph validity and exactly one center node.
- Hidden or rejected nodes copied by a fork must remain rejected and not create duplicate center roots.
- Restoring a snapshot with a different node set must clean up old nodes and regenerate valid events without touching other maps.
- Snapshot compare must handle added, removed, and edited title/body/type/status/tags changes without false positives.
- Undo/redo on an empty stack must be a no-op, and new edits after undo must clear redo.

---

### Task 1: Fork map with ID remapping

**Files:**
- Modify: `app/store.py` (`fork_map`, shared `_clone_node`/ID helpers)
- Modify: `app/main.py` (`POST /api/maps/{map_id}/fork`)
- Modify: `app/mcp_server.py` (`fork_map`)
- Modify: `frontend/src/api.ts` (`forkMap`)
- Modify: `frontend/src/components/ProjectMode.tsx`, `frontend/src/App.tsx`
- Test: `tests/test_store.py`
- Test: `frontend/src/components/ProjectMode.test.tsx`

**Interfaces:**
- `Store.fork_map(map_id: str, title: str | None = None) -> dict` returns the new map record. Default title `f"{original['title']} fork"`, status `"shaping"`, tags copied, seed copied; each forked node gets a new `n-xxxxxx` id and `map` set to new map id; `parent` and `edges[].to` remapped; IDs are allocated without collision in the new data state.
- `POST /api/maps/{map_id}/fork` body `{title?: string}` -> new map record; MCP same.
- `api.forkMap(mapId, title?) -> MapRecord`.
- `ProjectMode` gains `onOpenMap: (mapId: string) => void`; topbar `Fork` button calls API and `onOpenMap(fork.id)` on success, showing a toast error on failure.

- [ ] **Step 1: Write the failing tests**

`tests/test_store.py`: build map with center, child, grandchild, cross-link and positions; fork; assert new map different id, same node count, every node id different from source, parent/edge targets remapped, center still unique, positions preserved, fork title/status/tags expected. `ProjectMode.test.tsx`: mock `api.forkMap`, click `Fork`, expect call and `onOpenMap(newId)`; error path shows toast and stays.

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/bin/python -m pytest tests/test_store.py -q` and `npm --prefix frontend test -- src/components/ProjectMode.test.tsx`
Expected: FAIL because `fork_map`/button are missing.

- [ ] **Step 3: Implement fork**

Read full map record with all nodes (including rejected). Allocate new map id via slug collision loop; copy metadata/seed with new id/title/status/timestamps. For each node allocate a fresh node id using `_new_node_id` checking both source/new ids; map old->new; write map/node files via existing `_write_map`/`_write_node`; validate graph before writing; schedule git record and emit `map_changed`. Add API/MCP/frontend wiring and App callback.

- [ ] **Step 4: Run tests to verify they pass**

Run the two commands from Step 2.
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/store.py app/main.py app/mcp_server.py frontend/src/api.ts \
  frontend/src/components/ProjectMode.tsx frontend/src/App.tsx \
  tests/test_store.py frontend/src/components/ProjectMode.test.tsx
git commit -m "feat: fork maps with remapped node ids"
```

---

### Task 2: Checkpoints and restore

**Files:**
- Modify: `app/store.py` (`create_snapshot`, `list_snapshots`, `restore_snapshot`, `_snapshot_dir`)
- Modify: `app/main.py` (`GET/POST /api/maps/{map_id}/snapshots`, `POST /api/maps/{map_id}/snapshots/{snapshot_id}/restore`)
- Modify: `app/mcp_server.py` (`create_snapshot`, `list_snapshots`, `restore_snapshot`)
- Modify: `frontend/src/types.ts` (`MapSnapshot`)
- Modify: `frontend/src/api.ts` (`listSnapshots`, `createSnapshot`, `restoreSnapshot`)
- Create: `frontend/src/components/HistoryDialog.tsx`
- Modify: `frontend/src/components/ProjectMode.tsx` (History button)
- Test: `tests/test_store.py`, `tests/test_api.py`
- Test: `frontend/src/components/HistoryDialog.test.tsx`

**Interfaces:**
- `MapSnapshot = { id: string; label: string; created: string; node_count: number }`.
- Snapshot id is sortable UTC timestamp plus collision suffix; stored at `maps/<map_id>/snapshots/<id>.json` as `{ snapshot: MapSnapshot, map: map metadata+seed, nodes: full node records }`.
- `Store.create_snapshot(map_id, label: str | None = None) -> MapSnapshot`; label trimmed max 120, default `Checkpoint`.
- `Store.list_snapshots(map_id) -> list[MapSnapshot]` newest first; ignores malformed/incomplete files with skip or raises? Skip invalid JSON with warning? Choose skip invalid files.
- `Store.restore_snapshot(map_id, snapshot_id) -> dict` rewrites map and nodes exactly from snapshot, removes nodes not present in snapshot, keeps `snapshots/` dir, updates updated timestamp, validates, schedules git and emits `map_changed`; returns restored map record.
- `HistoryDialog({ mapId, open, onOpenChange, onRestored, onError })`: list checkpoints, `Save checkpoint` label input/button, `Restore` with confirm dialog (danger only on final confirm), refresh after changes.

- [ ] **Step 1: Write the failing tests**

`tests/test_store.py`: create map+nodes, create snapshot, mutate title/add node/delete node, restore; assert exact pre-snapshot map/nodes and snapshot list survives; test invalid snapshot id -> NotFound/404; test map with snapshots still listed normally. `HistoryDialog.test.tsx`: mock listSnapshots, open, expect checkpoint rows and `Save checkpoint` calls createSnapshot; click Restore shows confirmation then calls restoreSnapshot and reload callback on confirm; cancel does not call API.

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/bin/python -m pytest tests/test_store.py -q` and `npm --prefix frontend test -- src/components/HistoryDialog.test.tsx`
Expected: FAIL because snapshot methods/dialog missing.

- [ ] **Step 3: Implement checkpoints**

Use `_get_node_and_map`-style reads to build snapshot payload; atomic write JSON; never expose raw file path. Restore writes map and node files atomically, removes stale node files under `nodes/`, preserves snapshots directory. Add routes/MCP/API/dialog/topbar button; reuse Dialog confirm pattern and refresh map via `onChanged`.

- [ ] **Step 4: Run tests and full suites**

Run: `.venv/bin/python -m pytest -q && npm --prefix frontend test && npm --prefix frontend run build`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add app/store.py app/main.py app/mcp_server.py frontend/src/types.ts frontend/src/api.ts \
  frontend/src/components/HistoryDialog.tsx frontend/src/components/HistoryDialog.test.tsx \
  frontend/src/components/ProjectMode.tsx tests/test_store.py tests/test_api.py
git commit -m "feat: add map checkpoints and restore"
```

---

### Task 3: Snapshot comparison and in-session undo/redo

**Files:**
- Modify: `app/store.py` (`compare_snapshot`, `_capture_state`, `_restore_state`, `_push_undo`; call `_push_undo` before boxed map mutations)
- Modify: `app/main.py` (`GET /api/maps/{map_id}/snapshots/{snapshot_id}/compare`, `POST /api/maps/{map_id}/undo`, `POST /api/maps/{map_id}/redo`)
- Modify: `frontend/src/api.ts` (`compareSnapshot`, `undoMap`, `redoMap`)
- Modify: `frontend/src/types.ts` (`SnapshotDiff`, `UndoResult`)
- Modify: `frontend/src/components/HistoryDialog.tsx` (Compare toggle)
- Modify: `frontend/src/components/ProjectMode.tsx` (Undo/Redo buttons + Ctrl/Cmd+Z / Shift+Ctrl/Cmd+Z when not typing)
- Test: `tests/test_store.py`, `tests/test_api.py`
- Test: `frontend/src/components/HistoryDialog.test.tsx`, `frontend/src/components/ProjectMode.test.tsx`

**Interfaces:**
- `Store.compare_snapshot(map_id, snapshot_id) -> {"added": list[dict], "removed": list[dict], "changed": list[{"id": str, "title": str, "fields": list[str]}]}` compared against current map/nodes; compare fields `title`, `body`, `type`, `status`, `tags`, `parent`, `edges`, `pos`.
- In-memory undo/redo per map: max 20 states, state is the snapshot payload; `_push_undo(map_id)` called at start of map-mutating Store methods (`add_node`, `update_node`, `delete_node`, `set_status`, `answer_question`, `link_nodes`, `unlink_nodes`, `move_node`, `update_map`, `restore_snapshot`), clears redo. MCP reads and failed mutations do not change stack.
- `Store.undo(map_id) -> dict` restores previous state and returns map record; `Store.redo(map_id) -> dict`; raise `StoreError("Nothing to undo")`/`"Nothing to redo"` when empty.
- Routes return map record; UI buttons disabled based on response? Keep buttons enabled and catch `Nothing to undo` toast; add keyboard shortcuts in ProjectMode, ignoring inputs/textareas/contentEditable.

- [ ] **Step 1: Write the failing tests**

`tests/test_store.py`: create snapshot, edit title + delete node + add node; compare returns exact added/removed/changed fields; restore/edit, undo restores previous map, redo reapplies, new edit after undo clears redo, undo empty raises StoreError. `HistoryDialog.test.tsx`: click Compare on checkpoint, expect diff sections. `ProjectMode.test.tsx`: Ctrl/Cmd+Z calls `api.undoMap`, Shift+Ctrl/Cmd+Z calls `api.redoMap`; typing in a textarea does not trigger.

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/bin/python -m pytest tests/test_store.py -q` and `npm --prefix frontend test -- src/components/HistoryDialog.test.tsx src/components/ProjectMode.test.tsx`
Expected: FAIL because compare/undo APIs and UI are missing.

- [ ] **Step 3: Implement compare, undo, and redo**

Refactor the snapshot capture/restore helpers so `restore_snapshot`, undo, and redo share `_restore_state`. Ensure `_push_undo` runs inside map lock before mutation and after validation where possible; failed validation must not push a state. Add API/UI. Compare uses current map record and node bodies, sorted by id. Add README note that undo/redo is in-session while checkpoints persist.

- [ ] **Step 4: Run full suites**

Run: `.venv/bin/python -m pytest -q && npm --prefix frontend test && npm --prefix frontend run build`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add app/store.py app/main.py frontend/src/api.ts frontend/src/types.ts \
  frontend/src/components/HistoryDialog.tsx frontend/src/components/HistoryDialog.test.tsx \
  frontend/src/components/ProjectMode.tsx frontend/src/components/ProjectMode.test.tsx \
  tests/test_store.py tests/test_api.py README.md
git commit -m "feat: compare checkpoints and undo map edits"
```
