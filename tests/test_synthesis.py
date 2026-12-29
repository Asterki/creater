import asyncio
import json

import pytest
from mcp.shared.memory import create_connected_server_and_client_session

from app.mcp_server import build_mcp
from app.store import SYNTHESIS_STYLES, StoreError


def build_fixture(store):
    record = store.create_map("Synthesis Demo", "Seed situation text.")
    map_id = record["id"]
    center = store.add_node(
        map_id, "idea", "Center Idea", "Center overview.", parent=None, draft=False
    )
    concept = store.add_node(
        map_id, "concept", "Core concept", "Concept detail.", parent=center["id"], draft=False
    )
    question = store.add_node(
        map_id,
        "question",
        "Which format first?",
        "Choose a starting point.",
        parent=concept["id"],
        draft=False,
    )
    answered = store.answer_question(question["id"], "Brief first.")
    decision = store.add_node(
        map_id,
        "decision",
        "Plain markdown",
        "Markdown is easy to diff.",
        parent=concept["id"],
        draft=False,
    )
    evidence = store.add_node(
        map_id,
        "evidence",
        "Benchmark notes",
        "Benchmarks favor files.",
        parent=decision["id"],
        draft=False,
    )
    rejected = store.add_node(
        map_id,
        "branch",
        "Rejected branch",
        "Should never be synthesized.",
        parent=concept["id"],
        draft=False,
    )
    store.set_status(rejected["id"], "rejected", "Not worth pursuing")
    return {
        "map_id": map_id,
        "center": center,
        "concept": concept,
        "question": answered,
        "decision": decision,
        "evidence": evidence,
        "rejected": rejected,
    }


def test_synthesis_styles_constant():
    assert SYNTHESIS_STYLES == {"brief", "outline", "decision-memo", "research-summary"}


def test_default_brief_contains_expected_sections_and_sources(store):
    fixture = build_fixture(store)
    markdown = store.synthesize_map(fixture["map_id"])

    assert markdown.startswith("# Synthesis Demo — Brief\n")
    assert "## Summary" in markdown
    assert "## Open questions" in markdown
    assert "## Decisions" in markdown
    assert "## Evidence" in markdown
    assert "Which format first?" in markdown
    assert "Plain markdown" in markdown
    assert "Benchmark notes" in markdown
    assert "Benchmarks favor files." in markdown
    assert "## Sources" in markdown
    for key in ("center", "concept", "question", "decision", "evidence"):
        node = fixture[key]
        assert f"- `{node['id']}` — {node['title']}" in markdown
    assert fixture["rejected"]["id"] not in markdown
    assert "Rejected branch" not in markdown
    assert store.synthesize_map(fixture["map_id"]) == markdown


def test_outline_orders_parent_before_child_with_indentation(store):
    fixture = build_fixture(store)
    markdown = store.synthesize_map(fixture["map_id"], style="outline")
    lines = markdown.splitlines()

    parent_line = next(line for line in lines if fixture["center"]["title"] in line and fixture["center"]["id"] in line)
    child_line = next(line for line in lines if fixture["concept"]["title"] in line and fixture["concept"]["id"] in line)
    grandchild_line = next(line for line in lines if fixture["decision"]["title"] in line and fixture["decision"]["id"] in line)
    assert parent_line.startswith("- ")
    assert child_line.startswith("  - ")
    assert grandchild_line.startswith("    - ")
    assert lines.index(parent_line) < lines.index(child_line) < lines.index(grandchild_line)
    assert "## Sources" in markdown


def test_decision_memo_and_research_summary_sections(store):
    fixture = build_fixture(store)
    memo = store.synthesize_map(fixture["map_id"], style="decision-memo")
    assert memo.startswith("# Synthesis Demo — Decision memo\n")
    for heading in ("## Situation", "## Decisions", "## Evidence", "## Open questions", "## Sources"):
        assert heading in memo
    assert "Seed situation text." in memo

    summary = store.synthesize_map(fixture["map_id"], style="research-summary")
    assert summary.startswith("# Synthesis Demo — Research summary\n")
    for heading in ("## Findings and evidence", "## Open questions", "## Next steps", "## Sources"):
        assert heading in summary


def test_node_ids_selection_and_validation(store):
    fixture = build_fixture(store)
    child = fixture["concept"]
    markdown = store.synthesize_map(fixture["map_id"], node_ids=[child["id"]], style="brief")
    assert child["id"] in markdown
    assert child["title"] in markdown
    for key in ("center", "decision", "evidence", "question"):
        node = fixture[key]
        assert node["id"] not in markdown
        assert node["title"] not in markdown
    assert f"- `{child['id']}` — {child['title']}" in markdown

    with pytest.raises(StoreError):
        store.synthesize_map(fixture["map_id"], node_ids=["n-000000"])
    with pytest.raises(StoreError):
        store.synthesize_map(fixture["map_id"], node_ids=[fixture["rejected"]["id"]])
    with pytest.raises(StoreError):
        store.synthesize_map(fixture["map_id"], style="nope")

    other_map = store.create_map("Other Map", "Other seed")
    other_center = store.add_node(other_map["id"], "idea", "Other Map", parent=None)
    with pytest.raises(StoreError):
        store.synthesize_map(fixture["map_id"], node_ids=[other_center["id"]])


def test_zero_selection_is_rejected(store):
    fixture = build_fixture(store)
    with pytest.raises(StoreError, match="node"):
        store.synthesize_map(fixture["map_id"], node_ids=[])

    empty = store.create_map("Empty Map", "seed")
    with pytest.raises(StoreError, match="node"):
        store.synthesize_map(empty["id"])


def test_synthesis_neutralizes_accidental_headings(store):
    record = store.create_map("Heading Map", "seed")
    map_id = record["id"]
    center = store.add_node(
        map_id,
        "idea",
        "Center",
        "Body with\n## Accidental heading\nreadable text.",
        parent=None,
        draft=False,
    )
    child = store.add_node(
        map_id,
        "decision",
        "## Sneaky title",
        "# Injected heading\nDecision detail.",
        parent=center["id"],
        draft=False,
    )
    markdown = store.synthesize_map(map_id)
    assert "\n## Accidental heading" not in markdown
    assert "\n# Injected heading" not in markdown
    assert "\n## Sneaky title" not in markdown
    assert "Decision detail." in markdown
    assert f"- `{child['id']}` — ## Sneaky title" in markdown

    outline = store.synthesize_map(map_id, style="outline")
    assert "- ## Sneaky title" not in outline
    assert "\\## Sneaky title" in outline


def test_synthesis_mcp_tool_returns_markdown(store):
    fixture = build_fixture(store)
    expected = store.synthesize_map(fixture["map_id"], node_ids=[fixture["decision"]["id"]], style="outline")

    async def call():
        server = build_mcp(store)
        async with create_connected_server_and_client_session(server._mcp_server) as client:
            tool = await client.call_tool(
                "synthesize_map",
                {"map_id": fixture["map_id"], "node_ids": [fixture["decision"]["id"]], "style": "outline"},
            )
            return json.loads(tool.content[0].text)

    assert asyncio.run(call()) == expected
