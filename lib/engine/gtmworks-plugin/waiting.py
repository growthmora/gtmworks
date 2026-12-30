"""Which messages of an Agent's Team chat wait for a person's answer now (#5081), so the Member whose message it is can be told
on the browsers they turned on, with nobody's page open.

The pinned Engine opens a question (`clarify`) or a Permission request (`approval`) on the session and tells its plugins, once
as it opens (`on_session_prompt`) and once as it closes, however it closed (`on_session_prompt_settled`,
gateway/session_prompt_hooks.py). A Bot Chat's Run does not say it: its record names no prompt of the Turn. So the plugin keeps,
for as long as a prompt is open, its id and the delivery of the message whose Turn asked it: the session's newest message that
came as one (`bot:<delivery_id>`, written as its Turn begins, so never one that still waits behind it), which is the delivery the
Run's own record names. gtmworks reads them beside the Runs it follows (lib/team-chat-told.mjs) and matches the two.

Nothing of a prompt's words is kept, and a prompt of a session that no such message began (a private Conversation, a Routine's
run) is not kept at all. A secret, a password and an App's sign-in are not asked here."""
from __future__ import annotations

import time

KINDS = ("clarify", "approval")
MARK = "bot:"
# A prompt the Engine lost as it restarted is never settled. No Turn waits longer than this.
LIFE = 86400
NEWEST = ("SELECT platform_message_id FROM messages WHERE session_id IN ({}) AND role = 'user' AND platform_message_id IS NOT NULL "
          "ORDER BY id DESC LIMIT 1")


def _db():
    from . import store
    db = store.opened()
    db.execute("CREATE TABLE IF NOT EXISTS open_prompts (prompt_id TEXT PRIMARY KEY, delivery TEXT NOT NULL, opened REAL NOT NULL)")
    return db


def _delivery(session_id: str) -> str | None:
    """The delivery the session's Turn answers, from the profile's own store; None when no such message began it."""
    from . import session_store
    held = session_store.acquire()
    try:
        # A session compacted in the middle of its Turn goes on in another one of its line.
        line = held.lineage(held.tip(session_id)) or [session_id]
        with held.reading() as conn:
            row = conn.execute(NEWEST.format(", ".join("?" * len(line))), line).fetchone()
    finally:
        session_store.release(held)
    found = str(row[0]) if row else ""
    return found[len(MARK):] if found.startswith(MARK) else None


def opened(session_id="", kind="", prompt_id="", **_kwargs) -> None:
    """The Engine asked a person something."""
    if kind not in KINDS or not prompt_id:
        return
    delivery = _delivery(str(session_id))
    if not delivery:
        return
    now = time.time()
    db = _db()
    try:
        with db:
            db.execute("DELETE FROM open_prompts WHERE opened <= ?", (now - LIFE,))
            db.execute("INSERT OR IGNORE INTO open_prompts VALUES (?, ?, ?)", (str(prompt_id), delivery, now))
    finally:
        db.close()


def settled(prompt_id="", **_kwargs) -> None:
    """It asks no more: answered, withdrawn, or its Turn ended."""
    db = _db()
    try:
        with db:
            db.execute("DELETE FROM open_prompts WHERE prompt_id = ?", (str(prompt_id),))
    finally:
        db.close()


def now() -> list[dict]:
    """What waits now in the profile whose scope is entered, oldest first."""
    db = _db()
    try:
        rows = db.execute("SELECT prompt_id, delivery FROM open_prompts WHERE opened > ? ORDER BY opened", (time.time() - LIFE,)).fetchall()
    finally:
        db.close()
    return [{"prompt": str(row[0]), "delivery": str(row[1])} for row in rows]


def register(ctx) -> None:
    ctx.register_hook("on_session_prompt", opened)
    ctx.register_hook("on_session_prompt_settled", settled)
