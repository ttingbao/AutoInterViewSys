from __future__ import annotations

from typing import Any

import httpx
from mcp.server.fastmcp import FastMCP

from backend.app.core.config import get_settings

settings = get_settings()
mcp = FastMCP("auto-interview-mcp")


@mcp.tool()
async def run_e2e_flow(request: dict[str, Any] | None = None) -> dict[str, Any]:
    payload = request or {}
    async with httpx.AsyncClient(timeout=240.0) as client:
        response = await client.post(
            f"{settings.backend_base_url}/api/testing/run-e2e-flow",
            json=payload,
        )
        response.raise_for_status()
        return response.json()


def main() -> None:
    mcp.run()


if __name__ == "__main__":
    main()
