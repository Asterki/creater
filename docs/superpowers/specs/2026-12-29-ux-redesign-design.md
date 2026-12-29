# Creater UX Redesign Design

Status: approved direction pending review. Covers usability findings from the
lazy-user assessment and the in-app Hermes integration assessment.

## Intent

Make Creater a review-first shaping canvas. A lazy user should be able to see
what the map says without clicking every card, capture or answer an idea in one
or two actions, never lose a note, and talk to Hermes without leaving the app
or splitting the screen. Creater still owns the graph and files; Hermes remains
the shaping agent.

## Goals

- Cards communicate ideas, not schema: title plus note snippet, minimal badges.
- Notes open in a full-page editor and autosave; no silent draft loss.
- The canvas moves around the selected node instead of hiding it under the panel.
- Common actions are one-click buttons, not dropdowns or long forms.
- Nodes can be dragged with collision push and tidied back into view.
- An empty map is never a dead end: add the first idea manually or ask Hermes.
- Hermes lives inside Creater as an overlay dock, reusing the remote Hermes API
  server, profile, model providers and MCP tools instead of rebuilding Hermes UI.
- Model choice (provider/model/reasoning) is available in the Hermes dock.
- Interface copy is short and action-oriented; no explanatory walls.

## Non-goals

- No in-app model implementation or provider keys in Creater.
- No rebuild of the Hermes TUI, desktop app or model picker UI.
- No split-screen or iframe embedding of a second full application.
- No collaborative/multi-user features.
- No change to the map/node/link data model fields beyond adding a read-only
  `snippet` to map node summaries.

## Anti-goals

- Dropdowns for type/status/link picking in the node workflow.
- Always-on repeated metadata (`active`, type names, IDs) on canvas cards.
- Silent loss of unsaved edits.
- Full-page reload or confirmation friction for safe navigation.
- Coupling Creater to a specific Hermes build beyond the documented API-server endpoints.

## Decisions

### 1. Review-first canvas

- Node summaries returned by `GET /api/maps/{id}` include `snippet`: the first
  non-heading line of the note body, whitespace-collapsed and truncated to 160
  chars. Empty notes return `""`.
- A node card shows title (2 lines) and snippet (2 lines, muted) when present.
- Type is shown by the existing colored icon only; the small `question`/`idea`
  text label is removed. The open-question circle glyph is removed; the icon
  carries the type. Status text is hidden for the default `active` status.
- Non-default state badges stay compact: `draft`, `parked`, `answered`,
  `rejected` (with reason on hover/focus), and map-level statuses.
- The single root idea node gets a distinct border/title weight so the center is
  obvious without reading labels.
- Parent edges stay neutral; cross-links keep the accent dashed style. Edge
  relation chips are only shown for hovered/selected connected links.

### 2. Full-page note editor with autosave

- Clicking the note preview or the `Edit` quick action opens a full-viewport
  note editor inside the project shell (not a modal over a tiny panel).
- Header: Back to map, node status badge (only if non-active), Save state
  (`Saving…` / `Saved` / error), and quick status actions.
- Body: large title input and a full-height Markdown editor. A write/preview
  toggle is available; default is write.
- Autosave debounces 700 ms after typing and flushes immediately on Back,
  Escape, visibility change, or node close. Failed saves keep the page open and
  show the error; retry happens on the next edit or explicit retry.
- No route/back prompt is needed because Back always flushes. Navigating away
  from the project while the editor is open first flushes the save.
- The side panel no longer has its own edit form; it shows a read-only preview
  that opens the full editor.

### 3. Side panel quick actions and buttons

- Replace the Type and Status `<select>` elements with direct button controls.
- Type: a wrapped row/grid of icon+label buttons for the 8 types; current type
  has `aria-pressed="true"`; clicking patches immediately.
- Status/actions: visible buttons `Park` or `Resume`, `Commit` (when not
  committed), `Reject` (opens reason form), `Delete` (existing confirm).
  `Edit note` and `Add child` are primary quick actions at the top.
- For question nodes, `Answer` is a top quick action opening a small inline
  answer textarea; submitting marks answered (same endpoint as today).
- Links: replace dropdown form with click-to-link. `Link` button enters link
  mode and highlights other nodes; clicking a target node shows relation buttons
  (`leads-to`, `depends-on`, `blocks`, `supports`, `answers`, `source-of`).
  Picking a relation creates the link and exits link mode. Escape cancels.
  Existing links remain listed with remove buttons.
- Parent metadata stays a small row with a link button.

### 4. Canvas focus and panel movement

- The side panel remains an overlay on the right, but the graph uses the visible
  canvas rect (viewport width minus 420 px desktop panel inset; full width on
  mobile or when closed).
- When a node is selected and the panel opens, GraphCanvas pans/centers that
  node into the visible rect (only adjusting enough to bring it into view with
  padding, not always recentering).
- `Fit to view` fits all visible nodes within the unobscured rect.
- Programmatic panning uses a short transform transition; panning/dragging
  disables it to stay direct.
- Pure helpers `visibleViewportRect` and `ensureNodeVisible` make the math
  testable.

### 5. Draggable nodes with collision push and Tidy

User request interpreted as: grab any node, push neighbours aside so they do not
stay stacked, let edges follow, and have a one-click way to restore a clean
readable layout. No spring-back tether is added unless requested later.

- Node dragging keeps the existing pointer capture and persisted `pos`.
- While dragging, pure function `resolveOverlaps(positions, fixedId)` iteratively
  pushes overlapping nodes apart along their center vector using card footprint
  (220 x 112 world units plus 16 px gap). The dragged node stays fixed; other
  nodes move and are included in pending positions.
- On release, the dragged node and every displaced node are persisted with
  `PATCH /api/nodes/{id}` position updates. A failed patch leaves local positions
  and shows the existing error toast.
- A `Tidy layout` button in the graph controls recalculates the radial layout,
  resolves overlaps, persists all positions, selects nothing, and fits the view
  within the visible rect. This is the "return to places" action.
- Collision math is pure and deterministic in `frontend/src/lib/canvasPhysics.ts`.
- No physics engine dependency.

### 6. Remove friction and empty-map dead end

- Home requires a title **or** a seed, not both. Empty seed creates a map with an
  empty seed; title is derived from the seed only when title is blank and seed is
  present.
- Remove the seed-saved banner from project mode.
- Remove the `Leave this project?` confirmation and `beforeunload` guard.
  Navigation back to maps exits directly; the map is already saved.
- Empty map state shows a short prompt and two actions:
  - `Add first idea` opens an inline composer (title required, note optional)
    creating the center `idea` node (`parent: null`, `draft: false`) and selects
    it.
  - `Ask Hermes` opens the Hermes dock (Hermes plan).
- Empty-state copy is limited to one heading and one short sentence.
- Node panel title attributes and labels lose redundant copy where the visible
  text already says it.

### 7. In-app Hermes: assessment and decision

**Deployment reality:** Creater runs in its own container and Hermes runs in a
separate container on the server. Hermes is not installed in the Creater image.
The bridge therefore cannot spawn the Hermes CLI locally.

**Option A — embed an existing Hermes UI.** Rejected. Hermes is a CLI/TUI and
gateway service, not a browser UI; embedding a terminal TUI would create a
second interface inside the page and a split-screen feel.

**Option B — rebuild a chat/model-picker client against providers directly.**
Rejected. That duplicates Hermes model selection, tools, memory, sessions and
approval handling, and requires storing provider credentials in Creater.

**Option C — remote bridge to Hermes's own API server (chosen).** Hermes ships
an `api_server` gateway platform (default `127.0.0.1:8642`, Bearer
`API_SERVER_KEY`) that already provides:

- `GET /api/model/options` — provider/model inventory and current defaults.
- `POST /api/sessions`, `GET /api/sessions/{id}`, `GET /api/sessions/{id}/messages`
  — persisted sessions and transcript history.
- `POST /api/sessions/{id}/chat/stream` — SSE turn stream (`assistant.delta`,
  `tool.*`, `approval.request`, `assistant.completed`, `run.*`, `error`, `done`).
- `POST /v1/runs/{id}/approval` — resolve tool approval requests (`once`, `deny`).
- `GET /v1/capabilities` — feature detection.
- `gateway.multiplex_profiles: true` routes secondary profiles at
  `/p/<profile>/...`; otherwise a profile can run its own listener port.

This reuses Hermes's agent, profile, MCP tools and model system over HTTP with
no Hermes UI rebuild and no Hermes binary in Creater's container. Creater's
backend proxies the calls and holds the key; the browser only talks to Creater.

**Configuration (Creater server-side only):**

- `CREATER_HERMES_URL` — base URL reachable from the Creater container, e.g.
  `http://hermes:8642` on a shared Docker network.
- `CREATER_HERMES_KEY` — matches Hermes `API_SERVER_KEY`; never sent to browser.
- `CREATER_HERMES_PROFILE` — optional `creater`; prepends `/p/creater` to all
  Hermes paths when the gateway multiplexes profiles.

**Hermes-side prerequisite (documented, not automated):** the `creater` profile
enables `platforms.api_server`, binds a private address (`0.0.0.0:8642` inside
its container) with a strong random `API_SERVER_KEY` (≥16 chars; `openssl rand
-hex 32`), and its `creater` MCP entry points at Creater on the shared container
network. The API-server port is never published publicly; it is reachable only
on the private container network/LAN because the endpoint is terminal-capable.

**Hermes dock UI (single screen, no split view):**

- A compact composer bar sits bottom-center over the canvas: input `Ask Hermes…`,
  Send, and a small model button showing current provider/model.
- Sending expands a bottom sheet overlay (max 60vh desktop, full-height on
  mobile) with transcript, streaming text, tool activity lines, approval cards,
  Stop button and collapse control.
- Session identity is derived per map: `creater-<map_id>`, created lazily on the
  first turn and reused across reloads; history is fetched from Hermes messages.
- Model button opens selects populated from `GET /api/model/options` (provider,
  model, reasoning). The preference is stored in localStorage; defaults come from
  Hermes's current model/provider. No Hermes model-picker UI is recreated.
- Approval cards show the command and `Approve once` / `Deny`; only `once` and
  `deny` are accepted by Creater's proxy.
- If Hermes is unconfigured/unreachable, the dock shows a single-line reason and
  disables input; the rest of Creater stays fully usable.
- While Hermes works, nodes update live via existing SSE. Collapsing leaves a
  small status pill; re-expanding shows the transcript.

**Backend bridge endpoints:**

- `GET /api/hermes/options` — normalized available/current/provider/model list.
- `POST /api/maps/{map_id}/hermes` — validates map/message/options, ensures the
  map session, streams normalized Creater SSE (`session`, `text`, `tool`,
  `approval`, `done`, `error`) from Hermes `chat/stream`.
- `GET /api/maps/{map_id}/hermes/messages` — normalized transcript history.
- `POST /api/hermes/approval` — forwards `once`/`deny` to Hermes run approval.

Cancellation closes the upstream HTTP stream so Hermes interrupts the run; one
turn at a time per client. `httpx` is already pinned in `requirements.txt`.

## Constraints

- Existing visual system in `DESIGN.md` remains (Primer light/dark tokens, 4/6
  radius, borders over shadows, theme toggle).
- No new backend dependency for Hermes integration: proxy with `httpx` already
  in `requirements.txt`. No new frontend runtime dependency beyond the existing
  stack.
- Frontend tests use Vitest + React Testing Library + jsdom; backend tests use
  pytest and a fake Hermes HTTP server (stdlib).

## Builder notes / open calls

- Card footprint and collision constants live in `canvasPhysics.ts` and are
  shared with GraphCanvas.
- Hermes dock is hidden/disabled if the endpoint reports Hermes unavailable and
  shows a single-line error, never a setup wizard.
- Model control uses Hermes's own `/api/model/options` inventory in plain
  selects; no model picker UI is recreated.
- `CREATER_HERMES_PROFILE` handles multiplexed gateways; deployments with a
  per-profile listener leave it blank and point `CREATER_HERMES_URL` at that
  listener. Both are documented in README.
- This design is split into two independently shippable plans:
  `2026-12-29-ux-core-redesign.md` and `2026-12-29-hermes-in-app.md`.
