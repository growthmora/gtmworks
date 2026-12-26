"""The one time a new webhook's secret is copied from the chat it was made in (#5330, ADR 0078).

The main Agent makes the webhook, and Hermes keeps its secret in the Agent's own ``webhook_subscriptions.json``. The secret is
in no answer of a tool, so it is in no message, no log and no act: what the answer names is a row here, in the plugin's own
data of the main Agent's profile, which says which webhook may still have its secret copied and holds no secret. gtmworks's
server asks for it by that row's id when an Administrator of the Company presses the control under the reply
(dashboard/plugin_api.py). The row is used before the secret is read, in one write, so two presses at once give it to one.

A row holds a digest of the secret it was made for, so a webhook deleted and made again under its name is not answered by the
old one's control.
"""
from __future__ import annotations

import hashlib
import time
import uuid

LIFE = 3600


def _db():
    from . import store
    db = store.opened()
    db.execute("CREATE TABLE IF NOT EXISTS webhook_secret_copies (id TEXT PRIMARY KEY, profile TEXT NOT NULL, webhook TEXT NOT NULL, "
               "digest TEXT NOT NULL, made REAL NOT NULL, used REAL)")
    return db


def _digest(secret: str) -> str:
    return hashlib.sha256(secret.encode()).hexdigest()


def offer(profile: str, webhook: str, secret: str) -> str:
    """The id by which this webhook's secret may be copied, once, for an hour."""
    copy, now = uuid.uuid4().hex, time.time()
    db = _db()
    try:
        with db:
            db.execute("DELETE FROM webhook_secret_copies WHERE made <= ?", (now - LIFE,))
            db.execute("INSERT INTO webhook_secret_copies VALUES (?, ?, ?, ?, ?, NULL)", (copy, profile, webhook, _digest(secret), now))
    finally:
        db.close()
    return copy


def waits(copy: str) -> bool:
    """Whether the secret may still be copied by this id."""
    db = _db()
    try:
        return db.execute("SELECT 1 FROM webhook_secret_copies WHERE id = ? AND used IS NULL AND made > ?",
                          (str(copy), time.time() - LIFE)).fetchone() is not None
    finally:
        db.close()


def take(copy: str, routes, kept=None) -> dict | None:
    """The secret, once: ``{"profile", "webhook", "secret"}``, or None when it was copied already, its hour is over, or its
    webhook is gone. ``routes(profile)`` reads the profile's webhooks whole (webhooks.held);
    ``kept(profile, webhook)`` writes down that it was copied, before it is given."""
    now = time.time()
    db = _db()
    try:
        with db:
            if db.execute("UPDATE webhook_secret_copies SET used = ? WHERE id = ? AND used IS NULL AND made > ?",
                          (now, str(copy), now - LIFE)).rowcount != 1:
                return None
        profile, webhook, digest = db.execute("SELECT profile, webhook, digest FROM webhook_secret_copies WHERE id = ?",
                                              (str(copy),)).fetchone()
    finally:
        db.close()
    secret = (routes(profile).get(webhook) or {}).get("secret")
    if not isinstance(secret, str) or _digest(secret) != digest:
        return None
    if kept:
        kept(profile, webhook)
    return {"profile": profile, "webhook": webhook, "secret": secret}
