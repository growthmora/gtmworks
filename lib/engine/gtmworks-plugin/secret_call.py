"""A secret sent to an App and kept out of the Engine's own log (#5331).

``ctx.call_mcp`` keeps no argument, but the Engine's log can: an App that repeats the value in a log notification or in an
HTTP refusal, or the MCP library at DEBUG, which prints each message it sends (docs/engine-probes/secret-argument.md, which
runs this module on the pinned Engine). Two things hold it back:

- the Engine's own store of exact values its log never writes (agent/redact_vault_values.py), kept in memory only. The value
  stays there after the call, for a line that comes late;
- a filter on what writes the log, for a value the Engine or the library cut before it is logged, which that store no longer
  recognises. It is on the root logger's handlers, not on the loggers known to print an App's words: the pinned Engine has
  several, and a line of one nobody listed would pass.

A value neither can hold back is not sent.
"""
from __future__ import annotations

import contextlib
import contextvars
import logging
import re
import threading

# As Hermes makes a webhook's (secrets.token_urlsafe(32)): nothing a log, JSON or an address would write in another form, and random.
# Words somebody chose are refused, as their pieces are in lines that have nothing to do with them: more than half of
# a random one's characters are capitals and digits, and fewer than eleven of 43 come once in about 100,000.
RANDOM = re.compile(r"^(?=(?:[^A-Z0-9]*[A-Z0-9]){11})[A-Za-z0-9_-]{40,200}$")
# The library's logger that prints an answer it cannot read, in the text of an exception.
LIBRARY = "mcp.client.streamable_http"
# So few of its characters in a row are the value's, not chance.
PIECE = 5
# Values remembered for a late line, as many as the Engine's own store holds for a profile.
MOST = 64
WITHHELD = "gtmworks: a line was left out, as it could hold part of a secret sent to an App"


class Unsafe(Exception):
    """The value could reach the log, so it was not sent."""


class _Cut(logging.Filter):
    """Leaves a piece of a sent value out of a line: the App's words when they hold one, and the text of an exception. While a
    call runs, the library's DEBUG lines are left out whole: they are the messages themselves, other values an App lists included."""

    def __init__(self):
        super().__init__()
        self._guard, self._pieces, self._running = threading.Lock(), {}, 0

    @contextlib.contextmanager
    def sending(self, value: str):
        with self._guard:
            self._pieces.pop(value, None)
            self._pieces[value] = {value[at:at + PIECE] for at in range(len(value) - PIECE + 1)}
            while len(self._pieces) > MOST:
                del self._pieces[next(iter(self._pieces))]
            self._running += 1
        try:
            yield
        finally:
            with self._guard:
                self._running -= 1

    def _holds(self, text: str) -> bool:
        with self._guard:
            known = list(self._pieces.values())
        return any(piece in text for pieces in known for piece in pieces)

    def filter(self, record: logging.LogRecord) -> bool:
        try:
            if self._holds(record.getMessage()) or self._running and record.name == LIBRARY and record.levelno <= logging.DEBUG:
                record.msg, record.args = WITHHELD, ()
            if (record.exc_info or record.exc_text) and (
                    self._running and record.name == LIBRARY
                    or self._holds(record.exc_text or logging.Formatter().formatException(record.exc_info))):
                record.exc_info = record.exc_text = None
        except Exception:  # noqa: BLE001 - a line that cannot be read is not written as it is
            record.msg, record.args, record.exc_info, record.exc_text = WITHHELD, (), None, None
        return True


_cut = _Cut()


def _hold_back(value: str) -> bool:
    """The value given to the Engine's store, and whether that now keeps it out of a line."""
    from agent.redact_vault_values import redact_registered_vault_values, register_vault_redaction_value
    register_vault_redaction_value(value)
    return value not in redact_registered_vault_values(f"a {value} b")


def call(call_mcp, server: str, tool: str, arguments: dict, value: str, seconds: float) -> dict:
    """``call_mcp`` with ``value`` somewhere in ``arguments``, or perhaps in the answer; Unsafe, with nothing sent, when the log
    could show it."""
    try:
        # A line is written under the home of whoever logs it: this profile's, or the Engine's own for the App's connection
        # and for a profile made since the Engine started, which a context with nothing set is in.
        safe = bool(RANDOM.match(value)) and _hold_back(value) and contextvars.Context().run(_hold_back, value)
        writers = logging.getLogger().handlers
        for writer in writers:
            writer.addFilter(_cut)
    except Exception as error:  # noqa: BLE001 - whatever is missing, nothing is sent
        raise Unsafe(type(error).__name__) from None
    if not safe or not writers:
        raise Unsafe("value")
    with _cut.sending(value):
        return call_mcp(server, tool, arguments, seconds)
