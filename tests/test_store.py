import json
import re

import pytest

from app.store import MAX_ATTACHMENT_BYTES, NotFound, StoreError, slugify


def test_slug_dedupe_and_node_id_rules(store):
    first = store.create_map("Noble UI redesign", "seed")
    second = store.create_map("Noble UI redesign", "another seed")
    assert first["id"] == "noble-ui-redesign"
    assert second["id"] == "noble-ui-redesign-2"
    assert slugify("Café / ideas") == "cafe-ideas"
    center = store.add_node(first["id"], "idea", "Root", parent=None)
    assert re.fullmatch(r"n-[0-9a-z]{6}", center["id"])


def test_markdown_round_trip_and_stable_frontmatter_order(store, make_map):
    map_record, center = make_map("Round Trip", "original seed")
    child = store.add_node(map_record["id"], "concept", "A concept", "body note", center["id"])
    loaded_map = store.get_map(map_record["id"])
    loaded_node = store.get_node(child["id"])
    assert loaded_map["seed"] == "original seed"
    assert loaded_node["body"] == "body note"
    raw = (store.maps_dir / map_record["id"] / "nodes" / f"{child['id']}.md").read_text()
    assert [raw.index(f"{key}:") for key in ("id", "map", "type", "status", "title", "parent", "edges", "draft", "created", "updated", "pos", "answered_at", "rejected_reason")] == sorted(
        raw.index(f"{key}:") for key in ("id", "map", "type", "status", "title", "parent", "edges", "draft", "created", "updated", "pos", "answered_at", "rejected_reason")
    )


def test_validation_center_enum_links_and_cycles(store, make_map):
    map_record, center = make_map("Validation")
    with pytest.raises(StoreError, match="exactly one parentless center"):
        store.add_node(map_record["id"], "concept", "Second root", parent=None)
    with pytest.raises(StoreError, match="invalid node type"):
        store.add_node(map_record["id"], "unknown", "Bad", parent=center["id"])
    one = store.add_node(map_record["id"], "concept", "One", parent=center["id"])
    two = store.add_node(map_record["id"], "concept", "Two", parent=one["id"])
    with pytest.raises(StoreError, match="invalid link relation"):
        store.link_nodes(one["id"], two["id"], "related-to")
    with pytest.raises(StoreError, match="self"):
        store.link_nodes(one["id"], one["id"], "supports")
    store.link_nodes(one["id"], two["id"], "supports")
    with pytest.raises(StoreError, match="duplicate link"):
        store.link_nodes(one["id"], two["id"], "supports")
    with pytest.raises(StoreError, match="cycle"):
        store.move_node(one["id"], two["id"])


def test_question_rejection_graveyard_and_childless_delete(store, make_map):
    map_record, center = make_map("Lifecycle")
    question = store.add_node(map_record["id"], "question", "What next?", parent=center["id"])
    answered = store.answer_question(question["id"], "Build the first slice.")
    assert answered["status"] == "answered"
    assert answered["answered_at"]
    assert "## Answer\n\nBuild the first slice." in answered["body"]
    rejected = store.add_node(map_record["id"], "concept", "Maybe later", parent=center["id"])
    with pytest.raises(StoreError, match="rejected_reason"):
        store.set_status(rejected["id"], "rejected")
    store.set_status(rejected["id"], "rejected", "Out of scope")
    assert store.get_graveyard(map_record["id"])[0]["rejected_reason"] == "Out of scope"
    with pytest.raises(StoreError, match="children"):
        store.delete_node(center["id"])
    assert store.delete_node(question["id"]) == {"deleted": question["id"]}


def test_same_map_cross_links_are_required(store, make_map):
    first_map, first_center = make_map("First")
    second_map, second_center = make_map("Second")
    with pytest.raises(StoreError, match="same map"):
        store.link_nodes(first_center["id"], second_center["id"], "supports")


def test_delete_childless_node_cleans_incoming_edges(store, make_map):
    map_record, center = make_map("Delete link")
    source = store.add_node(map_record["id"], "concept", "Source", parent=center["id"])
    target = store.add_node(map_record["id"], "concept", "Target", parent=center["id"])
    store.link_nodes(source["id"], target["id"], "supports")
    store.delete_node(target["id"])
    assert store.get_node(source["id"])["edges"] == []


def test_map_node_summaries_include_plain_snippet(store, make_map):
    map_record, center = make_map("Snippets")
    store.update_node(center["id"], {"body": "# Heading\n\n  First   real line\n\nsecond line"})
    long_node = store.add_node(map_record["id"], "concept", "Long", "x" * 200, center["id"])
    heading_node = store.add_node(map_record["id"], "concept", "Heading", "# Only heading", center["id"])
    summaries = {node["id"]: node for node in store.get_map(map_record["id"])["nodes"]}
    assert summaries[center["id"]]["snippet"] == "First real line"
    assert len(summaries[long_node["id"]]["snippet"]) == 160
    assert summaries[heading_node["id"]]["snippet"] == "Only heading"


def test_node_tags_normalize_update_and_clear(store, make_map):
    map_record, center = make_map("Tags")
    node = store.add_node(
        map_record["id"], "concept", "Tagged", parent=center["id"],
        tags=["work", " work ", "Urgent"],
    )
    loaded = {item["id"]: item for item in store.get_map(map_record["id"])["nodes"]}
    assert loaded[node["id"]]["tags"] == ["work", "Urgent"]
    assert store.get_node(node["id"])["tags"] == ["work", "Urgent"]
    assert store.update_node(node["id"], {"tags": []})["tags"] == []
    assert store.get_node(node["id"])["tags"] == []


def test_node_tags_validate_shape_and_limits(store, make_map):
    map_record, center = make_map("Tag limits")
    with pytest.raises(StoreError, match="tags"):
        store.add_node(map_record["id"], "concept", "Bad", parent=center["id"], tags="work")
    with pytest.raises(StoreError, match="tags"):
        store.update_node(center["id"], {"tags": [1]})
    with pytest.raises(StoreError, match="12 tags"):
        store.update_node(center["id"], {"tags": [f"t{i}" for i in range(13)]})
    with pytest.raises(StoreError, match="32"):
        store.update_node(center["id"], {"tags": ["x" * 33]})


def test_legacy_node_file_without_or_malformed_tags_defaults_to_empty(store, make_map):
    map_record, center = make_map("Legacy")
    path = store.maps_dir / map_record["id"] / "nodes" / f"{center['id']}.md"
    raw = path.read_text()
    path.write_text(re.sub(r"^tags:.*\n", "", raw, flags=re.MULTILINE))
    assert store.get_map(map_record["id"])["nodes"][0]["tags"] == []
    path.write_text(re.sub(r"^tags:.*$", "tags: work", raw, flags=re.MULTILINE))
    assert store.get_map(map_record["id"])["nodes"][0]["tags"] == []


def test_node_color_and_icon_defaults_update_and_persist(store, make_map):
    map_record, center = make_map("Appearance")
    node = store.add_node(map_record["id"], "concept", "Styled", parent=center["id"])
    assert node["color"] == "neutral"
    assert node["icon"] == "default"
    loaded = {item["id"]: item for item in store.get_map(map_record["id"])["nodes"]}
    assert loaded[node["id"]]["color"] == "neutral"
    assert loaded[node["id"]]["icon"] == "default"

    updated = store.update_node(node["id"], {"color": "purple", "icon": "star"})
    assert updated["color"] == "purple"
    assert updated["icon"] == "star"
    assert store.get_node(node["id"])["color"] == "purple"
    assert store.get_node(node["id"])["icon"] == "star"
    loaded = {item["id"]: item for item in store.get_map(map_record["id"])["nodes"]}
    assert loaded[node["id"]]["color"] == "purple"
    assert loaded[node["id"]]["icon"] == "star"

    renamed = store.update_node(node["id"], {"title": "Renamed"})
    assert renamed["color"] == "purple"
    assert renamed["icon"] == "star"
    assert store.update_node(node["id"], {"color": None, "icon": None})["color"] == "neutral"
    assert store.get_node(node["id"])["icon"] == "default"

    raw = (store.maps_dir / map_record["id"] / "nodes" / f"{node['id']}.md").read_text()
    assert raw.index("tags:") < raw.index("color:") < raw.index("icon:")


def test_node_color_and_icon_reject_invalid_values(store, make_map):
    map_record, center = make_map("Appearance invalid")
    with pytest.raises(StoreError, match="color"):
        store.add_node(map_record["id"], "concept", "Bad", parent=center["id"], color="orange")
    with pytest.raises(StoreError, match="icon"):
        store.add_node(map_record["id"], "concept", "Bad", parent=center["id"], icon="rocket")
    node = store.add_node(map_record["id"], "concept", "Good", parent=center["id"])
    with pytest.raises(StoreError, match="color"):
        store.update_node(node["id"], {"color": "orange"})
    with pytest.raises(StoreError, match="icon"):
        store.update_node(node["id"], {"icon": "rocket"})
    with pytest.raises(StoreError, match="color"):
        store.update_node(node["id"], {"color": 12})
    assert store.get_node(node["id"])["color"] == "neutral"
    assert store.get_node(node["id"])["icon"] == "default"


def test_legacy_node_color_and_icon_fall_back_to_defaults(store, make_map):
    map_record, center = make_map("Legacy appearance")
    path = store.maps_dir / map_record["id"] / "nodes" / f"{center['id']}.md"
    raw = path.read_text()
    stripped = re.sub(r"^(?:color|icon):.*\n", "", raw, flags=re.MULTILINE)
    path.write_text(stripped)
    assert store.get_node(center["id"])["color"] == "neutral"
    assert store.get_node(center["id"])["icon"] == "default"
    summary = store.get_map(map_record["id"])["nodes"][0]
    assert summary["color"] == "neutral"
    assert summary["icon"] == "default"

    malformed = re.sub(r"^color:.*$", "color: orange", raw, flags=re.MULTILINE)
    malformed = re.sub(r"^icon:.*$", "icon: rocket", malformed, flags=re.MULTILINE)
    path.write_text(malformed)
    assert store.get_node(center["id"])["color"] == "neutral"
    assert store.get_node(center["id"])["icon"] == "default"


def test_map_outcome_defaults_persists_and_validates(store, make_map):
    map_record, _ = make_map("Outcome")
    assert map_record["outcome"] == ""
    assert store.get_map(map_record["id"])["outcome"] == ""
    assert store.list_maps()[0]["outcome"] == ""

    updated = store.update_map(map_record["id"], {"outcome": "  Shipped it  "})
    assert updated["outcome"] == "Shipped it"
    assert store.get_map(map_record["id"])["outcome"] == "Shipped it"
    assert store.list_maps()[0]["outcome"] == "Shipped it"

    path = store.maps_dir / map_record["id"] / "map.md"
    raw = path.read_text()
    path.write_text(re.sub(r"^outcome:.*\n", "", raw, flags=re.MULTILINE))
    assert store.get_map(map_record["id"])["outcome"] == ""
    assert store.list_maps()[0]["outcome"] == ""

    assert store.update_map(map_record["id"], {"outcome": "x" * 20000})["outcome"] == "x" * 20000
    with pytest.raises(StoreError, match="outcome"):
        store.update_map(map_record["id"], {"outcome": "x" * 20001})
    with pytest.raises(StoreError, match="outcome"):
        store.update_map(map_record["id"], {"outcome": 12})


def test_fork_map_remaps_ids_and_preserves_graph(store, make_map):
    original, center = make_map("Forked Roadmap", "original seed")
    store.update_map(original["id"], {"tags": ["product", "q1"], "outcome": "old outcome"})
    child = store.add_node(
        original["id"], "concept", "Child", "child body", parent=center["id"],
        draft=False, tags=["a", "b"],
    )
    grandchild = store.add_node(
        original["id"], "concept", "Grandchild", "grandchild body", parent=child["id"],
    )
    sibling = store.add_node(original["id"], "concept", "Sibling", parent=center["id"])
    rejected = store.add_node(original["id"], "concept", "Rejected", parent=center["id"])
    store.set_status(rejected["id"], "rejected", "Not now")
    store.link_nodes(child["id"], grandchild["id"], "supports")
    store.link_nodes(sibling["id"], child["id"], "questions")
    store.update_node(center["id"], {"pos": [10, 20]})
    store.update_node(child["id"], {"pos": [30.5, -40]})

    fork = store.fork_map(original["id"])

    assert fork["id"] == "forked-roadmap-fork"
    assert fork["title"] == "Forked Roadmap fork"
    assert fork["status"] == "shaping"
    assert fork["tags"] == ["product", "q1"]
    assert fork["outcome"] == ""
    assert fork["seed"] == "original seed"

    source_nodes = store.get_map(original["id"])["nodes"]
    fork_nodes = store.get_map(fork["id"])["nodes"]
    assert len(fork_nodes) == len(source_nodes)
    old_ids = {node["id"] for node in source_nodes}
    new_ids = {node["id"] for node in fork_nodes}
    assert old_ids.isdisjoint(new_ids)
    assert all(re.fullmatch(r"n-[0-9a-z]{6}", node_id) for node_id in new_ids)

    old_by_title = {node["title"]: node for node in source_nodes}
    new_by_title = {node["title"]: node for node in fork_nodes}
    assert set(old_by_title) == set(new_by_title)
    for title, old in old_by_title.items():
        new = new_by_title[title]
        assert new["map"] == fork["id"]
        assert new["pos"] == old["pos"]
        assert new["status"] == old["status"]
        assert new["draft"] == old["draft"]
        assert new["tags"] == old["tags"]
        assert new["rejected_reason"] == old["rejected_reason"]

    assert new_by_title["Child"]["parent"] == new_by_title["Forked Roadmap"]["id"]
    assert new_by_title["Grandchild"]["parent"] == new_by_title["Child"]["id"]
    assert new_by_title["Child"]["edges"] == [
        {"to": new_by_title["Grandchild"]["id"], "rel": "supports"}
    ]
    assert new_by_title["Sibling"]["edges"] == [
        {"to": new_by_title["Child"]["id"], "rel": "questions"}
    ]
    centers = [
        node for node in fork_nodes if node["type"] == "idea" and node["parent"] is None
    ]
    assert len(centers) == 1
    assert new_by_title["Rejected"]["status"] == "rejected"
    assert new_by_title["Rejected"]["rejected_reason"] == "Not now"
    assert store.get_node(new_by_title["Grandchild"]["id"])["body"] == "grandchild body"
    assert store.get_map(original["id"])["nodes"] == source_nodes

    second = store.fork_map(original["id"], title="Forked Roadmap fork")
    assert second["id"] == "forked-roadmap-fork-2"
    assert len(store.list_maps()) == 3


def test_fork_map_reserves_generated_node_ids(store, make_map, monkeypatch):
    original, center = make_map("Reserved")
    store.add_node(original["id"], "concept", "Child", parent=center["id"])
    values = iter([0, 0, 1])
    monkeypatch.setattr("app.store.secrets.randbelow", lambda _: next(values))

    fork = store.fork_map(original["id"])

    node_ids = [node["id"] for node in store.get_map(fork["id"])["nodes"]]
    assert len(node_ids) == 2
    assert set(node_ids) == {"n-000000", "n-000001"}


def test_fork_map_validates_before_writing(store, make_map, monkeypatch):
    original, _ = make_map("Validate first")

    def fail_for_new_map(map_id, nodes):
        if map_id != original["id"]:
            raise StoreError("invalid fork")

    monkeypatch.setattr(store, "_validate_graph", fail_for_new_map)
    with pytest.raises(StoreError, match="invalid fork"):
        store.fork_map(original["id"])
    map_dirs = sorted(path.name for path in store.maps_dir.iterdir() if path.is_dir())
    assert map_dirs == [original["id"]]


def test_snapshot_round_trip_restores_map_and_nodes(store, make_map, monkeypatch):
    original, center = make_map("Snapshot Roadmap", "original seed")
    store.update_map(
        original["id"], {"status": "committed", "tags": ["product", "q1"], "outcome": "before"}
    )
    child = store.add_node(
        original["id"], "concept", "Child", "child body", parent=center["id"],
        draft=False, tags=["a"],
    )
    doomed = store.add_node(
        original["id"], "concept", "Doomed", "doomed body", parent=center["id"]
    )
    store.link_nodes(child["id"], center["id"], "supports")
    before = store.get_map(original["id"])
    before_nodes = {node["id"]: store.get_node(node["id"]) for node in before["nodes"]}

    snapshot = store.create_snapshot(original["id"], "  Before edits  ")

    assert re.fullmatch(r"[A-Za-z0-9._-]+", snapshot["id"])
    assert ".." not in snapshot["id"]
    assert snapshot["label"] == "Before edits"
    assert snapshot["created"]
    assert snapshot["node_count"] == 3
    snapshot_path = store.maps_dir / original["id"] / "snapshots" / f"{snapshot['id']}.json"
    payload = json.loads(snapshot_path.read_text())
    assert set(payload) == {"snapshot", "map", "seed", "nodes"}
    assert payload["snapshot"] == snapshot
    assert payload["map"]["id"] == original["id"]
    assert payload["map"]["status"] == "committed"
    assert payload["map"]["tags"] == ["product", "q1"]
    assert payload["map"]["outcome"] == "before"
    assert payload["seed"] == "original seed"
    assert payload["nodes"] == list(before_nodes.values())

    store.update_node(child["id"], {"title": "Changed child", "body": "changed"})
    added = store.add_node(original["id"], "concept", "Added later", parent=center["id"])
    store.delete_node(doomed["id"])
    store.update_map(original["id"], {"status": "parked", "tags": ["changed"], "outcome": "after"})

    fixed = "2030-01-01T00:00:00+00:00"
    monkeypatch.setattr("app.store.now", lambda: fixed)
    restored = store.restore_snapshot(original["id"], snapshot["id"])

    assert restored["id"] == original["id"]
    assert restored["title"] == "Snapshot Roadmap"
    assert restored["status"] == "committed"
    assert restored["tags"] == ["product", "q1"]
    assert restored["outcome"] == "before"
    assert restored["seed"] == "original seed"
    assert restored["created"] == before["created"]
    assert restored["updated"] == fixed
    assert restored["nodes"] == before["nodes"]
    for node_id, node in before_nodes.items():
        assert store.get_node(node_id) == node
    assert not (store.maps_dir / original["id"] / "nodes" / f"{added['id']}.md").exists()
    assert (store.maps_dir / original["id"] / "nodes" / f"{doomed['id']}.md").exists()
    assert snapshot_path.is_file()
    assert store.list_snapshots(original["id"]) == [snapshot]


def test_snapshot_labels_ids_listing_and_invalid_files(store, make_map, monkeypatch):
    original, _ = make_map("Snapshot list")
    assert store.list_snapshots(original["id"]) == []

    monkeypatch.setattr("app.store._snapshot_timestamp", lambda: "20261229T120000000000Z")
    first = store.create_snapshot(original["id"])
    second = store.create_snapshot(original["id"], "   ")
    assert first["label"] == "Checkpoint"
    assert second["label"] == "Checkpoint"
    assert first["id"] == "20261229T120000000000Z"
    assert second["id"] == "20261229T120000000000Z-2"

    third = store.create_snapshot(original["id"], "x" * 120)
    assert third["label"] == "x" * 120
    assert [item["id"] for item in store.list_snapshots(original["id"])] == [
        third["id"], second["id"], first["id"],
    ]
    with pytest.raises(StoreError, match="120"):
        store.create_snapshot(original["id"], "x" * 121)
    with pytest.raises(StoreError, match="label"):
        store.create_snapshot(original["id"], 12)

    directory = store.maps_dir / original["id"] / "snapshots"
    (directory / "broken.json").write_text("{not json")
    (directory / "incomplete.json").write_text(
        json.dumps({"snapshot": {"id": "incomplete"}})
    )
    (directory / "bad..id.json").write_text("{}")
    valid = json.loads((directory / f"{first['id']}.json").read_text())
    valid["snapshot"]["id"] = "mismatch"
    (directory / "different.json").write_text(json.dumps(valid))
    assert {item["id"] for item in store.list_snapshots(original["id"])} == {
        first["id"], second["id"], third["id"],
    }


def test_snapshot_invalid_ids_and_restore_validation(store, make_map):
    original, center = make_map("Snapshot errors")
    snapshot = store.create_snapshot(original["id"])
    for bad in ("../escape", "a/b", "bad..id", "", "missing"):
        with pytest.raises(NotFound):
            store.restore_snapshot(original["id"], bad)
    with pytest.raises(NotFound):
        store.list_snapshots("no-such-map")
    with pytest.raises(NotFound):
        store.create_snapshot("no-such-map")

    child = store.add_node(original["id"], "concept", "Child", parent=center["id"])
    before = store.get_map(original["id"])
    path = store.maps_dir / original["id"] / "snapshots" / f"{snapshot['id']}.json"
    original_payload = json.loads(path.read_text())

    path.write_text("{broken")
    with pytest.raises(StoreError):
        store.restore_snapshot(original["id"], snapshot["id"])

    bad_payload = json.loads(json.dumps(original_payload))
    for node in bad_payload["nodes"]:
        if node["type"] == "idea" and node["parent"] is None:
            node["type"] = "concept"
    path.write_text(json.dumps(bad_payload))
    assert store.list_snapshots(original["id"]) == []
    with pytest.raises(StoreError):
        store.restore_snapshot(original["id"], snapshot["id"])
    assert store.get_map(original["id"]) == before
    assert store.get_node(child["id"])["id"] == child["id"]


def test_snapshot_rejects_unsafe_node_ids(store, make_map):
    original, _ = make_map("Snapshot unsafe")
    snapshot = store.create_snapshot(original["id"], "unsafe")
    path = store.maps_dir / original["id"] / "snapshots" / f"{snapshot['id']}.json"
    baseline = json.loads(path.read_text())

    for bad_id in ("../../evil", [], "n-ABC123", "n-12345"):
        payload = json.loads(json.dumps(baseline))
        payload["nodes"][0]["id"] = bad_id
        path.write_text(json.dumps(payload))
        assert store.list_snapshots(original["id"]) == []
        with pytest.raises(StoreError):
            store.restore_snapshot(original["id"], snapshot["id"])
        assert not (store.maps_dir / "evil.md").exists()
        assert not (store.root / "evil.md").exists()
        assert set(path.parent.glob("*.md")) == set()


def test_snapshot_invalid_utf8_file_is_skipped_and_rejected(store, make_map):
    original, _ = make_map("Snapshot encoding")
    valid = store.create_snapshot(original["id"])
    path = store.maps_dir / original["id"] / "snapshots" / "invalidutf8.json"
    path.write_bytes(b"\xff\xfe\x00\x80")

    assert store.list_snapshots(original["id"]) == [valid]
    with pytest.raises(StoreError):
        store.restore_snapshot(original["id"], "invalidutf8")


def test_snapshot_malformed_json_value_is_skipped_and_rejected(store, make_map):
    original, _ = make_map("Snapshot json value")
    valid = store.create_snapshot(original["id"])
    path = store.maps_dir / original["id"] / "snapshots" / "bigint.json"
    path.write_bytes(
        b'{"snapshot":{"id":"bigint","label":"x","created":"x","node_count":'
        + b"9" * 5000
        + b'},"map":{},"seed":"","nodes":[]}'
    )

    assert store.list_snapshots(original["id"]) == [valid]
    with pytest.raises(StoreError):
        store.restore_snapshot(original["id"], "bigint")


def test_maps_with_snapshots_still_list_and_read_nodes(store, make_map):
    original, center = make_map("Snapshots visible")
    store.add_node(original["id"], "concept", "Child", parent=center["id"])
    snapshot = store.create_snapshot(original["id"])
    listed = store.list_maps()
    assert len(listed) == 1
    assert listed[0]["id"] == original["id"]
    assert listed[0]["node_count"] == 2
    assert len(store.get_map(original["id"])["nodes"]) == 2
    assert store.get_node(center["id"])["id"] == center["id"]
    assert snapshot["node_count"] == 2


def test_compare_snapshot_reports_added_removed_and_changed_fields(store, make_map):
    original, center = make_map("Compare Roadmap", "original seed")
    parent = store.add_node(original["id"], "concept", "Parent", parent=center["id"])
    target = store.add_node(original["id"], "concept", "Target", parent=center["id"])
    mutated = store.add_node(
        original["id"], "concept", "Old title", "old body", parent=parent["id"], tags=["one"]
    )
    store.update_node(mutated["id"], {"pos": [1, 2]})
    store.link_nodes(mutated["id"], target["id"], "related")
    ordered = store.add_node(
        original["id"], "concept", "Order only", parent=center["id"], tags=["alpha", "beta"]
    )
    store.link_nodes(ordered["id"], target["id"], "related")
    store.link_nodes(ordered["id"], center["id"], "supports")
    doomed = store.add_node(original["id"], "concept", "Doomed", parent=center["id"])

    snapshot = store.create_snapshot(original["id"], "Before")
    removed_record = store.get_node(doomed["id"])

    store.update_node(
        mutated["id"],
        {
            "title": "New title",
            "body": "new body",
            "type": "evidence",
            "status": "parked",
            "tags": ["two"],
            "pos": [3, 4],
        },
    )
    store.link_nodes(mutated["id"], center["id"], "supports")
    store.move_node(mutated["id"], center["id"])

    # Order-only tag and edge changes are not differences.
    store.update_node(ordered["id"], {"tags": ["beta", "alpha"]})
    store.unlink_nodes(ordered["id"], target["id"], "related")
    store.unlink_nodes(ordered["id"], center["id"], "supports")
    store.link_nodes(ordered["id"], center["id"], "supports")
    store.link_nodes(ordered["id"], target["id"], "related")

    store.delete_node(doomed["id"])
    added_one = store.add_node(original["id"], "concept", "Added one", parent=center["id"])
    added_two = store.add_node(original["id"], "concept", "Added two", parent=center["id"])

    diff = store.compare_snapshot(original["id"], snapshot["id"])
    assert diff["added"] == sorted(
        [store.get_node(added_one["id"]), store.get_node(added_two["id"])],
        key=lambda node: node["id"],
    )
    assert diff["removed"] == [removed_record]
    assert diff["changed"] == [
        {
            "id": mutated["id"],
            "title": "New title",
            "fields": ["title", "body", "type", "status", "tags", "parent", "edges", "pos"],
        }
    ]


def test_compare_snapshot_errors(store, make_map):
    original, _ = make_map("Compare errors")
    snapshot = store.create_snapshot(original["id"])
    for bad in ("../escape", "bad..id", "", "missing"):
        with pytest.raises(NotFound):
            store.compare_snapshot(original["id"], bad)
    with pytest.raises(NotFound):
        store.compare_snapshot("no-such-map", snapshot["id"])
    path = store.maps_dir / original["id"] / "snapshots" / f"{snapshot['id']}.json"
    path.write_text("{broken")
    with pytest.raises(StoreError):
        store.compare_snapshot(original["id"], snapshot["id"])


def test_undo_redo_and_restore_snapshot(store, make_map):
    original, center = make_map("Undo Roadmap")
    child = store.add_node(
        original["id"], "concept", "Child", "child body", parent=center["id"]
    )
    snapshot = store.create_snapshot(original["id"], "Before")
    store.update_node(child["id"], {"title": "Edited"})
    store.add_node(original["id"], "concept", "Extra", parent=center["id"])
    store.restore_snapshot(original["id"], snapshot["id"])
    assert store.get_node(child["id"])["title"] == "Child"

    restored = store.undo(original["id"])
    assert restored["id"] == original["id"]
    assert store.get_node(child["id"])["title"] == "Edited"
    assert "Extra" in {node["title"] for node in store.get_map(original["id"])["nodes"]}

    redone = store.redo(original["id"])
    assert redone["id"] == original["id"]
    assert store.get_node(child["id"])["title"] == "Child"
    assert {node["title"] for node in store.get_map(original["id"])["nodes"]} == {
        "Undo Roadmap",
        "Child",
    }

    store.undo(original["id"])
    store.update_node(child["id"], {"title": "New branch"})
    with pytest.raises(StoreError, match="Nothing to redo"):
        store.redo(original["id"])


def test_undo_redo_empty_failed_validation_and_bounded_stack(store, make_map):
    empty = store.create_map("Empty undo", "seed")
    with pytest.raises(StoreError, match="Nothing to undo"):
        store.undo(empty["id"])
    with pytest.raises(StoreError, match="Nothing to redo"):
        store.redo(empty["id"])

    original, center = make_map("Undo validation")
    store.update_node(center["id"], {"title": "First"})
    store.update_node(center["id"], {"title": "Second"})
    store.undo(original["id"])
    assert store.get_node(center["id"])["title"] == "First"
    with pytest.raises(StoreError):
        store.update_node(center["id"], {"title": ""})
    store.redo(original["id"])
    assert store.get_node(center["id"])["title"] == "Second"

    bounded, bounded_center = make_map("Undo bounded")
    for index in range(25):
        store.update_node(bounded_center["id"], {"title": f"Title {index}"})
    for _ in range(20):
        store.undo(bounded["id"])
    with pytest.raises(StoreError, match="Nothing to undo"):
        store.undo(bounded["id"])


def test_attachments_duplicate_names_distinct_and_listed(store, make_map):
    record, _ = make_map("Attachments")
    map_id = record["id"]
    first = store.add_attachment(map_id, "sketch.png", b"first-bytes", "image/png")
    second = store.add_attachment(map_id, "sketch.png", b"second-bytes", "image/png")
    assert first["name"] == "sketch.png"
    assert second["name"] == "sketch.png"
    assert first["stored_name"] != second["stored_name"]
    assert first["url"] == f"/api/maps/{map_id}/attachments/{first['stored_name']}"
    assert first["size"] == len(b"first-bytes")
    assert store.get_attachment_path(map_id, first["stored_name"]).read_bytes() == b"first-bytes"
    assert store.get_attachment_path(map_id, second["stored_name"]).read_bytes() == b"second-bytes"
    listed = store.list_attachments(map_id)
    assert [item["stored_name"] for item in listed] == sorted(
        [first["stored_name"], second["stored_name"]]
    )
    assert {item["name"] for item in listed} == {"sketch.png"}
    assert {item["size"] for item in listed} == {len(b"first-bytes"), len(b"second-bytes")}
    assert all(
        set(item) == {"name", "stored_name", "url", "size"} for item in listed
    )


def test_attachments_validation_limits_and_no_partial_files(store, make_map):
    record, _ = make_map("Attachment validation")
    map_id = record["id"]
    attachments = store.maps_dir / map_id / "attachments"
    for bad_name in (
        "malware.exe",
        "",
        "   ",
        "café.png",
        "bad\nname.png",
        "a/b.png",
        "a\\b.png",
        "..secret.png",
        "x" * 201 + ".png",
        "!!!.png",
    ):
        with pytest.raises(StoreError):
            store.add_attachment(map_id, bad_name, b"data")
    with pytest.raises(StoreError):
        store.add_attachment(map_id, "empty.png", b"")
    with pytest.raises(StoreError):
        store.add_attachment(map_id, "big.png", b"x" * (MAX_ATTACHMENT_BYTES + 1))
    assert not attachments.exists() or list(attachments.iterdir()) == []
    with pytest.raises(StoreError):
        store.add_attachment("missing-map", "ok.png", b"data")
    with pytest.raises(NotFound):
        store.add_attachment("missing-map", "ok.png", b"data")


def test_attachments_sanitize_and_traversal_guard(store, make_map):
    record, _ = make_map("Attachment sanitize")
    map_id = record["id"]
    uploaded = store.add_attachment(map_id, "My Photo (final).PNG", b"\x89PNG")
    assert uploaded["name"] == "My-Photo-final.png"
    assert uploaded["stored_name"].startswith("My-Photo-final-")
    assert uploaded["stored_name"].endswith(".png")
    assert re.fullmatch(r"My-Photo-final-[0-9a-f]{8}\.png", uploaded["stored_name"])
    for bad in (
        "../map.md",
        "..",
        "attachments/../map.md",
        "sub/dir.png",
        "sub\\dir.png",
        "not-a-stored-name.png",
        uploaded["stored_name"].replace(".png", ".exe"),
        "",
    ):
        with pytest.raises((NotFound, StoreError)):
            store.get_attachment_path(map_id, bad)
    missing = f"missing-00000000.png"
    with pytest.raises(NotFound):
        store.get_attachment_path(map_id, missing)
    (store.maps_dir / map_id / "attachments" / "notes.txt").write_text("ignore me")
    (store.maps_dir / map_id / "attachments" / "fake.exe-12345678.exe").write_text("bad")
    listed = store.list_attachments(map_id)
    assert [item["stored_name"] for item in listed] == [uploaded["stored_name"]]
