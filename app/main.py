from __future__ import annotations

import asyncio
import json
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse, JSONResponse, StreamingResponse
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import Response

from .events import EventHub
from .mcp_server import build_mcp
from .settings import Settings
from .store import NotFound, Store, StoreError


class MCPBearerMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, token: str | None):
        super().__init__(app)
        self.token = token

    async def dispatch(self, request: Request, call_next):
        if self.token and (request.url.path == "/mcp" or request.url.path.startswith("/mcp/")):
            if request.headers.get("authorization") != f"Bearer {self.token}":
                return JSONResponse({"error": "unauthorized"}, status_code=401)
        return await call_next(request)


def create_app(settings: Settings | None = None, *, store: Store | None = None) -> FastAPI:
    settings = settings or Settings.from_env()
    events = EventHub()
    store = store or Store(settings.data, event_callback=lambda name, data: events.publish(name, **data))
    if store.event_callback is None:
        store.event_callback = lambda name, data: events.publish(name, **data)
    mcp = build_mcp(store)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        async with mcp.session_manager.run():
            yield
        store.git.flush()

    app = FastAPI(title="Creater", lifespan=lifespan)
    app.state.store = store
    app.state.events = events
    app.state.mcp = mcp
    app.add_middleware(MCPBearerMiddleware, token=settings.mcp_token)

    @app.exception_handler(NotFound)
    async def not_found_handler(request: Request, exc: NotFound):
        return JSONResponse({"error": str(exc)}, status_code=404)

    @app.exception_handler(StoreError)
    async def store_error_handler(request: Request, exc: StoreError):
        return JSONResponse({"error": str(exc)}, status_code=400)

    @app.get("/healthz")
    async def healthz():
        return {"status": "ok"}

    @app.get("/api/maps")
    async def list_maps():
        return store.list_maps()

    @app.post("/api/maps")
    async def create_map(payload: dict[str, Any]):
        return store.create_map(payload.get("title"), payload.get("seed", ""))

    @app.get("/api/maps/{map_id}")
    async def get_map(map_id: str):
        return store.get_map(map_id)

    @app.patch("/api/maps/{map_id}")
    async def patch_map(map_id: str, payload: dict[str, Any]):
        return store.update_map(map_id, payload)

    @app.post("/api/maps/{map_id}/nodes")
    async def add_node(map_id: str, payload: dict[str, Any]):
        return store.add_node(
            map_id,
            payload.get("type"),
            payload.get("title"),
            payload.get("body", ""),
            payload.get("parent"),
            payload.get("edges"),
            payload.get("draft", False),
        )

    @app.get("/api/nodes/{node_id}")
    async def get_node(node_id: str):
        return store.get_node(node_id)

    @app.patch("/api/nodes/{node_id}")
    async def patch_node(node_id: str, payload: dict[str, Any]):
        return store.update_node(node_id, payload, ui_save=True)

    @app.post("/api/links")
    async def link_nodes(payload: dict[str, Any]):
        return store.link_nodes(payload.get("from"), payload.get("to"), payload.get("rel"))

    @app.delete("/api/links")
    async def unlink_nodes(payload: dict[str, Any]):
        return store.unlink_nodes(payload.get("from"), payload.get("to"), payload.get("rel"))

    @app.get("/api/events")
    async def stream_events():
        async def event_stream():
            async for event in events.subscribe():
                yield f"event: {event.name}\ndata: {json.dumps(event.data, separators=(',', ':'))}\n\n"

        return StreamingResponse(event_stream(), media_type="text/event-stream", headers={"Cache-Control": "no-cache"})

    @app.post("/api/maps/{map_id}/package")
    async def package_not_implemented(map_id: str):
        return JSONResponse({"error": "not implemented until M4"}, status_code=501)

    @app.get("/", response_class=HTMLResponse)
    async def spa_placeholder():
        return HTMLResponse("<!doctype html><title>Creater</title><p>Creater UI placeholder (M2)</p>")

    app.mount("/mcp", mcp.streamable_http_app())
    return app


app = create_app()


if __name__ == "__main__":
    import uvicorn

    settings = Settings.from_env()
    uvicorn.run("app.main:app", host="0.0.0.0", port=settings.port)
