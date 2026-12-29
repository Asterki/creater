# Creater

Creater is a personal, single-user idea-shaping app: one idea = one map of atomic concept notes around a
center idea, stored as plain Markdown files in `CREATER_DATA`. It ships a web UI, a REST API, an MCP server
for a separate Hermes "creater" agent, SSE live updates, and deterministic Package export. The app has no
built-in LLM. The authoritative spec lives in [`docs/handoff/`](docs/handoff/) (start with `README.md`,
`01-product-spec.md`, `02-data-model.md`, and `03-architecture.md`).

## Environment

Copy `.env.example` to `.env` and adjust values. These environment variables are bootstrap/deployment
settings only; connection preferences and the active data folder are managed in the in-app Settings page:

- `CREATER_DATA` — bootstrap data root (default `./data`; inside Docker `/data`). Holds
  `maps/<map-id>/map.md`, `maps/<map-id>/nodes/<n-xxxxxx>.md`, `packages/<map-id>.md`, the data git
  repo, and `.creater/preferences.json` (runtime settings, excluded from git). Used as the default
  data folder and the place runtime preferences are stored.
- `CREATER_PORT` — server port (default `8000`; container listens on `8000`).
- `CREATER_MCP_TOKEN` — optional Bearer token required on `/mcp` when set; leave empty to disable auth.
- `CREATER_HOST_PORT` — host port published by Docker Compose (default `8770` → container `8000`).
- `CREATER_DATA_DIR` — host directory bind-mounted at `/data` by Docker Compose (default `./data`).
- `CREATER_HERMES_URL`, `CREATER_HERMES_KEY`, `CREATER_HERMES_PROFILE` — optional initial defaults for
  Hermes before settings are saved in the UI.

Local runs read exported environment variables; Docker Compose reads `.env` automatically (`docker compose`
always forces `CREATER_DATA=/data` and `CREATER_PORT=8000` inside the container).

## Quickstart (local)

Requires Python 3.12, Node.js + npm, and git.

```sh
python3.12 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt

# Build the SPA into frontend/dist (served by FastAPI at /)
cd frontend && npm ci && npm run build && cd ..

cp .env.example .env
set -a; . ./.env; set +a
uvicorn app.main:app --host 0.0.0.0 --port "${CREATER_PORT:-8000}"
```

Open `http://localhost:8000/`; health is `GET /healthz`; MCP is at `/mcp` (Bearer token when
`CREATER_MCP_TOKEN` is set). The built UI is required for `/`; rebuilding after frontend changes only needs
`npm run build` in `frontend/`.

## Settings

Open **Settings** from the landing-page header. Changes apply immediately and
persist across restarts; no app restart is needed.

- **Hermes** — URL, profile, API key, Save, and Test connection. The key is
  stored server-side in `<bootstrap data>/.creater/preferences.json` (mode 0600,
  excluded from data git), never returned to the browser, and read on each
  Hermes request.
- **Appearance** — light/dark theme.
- **Data** — shows the active and default data folder, switches to another
  Creater data folder live, imports an exported zip as a new folder and
  switches to it, and exports the active data folder as a zip. Imports/exports
  exclude `.git` and `.creater` (so secrets are never exported).

## In-app Hermes (optional)

Creater can show a Hermes dock that talks to a Hermes API server over HTTP.
Hermes stays in its own container; the `hermes` binary is not installed in the
Creater image. Configure it in **Settings → Hermes** (or set these environment
variables as initial bootstrap defaults; saved settings take precedence):

```sh
CREATER_HERMES_URL=http://hermes:8642   # reachable from the Creater container
CREATER_HERMES_KEY=<matches Hermes API_SERVER_KEY>
CREATER_HERMES_PROFILE=creater         # only for gateway.multiplex_profiles
```

Hermes side:

- Enable the `api_server` platform in the `creater` profile
  (`platforms.api_server.enabled: true`), bind a private container-network
  address (e.g. `0.0.0.0:8642`), and set a strong `API_SERVER_KEY` (at least 16
  chars; `openssl rand -hex 32`).
- Put the Creater and Hermes containers on a shared Docker network (or another
  private reachable URL). Do not publish the API-server port publicly; the
  endpoint can execute terminal-capable tools.
- Ensure the profile's `creater` MCP entry points at Creater on that network
  (`http://creater:8000/mcp` or the host port) and that the API-server agent can
  call the Creater tools.
- If the Hermes gateway uses `gateway.multiplex_profiles: true`, set
  `CREATER_HERMES_PROFILE=creater` and use the profile-scoped key; otherwise
  point `CREATER_HERMES_URL` at that profile's own listener and leave the
  profile variable blank.

If Hermes is unconfigured or unreachable, the dock shows a one-line reason and
the rest of Creater stays fully usable. Tool approvals are surfaced as
`Approve once` / `Deny`; only those two choices are accepted.

## Thinking moves and draft review

- **Thinking moves** — node moves (Expand, Challenge, Find missing questions,
  Split, Steelman, Find analogies, What would change my mind, Find evidence)
  live in the node panel's **Think** section; map moves (Interview me, Spar,
  Find gaps, Cluster themes, Propose structure) live in the top-bar **Think**
  menu.
- **Hermes handoff** — picking a move prefills the editable Hermes composer
  with a draft-only prompt and focuses it. Nothing is sent automatically; press
  Send to run it.
- **Draft review** — draft nodes show **Accept draft** and **Discard draft** in
  the side panel. Accept clears the draft flag; Discard deletes the node and
  reports API errors (such as nodes with children).

## Relations, tags, and map health

- **Link relations** — the canvas link bar offers sentence-case buttons for the
  full vocabulary: leads to, depends on, blocks, supports, answers, source of,
  opposes, assumes, alternative to, questions, and related to. The same
  relations are accepted by REST, store validation, and MCP `link_nodes`;
  unknown relations fail with 400.
- **Node tags** — the side panel shows tags under the node title and id, with
  **Edit tags** opening an inline comma-separated input (for example
  `work, urgent`); saving an empty input clears all tags. Tags live in node
  frontmatter as `tags`, trimmed and deduplicated while preserving case, with
  at most 12 tags of 32 characters each. Existing files without tags load with
  no tags; no data migration or new dependencies are required.
- **Map health** — **Map health** in the project top bar opens a dialog with
  counts and lists for contradictions (distinct node pairs linked both
  `supports` and `opposes`, reported once), orphans (non-center nodes with no
  children and no cross-links), and open questions (active or parked question
  nodes). Rejected nodes are excluded. Selecting a node in the dialog selects
  it on the canvas and closes the dialog. The same report is available at
  `GET /api/maps/{map_id}/health` and through the MCP `map_health` tool.
  Map health's open questions include both active and parked question nodes.

## Questions, interviews, and decisions

- **Questions** — **Questions** in the landing-page header opens a global page
  listing every active question node across all maps, oldest first, with its
  map title, title, snippet, a count, and Refresh. Selecting a row opens that
  map with the question selected. Only active questions appear here; parked
  questions are excluded (Map health still shows active and parked). The same
  list is at `GET /api/questions` and through the MCP `list_open_questions`
  tool.
- **Decisions** — **Decisions** in the project top bar opens a dialog listing
  non-rejected decision nodes for the map, newest updated first, with title,
  snippet, and status pill. Selecting a decision selects that node on the
  canvas and closes the dialog; rejected decisions are excluded. Available at
  `GET /api/maps/{map_id}/decisions` and through the MCP `list_decisions` tool.
- **Interview me** — the map-scope **Interview me** thinking move asks Hermes
  to interview one question at a time, record and answer nodes with the
  Creater MCP tools, create new nodes as drafts (`draft=True`), and stop for
  approval before any tool that changes existing nodes. Approvals stay
  `Approve once` / `Deny`; Hermes never auto-approves.
- **Revisit** — the landing page shows a **Revisit** section when there are
  parked maps or open questions: parked map rows plus up to the three oldest
  open questions (oldest first), with an **Open questions** button to the
  global page. Selecting a parked map opens it; selecting a question opens its
  map at that node. Parked maps live only in Revisit on the landing page, not
  in the main Maps list.

## Synthesis, outcomes, and templates

- **Synthesis** — **Synthesize** in the project top bar opens a dialog to
  generate deterministic Markdown from the map without Hermes or an LLM.
  Choose a format — Brief, Outline, Decision memo, or Research summary — and
  pick nodes from the checklist, grouped by parent, with **Select all** and
  **Clear** (rejected nodes are excluded and all others start selected).
  **Preview synthesis** renders the Markdown with a Sources section listing
  each included node id, plus **Copy Markdown** and **Download .md**. The same
  output is available at `POST /api/maps/{map_id}/synthesis` with
  `{node_ids?: string[], style?: string}` returning `{markdown}`, and through
  the MCP `synthesize_map` tool.
- **Outcome notes** — the same dialog has an **Outcome note** textarea
  prefilled from the map's `outcome` field; **Save outcome** persists it
  through `PATCH /api/maps/{map_id}` with `{outcome}` (trimmed, up to 20,000
  characters) and the MCP `set_map_outcome` tool. Older maps without an
  outcome load with an empty string.
- **Starter templates** — **Map options** on the landing composer includes a
  **Template** select with None, Decision, Research question, and Project
  brief. Choosing a template fills the working title, idea seed, tags, and
  status (shaping); editing the fields afterwards works as usual.

## Tests and Make targets

```sh
make test           # .venv/bin/python -m pytest -q
make build-ui       # cd frontend && npm run build
make run            # uvicorn app.main:app on 0.0.0.0:${CREATER_PORT:-8000}
make docker-build   # docker build -t creater:latest .
make docker-up      # docker compose up -d --build
make docker-down    # docker compose down
```

Tests can also be run directly with `python -m pytest -q`.

## Docker Compose

The image is multi-stage: Node builds `frontend/dist`, then Python 3.12-slim runs FastAPI/uvicorn as
non-root uid `1001` with `TZ=America/Tegucigalpa` and a `/healthz` healthcheck. The container runs git for
automatic data commits, so the mounted data directory must be writable by uid `1001`.

```sh
cp .env.example .env          # set CREATER_HOST_PORT / CREATER_DATA_DIR / CREATER_MCP_TOKEN
mkdir -p "${CREATER_DATA_DIR:-./data}"
sudo chown -R 1001:1001 "${CREATER_DATA_DIR:-./data}"   # match container uid
docker compose up -d --build
curl http://localhost:${CREATER_HOST_PORT:-8770}/healthz
docker compose down
```

Data persists in `CREATER_DATA_DIR` on the host (point it at the dedicated Syncthing folder on Noble 3);
`packages/<map-id>.md` is written there by Package. The data root is its own git repo with automatic
commits; attach a remote later for backup. See `docs/handoff/03-architecture.md` and
`docs/handoff/06-build-acceptance.md` for deployment and milestone details.
