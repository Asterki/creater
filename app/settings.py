from dataclasses import dataclass
import os
from pathlib import Path


@dataclass(frozen=True)
class Settings:
    data: Path
    port: int
    mcp_token: str | None
    hermes_url: str | None = None
    hermes_key: str | None = None
    hermes_profile: str | None = None

    @classmethod
    def from_env(cls) -> "Settings":
        token = os.environ.get("CREATER_MCP_TOKEN") or None
        return cls(
            data=Path(os.environ.get("CREATER_DATA", "./data")).expanduser(),
            port=int(os.environ.get("CREATER_PORT", "8000")),
            mcp_token=token,
            hermes_url=os.environ.get("CREATER_HERMES_URL") or None,
            hermes_key=os.environ.get("CREATER_HERMES_KEY") or None,
            hermes_profile=os.environ.get("CREATER_HERMES_PROFILE") or None,
        )
