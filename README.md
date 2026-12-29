# Creater

Creater is a personal, single-user idea-shaping app: one idea = one map of atomic concept notes around a
center idea, stored as plain Markdown files in `CREATER_DATA`. It ships a web UI, a REST API, an MCP server
for a separate Hermes "creater" agent, SSE live updates, and deterministic Package export. The app has no
built-in LLM. The authoritative spec lives in [`docs/handoff/`](docs/handoff/) (start with `README.md`,
`01-product-spec.md`, `02-data-model.md`, and `03-architecture.md`).

## Environment

Copy `.env.example` to `.env` and adjust values. The app reads:

- `CREATER_DATA` — data root (default `./data`; inside Docker `/data`). Holds `maps/<map-id>/map.md`,
  `maps/<map-id>/nodes/<n-xxxxxx>.md`, `packages/<map-id>.md`, and the data git repo.
- `CREATER_PORT` — server port (default `8000`; container listens on `8000`).
- `CREATER_MCP_TOKEN` — optional Bearer token required on `/mcp` when set; leave empty to disable auth.
- `CREATER_HOST_PORT` — host port published by Docker Compose (default `8770` → container `8000`).
- `CREATER_DATA_DIR` — host directory bind-mounted at `/data` by Docker Compose (default `./data`).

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
