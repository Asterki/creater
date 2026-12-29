# Search and Rediscovery Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make ideas findable across maps and resurface useful connections through search filters, related-node suggestions, random pairing, and a revisit queue.

**Architecture:** Add read-only Store queries over existing Markdown nodes. Search returns flat results with map context; related nodes use deterministic token overlap with no network; rediscovery returns a seeded random pair plus revisit candidates. The frontend adds a full search page from the landing top bar, a Related section in the side panel, and a compact landing Rediscover card.

**Tech Stack:** Python/FastAPI/pytest, React/TypeScript/Vitest, existing node summary helpers and navigation from plan 03.

**Spec:** `docs/superpowers/specs/2026-12-29-feature-roadmap-design.md` (stage 7: Serendipity and rediscovery).

## Global Constraints

- Search is case-insensitive across title, body, tags, and map title; empty query returns 400 or empty UI state without an error toast.
- Respect rejected nodes: exclude rejected nodes from search/results unless an explicit graveyard flag is added; keep graveyard out of UI v1.
- Related-node scoring must be deterministic for the same data (no randomness), and must exclude the queried node itself.
- Random pairing accepts optional `seed` query param for tests/reproducibility; default uses current time.
- Reuse the focus-node navigation from plan 03; no cross-map links are created by related/rediscovery suggestions.

## Review Focus

- Queries with regex metacharacters, unicode case folding, and leading/trailing whitespace must work literally and not crash.
- A node with no words after stopword removal must return an empty related list, not match every node.
- Search across many maps must preserve map titles and node statuses and be sorted consistently.
- Rediscovery with fewer than two active nodes must return `{"pair": null, "revisit": [...]}` rather than error.
- Clicking a related/rediscovered result navigates and focuses the right node even when the map has never been opened this session.

---

### Task 1: Cross-map search with filters

**Files:**
- Modify: `app/store.py` (`search_all`)
- Modify: `app/main.py` (`GET /api/search`)
- Modify: `app/mcp_server.py` (`search_all` tool)
- Modify: `frontend/src/types.ts` (`SearchResult`)
- Modify: `frontend/src/api.ts` (`search`)
- Create: `frontend/src/components/SearchPage.tsx`
- Modify: `frontend/src/App.tsx`, `frontend/src/components/Home.tsx`
- Modify: `frontend/src/styles.css`
- Test: `tests/test_api.py`
- Test: `frontend/src/components/SearchPage.test.tsx`

**Interfaces:**
- `Store.search_all(query: str, *, map_id: str | None = None, node_type: str | None = None, status: str | None = None, tag: str | None = None) -> list[{"id": str, "map_id": str, "map_title": str, "title": str, "snippet": str, "type": str, "status": str, "tags": list[str]}]`, sorted by map updated desc then node title. Query tokenizes on whitespace and requires all terms in title/body/tags/map title (casefold).
- `GET /api/search?q=...&map_id=...&type=...&status=...&tag=...`; validates type/status against constants when provided; empty q -> `{"results": []}`.
- `api.search(query, filters?) -> Promise<SearchResult[]>`.
- `SearchPage({ onBack, onOpenResult })` has search input `aria-label="Search ideas"`, filter selects `Type`, `Status`, `Tag`, result rows showing map title, node title/snippet, status pill; empty query shows prompt `Search across your maps.`; no results `No matches.`; click calls `onOpenResult(map_id, id)`.
- Home topbar adds `Search` button; App view `"search"`; selecting result opens map with `focusNodeId` from plan 03.

- [ ] **Step 1: Write the failing tests**

`tests/test_api.py`: create two maps with distinct titles/tags; search term in body/title/tag across maps returns both maps' matches with map_title; filters by type/status/tag work; empty q returns `results: []`; invalid type returns 400; regex chars `.*` search literally. `SearchPage.test.tsx`: mock `api.search`, type query, expect rows and map title; change Status filter, expect second API call with filters; click row calls `onOpenResult`; empty query shows prompt; no results shows `No matches.`

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/bin/python -m pytest tests/test_api.py -q` and `npm --prefix frontend test -- src/components/SearchPage.test.tsx`
Expected: FAIL because /api/search and SearchPage are missing.

- [ ] **Step 3: Implement search**

Add `search_all` using existing `list_maps`/`_read_nodes` helpers and casefold token matching; avoid regex. Add route/MCP/API types and SearchPage with debounced or submit search (use submit/Enter plus explicit Search button; no new dependency). Wire App view and focus navigation; include page in Home/topbar.

- [ ] **Step 4: Run tests and full suites**

Run: `.venv/bin/python -m pytest -q && npm --prefix frontend test && npm --prefix frontend run build`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add app/store.py app/main.py app/mcp_server.py frontend/src/types.ts frontend/src/api.ts \
  frontend/src/components/SearchPage.tsx frontend/src/components/SearchPage.test.tsx \
  frontend/src/App.tsx frontend/src/components/Home.tsx frontend/src/styles.css tests/test_api.py
git commit -m "feat: add cross-map search with filters"
```

---

### Task 2: Related-node suggestions

**Files:**
- Modify: `app/store.py` (`related_nodes`)
- Modify: `app/main.py` (`GET /api/nodes/{node_id}/related`)
- Modify: `app/mcp_server.py` (`related_nodes` tool)
- Modify: `frontend/src/types.ts` (`RelatedNode`)
- Modify: `frontend/src/api.ts` (`relatedNodes`)
- Modify: `frontend/src/components/SidePanel.tsx` (Related section)
- Modify: `frontend/src/components/ProjectMode.tsx` (open related target)
- Test: `tests/test_api.py`
- Test: `frontend/src/components/SidePanel.test.tsx`

**Interfaces:**
- `Store.related_nodes(node_id: str, limit: int = 8) -> list[{"id": str, "map_id": str, "map_title": str, "title": str, "snippet": str, "score": int}]`.
  - Tokenize queried node title/body/tags into words >=3 chars, stopwords removed; score other non-rejected nodes across all maps by shared token count in title (weight 3) + body/tags (weight 1); exclude same node; tie-break by map_id/id; return top `limit`; only score > 0.
- `GET /api/nodes/{node_id}/related?limit=8 -> {"related": [...]}`; MCP wraps.
- `SidePanel` prop `onOpenRelated?: (mapId: string, nodeId: string) => void`; loads related when node selected; renders `Related ideas` section only when non-empty; row button shows title, map title, score badge; clicking calls `onOpenRelated`.
- ProjectMode/App reuse focus-node navigation (if map differs, open map with focus; if same map, select node directly and close SidePanel? selectNode).

- [ ] **Step 1: Write the failing tests**

`tests/test_api.py`: node A "solar battery storage"; node B "battery storage materials" in another map; node C unrelated; related(A) includes B with higher score than C/not C; rejected B excluded; no-token node returns []; unknown node 404. `SidePanel.test.tsx`: mock `api.relatedNodes`, render SidePanel, expect `Related ideas`, click related row calls `onOpenRelated(mapId, nodeId)`; empty result hides section.

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/bin/python -m pytest tests/test_api.py -q` and `npm --prefix frontend test -- src/components/SidePanel.test.tsx`
Expected: FAIL because related endpoint/section are missing.

- [ ] **Step 3: Implement related suggestions**

Implement deterministic tokenizer/stopwords and scoring in store; add route/MCP/API; add SidePanel effect with cancellation and loading guard (avoid stale responses when node changes). Wire ProjectMode `onOpenRelated` to existing map switch/focus handler. Keep section hidden while loading/empty to avoid noise.

- [ ] **Step 4: Run tests and full suites**

Run: `.venv/bin/python -m pytest -q && npm --prefix frontend test && npm --prefix frontend run build`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add app/store.py app/main.py app/mcp_server.py frontend/src/types.ts frontend/src/api.ts \
  frontend/src/components/SidePanel.tsx frontend/src/components/SidePanel.test.tsx \
  frontend/src/components/ProjectMode.tsx tests/test_api.py
git commit -m "feat: suggest related ideas across maps"
```

---

### Task 3: Random pairing and revisit queue

**Files:**
- Modify: `app/store.py` (`rediscovery`)
- Modify: `app/main.py` (`GET /api/rediscovery`)
- Modify: `app/mcp_server.py` (`rediscovery` tool)
- Modify: `frontend/src/types.ts` (`RediscoveryResult`)
- Modify: `frontend/src/api.ts` (`rediscovery`)
- Modify: `frontend/src/components/Home.tsx` (Rediscover section)
- Modify: `frontend/src/styles.css`
- Test: `tests/test_api.py`
- Test: `frontend/src/components/Home.test.tsx`

**Interfaces:**
- `Store.rediscovery(*, limit: int = 6, seed: int | None = None) -> {"pair": {"left": dict, "right": dict} | None, "revisit": list[dict]}`.
  - `left/right` are active/answered/parked non-rejected nodes from different maps when possible, selected with `random.Random(seed)`; if fewer than 2 such nodes, `pair: None`.
  - `revisit` is a list of objects `{"kind": "question"|"map", "id": str, "map_id": str, "title": str, "meta": str}` containing up to 3 oldest open questions and up to 3 parked maps, not duplicated; oldest first.
- `GET /api/rediscovery?limit=6&seed=...`; MCP wraps.
- `api.rediscovery({limit?, seed?})`.
- Home loads rediscovery in its effect; renders `Rediscover` section below Maps only when `pair` exists or visit rows exist; pair card shows two node titles/map titles and button `Open left`/`Open right`; revisit rows clickable to open map/question. Refresh button `Shuffle` re-fetches with a new nonce/seed.

- [ ] **Step 1: Write the failing tests**

`tests/test_api.py`: with two active nodes in different maps and one parked map + open question, `rediscovery(seed=7)` returns pair left/right from different maps, revisit contains parked map and question, deterministic with same seed; empty data returns pair None and empty revisit; single node returns pair None. `Home.test.tsx`: mock `api.rediscovery` with pair/revisit, expect `Rediscover`, titles, clicking pair opens map, Shuffle calls API again; no data hides section.

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/bin/python -m pytest tests/test_api.py -q` and `npm --prefix frontend test -- src/components/Home.test.tsx`
Expected: FAIL because rediscovery endpoint/section are missing.

- [ ] **Step 3: Implement rediscovery**

Reuse `list_open_questions`, map list, and node reads. Ensure random selection excludes same map if possible; fallback same map only when all nodes share one map? Prefer different maps; if none, choose any two distinct nodes. Implement route/MCP/API and Home section with existing card/section styles; use `onOpenQuestion`/`onOpenMap` callbacks. Keep one `Rediscover` section, no extra onboarding copy.

- [ ] **Step 4: Run full suites**

Run: `.venv/bin/python -m pytest -q && npm --prefix frontend test && npm --prefix frontend run build`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add app/store.py app/main.py app/mcp_server.py frontend/src/types.ts frontend/src/api.ts \
  frontend/src/components/Home.tsx frontend/src/components/Home.test.tsx \
  frontend/src/styles.css tests/test_api.py
git commit -m "feat: add idea pairing and revisit queue"
```
