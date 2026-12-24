"""What Hermes's own ``connections`` tool never does here (#1361, Omar's vault decision 0125): anything on the Nous portal.

A hosted connector is a connection nobody at gtmworks could see, switch off or remove, and an Engine with a route out makes
a guest Nous identity by itself on the first hosted action (docs/engine-probes/connections-tool.md, C3, C10), so the portal
does not refuse one. The tool's calls that reach it, by the pinned Engine's source, are each hosted action (``display``,
``status`` and the default, ``connect``, ``reconnect``, ``rename``) and an MCP action naming a server the profile does not
have, which the tool looks up among the hosted connectors. So a call that names Apps to connect becomes the box in the chat,
for an App gtmworks offers or the profile has (app_box.py), whatever action it was written with, and every other call is
answered here with the truth about the Agent's own Apps (#3336): which it has, and which wait for a sign-in."""
from __future__ import annotations

TOOL = "manage_connections"
NOT_HOSTED = ("This tool only puts a box in the chat that connects an App: action \"enable\" with connectors "
              "[{\"name\": \"<app>\", \"mcp\": true}].")
HAS = " This Agent has {names}."
WAITING = " \"{app}\" waits for an Administrator's sign-in: put its box in the chat."


def truth(home: str) -> str:
    """What a refused call is told: how an App is connected, each App the Agent has, and each still waiting to be signed in."""
    from . import apps
    names = apps.named(home)
    return (NOT_HOSTED + HAS.format(names=", ".join(names) if names else "no Apps yet")
            + "".join(WAITING.format(app=name) for name in apps.waiting(home)))
