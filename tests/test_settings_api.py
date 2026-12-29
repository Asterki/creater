import io
import json
import stat
import zipfile
from pathlib import Path

from fastapi.testclient import TestClient

from app.main import create_app
from app.settings import Settings
from test_hermes import STATE, fake_hermes


def make_client(data: Path, **overrides) -> TestClient:
    return TestClient(create_app(Settings(data=data, port=8000, mcp_token=None, **overrides)))


def add_map(client: TestClient, title: str) -> str:
    response = client.post("/api/maps", json={"title": title, "seed": "seed"})
    assert response.status_code == 200
    return response.json()["id"]


def test_settings_hermes_updates_apply_live_and_persist(tmp_path):
    data = tmp_path / "data"
    with fake_hermes() as url:
        client = make_client(data)
        initial = client.get("/api/settings").json()
        assert initial == {
            "hermes": {"url": None, "profile": None, "key_set": False},
            "data": {"path": str(data.resolve()), "default_path": str(data.resolve())},
        }

        saved = client.patch(
            "/api/settings",
            json={"hermes": {"url": url, "profile": "creater", "key": "test-key"}},
        )
        assert saved.status_code == 200
        payload = saved.json()
        assert payload["hermes"] == {
            "url": url,
            "profile": "creater",
            "key_set": True,
        }
        assert "key" not in payload["hermes"]

        options = client.get("/api/hermes/options")
        assert options.status_code == 200
        assert options.json()["available"] is True
        assert "/p/creater/api/model/options" in [row["path"] for row in STATE.requests]

        # Omitting key keeps the stored one; blank url/profile clears them.
        updated = client.patch(
            "/api/settings",
            json={"hermes": {"url": url, "profile": ""}},
        )
        assert updated.status_code == 200
        assert updated.json()["hermes"] == {
            "url": url,
            "profile": None,
            "key_set": True,
        }
        assert client.get("/api/hermes/options").json()["available"] is True
        assert "/api/model/options" in [row["path"] for row in STATE.requests]

        prefs_file = data / ".creater" / "preferences.json"
        assert prefs_file.exists()
        assert stat.S_IMODE(prefs_file.stat().st_mode) == 0o600

        restarted = make_client(data)
        persisted = restarted.get("/api/settings").json()
        assert persisted["hermes"] == {
            "url": url,
            "profile": None,
            "key_set": True,
        }
        assert restarted.get("/api/hermes/options").json()["available"] is True


def test_settings_validation_and_hermes_test_connection(tmp_path):
    data = tmp_path / "data"
    with fake_hermes() as url:
        client = make_client(data)
        unavailable = client.post("/api/settings/hermes/test", json={})
        assert unavailable.status_code == 200
        assert unavailable.json()["available"] is False

        bad_url = client.patch("/api/settings", json={"hermes": {"url": "not a url"}})
        assert bad_url.status_code == 400
        bad_profile = client.patch("/api/settings", json={"hermes": {"profile": "../x"}})
        assert bad_profile.status_code == 400
        unknown = client.patch("/api/settings", json={"hermes": {"color": "blue"}})
        assert unknown.status_code == 400
        assert client.get("/api/settings").json()["hermes"]["url"] is None

        tested = client.post(
            "/api/settings/hermes/test",
            json={"url": url, "profile": "creater", "key": "test-key"},
        )
        assert tested.status_code == 200
        assert tested.json()["available"] is True
        assert tested.json()["current_model"] == "deepseek-v4.1-flash"
        # Testing does not persist unsaved values.
        assert client.get("/api/settings").json()["hermes"]["key_set"] is False


def test_switch_data_folder_live_and_persist(tmp_path):
    data = tmp_path / "data"
    other = tmp_path / "other-data"
    other.mkdir()
    client = make_client(data)
    add_map(client, "Original map")

    switched = client.patch("/api/settings", json={"data": {"path": str(other)}})
    assert switched.status_code == 200
    assert switched.json()["data"] == {
        "path": str(other.resolve()),
        "default_path": str(data.resolve()),
    }
    assert client.get("/api/maps").json() == []
    add_map(client, "Other map")
    titles = [row["title"] for row in client.get("/api/maps").json()]
    assert titles == ["Other map"]

    restarted = make_client(data)
    assert restarted.get("/api/settings").json()["data"]["path"] == str(other.resolve())
    assert [row["title"] for row in restarted.get("/api/maps").json()] == ["Other map"]

    missing = client.patch("/api/settings", json={"data": {"path": str(tmp_path / "missing")}})
    assert missing.status_code == 400
    file_path = tmp_path / "file.txt"
    file_path.write_text("x")
    assert client.patch("/api/settings", json={"data": {"path": str(file_path)}}).status_code == 400
    random_dir = tmp_path / "random"
    random_dir.mkdir()
    (random_dir / "notes.txt").write_text("not creater data")
    assert (
        client.patch("/api/settings", json={"data": {"path": str(random_dir)}}).status_code
        == 400
    )
    assert client.get("/api/settings").json()["data"]["path"] == str(other.resolve())


def test_export_excludes_secrets_and_git_and_import_switches(tmp_path):
    data = tmp_path / "data"
    with fake_hermes() as url:
        client = make_client(data)
        add_map(client, "Exported map")
        client.patch(
            "/api/settings",
            json={"hermes": {"url": url, "profile": "creater", "key": "test-key"}},
        )

        exported = client.get("/api/settings/data/export")
        assert exported.status_code == 200
        assert exported.headers["content-type"] == "application/zip"
        archive = zipfile.ZipFile(io.BytesIO(exported.content))
        names = archive.namelist()
        assert any(name.startswith("maps/") for name in names)
        assert not any(
            name.startswith(".git/") or name.startswith(".creater/") for name in names
        )
        assert "preferences.json" not in " ".join(names)
        assert b"test-key" not in exported.content

        add_map(client, "Not exported")
        imported = client.post(
            "/api/settings/data/import",
            content=exported.content,
            headers={"Content-Type": "application/zip"},
        )
        assert imported.status_code == 200
        imported_path = Path(imported.json()["data"]["path"])
        assert imported_path.is_dir()
        assert imported_path.parent == (data / ".creater" / "imports").resolve()
        assert [row["title"] for row in client.get("/api/maps").json()] == ["Exported map"]
        assert client.get("/api/settings").json()["hermes"]["key_set"] is True

        restarted = make_client(data)
        assert restarted.get("/api/settings").json()["data"]["path"] == str(imported_path)
        assert [row["title"] for row in restarted.get("/api/maps").json()] == [
            "Exported map"
        ]


def test_import_rejects_invalid_zip_and_path_traversal(tmp_path):
    data = tmp_path / "data"
    client = make_client(data)
    assert (
        client.post(
            "/api/settings/data/import",
            content=b"not a zip",
            headers={"Content-Type": "application/zip"},
        ).status_code
        == 400
    )

    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("../escaped.txt", "nope")
        archive.writestr("maps/ok", "content")
    response = client.post(
        "/api/settings/data/import",
        content=buffer.getvalue(),
        headers={"Content-Type": "application/zip"},
    )
    assert response.status_code == 400
    assert not (data / "escaped.txt").exists()
    assert not (tmp_path / "escaped.txt").exists()
