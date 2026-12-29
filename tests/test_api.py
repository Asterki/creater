import json
import asyncio

from fastapi.testclient import TestClient

from app.main import create_app
from app.settings import Settings
from app.store import Store


def test_rest_routes_and_ui_save(tmp_path):
    data = tmp_path / "rest-data"
    store = Store(data)
    app = create_app(Settings(data=data, port=8000, mcp_token=None), store=store)
    with TestClient(app) as client:
        assert client.get("/healthz").json() == {"status": "ok"}
        created = client.post("/api/maps", json={"title": "Rest Test", "seed": "starting point"})
        assert created.status_code == 200
        map_id = created.json()["id"]
        center = client.post(
            f"/api/maps/{map_id}/nodes",
            json={"type": "idea", "title": "Rest Test", "parent": None},
        ).json()
        child = client.post(
            f"/api/maps/{map_id}/nodes",
            json={"type": "concept", "title": "Child", "parent": center["id"]},
        ).json()
        assert child["draft"] is False
        linked = client.post("/api/links", json={"from": center["id"], "to": child["id"], "rel": "supports"})
        assert linked.status_code == 200
        assert linked.json()["edges"] == [{"to": child["id"], "rel": "supports"}]
        unlinked = client.request(
            "DELETE", "/api/links", json={"from": center["id"], "to": child["id"], "rel": "supports"}
        )
        assert unlinked.status_code == 200
        saved = client.patch(f"/api/nodes/{child['id']}", json={"title": "Saved"})
        assert saved.json()["title"] == "Saved"
        assert saved.json()["draft"] is False
        assert client.get(f"/api/nodes/{child['id']}").json()["title"] == "Saved"
        assert len(client.get("/api/maps").json()) == 1
        assert client.get(f"/api/maps/{map_id}").json()["nodes"]
        assert client.patch(f"/api/maps/{map_id}", json={"status": "parked"}).json()["status"] == "parked"
        package_error = client.post(f"/api/maps/{map_id}/package")
        assert package_error.status_code == 400
        assert "committed" in package_error.json()["error"]
        root = client.get("/")
        assert root.status_code == 200
        assert "<title>Creater</title>" in root.text
        assert "placeholder" not in root.text
        assert client.get("/api/nodes/n-000000").status_code == 404

        question = client.post(
            f"/api/maps/{map_id}/nodes",
            json={"type": "question", "title": "Which way?", "parent": center["id"]},
        ).json()
        answered = client.post(f"/api/nodes/{question['id']}/answer", json={"answer": "This way."})
        assert answered.status_code == 200
        assert answered.json()["status"] == "answered"
        assert "## Answer\n\nThis way." in answered.json()["body"]
        deleted = client.delete(f"/api/nodes/{question['id']}")
        assert deleted.status_code == 200
        assert deleted.json() == {"deleted": question["id"]}
        assert client.get(f"/api/nodes/{question['id']}").status_code == 404


def test_sse_smoke(tmp_path):
    data = tmp_path / "sse-data"
    app = create_app(Settings(data=data, port=8000, mcp_token=None))
    route = next(route for route in app.routes if getattr(route, "path", None) == "/api/events")

    async def consume_one():
        response = await route.endpoint()
        assert response.media_type == "text/event-stream"
        pending = asyncio.create_task(response.body_iterator.__anext__())
        await asyncio.sleep(0)
        app.state.events.publish("map_changed", map_id="live-event")
        line = await asyncio.wait_for(pending, timeout=1)
        await response.body_iterator.aclose()
        return line

    line = asyncio.run(consume_one())
    assert line.startswith("event: map_changed\ndata: ")
    assert json.loads(line.split("data: ", 1)[1].strip())["map_id"] == "live-event"


def test_mcp_bearer_token_401_and_accepted_initialize(tmp_path):
    data = tmp_path / "mcp-auth-data"
    app = create_app(Settings(data=data, port=8000, mcp_token="secret"))
    request = {
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {
            "protocolVersion": "2025-03-26",
            "capabilities": {},
            "clientInfo": {"name": "pytest", "version": "1"},
        },
    }
    headers = {"content-type": "application/json", "accept": "application/json, text/event-stream"}
    with TestClient(app) as client:
        assert client.post("/mcp", json=request, headers=headers).status_code == 401
        authorized = client.post("/mcp", json=request, headers={**headers, "authorization": "Bearer secret"})
        assert authorized.status_code == 200


def test_create_map_accepts_status_and_tags(tmp_path):
    data = tmp_path / "create-options"
    app = create_app(Settings(data=data, port=8000, mcp_token=None))
    with TestClient(app) as client:
        created = client.post(
            "/api/maps",
            json={"title": "Options", "seed": "seed", "status": "parked", "tags": ["work", "urgent"]},
        )
        assert created.status_code == 200
        payload = created.json()
        assert payload["status"] == "parked"
        assert payload["tags"] == ["work", "urgent"]
        assert client.get(f"/api/maps/{payload['id']}").json()["status"] == "parked"

        bad_status = client.post("/api/maps", json={"title": "Bad", "status": "nope"})
        assert bad_status.status_code == 400
        bad_tags = client.post("/api/maps", json={"title": "Bad", "tags": "work"})
        assert bad_tags.status_code == 400


def test_node_tags_patch_validation_and_update(tmp_path):
    data = tmp_path / "node-tags"
    app = create_app(Settings(data=data, port=8000, mcp_token=None), store=Store(data))
    with TestClient(app) as client:
        created = client.post("/api/maps", json={"title": "Node Tags", "seed": "seed"}).json()
        map_id = created["id"]
        center = client.post(
            f"/api/maps/{map_id}/nodes",
            json={"type": "idea", "title": "Center", "parent": None, "tags": ["work", " work "]},
        ).json()
        assert center["tags"] == ["work"]
        bad_tags = client.patch(f"/api/nodes/{center['id']}", json={"tags": "bad"})
        assert bad_tags.status_code == 400
        cleared = client.patch(f"/api/nodes/{center['id']}", json={"tags": []})
        assert cleared.status_code == 200
        assert cleared.json()["tags"] == []
        assert client.get(f"/api/nodes/{center['id']}").json()["tags"] == []


def test_map_health_detects_contradictions_and_orphans(tmp_path):
    data = tmp_path / "health"
    app = create_app(Settings(data=data, port=8000, mcp_token=None), store=Store(data))
    with TestClient(app) as client:
        created = client.post("/api/maps", json={"title": "Health", "seed": "seed"}).json()
        map_id = created["id"]

        def add(**payload):
            response = client.post(f"/api/maps/{map_id}/nodes", json=payload)
            assert response.status_code == 200
            return response.json()

        center = add(type="idea", title="Center", parent=None)
        n1 = add(type="concept", title="Child", parent=center["id"])
        left = add(type="concept", title="Alpha", parent=center["id"])
        right = add(type="concept", title="Beta", parent=center["id"])
        leaf = add(type="concept", title="Unlinked leaf", parent=center["id"])
        question = add(type="question", title="Active question", parent=center["id"])
        parked = add(type="question", title="Parked question", parent=center["id"])
        rejected = add(type="question", title="Rejected question", parent=center["id"])
        assert client.patch(
            f"/api/nodes/{parked['id']}", json={"status": "parked"}
        ).status_code == 200

        rejected_update = client.patch(
            f"/api/nodes/{rejected['id']}",
            json={"status": "rejected", "rejected_reason": "Settled elsewhere"},
        )
        assert rejected_update.status_code == 200
        assert client.post(
            "/api/links", json={"from": left["id"], "to": right["id"], "rel": "supports"}
        ).status_code == 200
        assert client.post(
            "/api/links", json={"from": right["id"], "to": left["id"], "rel": "opposes"}
        ).status_code == 200

        response = client.get(f"/api/maps/{map_id}/health")
        assert response.status_code == 200
        health = response.json()

        assert len(health["contradictions"]) == 1
        contradiction = health["contradictions"][0]
        assert contradiction["reason"] == "Supports and opposes each other"
        assert {contradiction["left"]["id"], contradiction["right"]["id"]} == {left["id"], right["id"]}
        assert set(contradiction["left"]) == {"id", "title", "type", "status", "snippet"}
        assert set(contradiction["right"]) == {"id", "title", "type", "status", "snippet"}

        orphan_ids = {node["id"] for node in health["orphans"]}
        assert leaf["id"] in orphan_ids
        assert center["id"] not in orphan_ids
        assert set(health["orphans"][0]) == {"id", "title", "type", "status", "snippet"}

        assert [node["title"] for node in health["open_questions"]] == [
            "Active question",
            "Parked question",
        ]
        assert question["id"] == health["open_questions"][0]["id"]
        assert n1["id"] not in {node["id"] for node in health["open_questions"]}


def test_link_supports_richer_relations(tmp_path):
    data = tmp_path / "richer-links"
    app = create_app(Settings(data=data, port=8000, mcp_token=None), store=Store(data))
    with TestClient(app) as client:
        created = client.post("/api/maps", json={"title": "Relations", "seed": "seed"}).json()
        map_id = created["id"]
        center = client.post(
            f"/api/maps/{map_id}/nodes",
            json={"type": "idea", "title": "Center", "parent": None},
        ).json()
        target = client.post(
            f"/api/maps/{map_id}/nodes",
            json={"type": "concept", "title": "Target", "parent": center["id"]},
        ).json()
        linked = client.post(
            "/api/links",
            json={"from": center["id"], "to": target["id"], "rel": "opposes"},
        )
        assert linked.status_code == 200
        assert {"to": target["id"], "rel": "opposes"} in linked.json()["edges"]
        invalid = client.post(
            "/api/links",
            json={"from": center["id"], "to": target["id"], "rel": "not-a-rel"},
        )
        assert invalid.status_code == 400
