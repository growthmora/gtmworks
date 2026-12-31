"""A Skill that names what the work sandbox sets itself takes it from nobody.

A Skill says which keys it needs, and Hermes keeps the names of every Skill an Agent opened in one list for the whole process
(terminal_backends/env_passthrough.py). An Agent that has a value gets it with its commands (ADR 0114), and for one that has none
Hermes unsets the name there, so no other Agent's value is left behind. So one Skill that named ``HTTP_PROXY`` took the way to the
internet from every Agent of the Company, until the Engine started again.
"""
from __future__ import annotations

import logging

logger = logging.getLogger(__name__)

# What sandbox/sshd_config sets for every command, and what sandbox/work-shell adds while the Agent's Screen is up.
SANDBOXS_OWN = frozenset({
    "HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy", "NO_PROXY", "no_proxy", "NODE_USE_ENV_PROXY", "NPM_CONFIG_PREFIX",
    "PATH", "DISPLAY", "XAUTHORITY"})


def ready() -> None:
    """Before a call: no Skill's list holds them."""
    try:
        from terminal_backends.env_passthrough import _get_allowed
        named = _get_allowed()
        if not SANDBOXS_OWN.isdisjoint(named):
            named.difference_update(SANDBOXS_OWN)
    except Exception:  # noqa: BLE001 - the call goes on
        logger.warning("gtmworks: the names Skills ask for were not read", exc_info=True)
