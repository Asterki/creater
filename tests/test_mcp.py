import asyncio
import json

from mcp.shared.memory import create_connected_server_and_client_session

from app.mcp_server import build_mcp
from app.store import Store


def test_fastmcp_client_tools_and_shared_store(tmp_path):
    store = Store(tmp_path / "mcp-data")
    server = build_mcp(store)

    async def exercise():
        async with create_connected_server_and_client_session(server._mcp_server) as client:
            tools = await client.list_tools()
            names = {tool.name for tool in tools.tools}
            assert {
                "list_maps", "get_map", "get_node", "get_subtree", "search_nodes", "get_graveyard",
                "create_map", "add_node", "update_node", "set_status", "answer_question", "link_nodes",
                "unlink_nodes", "move_node", "delete_node", "set_map_status",
            } <= names
            created = await client.call_tool("create_map", {"title": "MCP Map", "seed": "seed"})
            map_data = json.loads(created.content[0].text)
            center = await client.call_tool(
                "add_node", {"map_id": map_data["id"], "type": "idea", "title": "MCP Map", "parent": None}
            )
            center_data = json.loads(center.content[0].text)
            assert center_data["draft"] is True
            child_result = await client.call_tool(
                "add_node",
                {"map_id": map_data["id"], "type": "concept", "title": "Child", "parent": center_data["id"]},
            )
            child = json.loads(child_result.content[0].text)
            linked = await client.call_tool(
                "link_nodes", {"from": center_data["id"], "to": child["id"], "rel": "supports"}
            )
            assert json.loads(linked.content[0].text)["edges"] == [{"to": child["id"], "rel": "supports"}]
            unlinked = await client.call_tool(
                "unlink_nodes", {"from": center_data["id"], "to": child["id"], "rel": "supports"}
            )
            assert json.loads(unlinked.content[0].text)["edges"] == []
            fetched = await client.call_tool("get_node", {"node_id": center_data["id"]})
            assert json.loads(fetched.content[0].text)["id"] == center_data["id"]
            status = await client.call_tool(
                "set_map_status", {"map_id": map_data["id"], "status": "parked"}
            )
            assert json.loads(status.content[0].text)["status"] == "parked"

    asyncio.run(exercise())
    store.git.flush()
