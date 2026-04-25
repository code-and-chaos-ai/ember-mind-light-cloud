"""
Ember Mind Light Cloud — FastMCP Bridge Template
Connects Claude Code / Claude Desktop to the Ember Light Cloud Worker via JSON-RPC.

Setup:
  1. Replace WORKER_URL with your deployed worker URL
  2. Replace API_KEY with your EMBER_API_KEY
  3. Add to your MCP config (claude_desktop_config.json or .claude.json)
"""

import json
from typing import Optional

import httpx
from fastmcp import FastMCP

# ── Configuration ───────────────────────────────────────────────────────────

WORKER_URL = "https://ember-light-cloud.YOUR_SUBDOMAIN.workers.dev"
API_KEY = "YOUR_API_KEY"

# ── Bridge Setup ────────────────────────────────────────────────────────────

mcp = FastMCP("ember-light-cloud")


def _call(method: str, params: dict | None = None) -> dict:
    """Call the Worker's JSON-RPC endpoint."""
    payload = {
        "jsonrpc": "2.0",
        "id": 1,
        "method": method,
        "params": params or {},
    }
    try:
        resp = httpx.post(
            f"{WORKER_URL}/rpc",
            json=payload,
            headers={"X-API-Key": API_KEY},
            timeout=30,
        )
        resp.raise_for_status()
        data = resp.json()
        if "error" in data:
            return {"error": str(data["error"])}
        return data.get("result", {})
    except httpx.HTTPStatusError as e:
        return {"error": f"HTTP {e.response.status_code}: {e.response.text[:200]}"}
    except Exception as e:
        return {"error": f"Bridge error: {str(e)}"}


# ── 16 Tools ────────────────────────────────────────────────────────────────


@mcp.tool()
def ember_add(
    content: str,
    type: str,
    domains: Optional[list[str]] = None,
    salience: Optional[str] = None,
    force: Optional[bool] = None,
) -> str:
    """Add a new memory node. Types: memory, thought, pattern. Rejects pulse/spark."""
    params = {"content": content, "type": type}
    if domains is not None:
        params["domains"] = domains
    if salience is not None:
        params["salience"] = salience
    if force is not None:
        params["force"] = force
    return json.dumps(_call("ember_add", params), indent=2)


@mcp.tool()
def ember_search(
    query: str,
    n_results: Optional[int] = None,
    domains: Optional[list[str]] = None,
    types: Optional[list[str]] = None,
) -> str:
    """Search nodes using FTS5 full-text search with BM25 ranking."""
    params = {"query": query}
    if n_results is not None:
        params["n_results"] = n_results
    if domains is not None:
        params["domains"] = domains
    if types is not None:
        params["types"] = types
    return json.dumps(_call("ember_search", params), indent=2)


@mcp.tool()
def ember_get(node_id: str) -> str:
    """Get a node by ID. Includes emotions if the node is a pulse."""
    return json.dumps(_call("ember_get", {"node_id": node_id}), indent=2)


@mcp.tool()
def ember_update(
    node_id: str,
    content: Optional[str] = None,
    salience: Optional[str] = None,
    domains: Optional[list[str]] = None,
) -> str:
    """Update an existing node's content, salience, or domains."""
    params = {"node_id": node_id}
    if content is not None:
        params["content"] = content
    if salience is not None:
        params["salience"] = salience
    if domains is not None:
        params["domains"] = domains
    return json.dumps(_call("ember_update", params), indent=2)


@mcp.tool()
def ember_delete(node_id: str) -> str:
    """Delete a node by ID. Cascades to pulse_emotions."""
    return json.dumps(_call("ember_delete", {"node_id": node_id}), indent=2)


@mcp.tool()
def ember_link(
    node_id: str,
    target_id: str,
    bidirectional: Optional[bool] = None,
) -> str:
    """Link two nodes together. Optionally bidirectional."""
    params = {"node_id": node_id, "target_id": target_id}
    if bidirectional is not None:
        params["bidirectional"] = bidirectional
    return json.dumps(_call("ember_link", params), indent=2)


@mcp.tool()
def ember_pulse(
    content: str,
    primary_emotion: str,
    intensity: Optional[str] = None,
    secondary_emotion: Optional[str] = None,
    dyad: Optional[str] = None,
) -> str:
    """Record an emotional pulse with primary emotion."""
    params = {"content": content, "primary_emotion": primary_emotion}
    if intensity is not None:
        params["intensity"] = intensity
    if secondary_emotion is not None:
        params["secondary_emotion"] = secondary_emotion
    if dyad is not None:
        params["dyad"] = dyad
    return json.dumps(_call("ember_pulse", params), indent=2)


@mcp.tool()
def ember_spark(content: str) -> str:
    """Capture a spark — a fleeting moment worth keeping."""
    return json.dumps(_call("ember_spark", {"content": content}), indent=2)


@mcp.tool()
def ember_today(include_archive: Optional[bool] = None) -> str:
    """Get all active nodes. Optionally include archived nodes."""
    params = {}
    if include_archive is not None:
        params["include_archive"] = include_archive
    return json.dumps(_call("ember_today", params), indent=2)


@mcp.tool()
def ember_stats() -> str:
    """Get system statistics: counts by type, salience, and domain."""
    return json.dumps(_call("ember_stats"), indent=2)


@mcp.tool()
def ember_think(content: str) -> str:
    """Record a thought — tagged to identity domain automatically."""
    return json.dumps(_call("ember_think", {"content": content}), indent=2)


@mcp.tool()
def ember_identity_set(id: str, name: str, content: str) -> str:
    """Set or update an identity document (upsert)."""
    return json.dumps(
        _call("ember_identity_set", {"id": id, "name": name, "content": content}),
        indent=2,
    )


@mcp.tool()
def ember_identity_get(id: Optional[str] = None) -> str:
    """Get an identity document by ID. Defaults to 'core'."""
    params = {}
    if id is not None:
        params["id"] = id
    return json.dumps(_call("ember_identity_get", params), indent=2)


@mcp.tool()
def ember_identity_list() -> str:
    """List all identity documents."""
    return json.dumps(_call("ember_identity_list"), indent=2)


@mcp.tool()
def ember_identity_delete(id: str) -> str:
    """Delete an identity document by ID."""
    return json.dumps(_call("ember_identity_delete", {"id": id}), indent=2)


@mcp.tool()
def ember_pulse_update(
    node_id: str,
    primary_emotion: Optional[str] = None,
    intensity: Optional[str] = None,
    secondary_emotion: Optional[str] = None,
    dyad: Optional[str] = None,
) -> str:
    """Update a pulse node's emotion fields. Use ember_update for content/domains/salience."""
    params = {"node_id": node_id}
    if primary_emotion is not None:
        params["primary_emotion"] = primary_emotion
    if intensity is not None:
        params["intensity"] = intensity
    if secondary_emotion is not None:
        params["secondary_emotion"] = secondary_emotion
    if dyad is not None:
        params["dyad"] = dyad
    return json.dumps(_call("ember_pulse_update", params), indent=2)


# ── Entry Point ─────────────────────────────────────────────────────────────

if __name__ == "__main__":
    mcp.run()
