import json
import asyncio

from fastapi.testclient import TestClient
from mcp.shared.memory import create_connected_server_and_client_session

from app.main import create_app
from app.mcp_server import build_mcp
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


def test_questions_and_decisions_queries(tmp_path, monkeypatch):
    data = tmp_path / "queries"
    seconds = iter(f"2026-01-01T00:00:{second:02d}+00:00" for second in range(10, 60))
    monkeypatch.setattr("app.store.now", lambda: next(seconds))
    store = Store(data)
    app = create_app(Settings(data=data, port=8000, mcp_token=None), store=store)
    with TestClient(app) as client:
        map_a = client.post("/api/maps", json={"title": "Alpha Map", "seed": "seed a"}).json()
        map_b = client.post("/api/maps", json={"title": "Beta Map", "seed": "seed b"}).json()

        def add(map_id, **payload):
            response = client.post(f"/api/maps/{map_id}/nodes", json=payload)
            assert response.status_code == 200
            return response.json()

        center_a = add(map_a["id"], type="idea", title="Alpha Map", parent=None)
        center_b = add(map_b["id"], type="idea", title="Beta Map", parent=None)
        q_old = add(
            map_a["id"], type="question", title="Oldest open", body="First question body", parent=center_a["id"]
        )
        q_mid = add(
            map_b["id"], type="question", title="Middle open", body="Second question body", parent=center_b["id"]
        )
        q_answered = add(
            map_a["id"], type="question", title="Answered question", parent=center_a["id"]
        )
        q_rejected = add(
            map_b["id"], type="question", title="Rejected question", parent=center_b["id"]
        )
        assert client.post(
            f"/api/nodes/{q_answered['id']}/answer", json={"answer": "Done"}
        ).status_code == 200
        assert client.patch(
            f"/api/nodes/{q_rejected['id']}",
            json={"status": "rejected", "rejected_reason": "Not needed"},
        ).status_code == 200

        decisions = client.get("/api/questions")
        assert decisions.status_code == 200
        payload = decisions.json()
        assert set(payload) == {"questions"}
        assert [item["id"] for item in payload["questions"]] == [q_old["id"], q_mid["id"]]
        assert [item["map_title"] for item in payload["questions"]] == ["Alpha Map", "Beta Map"]
        assert set(payload["questions"][0]) == {
            "id", "map_id", "map_title", "title", "snippet", "created",
        }
        assert payload["questions"][0]["map_id"] == map_a["id"]
        assert payload["questions"][0]["snippet"] == "First question body"
        assert payload["questions"][1]["snippet"] == "Second question body"

        d_first = add(
            map_a["id"], type="decision", title="First decision", body="Use Postgres", parent=center_a["id"]
        )
        d_second = add(
            map_a["id"], type="decision", title="Second decision", body="Use Redis", parent=center_a["id"]
        )
        d_rejected = add(
            map_a["id"], type="decision", title="Rejected decision", parent=center_a["id"]
        )
        d_other_map = add(
            map_b["id"], type="decision", title="Other map decision", parent=center_b["id"]
        )
        assert client.patch(
            f"/api/nodes/{d_rejected['id']}",
            json={"status": "rejected", "rejected_reason": "Dropped"},
        ).status_code == 200
        assert client.patch(
            f"/api/nodes/{d_first['id']}", json={"body": "Use SQLite instead"}
        ).status_code == 200

        response = client.get(f"/api/maps/{map_a['id']}/decisions")
        assert response.status_code == 200
        decisions_payload = response.json()
        assert set(decisions_payload) == {"decisions"}
        assert [item["id"] for item in decisions_payload["decisions"]] == [d_first["id"], d_second["id"]]
        assert d_rejected["id"] not in {item["id"] for item in decisions_payload["decisions"]}
        assert d_other_map["id"] not in {item["id"] for item in decisions_payload["decisions"]}
        assert set(decisions_payload["decisions"][0]) == {
            "id", "title", "status", "snippet", "updated",
        }
        assert decisions_payload["decisions"][0]["snippet"] == "Use SQLite instead"
        assert decisions_payload["decisions"][0]["status"] == "active"

    async def check_mcp():
        server = build_mcp(store)
        async with create_connected_server_and_client_session(server._mcp_server) as mcp_client:
            names = {tool.name for tool in (await mcp_client.list_tools()).tools}
            assert {"list_open_questions", "list_decisions"} <= names
            asked = await mcp_client.call_tool("list_open_questions", {})
            assert [item["id"] for item in json.loads(asked.content[0].text)] == [q_old["id"], q_mid["id"]]
            decided = await mcp_client.call_tool("list_decisions", {"map_id": map_a["id"]})
            assert [item["id"] for item in json.loads(decided.content[0].text)] == [
                d_first["id"], d_second["id"]
            ]

    asyncio.run(check_mcp())
    store.git.flush()


def test_synthesis_api_returns_markdown(tmp_path):
    data = tmp_path / "synthesis-api"
    app = create_app(Settings(data=data, port=8000, mcp_token=None), store=Store(data))
    with TestClient(app) as client:
        created = client.post("/api/maps", json={"title": "API Synthesis", "seed": "seed"}).json()
        map_id = created["id"]
        center = client.post(
            f"/api/maps/{map_id}/nodes",
            json={"type": "idea", "title": "Center", "parent": None},
        ).json()
        decision = client.post(
            f"/api/maps/{map_id}/nodes",
            json={"type": "decision", "title": "Pick API", "body": "Return markdown.", "parent": center["id"]},
        ).json()

        response = client.post(
            f"/api/maps/{map_id}/synthesis",
            json={"node_ids": [center["id"], decision["id"]], "style": "decision-memo"},
        )
        assert response.status_code == 200
        payload = response.json()
        assert set(payload) == {"markdown"}
        assert payload["markdown"].startswith("# API Synthesis — Decision memo\n")
        assert decision["id"] in payload["markdown"]

        default_response = client.post(f"/api/maps/{map_id}/synthesis", json={})
        assert default_response.status_code == 200
        assert "Brief" in default_response.json()["markdown"]

        bad_style = client.post(f"/api/maps/{map_id}/synthesis", json={"style": "nope"})
        assert bad_style.status_code == 400
        bad_ids = client.post(f"/api/maps/{map_id}/synthesis", json={"node_ids": []})
        assert bad_ids.status_code == 400
        assert "error" in bad_ids.json()


def test_snapshot_api_and_mcp(tmp_path):
    data = tmp_path / "snapshot-api"
    store = Store(data)
    app = create_app(Settings(data=data, port=8000, mcp_token=None), store=store)
    with TestClient(app) as client:
        created = client.post("/api/maps", json={"title": "Snapshots", "seed": "seed text"}).json()
        map_id = created["id"]
        center = client.post(
            f"/api/maps/{map_id}/nodes",
            json={"type": "idea", "title": "Center", "parent": None},
        ).json()
        child = client.post(
            f"/api/maps/{map_id}/nodes",
            json={"type": "concept", "title": "Child", "parent": center["id"]},
        ).json()

        snap_response = client.post(
            f"/api/maps/{map_id}/snapshots", json={"label": "Before edit"}
        )
        assert snap_response.status_code == 200
        snapshot = snap_response.json()
        assert set(snapshot) == {"id", "label", "created", "node_count"}
        assert snapshot["label"] == "Before edit"
        assert snapshot["node_count"] == 2

        default_response = client.post(f"/api/maps/{map_id}/snapshots")
        assert default_response.status_code == 200
        assert default_response.json()["label"] == "Checkpoint"

        listed = client.get(f"/api/maps/{map_id}/snapshots")
        assert listed.status_code == 200
        assert {item["id"] for item in listed.json()} == {
            snapshot["id"], default_response.json()["id"],
        }
        assert client.post(
            f"/api/maps/{map_id}/snapshots", json={"label": "x" * 121}
        ).status_code == 400
        assert client.get("/api/maps/missing-map/snapshots").status_code == 404

        client.patch(f"/api/nodes/{child['id']}", json={"title": "Changed"})
        extra = client.post(
            f"/api/maps/{map_id}/nodes",
            json={"type": "concept", "title": "Extra", "parent": center["id"]},
        ).json()
        restored = client.post(f"/api/maps/{map_id}/snapshots/{snapshot['id']}/restore")
        assert restored.status_code == 200
        payload = restored.json()
        assert payload["id"] == map_id
        assert payload["seed"] == "seed text"
        assert {node["title"] for node in payload["nodes"]} == {"Center", "Child"}
        assert client.get(f"/api/nodes/{child['id']}").json()["title"] == "Child"
        assert client.get(f"/api/nodes/{extra['id']}").status_code == 404
        assert client.post(
            f"/api/maps/{map_id}/snapshots/not-a-real-id/restore"
        ).status_code == 404
        assert client.post(
            f"/api/maps/{map_id}/snapshots/bad..id/restore"
        ).status_code == 404

    async def check_mcp():
        server = build_mcp(store)
        async with create_connected_server_and_client_session(server._mcp_server) as mcp_client:
            names = {tool.name for tool in (await mcp_client.list_tools()).tools}
            assert {"create_snapshot", "list_snapshots", "restore_snapshot"} <= names
            created_mcp = json.loads(
                (
                    await mcp_client.call_tool(
                        "create_snapshot", {"map_id": map_id, "label": "MCP"}
                    )
                ).content[0].text
            )
            assert created_mcp["label"] == "MCP"
            listed_mcp = json.loads(
                (await mcp_client.call_tool("list_snapshots", {"map_id": map_id})).content[0].text
            )
            assert created_mcp["id"] in {item["id"] for item in listed_mcp}
            restored_mcp = json.loads(
                (
                    await mcp_client.call_tool(
                        "restore_snapshot",
                        {"map_id": map_id, "snapshot_id": snapshot["id"]},
                    )
                ).content[0].text
            )
            assert restored_mcp["id"] == map_id
            bad_mcp = json.loads(
                (
                    await mcp_client.call_tool(
                        "restore_snapshot",
                        {"map_id": map_id, "snapshot_id": "missing"},
                    )
                ).content[0].text
            )
            assert "error" in bad_mcp

    asyncio.run(check_mcp())
    store.git.flush()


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


def test_compare_and_undo_redo_api(tmp_path):
    data = tmp_path / "compare-undo-api"
    store = Store(data)
    app = create_app(Settings(data=data, port=8000, mcp_token=None), store=store)
    with TestClient(app) as client:
        created = client.post("/api/maps", json={"title": "Undo API", "seed": "seed text"}).json()
        map_id = created["id"]
        center = client.post(
            f"/api/maps/{map_id}/nodes",
            json={"type": "idea", "title": "Center", "parent": None},
        ).json()
        child = client.post(
            f"/api/maps/{map_id}/nodes",
            json={"type": "concept", "title": "Child", "parent": center["id"]},
        ).json()
        snapshot = client.post(
            f"/api/maps/{map_id}/snapshots", json={"label": "Before edit"}
        ).json()

        client.patch(f"/api/nodes/{child['id']}", json={"title": "Changed"})
        extra = client.post(
            f"/api/maps/{map_id}/nodes",
            json={"type": "concept", "title": "Extra", "parent": center["id"]},
        ).json()

        compared = client.get(
            f"/api/maps/{map_id}/snapshots/{snapshot['id']}/compare"
        )
        assert compared.status_code == 200
        diff = compared.json()
        assert [node["id"] for node in diff["added"]] == [extra["id"]]
        assert diff["removed"] == []
        assert diff["changed"] == [
            {"id": child["id"], "title": "Changed", "fields": ["title"]}
        ]
        assert client.get(
            f"/api/maps/{map_id}/snapshots/missing/compare"
        ).status_code == 404

        undone = client.post(f"/api/maps/{map_id}/undo")
        assert undone.status_code == 200
        assert undone.json()["id"] == map_id
        assert {node["title"] for node in undone.json()["nodes"]} == {"Center", "Changed"}
        assert client.get(f"/api/nodes/{extra['id']}").status_code == 404

        undone_again = client.post(f"/api/maps/{map_id}/undo")
        assert undone_again.status_code == 200
        assert client.get(f"/api/nodes/{child['id']}").json()["title"] == "Child"

        redone = client.post(f"/api/maps/{map_id}/redo")
        assert redone.status_code == 200
        assert client.get(f"/api/nodes/{child['id']}").json()["title"] == "Changed"

        restored = client.post(f"/api/maps/{map_id}/snapshots/{snapshot['id']}/restore")
        assert restored.status_code == 200
        assert client.get(f"/api/nodes/{child['id']}").json()["title"] == "Child"
        undo_restore = client.post(f"/api/maps/{map_id}/undo")
        assert undo_restore.status_code == 200
        assert client.get(f"/api/nodes/{child['id']}").json()["title"] == "Changed"

        fresh = client.post("/api/maps", json={"title": "Fresh API", "seed": "seed"}).json()
        missing_undo = client.post(f"/api/maps/{fresh['id']}/undo")
        assert missing_undo.status_code == 400
        assert missing_undo.json()["error"] == "Nothing to undo"
        missing_redo = client.post(f"/api/maps/{fresh['id']}/redo")
        assert missing_redo.status_code == 400
        assert missing_redo.json()["error"] == "Nothing to redo"
    store.git.flush()


def test_attachment_upload_download_and_limits(tmp_path):
    from app.store import MAX_ATTACHMENT_BYTES

    data = tmp_path / "attachment-api"
    app = create_app(Settings(data=data, port=8000, mcp_token=None), store=Store(data))
    with TestClient(app) as client:
        created = client.post("/api/maps", json={"title": "Files", "seed": "seed"})
        map_id = created.json()["id"]
        uploaded = client.post(
            f"/api/maps/{map_id}/attachments",
            params={"filename": "sketch.png"},
            content=b"\x89PNG-bytes",
            headers={"content-type": "image/png"},
        )
        assert uploaded.status_code in (200, 201)
        payload = uploaded.json()
        assert payload["name"] == "sketch.png"
        assert payload["size"] == len(b"\x89PNG-bytes")
        assert payload["url"] == f"/api/maps/{map_id}/attachments/{payload['stored_name']}"
        downloaded = client.get(payload["url"])
        assert downloaded.status_code == 200
        assert downloaded.content == b"\x89PNG-bytes"
        assert downloaded.headers["content-type"].startswith("image/png")
        assert "content-disposition" in downloaded.headers

        duplicate = client.post(
            f"/api/maps/{map_id}/attachments",
            params={"filename": "sketch.png"},
            content=b"other-bytes",
            headers={"content-type": "image/png"},
        ).json()
        assert duplicate["stored_name"] != payload["stored_name"]
        assert client.get(payload["url"]).content == b"\x89PNG-bytes"
        assert client.get(duplicate["url"]).content == b"other-bytes"

        spaced = client.post(
            f"/api/maps/{map_id}/attachments",
            params={"filename": "My photo (final).png"},
            content=b"space-bytes",
            headers={"content-type": "image/png"},
        )
        assert spaced.status_code in (200, 201)
        spaced_payload = spaced.json()
        assert spaced_payload["name"] == "My-photo-final.png"
        assert spaced_payload["stored_name"].startswith("My-photo-final-")
        assert client.get(spaced_payload["url"]).content == b"space-bytes"

        for bad_name in ("malware.exe", "", "café.png", "a/b.png", "..bad.png", "x" * 201 + ".png"):
            bad = client.post(
                f"/api/maps/{map_id}/attachments",
                params={"filename": bad_name},
                content=b"data",
                headers={"content-type": "image/png"},
            )
            assert bad.status_code == 400, bad_name
        missing_filename = client.post(
            f"/api/maps/{map_id}/attachments", content=b"data"
        )
        assert missing_filename.status_code == 400
        empty_data = client.post(
            f"/api/maps/{map_id}/attachments",
            params={"filename": "empty.png"},
            content=b"",
        )
        assert empty_data.status_code == 400
        missing_map = client.post(
            "/api/maps/no-such-map/attachments",
            params={"filename": "ok.png"},
            content=b"data",
        )
        assert missing_map.status_code == 400

        oversized = client.post(
            f"/api/maps/{map_id}/attachments",
            params={"filename": "big.png"},
            content=b"x" * (MAX_ATTACHMENT_BYTES + 1),
            headers={"content-type": "image/png"},
        )
        assert oversized.status_code == 413
        attachments_dir = data / "maps" / map_id / "attachments"
        stored = list(attachments_dir.iterdir())
        assert all("big-" not in path.name and "empty-" not in path.name for path in stored)

        assert client.get(f"/api/maps/{map_id}/attachments/missing-00000000.png").status_code == 404
        assert client.get(f"/api/maps/{map_id}/attachments/not-a-stored-name.png").status_code == 404
        assert client.get(f"/api/maps/{map_id}/attachments/..%2Fmap.md").status_code == 404



def _make_capture_site():
    import threading
    from contextlib import contextmanager
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            return

        def _send(self, status, body=b"", content_type="text/html; charset=utf-8"):
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if self.path == "/page":
                self._send(
                    200,
                    b"<html><head><title>Fallback Title</title>"
                    b'<meta property="og:title" content="OG Title">'
                    b'<meta property="og:description" content="OG description">'
                    b"</head><body>body</body></html>",
                )
            elif self.path == "/titled":
                self._send(
                    200,
                    b"<html><head><title>  Plain   Title &amp; More </title>"
                    b'<meta name="description" content="  Meta   description ">'
                    b"</head><body></body></html>",
                )
            elif self.path == "/r1":
                self.send_response(302)
                self.send_header("Location", "/r2")
                self.end_headers()
            elif self.path == "/r2":
                self.send_response(302)
                self.send_header("Location", "/r3")
                self.end_headers()
            elif self.path == "/r3":
                self.send_response(302)
                self.send_header("Location", "/page")
                self.end_headers()
            elif self.path == "/loop":
                self.send_response(302)
                self.send_header("Location", "/loop")
                self.end_headers()
            elif self.path == "/non-html":
                self._send(200, b"plain text", content_type="text/plain")
            elif self.path == "/missing":
                self._send(404, b"not found", content_type="text/html")
            elif self.path == "/oversized":
                body = b"<html><head><title>Big</title></head><body>" + b"x" * (512 * 1024 + 10)
                self._send(200, body)
            elif self.path == "/slow":
                import time

                time.sleep(1.0)
                try:
                    self._send(200, b"<html><title>Slow</title></html>")
                except OSError:
                    pass
            else:
                self._send(404, b"not found")

    @contextmanager
    def run():
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_address[1]}"
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=2)

    return run()


def _capture_client(tmp_path):
    data = tmp_path / "capture-data"
    app = create_app(Settings(data=data, port=8000, mcp_token=None))
    return TestClient(app)


def test_capture_link_extracts_metadata_and_fallbacks(tmp_path):
    with _make_capture_site() as base:
        with _capture_client(tmp_path) as client:
            response = client.post("/api/capture/link", json={"url": f"{base}/page"})
            assert response.status_code == 200
            assert response.json() == {
                "url": f"{base}/page",
                "title": "OG Title",
                "description": "OG description",
            }

            titled = client.post("/api/capture/link", json={"url": f"{base}/titled"})
            assert titled.status_code == 200
            assert titled.json()["title"] == "Plain Title & More"
            assert titled.json()["description"] == "Meta description"

            untitled = client.post("/api/capture/link", json={"url": f"{base}/non-html"})
            assert untitled.status_code == 502


def test_capture_link_follows_up_to_three_redirects_and_rejects_loops(tmp_path):
    with _make_capture_site() as base:
        with _capture_client(tmp_path) as client:
            redirected = client.post("/api/capture/link", json={"url": f"{base}/r1"})
            assert redirected.status_code == 200
            assert redirected.json()["title"] == "OG Title"
            assert redirected.json()["url"] == f"{base}/r1"

            loop = client.post("/api/capture/link", json={"url": f"{base}/loop"})
            assert loop.status_code == 502
            assert "error" in loop.json()


def test_capture_link_rejects_non_html_missing_and_oversized(tmp_path):
    with _make_capture_site() as base:
        with _capture_client(tmp_path) as client:
            non_html = client.post("/api/capture/link", json={"url": f"{base}/non-html"})
            assert non_html.status_code == 502
            assert "error" in non_html.json()

            missing = client.post("/api/capture/link", json={"url": f"{base}/missing"})
            assert missing.status_code == 502
            assert "error" in missing.json()

            oversized = client.post("/api/capture/link", json={"url": f"{base}/oversized"})
            assert oversized.status_code == 502
            assert "error" in oversized.json()


def test_capture_link_returns_502_on_timeout_and_connection_error(tmp_path, monkeypatch):
    import httpx
    import app.capture as capture

    with _make_capture_site() as base:
        monkeypatch.setattr(capture, "LINK_TIMEOUT", httpx.Timeout(0.2, connect=0.2))
        with _capture_client(tmp_path) as client:
            timed_out = client.post("/api/capture/link", json={"url": f"{base}/slow"})
            assert timed_out.status_code == 502
            assert "error" in timed_out.json()

            unreachable = client.post(
                "/api/capture/link", json={"url": "http://127.0.0.1:1/unreachable"}
            )
            assert unreachable.status_code == 502
            assert "error" in unreachable.json()


def test_capture_link_validates_url(tmp_path):
    with _capture_client(tmp_path) as client:
        for bad in [
            "",
            "not a url",
            "ftp://example.com/x",
            "http://",
            "https:///path",
            "http://[::1",
            "http://exa mple.com",
            "http://example.com:99999",
            "http://example.com:abc",
            123,
        ]:
            response = client.post("/api/capture/link", json={"url": bad})
            assert response.status_code == 400, bad
            assert "error" in response.json()
        missing = client.post("/api/capture/link", json={})
        assert missing.status_code == 400
        assert "error" in missing.json()


def test_search_all_across_maps_with_filters_and_literal_queries(tmp_path):
    data = tmp_path / "search-data"
    store = Store(data)
    app = create_app(Settings(data=data, port=8000, mcp_token=None), store=store)
    with TestClient(app) as client:
        solar = client.post(
            "/api/maps",
            json={"title": "Solar Storage", "seed": "seed", "tags": ["energy"]},
        ).json()
        materials = client.post(
            "/api/maps",
            json={"title": "Materials Lab", "seed": "seed", "tags": ["work"]},
        ).json()

        def add(map_id, **payload):
            response = client.post(f"/api/maps/{map_id}/nodes", json=payload)
            assert response.status_code == 200
            return response.json()

        cooling = add(
            solar["id"],
            type="idea",
            title="Thermal control",
            body="Improve battery cooling.",
            parent=None,
            tags=["Battery", "cooling"],
        )
        chemistry = add(
            solar["id"],
            type="question",
            title="Which battery chemistry?",
            parent=cooling["id"],
            tags=["chemistry"],
        )
        materials_center = add(
            materials["id"],
            type="idea",
            title="Material hub",
            body="Overview of materials research.",
            parent=None,
        )
        electrolyte = add(
            materials["id"],
            type="concept",
            title="Solid electrolyte",
            body="Safer cells for battery packs.",
            parent=materials_center["id"],
            tags=["materials"],
        )
        parked = add(
            materials["id"],
            type="concept",
            title="Battery recycling",
            parent=materials_center["id"],
            tags=["materials"],
        )
        assert client.patch(
            f"/api/nodes/{parked['id']}", json={"status": "parked"}
        ).status_code == 200
        rejected = add(
            materials["id"],
            type="branch",
            title="Battery rejected idea",
            body="battery",
            parent=materials_center["id"],
        )
        assert client.patch(
            f"/api/nodes/{rejected['id']}",
            json={"status": "rejected", "rejected_reason": "no"},
        ).status_code == 200
        literal = add(
            materials["id"],
            type="evidence",
            title="Dot star .* literal",
            body="Regex [unclosed marker",
            parent=materials_center["id"],
            tags=["regex"],
        )

        found = client.get("/api/search", params={"q": "battery"})
        assert found.status_code == 200
        results = found.json()["results"]
        assert {item["id"] for item in results} == {
            cooling["id"],
            chemistry["id"],
            electrolyte["id"],
            parked["id"],
        }
        maps_by_id = {item["id"]: item for item in client.get("/api/maps").json()}
        expected = sorted(results, key=lambda item: item["title"].casefold())
        expected.sort(key=lambda item: maps_by_id[item["map_id"]]["updated"], reverse=True)
        assert [item["id"] for item in results] == [item["id"] for item in expected]
        for item in results:
            assert item["map_title"] == maps_by_id[item["map_id"]]["title"]
            assert isinstance(item["snippet"], str)
            assert isinstance(item["tags"], list)
            assert item["type"] in {
                "idea",
                "concept",
                "question",
                "decision",
                "evidence",
                "branch",
                "brief",
                "project",
            }
            assert item["status"] in {"active", "answered", "parked", "committed"}
        cooling_result = next(item for item in results if item["id"] == cooling["id"])
        assert "battery cooling" in cooling_result["snippet"].casefold()

        # Map title, tag, and body matches; all whitespace terms required with casefold.
        assert {item["id"] for item in client.get("/api/search", params={"q": "Materials"}).json()["results"]} == {
            materials_center["id"],
            electrolyte["id"],
            parked["id"],
            literal["id"],
        }
        assert [
            item["id"]
            for item in client.get("/api/search", params={"q": "COOLING"}).json()["results"]
        ] == [cooling["id"]]
        assert [
            item["id"]
            for item in client.get("/api/search", params={"q": "  battery   cooling "}).json()["results"]
        ] == [cooling["id"]]

        # Filters narrow by type, status, and tag.
        assert [
            item["id"]
            for item in client.get(
                "/api/search", params={"q": "battery", "type": "question"}
            ).json()["results"]
        ] == [chemistry["id"]]
        assert [
            item["id"]
            for item in client.get(
                "/api/search", params={"q": "battery", "status": "parked"}
            ).json()["results"]
        ] == [parked["id"]]
        assert {
            item["id"]
            for item in client.get(
                "/api/search", params={"q": "battery", "tag": "materials"}
            ).json()["results"]
        } == {electrolyte["id"], parked["id"]}

        # Empty query is a 200 with no results; invalid filters are 400.
        assert client.get("/api/search", params={"q": "   "}).json() == {"results": []}
        assert client.get("/api/search").json() == {"results": []}
        bad_type = client.get("/api/search", params={"q": "battery", "type": "bogus"})
        assert bad_type.status_code == 400
        bad_status = client.get("/api/search", params={"q": "battery", "status": "bogus"})
        assert bad_status.status_code == 400

        # Regex metacharacters search literally and never crash.
        assert [
            item["id"]
            for item in client.get("/api/search", params={"q": ".*"}).json()["results"]
        ] == [literal["id"]]
        assert [
            item["id"]
            for item in client.get("/api/search", params={"q": "[unclosed"}).json()["results"]
        ] == [literal["id"]]

    async def check_mcp():
        server = build_mcp(store)
        async with create_connected_server_and_client_session(server._mcp_server) as mcp_client:
            names = {tool.name for tool in (await mcp_client.list_tools()).tools}
            assert "search_all" in names
            results_mcp = json.loads(
                (
                    await mcp_client.call_tool(
                        "search_all",
                        {"query": "battery", "node_type": "question", "tag": "chemistry"},
                    )
                ).content[0].text
            )
            assert [item["id"] for item in results_mcp] == [chemistry["id"]]
            parked_mcp = json.loads(
                (
                    await mcp_client.call_tool(
                        "search_all", {"query": "battery", "status": "parked"}
                    )
                ).content[0].text
            )
            assert [item["id"] for item in parked_mcp] == [parked["id"]]
            error_mcp = json.loads(
                (
                    await mcp_client.call_tool(
                        "search_all", {"query": "battery", "status": "bogus"}
                    )
                ).content[0].text
            )
            assert "error" in error_mcp

    asyncio.run(check_mcp())
    store.git.flush()


def test_related_nodes_across_maps_scoring_and_exclusions(tmp_path):
    data = tmp_path / "related-data"
    store = Store(data)
    app = create_app(Settings(data=data, port=8000, mcp_token=None), store=store)
    with TestClient(app) as client:
        solar = client.post(
            "/api/maps", json={"title": "Solar Storage", "seed": "seed"}
        ).json()
        materials = client.post(
            "/api/maps", json={"title": "Materials Lab", "seed": "seed"}
        ).json()

        def add(map_id, **payload):
            response = client.post(f"/api/maps/{map_id}/nodes", json=payload)
            assert response.status_code == 200
            return response.json()

        solar_root = add(solar["id"], type="idea", title="Home", parent=None)
        source = add(
            solar["id"],
            type="concept",
            title="Solar battery storage",
            body="Grid scale storage",
            parent=solar_root["id"],
            tags=["energy"],
        )
        materials_root = add(materials["id"], type="idea", title="Workshop", parent=None)
        candidate = add(
            materials["id"],
            type="concept",
            title="Battery storage materials",
            body="New chemistry",
            parent=materials_root["id"],
            tags=["labs"],
        )
        body_only = add(
            materials["id"],
            type="evidence",
            title="Lab notes",
            body="solar battery storage",
            parent=materials_root["id"],
        )
        unrelated = add(
            materials["id"],
            type="concept",
            title="Garden irrigation",
            body="Water plants weekly",
            parent=materials_root["id"],
        )
        rejected = add(
            materials["id"],
            type="branch",
            title="Battery storage rejected",
            parent=materials_root["id"],
        )
        rejected_patch = client.patch(
            f"/api/nodes/{rejected['id']}",
            json={"status": "rejected", "rejected_reason": "dead end"},
        )
        assert rejected_patch.status_code == 200
        stopwords = add(
            solar["id"],
            type="concept",
            title="The and with",
            body="to be or",
            parent=solar_root["id"],
        )

        response = client.get(f"/api/nodes/{source['id']}/related")
        assert response.status_code == 200
        related = response.json()["related"]
        assert [item["id"] for item in related] == [candidate["id"], body_only["id"]]
        assert unrelated["id"] not in {item["id"] for item in related}
        assert rejected["id"] not in {item["id"] for item in related}
        assert source["id"] not in {item["id"] for item in related}
        assert related == sorted(
            related, key=lambda item: (-item["score"], item["map_id"], item["id"])
        )
        assert set(related[0]) == {
            "id", "map_id", "map_title", "title", "snippet", "score",
        }
        assert related[0]["score"] == 6
        assert related[0]["map_id"] == materials["id"]
        assert related[0]["map_title"] == "Materials Lab"
        assert related[0]["title"] == "Battery storage materials"
        assert related[0]["snippet"] == "New chemistry"
        assert related[1]["score"] == 3

        assert client.get(
            f"/api/nodes/{source['id']}/related", params={"limit": 1}
        ).json()["related"] == [related[0]]
        assert client.get(
            f"/api/nodes/{source['id']}/related", params={"limit": 100}
        ).status_code == 200
        assert client.get(
            f"/api/nodes/{source['id']}/related", params={"limit": 0}
        ).status_code == 400
        assert client.get(
            f"/api/nodes/{stopwords['id']}/related"
        ).json() == {"related": []}
        assert client.get("/api/nodes/n-000000/related").status_code == 404

    async def check_mcp():
        server = build_mcp(store)
        async with create_connected_server_and_client_session(server._mcp_server) as mcp_client:
            names = {tool.name for tool in (await mcp_client.list_tools()).tools}
            assert "related_nodes" in names
            related_mcp = json.loads(
                (
                    await mcp_client.call_tool(
                        "related_nodes", {"node_id": source["id"], "limit": 1}
                    )
                ).content[0].text
            )
            assert [item["id"] for item in related_mcp] == [candidate["id"]]
            missing_mcp = json.loads(
                (await mcp_client.call_tool("related_nodes", {"node_id": "n-000000"})).content[0].text
            )
            assert "error" in missing_mcp

    asyncio.run(check_mcp())
    store.git.flush()


def test_related_nodes_handles_unicode_regex_and_stopword_only(tmp_path):
    data = tmp_path / "related-unicode"
    app = create_app(Settings(data=data, port=8000, mcp_token=None), store=Store(data))
    with TestClient(app) as client:
        created = client.post(
            "/api/maps", json={"title": "Energie", "seed": "seed"}
        ).json()

        def add(**payload):
            response = client.post(f"/api/maps/{created['id']}/nodes", json=payload)
            assert response.status_code == 200
            return response.json()

        root = add(type="idea", title="Centre", parent=None)
        source = add(
            type="concept",
            title="Énergie solaire",
            body=".* [unclosed (regex",
            parent=root["id"],
            tags=["Über"],
        )
        accented = add(
            type="concept",
            title="ÉNERGIE partagée",
            body="Réseau",
            parent=root["id"],
        )
        regex_match = add(
            type="evidence",
            title="Unclosed regex notes",
            body="Über test",
            parent=root["id"],
        )
        stopwords = add(
            type="concept",
            title="This that with",
            body="from the same",
            parent=root["id"],
        )

        response = client.get(f"/api/nodes/{source['id']}/related")
        assert response.status_code == 200
        related = response.json()["related"]
        assert [item["id"] for item in related] == [regex_match["id"], accented["id"]]
        assert related[0]["score"] == 7
        assert related[1]["score"] == 3
        assert client.get(
            f"/api/nodes/{stopwords['id']}/related"
        ).json() == {"related": []}


def test_rediscovery_pair_and_revisit_queue(tmp_path, monkeypatch):
    data = tmp_path / "rediscovery-data"
    seconds = iter(f"2026-01-01T00:00:{second:02d}+00:00" for second in range(10, 60))
    monkeypatch.setattr("app.store.now", lambda: next(seconds))
    store = Store(data)
    app = create_app(Settings(data=data, port=8000, mcp_token=None), store=store)
    with TestClient(app) as client:
        alpha = client.post("/api/maps", json={"title": "Alpha Map", "seed": "seed a"}).json()
        beta = client.post("/api/maps", json={"title": "Beta Map", "seed": "seed b"}).json()

        def add(map_id, **payload):
            response = client.post(f"/api/maps/{map_id}/nodes", json=payload)
            assert response.status_code == 200
            return response.json()

        alpha_center = add(alpha["id"], type="idea", title="Alpha Center", parent=None)
        alpha_concept = add(
            alpha["id"],
            type="concept",
            title="Alpha Concept",
            body="Alpha body",
            parent=alpha_center["id"],
        )
        beta_center = add(beta["id"], type="idea", title="Beta Center", parent=None)
        beta_concept = add(
            beta["id"],
            type="concept",
            title="Beta Concept",
            body="Beta body",
            parent=beta_center["id"],
        )
        question = add(
            alpha["id"],
            type="question",
            title="Open question",
            body="Question body",
            parent=alpha_center["id"],
        )
        rejected = add(alpha["id"], type="branch", title="Rejected idea", parent=alpha_center["id"])
        assert client.patch(
            f"/api/nodes/{rejected['id']}",
            json={"status": "rejected", "rejected_reason": "No"},
        ).status_code == 200
        parked = client.post(
            "/api/maps",
            json={"title": "Parked Map", "seed": "parked seed", "status": "parked"},
        ).json()

        first = store.rediscovery(seed=7)
        second = store.rediscovery(seed=7)
        assert first == second
        pair = first["pair"]
        assert pair is not None
        assert set(pair) == {"left", "right"}
        for side in ("left", "right"):
            assert set(pair[side]) == {"id", "map_id", "map_title", "title", "snippet"}
            assert pair[side]["id"] != rejected["id"]
        assert pair["left"]["map_id"] != pair["right"]["map_id"]
        assert {pair["left"]["map_id"], pair["right"]["map_id"]} == {alpha["id"], beta["id"]}
        assert first["revisit"] == [
            {
                "kind": "question",
                "id": question["id"],
                "map_id": alpha["id"],
                "title": "Open question",
                "meta": "Alpha Map",
            },
            {
                "kind": "map",
                "id": parked["id"],
                "map_id": parked["id"],
                "title": "Parked Map",
                "meta": parked["updated"],
            },
        ]
        response = client.get("/api/rediscovery", params={"seed": 7})
        assert response.status_code == 200
        assert response.json() == first
        limited = client.get("/api/rediscovery", params={"seed": 7, "limit": 1})
        assert limited.status_code == 200
        assert limited.json()["revisit"] == first["revisit"][:1]
        assert client.get("/api/rediscovery", params={"limit": 0}).status_code == 400
        assert client.get("/api/rediscovery", params={"limit": "abc"}).status_code == 422
        assert client.get("/api/rediscovery", params={"seed": "abc"}).status_code == 422
        assert client.get("/api/rediscovery", params={"limit": 100}).status_code == 200
        assert client.get("/api/rediscovery").status_code == 200

    async def check_mcp():
        server = build_mcp(store)
        async with create_connected_server_and_client_session(server._mcp_server) as mcp_client:
            names = {tool.name for tool in (await mcp_client.list_tools()).tools}
            assert "rediscovery" in names
            payload = json.loads(
                (await mcp_client.call_tool("rediscovery", {"limit": 6, "seed": 7})).content[0].text
            )
            assert payload == first

    asyncio.run(check_mcp())
    store.git.flush()


def test_rediscovery_empty_single_and_same_map_fallback(tmp_path):
    empty_store = Store(tmp_path / "rediscovery-empty")
    assert empty_store.rediscovery() == {"pair": None, "revisit": []}

    single_store = Store(tmp_path / "rediscovery-single")
    solo = single_store.create_map("Solo", "seed")
    center = single_store.add_node(solo["id"], "idea", "Only node", parent=None)
    assert single_store.rediscovery(seed=3) == {"pair": None, "revisit": []}

    child = single_store.add_node(solo["id"], "concept", "Second node", parent=center["id"])
    fallback = single_store.rediscovery(seed=3)
    assert fallback["pair"] is not None
    assert {fallback["pair"]["left"]["id"], fallback["pair"]["right"]["id"]} == {
        center["id"],
        child["id"],
    }
    assert fallback["pair"]["left"]["map_id"] == solo["id"]
    assert fallback["pair"]["right"]["map_id"] == solo["id"]
    single_store.git.flush()
    empty_store.git.flush()
