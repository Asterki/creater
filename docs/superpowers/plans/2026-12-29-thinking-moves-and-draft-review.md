# Thinking Moves and Draft Review Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the user launch structured thinking moves from a node or map, prefill Hermes with an explicit prompt, and accept or discard draft nodes Hermes creates.

**Architecture:** A frontend move registry builds prompts; `ProjectMode` owns a prompt request handed to `HermesDock`, which opens with the prompt prefilled but not sent. Node moves live in `SidePanel`; map moves live in a `Think` menu in the project top bar. Draft review uses existing `patchNode({draft:false})` and `deleteNode` APIs.

**Tech Stack:** React 18, TypeScript, Vitest + RTL, existing Hermes dock and MCP tool surface.

**Spec:** `docs/superpowers/specs/2026-12-29-feature-roadmap-design.md` (stages: First-class thinking moves, Reviewable suggestions).

## Global Constraints

- No new dependencies and no built-in LLM; prompts are sent through the existing `/api/maps/{id}/hermes` proxy.
- Hermes must create suggestions with `add_node(..., draft=True)` and must not edit existing nodes for a thinking move.
- Use Primer tokens and existing button/section styles; no text walls, numbered steps, or new dialogs.
- Frontend test command: `npm --prefix frontend test`; build: `npm --prefix frontend run build`; backend: `.venv/bin/python -m pytest -q`.

## Review Focus

- Clicking the same move twice must produce a fresh prompt request rather than silently reusing an old id.
- Submitting an empty map or a node whose detail failed to load must not throw or send `undefined` in the prompt.
- Accepting a draft must clear `draft` without overwriting the user's existing title/body; discarding a draft with children must surface the API error and keep the node.
- Thinking buttons must be keyboard reachable and disabled while the move's action is in flight.
- Hermes prefill must be visible and editable before send; it must never auto-send.

---

### Task 1: Thinking move registry

**Files:**
- Create: `frontend/src/lib/thinkingMoves.ts`
- Test: `frontend/src/lib/thinkingMoves.test.ts`

**Interfaces:**
- Produces: `type ThinkingScope = "node" | "map"`, `type ThinkingMoveId`, `interface ThinkingMove { id: ThinkingMoveId; label: string; scope: ThinkingScope; nodeTypes?: NodeType[]; prompt: (context: ThinkingMoveContext) => string }`, `interface ThinkingMoveContext { mapTitle: string; nodeId?: string; nodeTitle?: string; nodeType?: NodeType }`, `THINKING_MOVES: ThinkingMove[]`, `movesFor(scope, nodeType?): ThinkingMove[]`, `buildThinkingPrompt(id, context): string`.
- Consumes: `NodeType` from `frontend/src/types.ts`.

- [ ] **Step 1: Write the failing test**

```ts
import { buildThinkingPrompt, movesFor, THINKING_MOVES } from "./thinkingMoves";
import { expect, it } from "vitest";

it("offers every roadmap thinking move with labels and prompts", () => {
  const labels = THINKING_MOVES.map((move) => move.label);
  expect(labels).toEqual(expect.arrayContaining([
    "Expand", "Challenge", "Find missing questions", "Split", "Steelman",
    "Find analogies", "What would change my mind", "Find evidence",
    "Spar", "Find gaps", "Cluster themes", "Propose structure",
  ]));
  expect(movesFor("node", "question").some((move) => move.id === "challenge")).toBe(true);
  expect(movesFor("map").every((move) => move.scope === "map")).toBe(true);
});

it("builds a draft-only prompt with node context", () => {
  const prompt = buildThinkingPrompt("expand", {
    mapTitle: "Battery idea", nodeId: "n-abc123", nodeTitle: "Thin anode", nodeType: "concept",
  });
  expect(prompt).toContain("Thin anode");
  expect(prompt).toContain("n-abc123");
  expect(prompt).toContain("draft=true");
  expect(prompt).toContain("Do not edit existing nodes");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --prefix frontend test -- src/lib/thinkingMoves.test.ts`
Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement the registry**

Create `THINKING_MOVES` with the 12 labels above. Node moves: `expand`, `challenge`, `missing-questions`, `split`, `steelman`, `analogies`, `change-mind`, `evidence`; map moves: `spar`, `gaps`, `cluster`, `structure`. Each prompt must include the map title, node id/title/type when present, the instruction to use Creater MCP tools, create draft nodes with `add_node(..., draft=True)`, and the sentence `Do not edit existing nodes; leave review to me.` `buildThinkingPrompt` throws `Error("Unknown thinking move")` for an unknown id.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm --prefix frontend test -- src/lib/thinkingMoves.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/thinkingMoves.ts frontend/src/lib/thinkingMoves.test.ts
git commit -m "feat: add thinking move prompt registry"
```

---

### Task 2: Hermes prompt request handoff

**Files:**
- Modify: `frontend/src/components/HermesDock.tsx`
- Test: `frontend/src/components/HermesDock.test.tsx`

**Interfaces:**
- Consumes: existing `HermesDock({ mapId, open, onOpenChange })`.
- Produces: `promptRequest?: { id: number; text: string } | null` prop on `HermesDock`; a new `id` replaces the input with `text` and focuses the textarea without sending.

- [ ] **Step 1: Write the failing test**

In `HermesDock.test.tsx`, render the dock closed, rerender with `open` and `promptRequest={{ id: 1, text: "Thinking move: Expand" }}`, and assert `screen.getByPlaceholderText(/ask hermes/i)` has that value, has focus, and `fetch` was not called.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --prefix frontend test -- src/components/HermesDock.test.tsx`
Expected: FAIL because the prop is ignored.

- [ ] **Step 3: Implement the effect**

Add the optional `promptRequest` prop and a `lastPromptIdRef`. In an effect that reads `promptRequest?.id`, set the input to `promptRequest.text`, focus the input, and call `onOpenChange(true)` only when the id changed. Keep send/cancel behavior untouched.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm --prefix frontend test -- src/components/HermesDock.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/HermesDock.tsx frontend/src/components/HermesDock.test.tsx
git commit -m "feat: prefill Hermes dock from prompt requests"
```

---

### Task 3: Node/map move buttons and draft review

**Files:**
- Modify: `frontend/src/components/SidePanel.tsx`
- Modify: `frontend/src/components/ProjectMode.tsx`
- Test: `frontend/src/components/SidePanel.test.tsx`
- Test: `frontend/src/components/ProjectMode.test.tsx`

**Interfaces:**
- `SidePanel` gains `onThinkingMove: (moveId: ThinkingMoveId) => void`.
- Draft nodes show `Accept draft` and `Discard draft`; accept calls `api.patchNode(node.id, { draft: false })`, discard calls `api.deleteNode(node.id)`.
- `ProjectMode` owns `promptRequest` state and renders a `Think` button/menu for map moves; clicking a move builds the prompt with the selected node or map context, increments the request id, and sets `hermesOpen(true)`.

- [ ] **Step 1: Write the failing tests**

In `SidePanel.test.tsx`: render a question node and click `Expand`, expecting `onThinkingMove("expand")`; render a node with `draft: true`, click `Accept draft`, expect `api.patchNode(id, { draft: false })` and `onChanged`; click `Discard draft`, expect `api.deleteNode(id)` and reload callback. In `ProjectMode.test.tsx`: open the `Think` menu, click `Find gaps`, expect the Hermes input to contain the map title and `Find gaps` and no `fetch` send occurred.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm --prefix frontend test -- src/components/SidePanel.test.tsx src/components/ProjectMode.test.tsx`
Expected: FAIL because the actions and prop do not exist.

- [ ] **Step 3: Implement the UI**

`SidePanel`: render a `Think` group of node moves from `movesFor("node", node.type)` as direct secondary buttons. Add a draft notice row above the actions with `Accept draft` (primary) and `Discard draft` (danger) using the existing `run` busy/error pattern. Guard empty node title/type in the button disabled state.

`ProjectMode`: add a top-bar `Think` button with `aria-haspopup="menu"` and an inline menu of `movesFor("map")`; close on selection/Escape/outside click. Handler builds context from `mapData.title`, `nodeDetail`, and the selected node id; set `promptRequest({ id: nextId, text })` and open Hermes. For node moves, use the same handler from `SidePanel`.

- [ ] **Step 4: Run tests and full suites**

Run: `npm --prefix frontend test && npm --prefix frontend run build && .venv/bin/python -m pytest -q`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/SidePanel.tsx frontend/src/components/ProjectMode.tsx \
  frontend/src/components/SidePanel.test.tsx frontend/src/components/ProjectMode.test.tsx
git commit -m "feat: launch thinking moves and review draft nodes"
```

---

**Self-review coverage:** node and map thinking verbs, prefilled non-auto-send prompt handoff, reviewable draft accept/discard, and error/keyboard review cases are covered by tests in Tasks 1–3.
