import asyncio
import json
from pathlib import Path

import frontmatter
import pytest
from fastapi.testclient import TestClient
from mcp.shared.memory import create_connected_server_and_client_session

from app.main import create_app
from app.mcp_server import build_mcp
from app.settings import Settings
from app.store import NotFound, StoreError

BRIEF_BODY = """## Goal
Compile a committed map into one deterministic handoff file.

## Scope
In: decisions, open questions, rejected alternatives, evidence, seed.
Out: AI generation and network calls.

## Acceptance criteria
- [ ] Package lists every decided path
- [x] Package overwrites the previous file
"""


def build_fixture(store):
    record = store.create_map(
        "Noble Packaging",
        "Build a deterministic package for a committed idea.",
    )
    map_id = record["id"]
    center = store.add_node(
        map_id, "idea", "Noble Packaging", "Center note.", parent=None, draft=False
    )
    brief = store.add_node(
        map_id, "brief", "Handoff brief", BRIEF_BODY, parent=center["id"], draft=False
    )
    decision = store.add_node(
        map_id,
        "decision",
        "Markdown on disk",
        "Plain files diff cleanly.\n\nKeep files human-readable.",
        parent=brief["id"],
        draft=False,
    )
    question = store.add_node(
        map_id,
        "question",
        "Which consumer first?",
        "Still unresolved.",
        parent=brief["id"],
        draft=False,
    )
    store.set_status(question["id"], "parked")
    rejected = store.add_node(
        map_id,
        "branch",
        "Database-backed store",
        "Would add ops burden.",
        parent=brief["id"],
        draft=False,
    )
    store.set_status(rejected["id"], "rejected", "Single writer works with markdown")
    evidence = store.add_node(
        map_id,
        "evidence",
        "Existing markdown fixture",
        "Fixtures show stable frontmatter.\n\nSecond paragraph.",
        parent=decision["id"],
        draft=False,
    )
    concept = store.add_node(
        map_id, "concept", "Context", "Sibling context note.", parent=center["id"], draft=False
    )
    store.link_nodes(decision["id"], evidence["id"], "supports")
    store.link_nodes(evidence["id"], brief["id"], "source-of")
    store.set_map_status(map_id, "committed")
    return {
        "map_id": map_id,
        "center": center,
        "brief": brief,
        "decision": decision,
        "question": question,
        "rejected": rejected,
        "evidence": evidence,
        "concept": concept,
    }


def test_compile_package_fills_template_and_writes_file(tmp_path, store, monkeypatch):
    monkeypatch.setattr("app.store.now", lambda: "2026-12-29T12:00:00-06:00")
    fixture = build_fixture(store)
    map_id = fixture["map_id"]

    result = store.compile_package(map_id)
    expected_path = store.root / "packages" / f"{map_id}.md"
    assert Path(result["path"]) == expected_path
    assert expected_path.is_file()
    text = result["text"]
    assert expected_path.read_text(encoding="utf-8") == text

    post = frontmatter.loads(text)
    assert list(post.metadata.keys()) == ["package", "title", "generated", "status"]
    assert post.metadata["package"] == map_id
    assert post.metadata["title"] == "Noble Packaging"
    assert post.metadata["generated"] == "2026-12-29T12:00:00-06:00"
    assert post.metadata["status"] == "committed"
    body = post.content

    headings = [
        "## Goal",
        "## Scope",
        "## Decisions",
        "## Open questions (parked)",
        "## Rejected alternatives (do not re-propose)",
        "## Evidence",
        "## Acceptance criteria",
        "## Map",
        "## Detail",
        "## Seed",
    ]
    positions = [body.index(heading) for heading in headings]
    assert positions == sorted(positions)

    assert "# Noble Packaging" in body
    assert "Compile a committed map into one deterministic handoff file." in body
    goal = body.split("## Goal\n", 1)[1].split("\n\n## Scope", 1)[0]
    assert goal == "Compile a committed map into one deterministic handoff file."
    scope = body.split("## Scope\n", 1)[1].split("\n\n## Decisions", 1)[0]
    assert "In: decisions, open questions" in scope
    assert "Out: AI generation and network calls." in scope

    assert (
        f"- **Markdown on disk** — Plain files diff cleanly. {fixture['decision']['id']}"
        in body
    )
    assert f"- Which consumer first? {fixture['question']['id']}" in body
    assert (
        f"- Database-backed store — Single writer works with markdown {fixture['rejected']['id']}"
        in body
    )
    assert (
        f"- Existing markdown fixture — Fixtures show stable frontmatter. {fixture['evidence']['id']}"
        in body
    )
    acceptance = body.split("## Acceptance criteria\n", 1)[1].split("\n\n## Map", 1)[0]
    assert acceptance == (
        "- [ ] Package lists every decided path\n"
        "- [ ] Package overwrites the previous file"
    )

    assert f"- Noble Packaging ({fixture['center']['id']})" in body
    for key in ("brief", "decision", "question", "rejected", "evidence", "concept"):
        node = fixture[key]
        assert node["id"] in body
        assert node["title"] in body
    assert "supports" in body and "source-of" in body
    assert (
        f"- Existing markdown fixture ({fixture['evidence']['id']}) "
        f"—source-of→ Handoff brief ({fixture['brief']['id']})"
    ) in body

    assert f"### Handoff brief ({fixture['brief']['id']})" in body
    assert "## Goal\nCompile a committed map into one deterministic handoff file." in body
    assert f"### Markdown on disk ({fixture['decision']['id']})" in body
    assert "Keep files human-readable." in body
    assert "### Existing markdown fixture" not in body
    assert "Build a deterministic package for a committed idea." in body


def test_compile_package_is_deterministic_and_overwrites(tmp_path, store, monkeypatch):
    monkeypatch.setattr("app.store.now", lambda: "2026-12-29T12:00:00-06:00")
    fixture = build_fixture(store)
    map_id = fixture["map_id"]

    first = store.compile_package(map_id)
    second = store.compile_package(map_id)
    assert second == first

    package_path = store.root / "packages" / f"{map_id}.md"
    package_path.write_text("stale output\n", encoding="utf-8")
    third = store.compile_package(map_id)
    assert third["text"] == first["text"]
    assert package_path.read_text(encoding="utf-8") == first["text"]


def test_compile_package_requires_committed_map_and_brief(store):
    shaping = store.create_map("Shaping Map", "seed")
    store.add_node(shaping["id"], "idea", "Shaping Map", parent=None)
    store.add_node(
        shaping["id"], "brief", "Draft brief", "## Goal\nDraft", parent=store.get_map(shaping["id"])["nodes"][0]["id"]
    )
    with pytest.raises(StoreError, match="committed"):
        store.compile_package(shaping["id"])

    committed = store.create_map("No Brief", "seed")
    store.add_node(committed["id"], "idea", "No Brief", parent=None)
    store.set_map_status(committed["id"], "committed")
    with pytest.raises(StoreError, match="brief"):
        store.compile_package(committed["id"])

    with pytest.raises(NotFound, match="map not found"):
        store.compile_package("missing-map")


def test_package_api_and_mcp_roundtrip(store, monkeypatch):
    monkeypatch.setattr("app.store.now", lambda: "2026-12-29T12:00:00-06:00")
    fixture = build_fixture(store)
    map_id = fixture["map_id"]
    app = create_app(Settings(data=store.root, port=8000, mcp_token=None), store=store)
    with TestClient(app) as client:
        response = client.post(f"/api/maps/{map_id}/package")
        assert response.status_code == 200
        payload = response.json()
        assert set(payload) == {"path", "text"}
        assert Path(payload["path"]) == store.root / "packages" / f"{map_id}.md"
        assert Path(payload["path"]).read_text(encoding="utf-8") == payload["text"]
        assert "## Acceptance criteria" in payload["text"]

        client.patch(f"/api/maps/{map_id}", json={"status": "shaping"})
        error = client.post(f"/api/maps/{map_id}/package")
        assert error.status_code == 400
        assert "committed" in error.json()["error"]
        client.patch(f"/api/maps/{map_id}", json={"status": "committed"})

    async def call_mcp():
        server = build_mcp(store)
        async with create_connected_server_and_client_session(server._mcp_server) as client:
            names = {tool.name for tool in (await client.list_tools()).tools}
            assert "compile_package" in names
            called = await client.call_tool("compile_package", {"map_id": map_id})
            ok = json.loads(called.content[0].text)
            missing = await client.call_tool("compile_package", {"map_id": "missing-map"})
            error = json.loads(missing.content[0].text)
            return ok, error

    ok, error = asyncio.run(call_mcp())
    assert set(ok) == {"path", "text"}
    assert Path(ok["path"]).read_text(encoding="utf-8") == ok["text"]
    assert "error" in error and "map not found" in error["error"]
    store.git.flush()
