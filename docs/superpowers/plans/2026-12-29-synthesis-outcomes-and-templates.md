# Synthesis, Outcomes, and Templates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn a map or selected nodes into a traceable written outcome, save a map outcome note, and give new maps useful starter templates.

**Architecture:** Add a pure Store synthesis compiler that reuses map/node reads and emits Markdown with a Sources section. Expose it over REST/MCP, add a `SynthesisDialog` with selective node checkboxes and copy/download, extend map metadata with `outcome`, and add a frontend template registry to the landing composer.

**Tech Stack:** Python/FastAPI/pytest, React/TypeScript/Vitest, existing Markdown rendering/copy patterns.

**Spec:** `docs/superpowers/specs/2026-12-29-feature-roadmap-design.md` (stage 4: Synthesis and outcomes, templates).

## Global Constraints

- Synthesis is deterministic and works without Hermes or network access.
- Formats supported: `brief`, `outline`, `decision-memo`, `research-summary`.
- Existing `compile_package` behavior and Package output remain unchanged unless a task explicitly adds a new synthesis endpoint.
- No new dependencies; use browser Blob/download for client-side download.

## Review Focus

- Selecting zero nodes must be rejected with a clear error, not produce an empty document.
- Node IDs from another map or deleted IDs must be rejected without partial output.
- Markdown headings in node titles/body must not break the document structure or duplicate title blocks.
- Outcome notes must round-trip through map Markdown and remain absent-safe for old maps (`outcome: ""`).
- Template selection must not overwrite typed seed text unless the user explicitly picks a template after typing; keep the current typed value if they cancel/change only options.

---

### Task 1: Deterministic synthesis compiler

**Files:**
- Modify: `app/store.py` (`SYNTHESIS_STYLES`, `synthesize_map`)
- Modify: `app/main.py` (`POST /api/maps/{map_id}/synthesis`)
- Modify: `app/mcp_server.py` (`synthesize_map` tool)
- Test: `tests/test_package.py` (or new `tests/test_synthesis.py`)
- Test: `tests/test_api.py`

**Interfaces:**
- `SYNTHESIS_STYLES = {"brief", "outline", "decision-memo", "research-summary"}`.
- `Store.synthesize_map(map_id: str, node_ids: list[str] | None = None, style: str = "brief") -> str`.
  - Default selection: all non-rejected nodes in the map.
  - Validate style and that every selected id belongs to the map; raise `StoreError` otherwise.
  - Include `# {map title} — {style label}` heading, selected content grouped appropriately, and a `## Sources` section listing `- \`{id}\` — {title}` for every selected node.
  - `brief`: concise summary + open questions + decisions + evidence; `outline`: indented hierarchy by parent; `decision-memo`: situation, decisions, evidence, open questions; `research-summary`: findings/evidence, open questions, next steps.
- `POST /api/maps/{map_id}/synthesis` body `{node_ids?: string[], style?: string}` returns `{markdown: str}`.
- MCP `synthesize_map(map_id, node_ids=None, style="brief")` returns the markdown string (wrapped by existing result helper).

- [ ] **Step 1: Write the failing tests**

`tests/test_synthesis.py`: create map with center, concept, question + answer, decision, evidence; assert default brief contains map title, evidence, open question, Sources ids; assert outline orders parent before child with indentation; assert decision-memo and research-summary contain their expected section names; assert `node_ids=[child_id]` excludes other nodes; assert unknown/map-mismatch id and style raise `StoreError`/400; assert zero node selection is rejected. API test asserts POST returns `{"markdown": ...}`.

- [ ] **Step 2: Run test to verify it fails**

Run: `.venv/bin/python -m pytest tests/test_synthesis.py -q`
Expected: FAIL because `synthesize_map` is missing.

- [ ] **Step 3: Implement synthesis**

Add helper `_synthesis_source_lines(nodes)` and style renderers in `app/store.py`. Read nodes using existing map helpers so tags/types/statuses stay accurate. Use a stable node order: selected order by map node order unless `outline` (parent-first depth sort). Escape/neutralize accidental heading lines in snippets where necessary, but keep body content readable. Add route and MCP wrapper. Do not change `compile_package`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `.venv/bin/python -m pytest tests/test_synthesis.py tests/test_api.py -q`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/store.py app/main.py app/mcp_server.py tests/test_synthesis.py tests/test_api.py
git commit -m "feat: add deterministic map synthesis"
```

---

### Task 2: Synthesis dialog in project mode

**Files:**
- Modify: `frontend/src/types.ts` (`SynthesisStyle`, `SynthesisResult`)
- Modify: `frontend/src/api.ts` (`synthesizeMap`)
- Create: `frontend/src/components/SynthesisDialog.tsx`
- Modify: `frontend/src/components/ProjectMode.tsx`
- Modify: `frontend/src/styles.css`
- Test: `frontend/src/components/SynthesisDialog.test.tsx`
- Test: `frontend/src/components/ProjectMode.test.tsx`

**Interfaces:**
- `api.synthesizeMap(mapId, options?: { node_ids?: string[]; style?: SynthesisStyle }): Promise<{ markdown: string }>`.
- `SynthesisDialog({ map, open, onOpenChange, onChanged, onError })`.
  - Format select with labels `Brief`, `Outline`, `Decision memo`, `Research summary`.
  - Node checklist grouped by parent/title showing type icon, title, status; default all non-rejected nodes checked; select all/clear.
  - `Preview synthesis` calls `api.synthesizeMap`; shows generated Markdown in a `<pre>`/Markdown-safe preview, `Copy Markdown`, and `Download .md` (Blob + anchor `download`).
  - Empty selection shows inline error `Select at least one node.` without calling API.
- ProjectMode topbar adds `Synthesize` button opening the dialog.

- [ ] **Step 1: Write the failing tests**

`SynthesisDialog.test.tsx`: mock map with 3 nodes; render open; expect format select and nodes checked; uncheck all + click Preview -> alert without API call; recheck one, click Preview -> `api.synthesizeMap` called with `{node_ids: [id], style: "brief"}`; preview text rendered; Copy calls `navigator.clipboard.writeText`; Download creates Blob URL/anchor (mock or spy). `ProjectMode.test.tsx`: clicking `Synthesize` opens dialog heading.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm --prefix frontend test -- src/components/SynthesisDialog.test.tsx src/components/ProjectMode.test.tsx`
Expected: FAIL because dialog/button absent.

- [ ] **Step 3: Implement the dialog**

Build a compact dialog using existing `Dialog`/modal styling and `.field` controls. Keep the node list scrollable with checkboxes labelled by title. On open, reset selection to all non-rejected map nodes. Reuse `errorMessage` for API errors. Add `Synthesize` topbar button in ProjectMode and pass `mapData`, `onChanged`, `showToast`.

- [ ] **Step 4: Run full suites**

Run: `npm --prefix frontend test && npm --prefix frontend run build && .venv/bin/python -m pytest -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/types.ts frontend/src/api.ts frontend/src/components/SynthesisDialog.tsx \
  frontend/src/components/SynthesisDialog.test.tsx frontend/src/components/ProjectMode.tsx \
  frontend/src/components/ProjectMode.test.tsx frontend/src/styles.css
git commit -m "feat: add synthesis dialog"
```

---

### Task 3: Outcome notes and starter templates

**Files:**
- Modify: `app/store.py` (`MAP_KEYS` outcome, `update_map` allows `outcome`, `_map_record`/map reads default `outcome: ""`)
- Modify: `app/main.py` (`PATCH /api/maps/{map_id}` unchanged route, validation via Store)
- Modify: `app/mcp_server.py` (`update_map`? add `set_map_outcome` or extend `set_map_status`? Use new `set_map_outcome` tool)
- Modify: `frontend/src/types.ts` (`MapSummary.outcome: string`, `MapRecord`)
- Modify: `frontend/src/api.ts` (`patchMap` accepts `outcome?: string`)
- Modify: `frontend/src/components/SynthesisDialog.tsx` (outcome note textarea + `Save outcome`)
- Modify: `frontend/src/components/Home.tsx` (template select in composer options)
- Create: `frontend/src/lib/templates.ts`
- Test: `tests/test_store.py`
- Test: `frontend/src/components/SynthesisDialog.test.tsx`
- Test: `frontend/src/components/Home.test.tsx`

**Interfaces:**
- Map metadata gains optional `outcome` string default `""`; old maps load with `""`.
- `Store.update_map` accepts `outcome` (trim, max 20,000 chars).
- `SynthesisDialog` adds an `Outcome note` textarea initialized from `map.outcome`; `Save outcome` calls `api.patchMap(mapId, { outcome })` and refreshes.
- `frontend/src/lib/templates.ts` exports `MAP_TEMPLATES: { id: "decision" | "research" | "project"; label: string; title: string; seed: string; tags: string[]; status: MapStatus }[]` and `applyTemplate(template, current)` helper returning `{title, seed, tags, status}`.
- Home composer options adds `Template` select with `None`, `Decision`, `Research question`, `Project brief`; choosing one fills title/seed/tags/status from `applyTemplate`; leaving option empty sends no template.

- [ ] **Step 1: Write the failing tests**

`tests/test_store.py`: assert new/old maps have `outcome == ""`; `update_map(map_id, {"outcome": "Shipped it"})` persists and reloads; long outcome rejected. `SynthesisDialog.test.tsx`: edit Outcome note, click Save outcome, expect `api.patchMap(id, { outcome: "..." })`. `Home.test.tsx`: open Map options, choose Research question, expect Idea textarea and Working title populated with template seed/title; select Decision after typing should replace only when explicitly chosen.

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/bin/python -m pytest tests/test_store.py -q` and `npm --prefix frontend test -- src/components/SynthesisDialog.test.tsx src/components/Home.test.tsx`
Expected: FAIL because outcome/template not implemented.

- [ ] **Step 3: Implement outcome and templates**

Add `outcome` to `MAP_KEYS`; in `_read_map`/map metadata normalize missing/None to `""`; update `update_map` validation and include field in map record/summary. Add MCP `set_map_outcome(map_id, outcome)`. In SynthesisDialog render the outcome field below preview actions, prefilled from `map.outcome`, save via `api.patchMap`. Create template constants with distinct seeds (decision: a decision question + criteria; research: phenomenon + open questions; project: goal + constraints) and wire the select inside the composer options panel. Update tests for new create payload expectations if template adds tags/status; ensure default unchanged.

- [ ] **Step 4: Run full suites**

Run: `npm --prefix frontend test && npm --prefix frontend run build && .venv/bin/python -m pytest -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add app/store.py app/main.py app/mcp_server.py frontend/src/types.ts frontend/src/api.ts \
  frontend/src/components/SynthesisDialog.tsx frontend/src/components/SynthesisDialog.test.tsx \
  frontend/src/components/Home.tsx frontend/src/components/Home.test.tsx frontend/src/lib/templates.ts \
  tests/test_store.py
git commit -m "feat: add outcome notes and map templates"
```
