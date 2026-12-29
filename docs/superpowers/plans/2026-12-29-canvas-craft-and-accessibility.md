# Canvas Craft and Accessibility Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the canvas faster and more expressive with an outline view, branch collapse/focus, keyboard navigation, multi-select/bulk actions, minimap, presentation mode, and node color/icon overrides.

**Architecture:** Keep graph layout/physics in existing `canvasPhysics`/`GraphCanvas`. Add outline and presentation as lightweight views over `mapData` in ProjectMode. Keyboard and multi-select extend GraphCanvas and ProjectMode state without new persistence; collapse state is client-only per map session. Node color/icon overrides persist as optional node frontmatter fields (`color`, `icon`) with validation and CSS classes, plus a compact picker in SidePanel.

**Tech Stack:** React/TypeScript/Vitest/RTL, Python Store validation/pytest, existing CSS tokens.

**Spec:** `docs/superpowers/specs/2026-12-29-feature-roadmap-design.md` (stage 8: Canvas craft).

## Global Constraints

- Color tokens are a fixed enum: `neutral`, `green`, `blue`, `purple`, `amber`, `red`; icon enum: `default`, `lightbulb`, `question`, `decision`, `evidence`, `branch`, `star`, `flag`.
- Missing/invalid overrides on old files fall back to `default`/`neutral`; invalid writes return 400.
- Collapse/focus is a view-only filter and must never delete, hide permanently, or alter stored node positions/parents.
- Keyboard shortcuts must not fire while focus is in input/textarea/select/contentEditable or dialogs, except Escape which closes overlays.
- Respect `prefers-reduced-motion` for presentation/collapse/minimap animations; all controls need visible focus and aria labels.
- No new dependencies.

## Review Focus

- Collapsing a node with selected descendant must move selection to the nearest visible ancestor (or clear) without leaving a hidden selected node.
- Keyboard arrow navigation with no nearby node in that direction must keep selection unchanged and not scroll the page.
- Multi-select bulk actions on a mixed set must partially report errors and keep unaffected selections consistent.
- Minimap must not capture canvas drag/pan events accidentally and must update viewport indicator on zoom/pan.
- Old node files without color/icon must round-trip unchanged and never emit invalid classes; presentation mode must be escapable and restore panel/scroll state.

---

### Task 1: Node color/icon overrides

**Files:**
- Modify: `app/store.py` (`NODE_COLORS`, `NODE_ICONS`, `_validate_node`, `add_node`, `update_node`, `_summary`, `_read_nodes`, `get_node`)
- Modify: `app/mcp_server.py` (add optional `color`, `icon` to add/update node)
- Modify: `frontend/src/types.ts` (`NodeColor`, `NodeIcon`, fields on NodeSummary)
- Modify: `frontend/src/components/SidePanel.tsx` (Appearance picker)
- Modify: `frontend/src/components/GraphCanvas.tsx` (card classes/data attrs + icon switch)
- Modify: `frontend/src/styles.css`
- Test: `tests/test_store.py`
- Test: `frontend/src/components/SidePanel.test.tsx`, `frontend/src/components/GraphCanvas.test.tsx`

**Interfaces:**
- `NodeSummary`/`NodeRecord` gain `color: NodeColor` (default `"neutral"`) and `icon: NodeIcon` (default `"default"`).
- `add_node(..., color="neutral", icon="default")`; `update_node` allows `"color"`, `"icon"`; normalize missing/None to defaults; reject unknown values with StoreError.
- GraphCanvas root/normal cards get `data-color={node.color}` and render chosen icon override via a small icon mapper; type icon remains when `icon === "default"`.
- SidePanel Appearance section renders `Color` select and `Icon` select; changing calls `api.patchNode(id, { color })`/`{ icon }` using existing busy/error pattern.

- [ ] **Step 1: Write the failing tests**

`tests/test_store.py`: create node default color/icon; update `color="purple", icon="star"` persists; invalid color/icon raises StoreError; legacy file without fields returns defaults. `SidePanel.test.tsx`: change Color to Purple -> patchNode called with `{ color: "purple" }`; Icon to Star -> `{ icon: "star" }`. `GraphCanvas.test.tsx`: node with `color: "red"` and `icon: "flag"` renders card with `data-color="red"` and chosen icon.

- [ ] **Step 2: Run tests to verify they fail**

Run: `.venv/bin/python -m pytest tests/test_store.py -q` and `npm --prefix frontend test -- src/components/SidePanel.test.tsx src/components/GraphCanvas.test.tsx`
Expected: FAIL because fields/styles are missing.

- [ ] **Step 3: Implement overrides**

Add constants/validation and normalize in store summaries/nodes; keep Markdown ordering stable by adding color/icon to `NODE_KEYS` after tags. Add CSS token-based color accents (border/dot/icon tint) for the six enum values; no hardcoded colors. Add icon mapper using lucide icons already imported in NodeTypeIcon. Add SidePanel selects labelled `Color`/`Icon`.

- [ ] **Step 4: Run tests and full suites**

Run: `.venv/bin/python -m pytest -q && npm --prefix frontend test && npm --prefix frontend run build`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add app/store.py app/mcp_server.py frontend/src/types.ts \
  frontend/src/components/SidePanel.tsx frontend/src/components/SidePanel.test.tsx \
  frontend/src/components/GraphCanvas.tsx frontend/src/components/GraphCanvas.test.tsx \
  frontend/src/styles.css tests/test_store.py
git commit -m "feat: add node color and icon overrides"
```

---

### Task 2: Outline view, collapse/focus, and keyboard navigation

**Files:**
- Create: `frontend/src/components/MapOutline.tsx`
- Modify: `frontend/src/components/ProjectMode.tsx` (`outlineOpen`, `collapsedIds`, active outline state, keyboard shortcuts)
- Modify: `frontend/src/components/GraphCanvas.tsx` (collapse toggle on nodes, hidden descendants, keyboard arrows/Enter/Space, `onToggleCollapse`, `collapsedIds`, optional controlled selected id? keep existing props naming)
- Modify: `frontend/src/styles.css`
- Test: `frontend/src/components/MapOutline.test.tsx`
- Test: `frontend/src/components/GraphCanvas.test.tsx`, `frontend/src/components/ProjectMode.test.tsx`

**Interfaces:**
- `MapOutline({ map, selectedId, onSelect, collapsedIds, onToggleCollapse })`: recursive tree from center root, shows type icon, title, child count, collapse button; click row selects node; keyboard buttons native.
- `GraphCanvas` props gain `collapsedIds?: Set<string>` and `onToggleCollapse?: (nodeId: string) => void`; hidden descendant nodes are filtered from visibleNodes/edges; a small chevron button on nodes with children toggles collapse (with `aria-label="Collapse branch"` / `"Expand branch"`). Needs visible count check so selected hidden node triggers `onSelect(ancestor)` in ProjectMode.
- Keyboard in GraphCanvas: Arrow keys select nearest node in that direction (based on current transformed positions); Enter/Space select focused/selected node; prevent default only when canvas has focus. ProjectMode shortcuts: `o` toggles outline, `f` toggles presentation? Only when target is not typing and no modifier.
- ProjectMode outline toggle button `Outline`; when active, render MapOutline as left/overlay sidebar while GraphCanvas remains mounted, or replace canvas pane with outline list; keep selection synchronized. Choose replace canvas pane to avoid overlap and simplify responsive.

- [ ] **Step 1: Write the failing tests**

`MapOutline.test.tsx`: build 3-node tree, expect indented rows, clicking child calls onSelect, collapse button calls onToggleCollapse and shows child count. `GraphCanvas.test.tsx`: pass collapsedIds with child id or parent id, assert hidden descendant card not rendered and chevron toggles callback; fire keyDown ArrowRight on selected node, expect onSelect moves to rightward node; no node right keeps selection. `ProjectMode.test.tsx`: click Outline, expect outline panel; select child then collapse ancestor, expect selection moved to ancestor.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm --prefix frontend test -- src/components/MapOutline.test.tsx src/components/GraphCanvas.test.tsx src/components/ProjectMode.test.tsx`
Expected: FAIL because outline/collapse/keyboard are missing.

- [ ] **Step 3: Implement outline, collapse, and keys**

Build tree from `parent` fields with cycle safety and sorted order; use recursion with depth style/limited indentation. In GraphCanvas compute hidden descendants from collapsedIds (BFS over parent relationships), filter visible nodes/edges and render collapse buttons on cards; ensure drag/Tidy/link mode ignore hidden nodes. Implement nearest-direction selection using base positions and minimum directional dot product/distance threshold. In ProjectMode own collapsedIds state (clear on map change), outline view toggle, and ensure selection moves to visible ancestor when collapsing. Add CSS token-based outline rows and collapse button.

- [ ] **Step 4: Run full suites**

Run: `npm --prefix frontend test && npm --prefix frontend run build && .venv/bin/python -m pytest -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/MapOutline.tsx frontend/src/components/MapOutline.test.tsx \
  frontend/src/components/ProjectMode.tsx frontend/src/components/ProjectMode.test.tsx \
  frontend/src/components/GraphCanvas.tsx frontend/src/components/GraphCanvas.test.tsx \
  frontend/src/styles.css
git commit -m "feat: add outline collapse and keyboard canvas navigation"
```

---

### Task 3: Multi-select, bulk actions, minimap, and presentation mode

**Files:**
- Modify: `frontend/src/components/ProjectMode.tsx` (selection set, bulk bar, minimap, presentation state, keyboard shortcuts)
- Modify: `frontend/src/components/GraphCanvas.tsx` (shift-click multi-select, minimap data/transform props, presentation class)
- Create: `frontend/src/components/CanvasMinimap.tsx`
- Modify: `frontend/src/components/SidePanel.tsx` (close/hidden in presentation)
- Modify: `frontend/src/styles.css`
- Test: `frontend/src/components/CanvasMinimap.test.tsx`
- Test: `frontend/src/components/GraphCanvas.test.tsx`, `frontend/src/components/ProjectMode.test.tsx`

**Interfaces:**
- ProjectMode selection state `{ primaryId: string | null; selectedIds: Set<string> }`; plain click sets primary + single; shift-click toggles id in selectedIds and keeps primary as the clicked/last id. Existing single-select behavior must remain for SidePanel.
- `GraphCanvas` receives `selectedIds?: Set<string>` and `onToggleSelect?: (nodeId: string) => void`; shift-click (or Space when card focused) calls toggle; selected styling applies to all selectedIds.
- Bulk bar (visible when selectedIds.size > 1) offers `Set active`, `Set parked`, `Commit`, `Delete` (delete requires existing confirmation; skip center/deletes with children), `Clear selection`. Calls existing `api.patchNode`/`api.deleteNode` per node with `Promise.allSettled`; toast reports applied count + failures; refresh map after; preserve selection on failure.
- `CanvasMinimap({ nodes, positions, transform, viewport, onPanTo })` renders SVG rectangles scaled from bounds and a viewport rectangle; click/drag calls `onPanTo(worldPoint)`; `aria-label="Map minimap"`, pointer events isolated; hidden if fewer than 2 nodes or mobile width.
- Presentation mode state in ProjectMode hides topbar/side panel/minimap/ambient buttons and shows a single selected node's content large (MarkdownView + title) over canvas, with `Exit presentation` button and Escape; shortcut `p` toggles when not typing.

- [ ] **Step 1: Write the failing tests**

`CanvasMinimap.test.tsx`: render nodes/transform, expect `role="img"`/label or button controls, click calls onPanTo with finite world point, empty nodes renders nothing. `GraphCanvas.test.tsx`: shift-click node calls onToggleSelect; both selectedIds have selected class. `ProjectMode.test.tsx`: shift-click two nodes shows bulk bar, click `Set parked` calls patchNode for both and refresh; delete bulk doesn't call for center/child-parent and supports errors; click visual `Presentation` button shows `Exit presentation`, Escape returns, topbar/SidePanel hidden. Minimap renders when >=2 nodes.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm --prefix frontend test -- src/components/CanvasMinimap.test.tsx src/components/GraphCanvas.test.tsx src/components/ProjectMode.test.tsx`
Expected: FAIL because features are missing.

- [ ] **Step 3: Implement multi-select, minimap, and presentation**

Keep primary selection APIs stable; add selectedIds set sync on node click, map refresh, delete, and hidden collapse. For bulk patch use existing `api.patchNode`; disable destructive actions on center. Implement CanvasMinimap with pure SVG and token strokes, pointerdown/move mapping to world coords via bounds/scale; avoid interfering with canvas events using `onPointerDown` stopPropagation. Implement presentation overlay with MarkdownView and focusable exit button; ensure Escape runs before other shortcuts and restores preview state. Add CSS with Primer tokens, responsive hide minimap <=720px, reduced-motion transitions off.

- [ ] **Step 4: Run full suites and build**

Run: `npm --prefix frontend test && npm --prefix frontend run build && .venv/bin/python -m pytest -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/ProjectMode.tsx frontend/src/components/ProjectMode.test.tsx \
  frontend/src/components/GraphCanvas.tsx frontend/src/components/GraphCanvas.test.tsx \
  frontend/src/components/CanvasMinimap.tsx frontend/src/components/CanvasMinimap.test.tsx \
  frontend/src/components/SidePanel.tsx frontend/src/styles.css
git commit -m "feat: add multi-select minimap and presentation mode"
```
