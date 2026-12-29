# 03 — Architecture

## Shape

```
Fer ──browser──▶ creater-app (Docker, Noble 3) ◀──MCP (HTTP)── Hermes profile "creater" (Noble 3)
                    │  FastAPI + SSE + static SPA
                    ▼
              creater-data (volume: git repo + Syncthing folder)
```

## Stack (recommended; the builder may swap libs if the shape holds)

- Python 3.12, FastAPI + uvicorn; `mcp` official SDK (FastMCP, streamable HTTP) at `/mcp`;
  python-frontmatter, PyYAML, watchdog, git via subprocess.
- Frontend: Vite + React + TypeScript, static build served by FastAPI. Graph: Cytoscape.js (dagre or d3)
  radial from center; markdown editor CodeMirror 6; markdown render markdown-it.
- Docker: Dockerfile + docker-compose.yml (service `creater`, 8000 internal → host `<PORT>`), volume
  `<host data dir>:/data`.
- Env: `CREATER_DATA=/data`, `CREATER_PORT`, `CREATER_MCP_TOKEN` (Bearer required on /mcp), `CREATER_GIT_PUSH=0`.
  UI/REST on the LAN are open (single user).

## HTTP API (used by the UI; same core as the MCP tools)

- `GET /api/maps` · `POST /api/maps {title, seed}` · `GET /api/maps/{id}` (map + graph) · `PATCH /api/maps/{id}`
- `POST /api/maps/{id}/nodes` · `GET /api/nodes/{id}` · `PATCH /api/nodes/{id}`
  (title, body, type, status, pos, rejected_reason; a UI save sets `draft: false`)
- `POST /api/links {from,to,rel}` · `DELETE /api/links {from,to,rel}`
- `POST /api/maps/{id}/package` → compiles, writes `packages/<id>.md`, returns text
- `GET /api/events` → SSE: `map_changed {map_id}`, `node_changed {node_id}`
- `GET /healthz`; static SPA at `/`.

## MCP server (`/mcp`, streamable HTTP, Bearer `CREATER_MCP_TOKEN`)

**Read:** `list_maps()` · `get_map(map_id)` (meta + node summaries + edges) · `get_node(node_id)` (full incl. body)
· `get_subtree(node_id, depth?)` · `search_nodes(query, map_id?)` · `get_graveyard(map_id)` (rejected + reasons)

**Write:** `create_map(title, seed)` · `add_node(map_id, type, title, body="", parent=null, edges?, draft=true)`
· `update_node(node_id, …partial)` · `set_status(node_id, status, reason?)` · `answer_question(node_id, answer)`
· `link_nodes(from, to, rel)` · `unlink_nodes(from, to, rel)` · `move_node(node_id, new_parent)`
· `delete_node(node_id)` (childless only) · `set_map_status(map_id, status)` · `compile_package(map_id)`

Conventions: compact JSON results; errors as `{"error": "..."}` with a human-readable reason. Node-creating
tools default `draft=true` (the UI path sets `false`). Every write is validated (enums, single root, no
cycles, map scope) and committed by the git layer.

## Live updates

App write or MCP write → same code path → in-memory graph update → SSE event. UI re-fetches the map on
event (cheap at personal scale). Also a watchdog on the data dir as a safety net.

## Deployment (Noble 3)

- Code repo `~/creater` on Noble 3; compose project `creater`; host port `<PORT>` (default 8770; adjust if
  `ss -ltn` shows it taken); bind LAN for v1; external access later via tunnel/reverse proxy (not in v1).
- Data dir: the dedicated Syncthing folder for Creater, mounted at `/data`; container runs as uid 1001
  (fernando) so git and the files stay owned properly.
- `restart: unless-stopped`. Health check on `/healthz`.
