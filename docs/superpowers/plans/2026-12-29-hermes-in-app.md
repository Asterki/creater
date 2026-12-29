# In-App Hermes Bridge (Remote API Server) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the user talk to the existing Hermes `creater` agent from inside Creater through a single-screen overlay dock, with streaming replies, server-side per-map sessions, real model options from Hermes, and tool-approval prompts — across separate containers, without installing Hermes in Creater.

**Architecture:** Creater's FastAPI backend is an authenticated HTTP/SSE proxy to the Hermes API server (`api_server` gateway platform). Creater never runs Hermes and never exposes the Hermes key to the browser. The React `HermesDock` consumes Creater SSE and `/api/hermes/*` endpoints.

**Tech Stack:** FastAPI + `httpx` (already pinned in `requirements.txt`) for upstream streaming; existing Hermes 0.22.5 `api_server` endpoints (`/api/sessions`, `/api/sessions/{id}/chat/stream`, `/api/sessions/{id}/messages`, `/api/model/options`, `/v1/capabilities`, `/v1/runs/{id}/approval`); React 18 + TypeScript, Vitest/RTL, pytest with a stdlib fake HTTP server.

**Spec:** `docs/superpowers/specs/2026-12-29-ux-redesign-design.md`

## Global Constraints

- **Hermes is remote.** The Creater container must not need the `hermes` binary. All Hermes access goes through `CREATER_HERMES_URL` over the container network.
- Configuration (server-side only, never sent to the browser): `CREATER_HERMES_URL` (base URL, e.g. `http://hermes:8642` or `http://hermes-creater:8642`), `CREATER_HERMES_KEY` (Hermes `API_SERVER_KEY`), optional `CREATER_HERMES_PROFILE` (`creater` when the Hermes gateway runs in `gateway.multiplex_profiles` mode; upstream paths become `/p/<profile>/...`).
- If `CREATER_HERMES_URL` or `CREATER_HERMES_KEY` is unset, every Hermes endpoint reports unavailable cleanly; the rest of Creater keeps working.
- Bearer auth to Hermes only from Creater's backend. Never log the key or send it to the frontend.
- Prompt text is JSON to Hermes; never shell-interpolated. Validate model/provider/reasoning strings before forwarding.
- Do not auto-approve approvals. Surface the approval request in the dock and allow only `once` or `deny`.
- Keep the Primer light/dark look and the no-split-screen rule: the dock overlays the canvas, never a permanent second column.
- Hermes-side prerequisite (documented, not automated): profile enables `platforms.api_server`, binds a reachable private address (e.g. `0.0.0.0:8642` inside its container) with a strong `API_SERVER_KEY` (≥16 chars, use `openssl rand -hex 32`), and its `creater` MCP server points at Creater on the shared container network. Never publish the API-server port publicly.
- No new runtime dependencies (`httpx` already in `requirements.txt`).

## Review Focus

- **Network/profile addressing:** `CREATER_HERMES_URL` + optional `/p/<profile>` prefix must compose correctly for all paths (options, sessions, messages, chat stream, approval), without double slashes or duplicated prefixes.
- **Stream cancellation and cleanup:** aborting the browser request/clicking Stop closes the upstream Hermes SSE response so Hermes cancels the run; no leaked connections; only one turn at a time per client.
- **Approval safety:** an `approval.request` event blocks visibly and accepts only `once` or `deny`; an invalid/expired request returns a readable error and never hangs the stream silently.
- **Upstream errors and malformed SSE:** 401/403/404/409/5xx, non-JSON data, missing event names, keepalive comments, and mid-stream closes become normalized error events and clear the busy state.
- **Session continuity/history:** `creater-<map_id>` is created lazily, reused on reload, and `GET /api/maps/{id}/hermes/messages` renders prior turns; an upstream 404 session never creates duplicates or loses the dock.

---

### Task 1: Hermes HTTP client and configuration

**Files:**
- Modify: `app/settings.py`
- Create: `app/hermes.py`
- Create: `tests/test_hermes.py`

**Interfaces:**
- `Settings` adds `hermes_url: str | None = None`, `hermes_key: str | None = None`, `hermes_profile: str | None = None`; `Settings.from_env()` reads `CREATER_HERMES_URL`, `CREATER_HERMES_KEY`, `CREATER_HERMES_PROFILE`.
- `app.hermes` exports:
  ```python
  class HermesUnavailable(Exception): ...
  class HermesError(Exception):
      def __init__(self, message: str, status_code: int = 502): ...
  def session_id_for_map(map_id: str) -> str  # f"creater-{map_id}"
  def api_base(settings: Settings) -> str     # URL + optional /p/<profile>, no trailing slash
  async def options(settings: Settings) -> dict[str, Any]
  async def ensure_session(settings: Settings, map_id: str, title: str) -> str
  async def messages(settings: Settings, map_id: str, *, limit: int = 100) -> list[dict[str, Any]]
  async def stream_chat(
      settings: Settings, map_id: str, message: str, *,
      model: str | None = None, provider: str | None = None,
      reasoning: str | None = None,
  ) -> AsyncIterator[dict[str, Any]]
  async def resolve_approval(
      settings: Settings, *, run_id: str, request_id: str | None, choice: str,
  ) -> None
  ```
- Normalized events from `stream_chat`: `session`, `text` (`text`), `tool` (`name`, `status`, `preview`), `approval` (`run_id`, `request_id`, `command`, `choices`), `done` (`content`), `error` (`message`).

- [ ] **Step 1: Write failing unit tests with a fake stdlib HTTP server**

Start a `ThreadingHTTPServer` on `127.0.0.1:0` recording paths/headers/bodies and serving:
- `GET /v1/capabilities` -> capabilities JSON;
- `GET /api/model/options` -> `{"model": "deepseek-v4.1-flash", "provider": "opencode-go", "providers": [{"slug": "opencode-go", "name": "OpenCode Go", "models": ["deepseek-v4.1-flash"]}]}`;
- `GET /api/sessions/creater-map-1` -> 404 first, then 200 after create;
- `POST /api/sessions` -> 201;
- `POST /api/sessions/creater-map-1/chat/stream` -> SSE frames `event: assistant.delta` data `{"delta":"Hi"}`, `event: run.completed` data `{"session_id":"creater-map-1"}`, `event: done` data `{}`; assert request body contains `message`, `model`, `provider`, `model_options.reasoning_effort` and `Authorization: Bearer test-key`;
- `GET /api/sessions/creater-map-1/messages` -> message list;
- `POST /v1/runs/run-1/approval` -> records `{choice, request_id}`.

Test `api_base` with and without `hermes_profile` (`/p/creater`), missing config raises `HermesUnavailable`, 401 upstream raises `HermesError("Hermes rejected the API key.", 502)`, malformed SSE/keepalive comments are skipped, `approval.request` maps to the approval event, and cancelling the `stream_chat` async generator closes the upstream response.

- [ ] **Step 2: Run to fail**

Run: `.venv/bin/python -m pytest tests/test_hermes.py -q`
Expected: FAIL (module missing).

- [ ] **Step 3: Implement `app/hermes.py` and Settings fields**

Use one `httpx.AsyncClient(timeout=httpx.Timeout(connect=5.0, read=None, write=10.0, pool=5.0))` per operation and `async with client.stream("POST", ...)` for chat. Parse SSE manually from `response.aiter_lines()`: accumulate `event:` and `data:` lines until a blank line, ignore `:` comments, JSON-decode data, and map Hermes event names:
`assistant.delta` -> `text`; `assistant.commentary` -> `text`; `tool.started`/`tool.completed`/`tool.failed`/`tool.progress` -> `tool`; `approval.request` -> `approval`; `assistant.completed`/`run.completed` -> record full content and emit `done` on `done`; `error` -> `error`; `run.failed`/`run.cancelled` -> `error` unless already ended.
Extract `session_id`, `run_id`, `tool_name`, `delta`, `preview`, `content`, `command`, `request_id`, `choices` from payloads.
`options()` gets `/api/model/options` and `/v1/capabilities`, normalizes providers to `{"id": slug, "label": name or slug, "models": [...]}` plus `current_provider`, `current_model`; check `features.session_chat_streaming` and `features.model_options` if present.
`ensure_session` does `GET /api/sessions/{session_id}`; on 404 `POST /api/sessions` with `{"id": session_id, "title": title}`; accept 201 and treat 409 as exists. Validate model/provider with `^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,127}$`, reasoning in `none|minimal|low|medium|high|xhigh|max|ultra`; moderation of unsupported strings raises `HermesError` (400). `resolve_approval` posts `{"choice": choice, "request_id": request_id}` and accepts only `once`/`deny`.
Never include `hermes_key` in error messages or logs.

- [ ] **Step 4: Run tests**

Run: `.venv/bin/python -m pytest tests/test_hermes.py -q`
Expected: pass.

- [ ] **Step 5: Commit**

```bash
git add app/settings.py app/hermes.py tests/test_hermes.py
git commit -m "feat: add remote Hermes API client"
```

---

### Task 2: Creater Hermes proxy endpoints

**Files:**
- Modify: `app/main.py`
- Modify: `.env.example`
- Create: `tests/test_hermes_api.py`

**Interfaces:**
- `GET /api/hermes/options` -> `200 {"available": true, "current_model": str|null, "current_provider": str|null, "providers": [{"id": str, "label": str, "models": [str]}]}`; unconfigured -> `200 {"available": false, "reason": "Hermes is not configured."}`; unreachable -> `502 {"error": "Hermes is not reachable."}`.
- `POST /api/maps/{map_id}/hermes` body `{message, model?, provider?, reasoning?}` -> `text/event-stream` of Creater normalized events (`session`, `text`, `tool`, `approval`, `done`, `error`). Validates map via `store.get_map(map_id)`; empty/non-string message -> 400.
- `GET /api/maps/{map_id}/hermes/messages` -> `200 {"messages": [{"role": "user"|"assistant", "content": str}]}`; missing session -> `{"messages": []}`.
- `POST /api/hermes/approval` body `{run_id, request_id?, choice}` (`choice` only `once` or `deny`) -> proxies to Hermes approval; returns `{"ok": true}` or error.

- [ ] **Step 1: Write failing API tests**

Using the fake HTTP server from Task 1 and `create_app(Settings(..., hermes_url=..., hermes_key="test-key", hermes_profile="creater"))`:
- `/api/hermes/options` returns providers/current values and the fake server saw path `/p/creater/api/model/options` + Bearer header;
- `POST /api/maps/{id}/hermes` creates session `creater-<id>` and streams `data: {"type":"session"...}`, `data: {"type":"text"...}`, `data: {"type":"done"...}`; map missing -> 404; empty message -> 400; bad model -> 400 before any upstream call;
- messages endpoint returns history and empty list on 404;
- approval endpoint forwards only `once`/`deny` and rejects `always`;
- unconfigured app returns `available:false` for options but streams 503/error event for chat? Define chat returns `503 {"error":"Hermes is not configured."}`.

- [ ] **Step 2: Run to fail**

Run: `.venv/bin/python -m pytest tests/test_hermes_api.py -q`
Expected: FAIL with 404 route.

- [ ] **Step 3: Implement routes**

Add thin async routes in `create_app` using `StreamingResponse` for chat; encode each event as `data: <json>\n\n` and pass `request` so generator can stop when disconnected. Catch client disconnect/cancellation and let `stream_chat`'s context close upstream. Do not include upstream auth details in responses.
Update `.env.example`:
```dotenv
# Optional: in-app Hermes (calls a separate Hermes API server container)
# CREATER_HERMES_URL=http://hermes:8642
# CREATER_HERMES_KEY=change-me-to-match-API_SERVER_KEY
# CREATER_HERMES_PROFILE=creater
```
When `CREATER_HERMES_PROFILE` is set, the profile prefix is applied automatically; if the URL already includes `/p/<profile>`, document that scenario in README as an alternative.

- [ ] **Step 4: Run all backend tests**

Run: `.venv/bin/python -m pytest -q`
Expected: pass.

- [ ] **Step 5: Commit**

```bash
git add app/main.py .env.example tests/test_hermes_api.py
git commit -m "feat: proxy Hermes API server through Creater"
```

---

### Task 3: Frontend Hermes client

**Files:**
- Create: `frontend/src/hermes.ts`
- Create: `frontend/src/hermes.test.ts`

**Interfaces:**
- Types:
  ```ts
  export interface HermesOptions {
    available: boolean;
    reason?: string;
    current_model: string | null;
    current_provider: string | null;
    providers: { id: string; label: string; models: string[] }[];
  }
  export interface HermesRequest {
    message: string;
    model?: string;
    provider?: string;
    reasoning?: string;
  }
  export type HermesEvent =
    | { type: "session"; session_id: string }
    | { type: "text"; text: string }
    | { type: "tool"; name: string; status: string; preview?: string }
    | { type: "approval"; run_id: string; request_id?: string; command: string; choices: string[] }
    | { type: "done"; content?: string }
    | { type: "error"; message: string };
  export async function getHermesOptions(): Promise<HermesOptions>;
  export async function getHermesMessages(mapId: string): Promise<{ role: string; content: string }[]>;
  export async function streamHermes(mapId: string, request: HermesRequest, signal: AbortSignal): AsyncGenerator<HermesEvent>;
  export async function resolveHermesApproval(runId: string, requestId: string | undefined, choice: "once" | "deny"): Promise<void>;
  ```

- [ ] **Step 1: Write failing Vitest tests**

Mock `fetch` for options/messages/approval JSON responses and an SSE `ReadableStream` split across chunks. Assert events parse in order, non-OK responses throw readable JSON errors, abort signal stops iteration, approval sends only `once`/`deny`.

- [ ] **Step 2: Run to fail**

Run: `cd frontend && npx vitest run src/hermes.test.ts`
Expected: FAIL (module missing).

- [ ] **Step 3: Implement `frontend/src/hermes.ts`**

Use `fetch` with existing error-envelope parsing (`error` / `{error:{message}}`); buffer SSE chunks, split on `\n\n`, ignore `:` comments, parse `data:` JSON. Pass `signal` to fetch; on cancel abort request.

- [ ] **Step 4: Run test and build**

Run: `cd frontend && npx vitest run src/hermes.test.ts && npm run build`
Expected: pass/compile.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/hermes.ts frontend/src/hermes.test.ts
git commit -m "feat: add remote Hermes client"
```

---

### Task 4: Hermes dock UI

**Files:**
- Create: `frontend/src/components/HermesDock.tsx`
- Create: `frontend/src/components/HermesDock.test.tsx`
- Modify: `frontend/src/styles.css`

**Interfaces:**
- Props:
  ```ts
  interface HermesDockProps {
    mapId: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
  }
  ```
- Behavior: on open fetch `getHermesOptions()` and `getHermesMessages(mapId)`; if unavailable show one-line reason and disable composer. Collapsed composer bar bottom-center (`Ask Hermes…`, Send, Model button, Expand); expanded bottom sheet overlay (max 60vh desktop, full-height on mobile) with transcript, streaming text, tool lines, approval cards, Stop, collapse. Model popover has Provider select, Model select (grouped by provider), Reasoning select (`none`…`ultra`), Save/Clear-to-default; send includes chosen overrides. Enter sends, Shift+Enter newline; one turn at a time; abort on Stop/unmount; Esc collapses when idle. Approvals show `command` + `Approve once` / `Deny` buttons; resolving removes/updates card and sends `resolveHermesApproval`.

- [ ] **Step 1: Write failing component tests**

Mock `streamHermes`, `getHermesOptions`, `getHermesMessages`, `resolveHermesApproval`. Test: opening loads history; unavailable reason disables input; sending streams text and appends assistant message; Stop aborts and returns idle; options populate provider/model/reasoning selects and are included in the next request; approval event renders Approve once/Deny and calls resolver with `once`/`deny`; error event displays error; empty message not sent; history persists across remount via `getHermesMessages`.

- [ ] **Step 2: Run to fail**

Run: `cd frontend && npx vitest run src/components/HermesDock.test.tsx`
Expected: FAIL (component missing).

- [ ] **Step 3: Implement `HermesDock.tsx`**

Keep messages in React state seeded from history; render user/assistant/tool/approval entries; streaming assistant accumulates `text` events; `done` clears busy; `error`/thrown error shows error entry and re-enables input; Stop aborts controller. Model selection stored in localStorage key `creater.hermes.model` (provider/model/reasoning preferences only; session lives on server via map id). Initial model select reflects Hermes `current_provider`/`current_model` when no saved preference.

- [ ] **Step 4: Add dock styles**

Use existing tokens: `.hermes-dock` absolute bottom-center max-width 720px; composer bar raised surface + border + 6px radius; `.hermes-sheet` overlay/absolute bottom full width max-height 60vh, border-top, canvas background, transcript scroll; `.hermes-message`, `.hermes-tool-line`, `.hermes-approval-card`; model popover with select controls; collapsed streaming pill; mobile full-width sheet; no split column; dark/light tokens only; reduced motion respected.

- [ ] **Step 5: Run test and build**

Run: `cd frontend && npx vitest run src/components/HermesDock.test.tsx && npm run build`
Expected: pass/compile.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/components/HermesDock.tsx frontend/src/components/HermesDock.test.tsx frontend/src/styles.css
git commit -m "feat: add remote Hermes dock"
```

---

### Task 5: Integrate Hermes dock into project mode and document deployment

**Files:**
- Modify: `frontend/src/components/ProjectMode.tsx`
- Modify: `frontend/src/components/ProjectMode.test.tsx`
- Modify: `frontend/src/styles.css`
- Modify: `DESIGN.md`
- Modify: `README.md`

**Interfaces:**
- `ProjectMode` adds `hermesOpen` state (opens by default on an empty map after load, and via top-bar `Hermes` button or empty-state `Ask Hermes` button), renders `<HermesDock mapId={mapId} open={hermesOpen} onOpenChange={setHermesOpen} />`.
- Empty-map card removes external-only copy and offers `Add first idea` (core plan) + `Ask Hermes`.

- [ ] **Step 1: Write failing integration test**

Extend ProjectMode tests with mocked Hermes options/client: empty map has `Ask Hermes` and opens the dock; top-bar `Hermes` opens it from any map; old external-agent sentence is gone.

- [ ] **Step 2: Run to fail**

Run: `cd frontend && npx vitest run src/components/ProjectMode.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Wire dock and update docs**

Add Hermes button to top-bar controls before theme toggle. Update `DESIGN.md` with dock behavior, single-screen rule, model controls, approval cards and unavailable state. Update `README.md` with a **Hermes-side setup** section:
- Hermes profile `creater` enables `platforms.api_server` and binds a private address; set `API_SERVER_KEY` (≥16 chars, `openssl rand -hex 32`);
- shared Docker network between Creater and Hermes (or reachable LAN/DNS URL); example `CREATER_HERMES_URL=http://hermes:8642`;
- single-profile gateway vs `gateway.multiplex_profiles: true` with `CREATER_HERMES_PROFILE=creater` (and profile-scoped key);
- MCP entry `creater` in the profile pointing at Creater (`http://creater:8000/mcp` or host port) and verify API server agent can use it;
- never expose API-server port publicly; Creater backend is the only holder of `CREATER_HERMES_KEY`;
- `.env.example` variables.

- [ ] **Step 4: Full verification**

Run:
- `.venv/bin/python -m pytest -q`
- `cd frontend && npm test && npm run build`
- Manual smoke with a fake HTTP Hermes server (stdlib/uvicorn fixture) through the real browser dock: open dock, send, stream, stop, approval, reload history. Real Hermes smoke only when the user's Hermes container exposes the API server and variables are configured; do not commit keys.

Expected: all pass, build succeeds, fake-server smoke works across the proxy.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/ProjectMode.tsx frontend/src/components/ProjectMode.test.tsx frontend/src/styles.css DESIGN.md README.md
git commit -m "feat: add Hermes dock and document remote setup"
```
