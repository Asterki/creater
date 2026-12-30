import json
from typing import Annotated, Any

from pydantic import Field
from mcp.server.fastmcp import FastMCP

from .store import Store, StoreError


def build_mcp(store: Store) -> FastMCP:
    server = FastMCP("Creater", stateless_http=True, streamable_http_path="/")

    def result(operation):
        try:
            value = operation()
        except StoreError as exc:
            value = {"error": str(exc)}
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"))

    @server.tool()
    def list_maps() -> list[dict[str, Any]]:
        """List all maps and their node counts."""
        return result(store.list_maps)

    @server.tool()
    def get_map(map_id: str) -> dict[str, Any]:
        """Return map metadata, node summaries, and edges."""
        return result(lambda: store.get_map(map_id))

    @server.tool()
    def get_node(node_id: str) -> dict[str, Any]:
        """Return a node including its markdown body."""
        return result(lambda: store.get_node(node_id))

    @server.tool()
    def get_subtree(node_id: str, depth: int | None = None) -> dict[str, Any]:
        """Return a node and its tree descendants."""
        return result(lambda: store.get_subtree(node_id, depth))

    @server.tool()
    def search_nodes(query: str, map_id: str | None = None) -> list[dict[str, Any]]:
        """Search node titles and markdown bodies."""
        return result(lambda: store.search_nodes(query, map_id))

    @server.tool()
    def search_all(
        query: str,
        map_id: str | None = None,
        node_type: str | None = None,
        status: str | None = None,
        tag: str | None = None,
    ) -> list[dict[str, Any]]:
        """Search across maps with optional map, type, status, and tag filters."""
        return result(
            lambda: store.search_all(
                query, map_id=map_id, node_type=node_type, status=status, tag=tag
            )
        )

    @server.tool()
    def related_nodes(node_id: str, limit: int = 8) -> list[dict[str, Any]]:
        """Suggest related non-rejected nodes across maps."""
        return result(lambda: store.related_nodes(node_id, limit))

    @server.tool()
    def get_graveyard(map_id: str) -> list[dict[str, Any]]:
        """List rejected nodes and their reasons."""
        return result(lambda: store.get_graveyard(map_id))

    @server.tool()
    def list_open_questions() -> list[dict[str, Any]]:
        """List active questions across all maps, oldest first."""
        return result(store.list_open_questions)

    @server.tool()
    def rediscovery(limit: int = 6, seed: int | None = None) -> dict[str, Any]:
        """Return a random pair of ideas and a revisit queue."""
        return result(lambda: store.rediscovery(limit=limit, seed=seed))

    @server.tool()
    def list_decisions(map_id: str) -> list[dict[str, Any]]:
        """List non-rejected decisions in a map, newest first."""
        return result(lambda: store.list_decisions(map_id))

    @server.tool()
    def map_health(map_id: str) -> dict[str, Any]:
        """Report open questions, orphan nodes, and contradictory links."""
        return result(lambda: store.map_health(map_id))

    @server.tool()
    def create_map(title: str, seed: str) -> dict[str, Any]:
        """Create a shaping map from a title and seed paragraph."""
        return result(lambda: store.create_map(title, seed))

    @server.tool()
    def fork_map(map_id: str, title: str | None = None) -> dict[str, Any]:
        """Fork a map with remapped node ids."""
        return result(lambda: store.fork_map(map_id, title))

    @server.tool()
    def create_snapshot(map_id: str, label: str | None = None) -> dict[str, Any]:
        """Save a checkpoint snapshot of a map."""
        return result(lambda: store.create_snapshot(map_id, label))

    @server.tool()
    def list_snapshots(map_id: str) -> list[dict[str, Any]]:
        """List a map's checkpoints, newest first."""
        return result(lambda: store.list_snapshots(map_id))

    @server.tool()
    def restore_snapshot(map_id: str, snapshot_id: str) -> dict[str, Any]:
        """Restore a map and its nodes from a checkpoint."""
        return result(lambda: store.restore_snapshot(map_id, snapshot_id))

    @server.tool()
    def add_node(
        map_id: str,
        type: str,
        title: str,
        body: str = "",
        parent: str | None = None,
        edges: list[dict[str, str]] | None = None,
        draft: bool = True,
        tags: list[str] | None = None,
        color: str | None = None,
        icon: str | None = None,
    ) -> dict[str, Any]:
        """Add a draft node to a map with optional color/icon appearance."""
        return result(
            lambda: store.add_node(
                map_id, type, title, body, parent, edges, draft, tags, color, icon
            )
        )

    @server.tool()
    def update_node(
        node_id: str,
        title: str | None = None,
        body: str | None = None,
        type: str | None = None,
        status: str | None = None,
        pos: list[float] | None = None,
        rejected_reason: str | None = None,
        draft: bool | None = None,
        tags: list[str] | None = None,
        color: str | None = None,
        icon: str | None = None,
    ) -> dict[str, Any]:
        """Partially update a node, including optional color/icon appearance."""
        changes = {
            key: value
            for key, value in {
                "title": title,
                "body": body,
                "type": type,
                "status": status,
                "pos": pos,
                "rejected_reason": rejected_reason,
                "draft": draft,
                "tags": tags,
                "color": color,
                "icon": icon,
            }.items()
            if value is not None
        }
        return result(lambda: store.update_node(node_id, changes))

    @server.tool()
    def set_status(node_id: str, status: str, reason: str | None = None) -> dict[str, Any]:
        """Set node status, providing a reason when rejecting it."""
        return result(lambda: store.set_status(node_id, status, reason))

    @server.tool()
    def answer_question(node_id: str, answer: str) -> dict[str, Any]:
        """Append an answer and mark a question answered."""
        return result(lambda: store.answer_question(node_id, answer))

    @server.tool()
    def link_nodes(
        from_id: Annotated[str, Field(alias="from")],
        to: str,
        rel: str,
    ) -> dict[str, Any]:
        """Create a directed cross-link."""
        return result(lambda: store.link_nodes(from_id, to, rel))

    @server.tool()
    def unlink_nodes(
        from_id: Annotated[str, Field(alias="from")],
        to: str,
        rel: str,
    ) -> dict[str, Any]:
        """Remove a directed cross-link."""
        return result(lambda: store.unlink_nodes(from_id, to, rel))

    @server.tool()
    def move_node(node_id: str, new_parent: str) -> dict[str, Any]:
        """Reparent a node, rejecting cycles."""
        return result(lambda: store.move_node(node_id, new_parent))

    @server.tool()
    def delete_node(node_id: str) -> dict[str, str]:
        """Delete a childless node."""
        return result(lambda: store.delete_node(node_id))

    @server.tool()
    def set_map_status(map_id: str, status: str) -> dict[str, Any]:
        """Set map status."""
        return result(lambda: store.set_map_status(map_id, status))

    @server.tool()
    def set_map_outcome(map_id: str, outcome: str) -> dict[str, Any]:
        """Set the map's outcome note."""
        return result(lambda: store.update_map(map_id, {"outcome": outcome}))

    @server.tool()
    def compile_package(map_id: str) -> dict[str, Any]:
        """Compile a committed map's brief into packages/<map-id>.md."""
        return result(lambda: store.compile_package(map_id))

    @server.tool()
    def synthesize_map(
        map_id: str, node_ids: list[str] | None = None, style: str = "brief"
    ) -> str:
        """Synthesize selected map nodes into deterministic markdown."""
        return result(lambda: store.synthesize_map(map_id, node_ids, style))

    return server
