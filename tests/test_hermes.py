import asyncio
import json
import threading
import time
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

import pytest

from app.hermes import (
    HermesError,
    HermesUnavailable,
    api_base,
    ensure_session,
    messages,
    options,
    resolve_approval,
    session_id_for_map,
    stream_chat,
    validate_options,
)
from app.settings import Settings


class FakeHermesState:
    def __init__(self) -> None:
        self.requests: list[dict[str, Any]] = []
        self.sessions: set[str] = set()
        self.force_401 = False
        self.stream_mode = "normal"


STATE = FakeHermesState()


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        return

    def _json(self, status: int, payload: Any) -> None:
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _record(self) -> bytes:
        length = int(self.headers.get("Content-Length", "0") or "0")
        body = self.rfile.read(length) if length else b""
        STATE.requests.append(
            {
                "method": self.command,
                "path": self.path,
                "headers": dict(self.headers),
                "body": body.decode() if body else "",
            }
        )
        return body

    def _authorized(self) -> bool:
        if STATE.force_401:
            self._json(401, {"error": {"message": "Invalid gateway API key"}})
            return False
        if self.headers.get("Authorization") != "Bearer test-key":
            self._json(401, {"error": {"message": "Invalid gateway API key"}})
            return False
        return True

    def do_GET(self) -> None:  # noqa: N802
        self._record()
        if not self._authorized():
            return
        path = self.path.split("?", 1)[0]
        if path.startswith("/p/creater/"):
            path = path[len("/p/creater") :]
        if path == "/v1/capabilities":
            self._json(
                200,
                {
                    "object": "hermes.api_server.capabilities",
                    "features": {"session_chat_streaming": True, "model_options": True},
                },
            )
        elif path == "/api/model/options":
            self._json(
                200,
                {
                    "model": "deepseek-v4.1-flash",
                    "provider": "opencode-go",
                    "providers": [
                        {
                            "slug": "opencode-go",
                            "name": "OpenCode Go",
                            "models": ["deepseek-v4.1-flash", "other-model"],
                        }
                    ],
                },
            )
        elif path.startswith("/api/sessions/") and path.endswith("/messages"):
            session_id = path.split("/")[3]
            if session_id not in STATE.sessions:
                self._json(404, {"error": {"message": "Session not found"}})
            else:
                self._json(
                    200,
                    {
                        "data": [
                            {"role": "user", "content": "hi"},
                            {"role": "assistant", "content": "hello"},
                        ]
                    },
                )
        elif path.startswith("/api/sessions/"):
            session_id = path.split("/")[3]
            if session_id in STATE.sessions:
                self._json(200, {"object": "hermes.session", "session": {"id": session_id}})
            else:
                self._json(404, {"error": {"message": "Session not found"}})
        else:
            self._json(404, {"error": {"message": "Not found"}})

    def do_POST(self) -> None:  # noqa: N802
        raw = self._record()
        if not self._authorized():
            return
        path = self.path.split("?", 1)[0]
        if path.startswith("/p/creater/"):
            path = path[len("/p/creater") :]
        if path == "/api/sessions":
            body = json.loads(raw or b"{}")
            STATE.sessions.add(body["id"])
            self._json(201, {"object": "hermes.session", "session": {"id": body["id"]}})
        elif path.endswith("/chat/stream"):
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            if STATE.stream_mode == "malformed":
                self.wfile.write(b": keepalive\n\n")
                self.wfile.write(b"data: not json\n\n")
                self.wfile.write(b'event: assistant.delta\ndata: {"delta":"Ok"}\n\n')
                self.wfile.write(b'event: done\ndata: {}\n\n')
            elif STATE.stream_mode == "approval":
                self.wfile.write(
                    b'event: approval.request\ndata: {"run_id":"run-1","request_id":"req-1","command":"rm -rf /","choices":["once","deny"]}\n\n'
                )
                self.wfile.write(b'event: done\ndata: {}\n\n')
            elif STATE.stream_mode == "truncated":
                self.wfile.write(b'event: assistant.delta\ndata: {"delta":"Partial"}\n\n')
            elif STATE.stream_mode == "slow":
                self.wfile.write(
                    b'event: assistant.delta\ndata: {"delta":"Slow"}\n\n'
                )
                self.wfile.flush()
                time.sleep(3)
            else:
                self.wfile.write(
                    b'event: assistant.delta\ndata: {"delta":"Hi"}\n\n'
                )
                self.wfile.write(b'event: run.completed\ndata: {"session_id":"creater-map-1"}\n\n')
                self.wfile.write(b'event: done\ndata: {}\n\n')
        elif path.startswith("/v1/runs/") and path.endswith("/approval"):
            self._json(200, {"ok": True})
        else:
            self._json(404, {"error": {"message": "Not found"}})


@contextmanager
def fake_hermes():
    STATE.__init__()
    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_address[1]}"
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


def settings_for(url: str, *, profile: str | None = None) -> Settings:
    return Settings(
        data="/tmp/data",
        port=8000,
        mcp_token=None,
        hermes_url=url,
        hermes_key="test-key",
        hermes_profile=profile,
    )


def collect(coro) -> list[dict[str, Any]]:
    async def run() -> list[dict[str, Any]]:
        return [event async for event in coro]

    return asyncio.run(run())


def test_config_and_api_base():
    with pytest.raises(HermesUnavailable):
        api_base(Settings(data="/tmp/d", port=8000, mcp_token=None))
    assert api_base(settings_for("http://hermes:8642/")) == "http://hermes:8642"
    assert api_base(settings_for("http://hermes:8642", profile="creater")) == (
        "http://hermes:8642/p/creater"
    )
    assert session_id_for_map("map-1") == "creater-map-1"


def test_options_normalizes_providers_and_uses_profile_prefix():
    with fake_hermes() as url:
        result = asyncio.run(options(settings_for(url, profile="creater")))
        assert result == {
            "available": True,
            "current_model": "deepseek-v4.1-flash",
            "current_provider": "opencode-go",
            "providers": [
                {
                    "id": "opencode-go",
                    "label": "OpenCode Go",
                    "models": ["deepseek-v4.1-flash", "other-model"],
                }
            ],
        }
        paths = [request["path"] for request in STATE.requests]
        assert "/p/creater/api/model/options" in paths
        assert "/p/creater/v1/capabilities" in paths
        assert all(request["headers"]["Authorization"] == "Bearer test-key" for request in STATE.requests)


def test_upstream_401_is_reported_without_key():
    with fake_hermes() as url:
        STATE.force_401 = True
        with pytest.raises(HermesError) as excinfo:
            asyncio.run(options(settings_for(url)))
        assert "API key" in str(excinfo.value)
        assert "test-key" not in str(excinfo.value)


def test_ensure_session_creates_once_and_messages_roundtrip():
    with fake_hermes() as url:
        settings = settings_for(url)
        assert asyncio.run(ensure_session(settings, "map-1", "Map One")) == "creater-map-1"
        assert asyncio.run(ensure_session(settings, "map-1", "Map One")) == "creater-map-1"
        creates = [r for r in STATE.requests if r["method"] == "POST" and r["path"] == "/api/sessions"]
        assert len(creates) == 1
        assert json.loads(creates[0]["body"]) == {"id": "creater-map-1", "title": "Map One"}
        result = asyncio.run(messages(settings, "map-1"))
        assert result == [
            {"role": "user", "content": "hi"},
            {"role": "assistant", "content": "hello"},
        ]
        assert asyncio.run(messages(settings, "missing-map")) == []


def test_stream_chat_forwards_options_and_normalizes_events():
    with fake_hermes() as url:
        STATE.sessions.add("creater-map-1")
        events = collect(
            stream_chat(
                settings_for(url),
                "map-1",
                "hello",
                model="deepseek-v4.1-flash",
                provider="opencode-go",
                reasoning="high",
            )
        )
        assert events == [
            {"type": "session", "session_id": "creater-map-1"},
            {"type": "text", "text": "Hi"},
            {"type": "done", "content": ""},
        ]
        stream_request = next(r for r in STATE.requests if r["path"].endswith("/chat/stream"))
        assert stream_request["headers"]["Authorization"] == "Bearer test-key"
        assert json.loads(stream_request["body"]) == {
            "message": "hello",
            "model": "deepseek-v4.1-flash",
            "provider": "opencode-go",
            "model_options": {"reasoning_effort": "high"},
        }


def test_stream_handles_malformed_sse_and_approval_events():
    with fake_hermes() as url:
        settings = settings_for(url)
        STATE.sessions.add("creater-map-1")
        STATE.stream_mode = "malformed"
        events = collect(stream_chat(settings, "map-1", "hello"))
        assert {"type": "text", "text": "Ok"} in events
        assert events[-1]["type"] == "done"

        STATE.stream_mode = "approval"
        events = collect(stream_chat(settings, "map-1", "approve?"))
        approval = next(event for event in events if event["type"] == "approval")
        assert approval["run_id"] == "run-1"
        assert approval["request_id"] == "req-1"
        assert approval["command"] == "rm -rf /"
        assert approval["choices"] == ["once", "deny"]


def test_stream_cancel_closes_promptly():
    with fake_hermes() as url:
        STATE.sessions.add("creater-map-1")
        STATE.stream_mode = "slow"

        async def run() -> float:
            gen = stream_chat(settings_for(url), "map-1", "hello")
            first = await gen.__anext__()
            assert first["type"] == "session"
            second = await gen.__anext__()
            assert second == {"type": "text", "text": "Slow"}
            started = time.monotonic()
            await gen.aclose()
            return time.monotonic() - started

        assert asyncio.run(run()) < 2.0


def test_validation_and_approval_guards():
    with pytest.raises(HermesError):
        validate_options(model="bad model;rm", provider=None, reasoning=None)
    with pytest.raises(HermesError):
        validate_options(model=None, provider=None, reasoning="high;x")
    validate_options(model="opencode/deepseek-v4.1", provider="opencode-go", reasoning="high")
    with fake_hermes() as url:
        with pytest.raises(HermesError):
            asyncio.run(resolve_approval(settings_for(url), run_id="run-1", request_id="req-1", choice="always"))
        asyncio.run(resolve_approval(settings_for(url), run_id="run-1", request_id="req-1", choice="once"))
        approval_request = next(r for r in STATE.requests if r["path"] == "/v1/runs/run-1/approval")
        assert json.loads(approval_request["body"]) == {"choice": "once", "request_id": "req-1"}


def test_stream_eof_before_terminal_event_is_an_error():
    with fake_hermes() as url:
        STATE.sessions.add("creater-map-1")
        STATE.stream_mode = "truncated"
        events = collect(stream_chat(settings_for(url), "map-1", "hello"))
        assert {"type": "text", "text": "Partial"} in events
        assert events[-1]["type"] == "error"
        assert all(event["type"] != "done" for event in events)
