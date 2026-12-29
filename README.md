# Creater

Creater is a personal idea-shaping mindmap app. Maps and nodes are stored as Markdown files in `CREATER_DATA`.

## Run

Requires Python 3.12. Install the pinned dependencies and start the API:

```sh
python -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port "${CREATER_PORT:-8000}"
```

Copy `.env.example` to `.env` and export its values before running. `CREATER_DATA` defaults to `./data`,
`CREATER_PORT` to `8000`, and setting `CREATER_MCP_TOKEN` requires a matching Bearer token on `/mcp`.

Run the test suite with `python -m pytest -q`.
