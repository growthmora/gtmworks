"""A steer the running Turn has read, told to the chat's client.

The Engine says nothing on the chat socket as it puts a person's steered words into the Turn, so gtmworks takes a Step's
end as the sign (lib/engine/turns/steer.mjs). One taken after a tool's end and read before the model is asked again has no
Step after it: without this gtmworks waited for it as the next Turn, which never began, and gave the next message's reply
to it. Hermes's ``on_steer_drained`` hook says each read, before the model is asked (agent/interrupt_control.py).
"""
import sys

EVENT = "gtmworks.steer_read"


def read(session_id: str = "", **_kwargs) -> None:
    """Told on the open chat whose Agent is at work in this session; none in a process with no chat socket."""
    server = sys.modules.get("tui_gateway.server")
    if server is None or not session_id:
        return
    for sid, session in list(server._sessions.items()):
        if getattr(session.get("agent"), "session_id", None) == session_id:
            server._emit(EVENT, sid, {})
