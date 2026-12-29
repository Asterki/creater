import re

import pytest

from app.store import StoreError, slugify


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
