import json
from pathlib import Path

from fastapi.testclient import TestClient

from app.main import create_app
from app.settings import Settings
from test_hermes import STATE, fake_hermes


def make_client(tmp_path: Path, **overrides) -> TestClient:
    settings = Settings(
        data=tmp_path / "data",
        port=8000,
        mcp_token=None,
        hermes_url=overrides.pop("hermes_url", "http://127.0.0.1:1"),
        hermes_key=overrides.pop("hermes_key", "test-key"),
        hermes_profile=overrides.pop("hermes_profile", "creater"),
    )
    return TestClient(create_app(settings))


def create_map(client: TestClient) -> str:
    response = client.post("/api/maps", json={"title": "Hermes Test", "seed": "seed"})
    assert response.status_code == 200
    return response.json()["id"]


def sse_events(text: str) -> list[dict]:
    events = []
    for line in text.splitlines():
        if line.startswith("data: "):
            events.append(json.loads(line[6:]))
    return events


def test_options_proxy_and_profile_prefix(tmp_path):
    with fake_hermes() as url:
        client = make_client(tmp_path, hermes_url=url)
        response = client.get("/api/hermes/options")
        assert response.status_code == 200
        assert response.json() == {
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
        paths = [item["path"] for item in STATE.requests]
        assert "/p/creater/api/model/options" in paths


def test_chat_streams_through_proxy_and_loads_history(tmp_path):
    with fake_hermes() as url:
        client = make_client(tmp_path, hermes_url=url)
        map_id = create_map(client)
        url_path = f"/api/maps/{map_id}/hermes"

        with client.stream(
            "POST",
            url_path,
            json={
                "message": "hello",
                "model": "deepseek-v4.1-flash",
                "provider": "opencode-go",
                "reasoning": "high",
            },
        ) as response:
            assert response.status_code == 200
            events = sse_events("".join(response.iter_text()))

        assert events == [
            {"type": "session", "session_id": f"creater-{map_id}"},
            {"type": "text", "text": "Hi"},
            {"type": "done", "content": ""},
        ]
        stream_request = next(r for r in STATE.requests if r["path"].endswith("/chat/stream"))
        assert json.loads(stream_request["body"])["model_options"] == {"reasoning_effort": "high"}

        history = client.get(f"{url_path}/messages")
        assert history.status_code == 200
        assert history.json() == {
            "messages": [
                {"role": "user", "content": "hi"},
                {"role": "assistant", "content": "hello"},
            ]
        }


def test_validation_errors_happen_before_upstream_chat(tmp_path):
    with fake_hermes() as url:
        client = make_client(tmp_path, hermes_url=url)
        map_id = create_map(client)
        before = len(STATE.requests)

        assert client.post("/api/maps/missing-map/hermes", json={"message": "hi"}).status_code == 404
        assert client.post(f"/api/maps/{map_id}/hermes", json={"message": "  "}).status_code == 400
        bad = client.post(
            f"/api/maps/{map_id}/hermes", json={"message": "hi", "model": "bad model;rm"}
        )
        assert bad.status_code == 400
        assert len(STATE.requests) == before
        assert client.get("/api/maps/missing-map/hermes/messages").status_code == 404


def test_approval_proxy_only_accepts_once_or_deny(tmp_path):
    with fake_hermes() as url:
        client = make_client(tmp_path, hermes_url=url)
        ok = client.post(
            "/api/hermes/approval",
            json={"run_id": "run-1", "request_id": "req-1", "choice": "once"},
        )
        assert ok.status_code == 200
        assert ok.json() == {"ok": True}
        request = next(r for r in STATE.requests if r["path"] == "/p/creater/v1/runs/run-1/approval")
        assert json.loads(request["body"]) == {"choice": "once", "request_id": "req-1"}
        denied = client.post(
            "/api/hermes/approval",
            json={"run_id": "run-1", "request_id": "req-1", "choice": "always"},
        )
        assert denied.status_code == 400
        bad_run = client.post(
            "/api/hermes/approval",
            json={"run_id": "bad id!", "choice": "deny"},
        )
        assert bad_run.status_code == 400


def test_unconfigured_hides_credentials_and_disables_dock(tmp_path):
    client = make_client(tmp_path, hermes_url=None, hermes_key=None)
    assert client.get("/api/hermes/options").json() == {
        "available": False,
        "reason": "Hermes is not configured.",
    }
    map_id = create_map(client)
    chat = client.post(f"/api/maps/{map_id}/hermes", json={"message": "hi"})
    assert chat.status_code == 503
    assert chat.json() == {"error": "Hermes is not configured."}
    messages = client.get(f"/api/maps/{map_id}/hermes/messages")
    assert messages.status_code == 503
    approval = client.post(
        "/api/hermes/approval", json={"run_id": "run-1", "choice": "once"}
    )
    assert approval.status_code == 503
