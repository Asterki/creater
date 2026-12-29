# Creater UX Core Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn Creater into a review-first, low-friction shaping canvas: readable cards, full-page autosaving notes, button-driven actions, visible selected nodes, collision-aware dragging, and no empty-map dead end.

**Architecture:** Small backend addition for note snippets; the rest is frontend React/CSS refactoring around GraphCanvas, SidePanel, a new full-page NoteEditorPage, pure layout/viewport/physics helpers, and simplified Home/ProjectMode flows.

**Tech Stack:** FastAPI/Python 3.12, React 18 + TypeScript + Vite, CodeMirror 6, markdown-it, Vitest + React Testing Library + jsdom, pytest.

**Spec:** `docs/superpowers/specs/2026-12-29-ux-redesign-design.md`

## Global Constraints

- Keep the Primer light/dark tokens and theme toggle in `DESIGN.md`.
- Radii stay at `4px`/`6px` except badges, pills and the question glyph; no new card shadows.
- No new runtime backend dependency; frontend runtime dependencies stay unchanged (only dev/test packages added).
- Existing node/link/map data files and API fields stay backward compatible; only add `snippet` to node summaries.
- All writes still go through `api.patchNode` / `api.addNode` / `api.linkNodes`; preserve validation and error toasts.
- Interface copy is sentence case, short, and action-oriented.

## Review Focus

- **Unsaved note during close/save failure:** Back, Escape, visibility change and project exit must flush the last keystrokes; a failed save keeps the editor open with the draft intact.
- **Markdown snippets:** headings/lists/multiple blank lines and very long first lines must produce a single safe plain-text snippet, truncated at 160 chars; empty notes produce `""`.
- **Drag + collision edge cases:** dragged node never moves from under the pointer; pushed nodes stay finite (no NaN) and persist; Tidy restores a readable layout and fit.
- **Panel focus math:** selected node near the right edge or on mobile must be brought into the visible canvas rect; Fit to view uses the same rect and never hides nodes under the panel.
- **Link mode switching:** starting a link, clicking the same node, Escape, selecting another node or closing the panel must cancel cleanly without creating duplicate links.

---

### Task 1: Frontend test harness

**Files:**
- Modify: `frontend/package.json`
- Modify: `frontend/vite.config.ts`
- Create: `frontend/src/test/setup.ts`
- Create: `frontend/src/lib/layout.test.ts`

**Interfaces:**
- Produces: `npm test` (Vitest run mode) and `npm run test:watch`; jsdom + `@testing-library/jest-dom` setup loaded for all frontend tests.

- [ ] **Step 1: Install dev test dependencies**

Run in `frontend/`:
`npm install -D vitest jsdom @testing-library/react @testing-library/jest-dom @testing-library/user-event`

Add to `frontend/package.json` scripts: `"test": "vitest run"`, `"test:watch": "vitest"`.

- [ ] **Step 2: Configure Vitest in `frontend/vite.config.ts`**

Use `defineConfig` from `vitest/config` (or add `test: { environment: "jsdom", setupFiles: "./src/test/setup.ts", globals: true }`) while keeping the existing React plugin, server proxy and build settings. In `src/test/setup.ts` import `@testing-library/jest-dom/vitest`.

- [ ] **Step 3: Add a pure layout smoke test in `frontend/src/lib/layout.test.ts`**

Test that `computeRadialLayout` places a root idea at `{x:0,y:0}`, places a child at a positive radius, and returns `{}` for an empty list.

- [ ] **Step 4: Run the test**

Run: `cd frontend && npm test`
Expected: the layout test passes.

- [ ] **Step 5: Commit**

```bash
git add frontend/package.json frontend/package-lock.json frontend/vite.config.ts frontend/src/test/setup.ts frontend/src/lib/layout.test.ts
git commit -m "chore: add frontend test harness"
```

---

### Task 2: Node note snippets in map summaries

**Files:**
- Modify: `app/store.py` (`_summary`, line ~90)
- Modify: `frontend/src/types.ts` (`NodeSummary`)
- Test: `tests/test_store.py`

**Interfaces:**
- Produces: every summary returned by `Store.get_map` / `_map_record` includes `snippet: str` (plain collapsed first non-heading line, max 160 chars).
- Frontend `NodeSummary` gains `snippet: string`.

- [ ] **Step 1: Write failing backend test**

In `tests/test_store.py`, create a map, add a center node whose body is `"# Heading\n\n  First   real line\n\nsecond line"`, call `store.get_map(map_id)`, and assert the center summary's `snippet == "First real line"`. Add a second node with a 200-char first line and assert `len(snippet) == 160`. Add a node with only a heading and assert `snippet == ""` (or heading text if existing `_inline_summary` falls back to heading—assert the exact `_inline_summary` result, not a blank crash).

- [ ] **Step 2: Run to see it fail**

Run: `.venv/bin/python -m pytest tests/test_store.py -q`
Expected: FAIL because `snippet` is missing.

- [ ] **Step 3: Implement snippet in `app/store.py`**

In `_summary(node)`, add `"snippet": _inline_summary(str(node.get("body", "")))[:160]`. Keep `_summary` otherwise unchanged. Update `frontend/src/types.ts` `NodeSummary` with `snippet: string;`.

- [ ] **Step 4: Run backend tests and frontend build**

Run: `.venv/bin/python -m pytest -q` and `cd frontend && npm run build`.
Expected: all pass/compile. If existing fixtures construct `NodeSummary` literals in future tests, include `snippet: ""`.

- [ ] **Step 5: Commit**

```bash
git add app/store.py frontend/src/types.ts tests/test_store.py
git commit -m "feat: include note snippets in map node summaries"
```

---

### Task 3: Review-first node cards

**Files:**
- Modify: `frontend/src/components/GraphCanvas.tsx`
- Modify: `frontend/src/styles.css`
- Create: `frontend/src/components/GraphCanvas.test.tsx`

**Interfaces:**
- `GraphCanvas` card markup now renders `.node-title`, optional `.node-snippet`, type icon only (no `.node-type-name`), non-default badges only, and `.is-center` on the root idea card.
- `snippet` is rendered as text (React escapes it).

- [ ] **Step 1: Write failing component test**

Render `GraphCanvas` in jsdom (`ResizeObserver`/`requestAnimationFrame` may need stubs in setup) with a root idea (`snippet: "A short summary"`) and a child concept `status: "active"`. Assert:
- text `"A short summary"` is visible;
- card text does not include `"active"` or `"concept"`;
- root card has class `is-center`;
- a rejected node shows `"rejected"`; a question node shows only one type cue (no `.question-glyph` element).

- [ ] **Step 2: Run test to fail**

Run: `cd frontend && npx vitest run src/components/GraphCanvas.test.tsx`
Expected: FAIL on missing snippet/center/no `active`.

- [ ] **Step 3: Update GraphCanvas markup**

- Add `.is-center` when `node.parent === null && node.type === "idea"`.
- Remove `.node-type-name` and `.question-glyph` markup; keep `<NodeTypeIcon type={node.type} />` as the type cue.
- Render `{node.snippet && <div className="node-snippet">{node.snippet}</div>}` after `.node-title`.
- In `.node-card-bottom`, render the status badge only when `node.status !== "active"` (keep `.status-badge-*` classes for non-default states and `draft` chip).

- [ ] **Step 4: Update CSS**

In `styles.css`:
- `.node-card { width: 220px; padding: 10px 12px; }`
- `.node-title { -webkit-line-clamp: 2; font-size: 13.5px; }`
- `.node-snippet { margin-top: 4px; color: var(--on-surface-muted); font-size: 12px; line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }`
- `.node-card.is-center { border-color: var(--border-strong); }` and `.node-card.is-center .node-title { font-size: 14px; }`
- Remove unused `.node-type-name`, `.question-glyph`, `.node-badges` rules if no longer referenced; keep `.draft-chip`, `.node-card-bottom` spacing.
- Keep dark/light tokens; no shadows beyond the existing card token.

- [ ] **Step 5: Run test and build**

Run: `cd frontend && npx vitest run src/components/GraphCanvas.test.tsx && npm run build`
Expected: pass/compile.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/components/GraphCanvas.tsx frontend/src/components/GraphCanvas.test.tsx frontend/src/styles.css
git commit -m "feat: make node cards review-first"
```

---

### Task 4: Full-page autosaving note editor

**Files:**
- Create: `frontend/src/components/NoteEditorPage.tsx`
- Create: `frontend/src/components/NoteEditorPage.test.tsx`
- Modify: `frontend/src/components/SidePanel.tsx`
- Modify: `frontend/src/components/ProjectMode.tsx`
- Modify: `frontend/src/styles.css`

**Interfaces:**
- `NoteEditorPage` props:
  ```ts
  interface NoteEditorPageProps {
    node: NodeRecord;
    onClose: () => void;
    onChanged: () => void;
    onError: (message: string) => void;
  }
  ```
- Exposes `flush(): Promise<boolean>` internally; autosave debounce 700 ms via `api.patchNode(node.id, { title, body, draft: false })`.
- `SidePanel` gains `onEditNote: (nodeId: string) => void`; its Note section renders `MarkdownView` in a button/clickable frame and an `Edit` button; remove all editing state, CodeMirror import and `Save changes`/`Cancel` controls.

- [ ] **Step 1: Write failing NoteEditorPage test**

Use Vitest fake timers and mock `api.patchNode`. Render with a node. Type a note and advance 700 ms: expect one `patchNode` call with the new body and `draft: false`. Type again and click `Back to map` immediately: expect `patchNode` called with the latest body before `onClose`. Make `patchNode` reject: expect editor stays open, error toast callback called, draft text still visible. Assert title input is not focused on mount and the Markdown editor is focused/usable.

- [ ] **Step 2: Run test to fail**

Run: `cd frontend && npx vitest run src/components/NoteEditorPage.test.tsx`
Expected: FAIL (component missing).

- [ ] **Step 3: Implement `NoteEditorPage.tsx`**

Full-viewport overlay above the whole project UI (`position: fixed; inset: 0; z-index: 80`) so the user leaves through `Back to map` and cannot accidentally exit the project mid-edit. Header: back button `Back to map`, type icon, status badge only when non-active, save indicator (`Saving…`/`Saved`/`Could not save`). Main: title input (no `autoFocus`), write/preview toggle, full-height `MarkdownEditor` when writing and `MarkdownView` when previewing. Debounced autosave; `flush()` cancels timer, waits for in-flight save, and only closes when no dirty error remains. Add `visibilitychange` and `keydown` Escape handlers to flush/close. On failed save keep text and call `onError` once per failed attempt.

- [ ] **Step 4: Wire editor into ProjectMode and SidePanel**

In `ProjectMode`, add `editingNodeId` state; render `<NoteEditorPage node={nodeDetail} .../>` when `editingNode?.id === editingNodeId` (fetch node if needed via existing nodeDetail); clear editing id on close and call `refresh`. In `SidePanel`, replace edit form with clickable note preview that calls `onEditNote(node.id)`; remove unused imports. Ensure title/body preview opens the page.

- [ ] **Step 5: Add CSS for full-page editor**

`.note-editor-page` covers the full viewport (`position: fixed; inset: 0; z-index: 80; display: flex; flex-direction: column; background: var(--canvas);`), header uses subtle surface and border-bottom, editor fills remaining height, content width capped at ~900px centered, uses mono editor via existing CodeMirror theme. Mobile padding compact; no shadows. `NoteEditorPage` props also include `onSaveStateChange?: (dirty: boolean) => void` if ProjectMode wants to hide top-bar controls underneath; fixed overlay already blocks them.

- [ ] **Step 6: Run tests and build**

Run: `cd frontend && npx vitest run src/components/NoteEditorPage.test.tsx && npm run build`
Expected: pass/compile.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/components/NoteEditorPage.tsx frontend/src/components/NoteEditorPage.test.tsx frontend/src/components/SidePanel.tsx frontend/src/components/ProjectMode.tsx frontend/src/styles.css
git commit -m "feat: add full-page autosaving note editor"
```

---

### Task 5: Button-driven side panel actions

**Files:**
- Modify: `frontend/src/components/SidePanel.tsx`
- Modify: `frontend/src/styles.css`
- Create/Modify: `frontend/src/components/SidePanel.test.tsx`

**Interfaces:**
- `SidePanel` props add:
  ```ts
  onEditNote: (nodeId: string) => void;
  onStartLink: (nodeId: string) => void;
  ```
- No `<select>` controls remain for node type or status; type and status changes use buttons calling `api.patchNode`.

- [ ] **Step 1: Write failing SidePanel test**

Mock `api.*`. Render a concept node. Assert no combobox for Type/Status. Click type button `question` and assert `patchNode(id, { type: "question", draft: false })`. Click `Park` and assert status parked. Click `Edit` and assert `onEditNote(id)`. Click `Link` and assert `onStartLink(id)`. Render a question and assert an `Answer` button exists; submitting the inline answer calls `api.answerQuestion`.

- [ ] **Step 2: Run to fail**

Run: `cd frontend && npx vitest run src/components/SidePanel.test.tsx`
Expected: FAIL on combobox assertions.

- [ ] **Step 3: Implement panel controls**

- Header keeps type icon + status badge only when non-active + draft chip + close.
- Under title, top quick actions row: `Edit note`, `Add child`, `Link`, plus `Answer` for active questions and `Park`/`Resume`, `Commit` (when not committed), `Reject`, `Delete` in a wrapped action row. Keep existing confirm/reject dialogs and busy handling.
- Type chooser: wrapped button grid/chips with icon + label for `NODE_TYPES`, `aria-pressed` on current type, clicking calls existing patch handler.
- Remove the old `Details` selects; keep Parent row and move Type chooser under a compact `Type` label. Remove Links dropdown form; Links section only lists existing/incoming links with remove buttons and a `Link` button that calls `onStartLink(node.id)`.
- Reuse existing `run()` error handling; all buttons disabled while busy as before.

- [ ] **Step 4: Update CSS for button grids/actions**

Add `.type-picker` (grid 4 columns, small `.type-button` with `aria-pressed` accent fill/border), `.quick-actions` (wrap, gap 6px), `.panel-section` spacing; keep 32px/compact sizes and theme tokens; remove unused `.link-form` CSS.

- [ ] **Step 5: Run tests and build**

Run: `cd frontend && npx vitest run src/components/SidePanel.test.tsx && npm run build`
Expected: pass/compile.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/components/SidePanel.tsx frontend/src/components/SidePanel.test.tsx frontend/src/styles.css
git commit -m "feat: replace node selects with direct action buttons"
```

---

### Task 6: Click-to-link canvas mode

**Files:**
- Modify: `frontend/src/components/ProjectMode.tsx`
- Modify: `frontend/src/components/GraphCanvas.tsx`
- Modify: `frontend/src/components/SidePanel.tsx`
- Modify: `frontend/src/styles.css`
- Create: `frontend/src/components/ProjectMode.test.tsx` (or extend GraphCanvas test)

**Interfaces:**
- `GraphCanvas` props add optional `linkSourceId?: string | null` and `onLinkTarget?: (nodeId: string) => void` (default no link mode; tests without link props stay valid).
- When `linkSourceId` is set, clicking a node calls `onLinkTarget` instead of `onSelect`; the source card gets class `is-link-source`, candidate cards get `is-link-target`; Escape calls `onCancelLink`.
- `ProjectMode` holds `linkSourceId` and `pendingLink: {from: string; to: string} | null`; renders a compact relation bar with six relation buttons and Cancel; clicking a relation calls `api.linkNodes(from, to, rel)`, clears state and calls `refresh()`.
- `SidePanel` receives `pendingLink`, `onPickRelation(rel)`, `onCancelLink` OR ProjectMode renders the relation bar itself (choose ProjectMode so it stays visible over canvas).

- [ ] **Step 1: Write failing test**

Test GraphCanvas with `linkSourceId` set: clicking a node calls `onLinkTarget` and not `onSelect`. Test ProjectMode/relation bar (with API mock): starting link from SidePanel, clicking target node shows six relation buttons, clicking `supports` calls `api.linkNodes(source, target, "supports")` and clears mode; Escape/Cancel clears without API call.

- [ ] **Step 2: Run to fail**

Run: `cd frontend && npx vitest run src/components/GraphCanvas.test.tsx src/components/ProjectMode.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement link mode and relation bar**

Add `useEffect` Escape key handling; prevent linking a node to itself (show existing error toast `"A node cannot link to itself."` or ignore and keep mode); add `.link-mode-bar` fixed/absolute bottom center with hint `"Choose a node to link to"` while choosing target, then relation buttons. Use existing `api.linkNodes`; refresh map via existing `refresh()` (SSE also updates). Clicking canvas background or closing panel cancels.

- [ ] **Step 4: Style link mode**

Add `.node-card.is-link-source { border-color: var(--accent); box-shadow: 0 0 0 2px var(--focus-ring); }`, `.node-card.is-link-target { border-color: var(--accent); cursor: crosshair; }`, `.link-mode-bar` uses raised surface, border, 6px radius, button chips; supports dark/light tokens.

- [ ] **Step 5: Run tests and build**

Run: `cd frontend && npx vitest run src/components/ProjectMode.test.tsx && npm run build`
Expected: pass/compile.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/components/ProjectMode.tsx frontend/src/components/GraphCanvas.tsx frontend/src/components/SidePanel.tsx frontend/src/styles.css frontend/src/components/ProjectMode.test.tsx
git commit -m "feat: link nodes by clicking canvas targets"
```

---

### Task 7: Collision-aware dragging and Tidy layout

**Files:**
- Create: `frontend/src/lib/canvasPhysics.ts`
- Create: `frontend/src/lib/canvasPhysics.test.ts`
- Create: `frontend/src/lib/viewport.ts`
- Create: `frontend/src/lib/viewport.test.ts`
- Modify: `frontend/src/components/GraphCanvas.tsx`
- Modify: `frontend/src/styles.css`

**Interfaces:**
- `canvasPhysics.ts` exports:
  ```ts
  export const NODE_WIDTH = 220;
  export const NODE_HEIGHT = 112;
  export const NODE_GAP = 16;
  export function resolveOverlaps(
    positions: Record<string, Point>,
    fixedId: string | null,
    iterations?: number,
  ): Record<string, Point>;
  ```
  Each iteration pushes overlapping pairs apart along their center vector; `fixedId` stays exactly unchanged; if centers coincide, use deterministic horizontal offset based on id sort. Values finite; no-op for empty/one node.
- `viewport.ts` exports:
  ```ts
  export interface ViewRect { x: number; y: number; width: number; height: number; }
  export function visibleViewportRect(width: number, height: number, panelInset: number): ViewRect;
  export function ensureNodeVisible(
    point: Point,
    transform: { x: number; y: number; k: number },
    rect: ViewRect,
    padding?: number,
  ): { x: number; y: number; k: number };
  ```
  `ensureNodeVisible` only pans (and clamps zoom >= current? keep zoom) so the node's card footprint (NODE_WIDTH x NODE_HEIGHT scaled) fits inside `rect` with padding; returns unchanged transform if already visible.

- [ ] **Step 1: Write failing pure tests**

Test `resolveOverlaps({a:{x:0,y:0}, b:{x:50,y:0}}, "a")`: a stays `{0,0}`, b moves right to at least `x >= NODE_WIDTH + NODE_GAP`; with equal centers results differ; `fixedId=null` separates both. Test `visibleViewportRect(1200, 800, 420)` returns `{x:0,y:0,width:780,height:800}`; mobile/full inset returns full width. Test `ensureNodeVisible` pans a point at `x=1100` into the 780px rect with positive padding and leaves a visible point unchanged.

- [ ] **Step 2: Run to fail**

Run: `cd frontend && npx vitest run src/lib/canvasPhysics.test.ts src/lib/viewport.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement helpers and integrate GraphCanvas**

- GraphCanvas receives `panelInset?: number` prop (default `0`); `fitView` uses `visibleViewportRect(rect.width, rect.height, panelInset)` for centering and available size.
- On `selectedId` change with `panelInset > 0`, call `ensureNodeVisible(positions[selectedId], transform, visibleRect, 32)` and apply transform with a `.graph-world.is-animating` CSS transition (180ms); remove transition during pan/drag.
- Drag movement: compute dragged point, then `resolveOverlaps({...positionsRef.current, [drag.nodeId]: point}, drag.nodeId)`; store all changed points in `pending` state (including pushed neighbours). On pointer up, keep existing `moved` click-select behavior; persist dragged + displaced nodes with `api.patchNode(id, { pos: [x,y] })` (Promise.all; on error call `onError` and leave local positions). Clear `pending` entries as nodes update via the existing effect; if a patch fails keep local positions.
- Add `Tidy layout` button to graph controls (use `LayoutGrid` icon from lucide-react, `aria-label="Tidy layout"`); handler computes `computeRadialLayout(visibleNodes)` then `resolveOverlaps(layout, null)`, calls `api.patchNode` for every node with new `pos`, then `fitView()`; disabled while nodes empty.
- Mobile/browser width <= 720: `panelInset` computed by ProjectMode as 420 when panel open and wider than 720px, else 0.

- [ ] **Step 4: Run helper and component tests plus build**

Run: `cd frontend && npm test && npm run build`
Expected: pass/compile.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/canvasPhysics.ts frontend/src/lib/canvasPhysics.test.ts frontend/src/lib/viewport.ts frontend/src/lib/viewport.test.ts frontend/src/components/GraphCanvas.tsx frontend/src/components/ProjectMode.tsx frontend/src/styles.css
git commit -m "feat: keep selected nodes visible and add collision-aware dragging"
```

---

### Task 8: Empty-map recovery, optional seed, and remove exit friction

**Files:**
- Modify: `frontend/src/components/Home.tsx`
- Modify: `frontend/src/components/Home.test.tsx` (create)
- Modify: `frontend/src/components/ProjectMode.tsx`
- Modify: `frontend/src/App.tsx`
- Modify: `frontend/src/styles.css`
- Modify: `DESIGN.md`

**Interfaces:**
- `ActiveProject` in App no longer carries `banner`; `Home.onOpenMap` signature becomes `(mapId: string) => void`.
- Home validation: at least one of title or seed non-empty; error text `"Add a title or an idea to start."`; `createMap` receives derived title when title blank.
- ProjectMode empty map renders `.empty-map-card` with heading `"Start this map"`, one line copy, and an `Add first idea` button. Clicking opens an inline form with title input (required) and optional note textarea; submit calls `api.addNode(mapId, { type: "idea", title, body: note, parent: null, draft: false })`, selects the created node, refreshes, and closes the form.
- Remove `.seed-banner` rendering and `showSeedBanner`; remove confirm-exit state, `beforeunload` handler, `popstate` guard and exit `ConfirmDialog`; `All maps` and browser back exit directly. Remove `.seed-banner` CSS and unused imports.

- [ ] **Step 1: Write failing Home test**

Mock `api.listMaps` (`[]`) and `api.createMap`. Render Home with theme props. Submit only title `"Quick idea"` and expect `createMap("Quick idea", "")`. Then submit only seed `"A rough thought"` and expect derived title + seed. With both empty expect alert `"Add a title or an idea to start."`.

- [ ] **Step 2: Run to fail**

Run: `cd frontend && npx vitest run src/components/Home.test.tsx`
Expected: FAIL on seed required validation.

- [ ] **Step 3: Implement Home changes**

Update Home form state/validation and remove the "Seed paragraph" label wording to `"Idea"` / placeholder `"Paste an idea or paragraph."` (keep field labels short). Update `handleSubmit` logic and `onOpenMap` call signature.

- [ ] **Step 4: Implement ProjectMode/App friction removal and empty composer**

Remove banner/confirm code paths, simplify `openMap` in App. Add empty-state composer state and markup; wire `api.addNode`; add CSS for `.empty-map-form` reusing `.subform` styles, placing the form inside the empty card. Clear seed banner CSS. In `DESIGN.md` update layout/components/writing sections: review-first cards, full-page editor, direct action buttons, click-to-link, collision/Tidy, empty-state actions, removed exit confirm.

- [ ] **Step 5: Run full checks**

Run: `.venv/bin/python -m pytest -q`, `cd frontend && npm test && npm run build`.
Expected: all pass/compile.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/components/Home.tsx frontend/src/components/Home.test.tsx frontend/src/components/ProjectMode.tsx frontend/src/App.tsx frontend/src/styles.css DESIGN.md
git commit -m "feat: simplify creation and remove empty-map dead end"
```
