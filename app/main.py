from __future__ import annotations

import json
import mimetypes
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool
from starlette.middleware.base import BaseHTTPMiddleware

from .capture import CaptureError, fetch_link_metadata
from .events import EventHub
from .hermes import (
    HermesError,
    HermesUnavailable,
    ensure_session,
    messages as hermes_messages,
    options as hermes_options,
    resolve_approval,
    stream_chat,
    validate_options,
)
from .mcp_server import build_mcp
from .preferences import Preferences, PreferencesError, export_archive, import_archive
from .settings import Settings
from .store import AttachmentTooLarge, NotFound, Store, StoreError, attachment_display_name

FRONTEND_DIST = Path(__file__).resolve().parent.parent / "frontend" / "dist"
UI_FALLBACK = (
    "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">"
    "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">"
    "<title>Creater</title></head><body><h1>Creater</h1>"
    "<p>The UI has not been built. Run <code>npm install &amp;&amp; npm run build</code> in "
    "<code>frontend/</code>.</p></body></html>"
)


class MCPBearerMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, token: str | None):
        super().__init__(app)
        self.token = token

    async def dispatch(self, request: Request, call_next):
        if self.token and (request.url.path == "/mcp" or request.url.path.startswith("/mcp/")):
            if request.headers.get("authorization") != f"Bearer {self.token}":
                return JSONResponse({"error": "unauthorized"}, status_code=401)
        if request.scope.get("path") == "/mcp":
            request.scope["path"] = "/mcp/"
        return await call_next(request)


def create_app(settings: Settings | None = None, *, store: Store | None = None) -> FastAPI:
    settings = settings or Settings.from_env()
    preferences = Preferences(settings.data, settings)
    events = EventHub()
    store = store or Store(preferences.data_path, event_callback=lambda name, data: events.publish(name, **data))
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
    app.state.preferences = preferences
    app.state.events = events
    app.state.mcp = mcp
    app.add_middleware(MCPBearerMiddleware, token=settings.mcp_token)

    @app.exception_handler(NotFound)
    async def not_found_handler(request: Request, exc: NotFound):
        return JSONResponse({"error": str(exc)}, status_code=404)

    @app.exception_handler(AttachmentTooLarge)
    async def attachment_too_large_handler(request: Request, exc: AttachmentTooLarge):
        return JSONResponse({"error": str(exc)}, status_code=413)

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
        return store.create_map(
            payload.get("title"),
            payload.get("seed", ""),
            status=payload.get("status", "shaping"),
            tags=payload.get("tags"),
        )

    @app.get("/api/maps/{map_id}")
    async def get_map(map_id: str):
        return store.get_map(map_id)

    @app.patch("/api/maps/{map_id}")
    async def patch_map(map_id: str, payload: dict[str, Any]):
        return store.update_map(map_id, payload)

    @app.post("/api/maps/{map_id}/fork")
    async def fork_map(map_id: str, payload: dict[str, Any] | None = None):
        return store.fork_map(map_id, (payload or {}).get("title"))

    @app.get("/api/maps/{map_id}/snapshots")
    async def list_snapshots(map_id: str):
        return store.list_snapshots(map_id)

    @app.post("/api/maps/{map_id}/snapshots")
    async def create_snapshot(map_id: str, payload: dict[str, Any] | None = None):
        return store.create_snapshot(map_id, (payload or {}).get("label"))

    @app.post("/api/maps/{map_id}/snapshots/{snapshot_id}/restore")
    async def restore_snapshot(map_id: str, snapshot_id: str):
        return store.restore_snapshot(map_id, snapshot_id)

    @app.get("/api/maps/{map_id}/snapshots/{snapshot_id}/compare")
    async def compare_snapshot(map_id: str, snapshot_id: str):
        return store.compare_snapshot(map_id, snapshot_id)

    @app.post("/api/maps/{map_id}/undo")
    async def undo_map(map_id: str):
        return store.undo(map_id)

    @app.post("/api/maps/{map_id}/redo")
    async def redo_map(map_id: str):
        return store.redo(map_id)

    @app.get("/api/questions")
    async def list_open_questions():
        return {"questions": store.list_open_questions()}

    @app.get("/api/rediscovery")
    async def rediscovery(limit: int = 6, seed: int | None = None):
        return store.rediscovery(limit=limit, seed=seed)

    @app.get("/api/search")
    async def search_all(
        q: str = "",
        map_id: str | None = None,
        type: str | None = None,
        status: str | None = None,
        tag: str | None = None,
    ):
        return {
            "results": store.search_all(
                q,
                map_id=map_id or None,
                node_type=type,
                status=status,
                tag=tag,
            )
        }

    @app.get("/api/maps/{map_id}/decisions")
    async def list_decisions(map_id: str):
        return {"decisions": store.list_decisions(map_id)}

    @app.get("/api/maps/{map_id}/health")
    async def map_health(map_id: str):
        return store.map_health(map_id)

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
            payload.get("tags"),
            payload.get("color"),
            payload.get("icon"),
        )

    @app.get("/api/nodes/{node_id}")
    async def get_node(node_id: str):
        return store.get_node(node_id)

    @app.get("/api/nodes/{node_id}/related")
    async def related_nodes(node_id: str, limit: int = 8):
        return {"related": store.related_nodes(node_id, limit)}

    @app.patch("/api/nodes/{node_id}")
    async def patch_node(node_id: str, payload: dict[str, Any]):
        content_fields = {"title", "body", "type", "status", "rejected_reason", "draft"}
        return store.update_node(node_id, payload, ui_save=bool(content_fields & set(payload)))

    @app.delete("/api/nodes/{node_id}")
    async def delete_node(node_id: str):
        return store.delete_node(node_id)

    @app.post("/api/nodes/{node_id}/answer")
    async def answer_question(node_id: str, payload: dict[str, Any]):
        return store.answer_question(node_id, payload.get("answer", ""))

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

    @app.get("/api/settings")
    async def get_settings():
        return preferences.public()

    @app.patch("/api/settings")
    async def patch_settings(payload: dict[str, Any]):
        try:
            result = preferences.apply_patch(payload, store)
        except (PreferencesError, StoreError) as exc:
            return JSONResponse({"error": str(exc)}, status_code=400)
        events.publish("settings_changed")
        return result

    @app.post("/api/settings/hermes/test")
    async def test_hermes_settings(payload: dict[str, Any]):
        try:
            config = preferences.hermes_settings_for_test(payload)
        except PreferencesError as exc:
            return JSONResponse({"error": str(exc)}, status_code=400)
        try:
            return await hermes_options(config)
        except HermesUnavailable as exc:
            return {"available": False, "reason": str(exc)}
        except HermesError as exc:
            return JSONResponse({"error": str(exc)}, status_code=exc.status_code)

    @app.get("/api/settings/data/export")
    async def export_settings_data():
        payload = export_archive(store.root)
        return Response(
            content=payload,
            media_type="application/zip",
            headers={"Content-Disposition": 'attachment; filename="creater-data-export.zip"'},
        )

    @app.post("/api/settings/data/import")
    async def import_settings_data(request: Request):
        payload = await request.body()
        destination = None
        try:
            destination = import_archive(payload, preferences.dir / "imports")
            preferences.apply_patch({"data": {"path": str(destination)}}, store)
        except (PreferencesError, StoreError) as exc:
            if destination is not None:
                import shutil

                shutil.rmtree(destination, ignore_errors=True)
            return JSONResponse({"error": str(exc)}, status_code=400)
        events.publish("settings_changed")
        return preferences.public()

    @app.get("/api/hermes/options")
    async def hermes_options_route():
        try:
            return await hermes_options(preferences.hermes_settings())
        except HermesUnavailable as exc:
            return {"available": False, "reason": str(exc)}
        except HermesError as exc:
            return JSONResponse({"error": str(exc)}, status_code=exc.status_code)

    @app.post("/api/maps/{map_id}/hermes")
    async def hermes_chat(map_id: str, payload: dict[str, Any], request: Request):
        map_data = store.get_map(map_id)
        message = payload.get("message")
        if not isinstance(message, str) or not message.strip():
            return JSONResponse({"error": "message must not be empty"}, status_code=400)
        model = payload.get("model")
        provider = payload.get("provider")
        reasoning = payload.get("reasoning")
        try:
            validate_options(model=model, provider=provider, reasoning=reasoning)
        except HermesError as exc:
            return JSONResponse({"error": str(exc)}, status_code=exc.status_code)
        try:
            await ensure_session(preferences.hermes_settings(), map_id, map_data["title"])
        except HermesUnavailable as exc:
            return JSONResponse({"error": str(exc)}, status_code=503)
        except HermesError as exc:
            return JSONResponse({"error": str(exc)}, status_code=exc.status_code)

        async def event_stream():
            upstream = stream_chat(
                preferences.hermes_settings(),
                map_id,
                message,
                model=model,
                provider=provider,
                reasoning=reasoning,
            )
            try:
                async for event in upstream:
                    if await request.is_disconnected():
                        break
                    yield f"data: {json.dumps(event, ensure_ascii=False, separators=(',', ':'))}\n\n"
            except HermesError as exc:
                yield f"data: {json.dumps({'type': 'error', 'message': str(exc)}, ensure_ascii=False)}\n\n"
            finally:
                await upstream.aclose()

        return StreamingResponse(
            event_stream(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    @app.get("/api/maps/{map_id}/hermes/messages")
    async def hermes_messages_route(map_id: str):
        store.get_map(map_id)
        try:
            rows = await hermes_messages(preferences.hermes_settings(), map_id)
        except HermesUnavailable as exc:
            return JSONResponse({"error": str(exc)}, status_code=503)
        except HermesError as exc:
            return JSONResponse({"error": str(exc)}, status_code=exc.status_code)
        return {"messages": rows}

    @app.post("/api/hermes/approval")
    async def hermes_approval(payload: dict[str, Any]):
        run_id = payload.get("run_id")
        choice = payload.get("choice")
        request_id = payload.get("request_id")
        if not isinstance(run_id, str) or not isinstance(choice, str):
            return JSONResponse({"error": "run_id and choice are required"}, status_code=400)
        try:
            await resolve_approval(
                preferences.hermes_settings(),
                run_id=run_id,
                request_id=request_id if isinstance(request_id, str) else None,
                choice=choice,
            )
        except HermesUnavailable as exc:
            return JSONResponse({"error": str(exc)}, status_code=503)
        except HermesError as exc:
            return JSONResponse({"error": str(exc)}, status_code=exc.status_code)
        return {"ok": True}

    @app.post("/api/maps/{map_id}/attachments")
    async def upload_attachment(
        map_id: str, request: Request, filename: str | None = None
    ):
        data = await request.body()
        try:
            return store.add_attachment(
                map_id, filename, data, request.headers.get("content-type")
            )
        except NotFound as exc:
            return JSONResponse({"error": str(exc)}, status_code=400)

    @app.get("/api/maps/{map_id}/attachments/{stored_name}")
    async def download_attachment(map_id: str, stored_name: str):
        path = store.get_attachment_path(map_id, stored_name)
        media_type, _ = mimetypes.guess_type(path.name)
        return FileResponse(
            path,
            media_type=media_type or "application/octet-stream",
            filename=attachment_display_name(stored_name),
        )

    @app.post("/api/capture/link")
    async def capture_link(payload: dict[str, Any]):
        try:
            return await run_in_threadpool(fetch_link_metadata, payload.get("url"))
        except CaptureError as exc:
            return JSONResponse({"error": str(exc)}, status_code=exc.status_code)

    @app.post("/api/maps/{map_id}/package")
    async def package_map(map_id: str):
        return store.compile_package(map_id)

    @app.post("/api/maps/{map_id}/synthesis")
    async def synthesize_map(map_id: str, payload: dict[str, Any]):
        return {
            "markdown": store.synthesize_map(
                map_id, payload.get("node_ids"), payload.get("style", "brief")
            )
        }

    app.mount("/mcp", mcp.streamable_http_app())
    if (FRONTEND_DIST / "assets").is_dir():
        app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="assets")

    @app.get("/favicon.svg", include_in_schema=False)
    async def favicon():
        icon = FRONTEND_DIST / "favicon.svg"
        if icon.is_file():
            return FileResponse(icon, media_type="image/svg+xml")
        return JSONResponse({"error": "not found"}, status_code=404)

    @app.get("/", include_in_schema=False)
    async def spa_index():
        index = FRONTEND_DIST / "index.html"
        if index.is_file():
            return FileResponse(index)
        return HTMLResponse(UI_FALLBACK)

    return app


app = create_app()


if __name__ == "__main__":
    import uvicorn

    settings = Settings.from_env()
    uvicorn.run("app.main:app", host="0.0.0.0", port=settings.port)
