"""The root profile's subscription accounts, for Settings › Providers (#4163).

Each `oauth` entry of the root's credential pool that gtmworks lists as an account (`ownSubscription`,
lib/engine/providers.mjs) is answered with its entry id, the email it is signed in with (or null) and whether the Engine's
one provider-wide usage slot belongs to it.

The email:
- ChatGPT: decoded from the access token the Engine already holds, without a network call. Only the profile claim's
  `email` (else the token's `email`) leaves this module, never a token, a preview or another claim.
- Claude: the token carries no email, so Anthropic's own profile route answers it for the same token, once per token
  owner. The answer is kept in the plugin's own data of the root profile (`plugins/plugin_storage.py`), never in
  gtmworks's database (ADR 0033). A failed or slow answer is null, is not kept, and is asked again on a later visit.

Usage: the Engine keeps a one-account provider's usage in one slot named by the provider
(`agent/account_usage_cache.py` `_key(provider)`). For ChatGPT the snapshot carries the identity it was fetched with, so
this module compares it with the entry's identity. For Claude it carries none, so this module remembers the entry id the
slot was last seen with; a different entry id makes it not this account's. When the slot is not the account's (or is
missing), the Engine's own read-only fetch for that account is started in the background, writing the provider slot, so
the new account's own usage lands without waiting out the old account's refresh throttle."""
from __future__ import annotations

import base64
import contextlib
import contextvars
import hashlib
import json
import re
import threading
import time

NAME = "gtmworks"
PROVIDERS = ("openai-codex", "anthropic")
ACCOUNT = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
EMAIL = re.compile(r"^[^\s@]+@[^\s@]+$")
EMAIL_MAX = 320
CLAUDE_PROFILE_URL = "https://api.anthropic.com/api/oauth/profile"
# A Claude answer slower than this is null and is asked again on a later visit; the list never waits longer than this.
EMAIL_TIMEOUT = 1.0
REFRESH_AFTER_S = 120.0

_LOCK = threading.Lock()
_last_try: dict[tuple[str, str], float] = {}


def clean_email(value):
    if not isinstance(value, str):
        return None
    email = value.strip()
    if not email or len(email) > EMAIL_MAX or not EMAIL.fullmatch(email):
        return None
    return email


def _jwt_claims(token):
    if not isinstance(token, str) or token.count(".") != 2:
        return {}
    payload = token.split(".")[1]
    payload += "=" * ((4 - len(payload) % 4) % 4)
    try:
        raw = base64.urlsafe_b64decode(payload.encode("utf-8"))
        claims = json.loads(raw.decode("utf-8"))
    except Exception:  # noqa: BLE001 - a token that is no JWT carries no claim
        return {}
    return claims if isinstance(claims, dict) else {}


def codex_email(token):
    """The ChatGPT account's email from its access token's claims, never any other claim."""
    claims = _jwt_claims(token)
    profile = claims.get("https://api.openai.com/profile")
    email = profile.get("email") if isinstance(profile, dict) else None
    if not isinstance(email, str) or not email.strip():
        email = claims.get("email")
    return clean_email(email)


def _claude_profile_get(token):
    headers = {
        "Authorization": f"Bearer {token}",
        "Accept": "application/json",
        "anthropic-beta": "oauth-2025-04-20",
        "User-Agent": "claude-code/2.1.0",
    }
    try:
        import httpx
    except Exception:  # noqa: BLE001 - the Engine ships httpx; urllib is a fallback for a bare test
        httpx = None
    if httpx is not None:
        try:
            with httpx.Client(timeout=EMAIL_TIMEOUT) as client:
                response = client.get(CLAUDE_PROFILE_URL, headers=headers)
            if response.status_code != 200:
                return None
            return response.json()
        except Exception:  # noqa: BLE001 - refused, timed out or unreadable is unknown
            return None
    import urllib.request

    request = urllib.request.Request(CLAUDE_PROFILE_URL, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=EMAIL_TIMEOUT) as response:
            if response.status != 200:
                return None
            return json.loads(response.read().decode("utf-8"))
    except Exception:  # noqa: BLE001 - refused, timed out or unreadable is unknown
        return None


def claude_email(token, get=None):
    """Anthropic's own profile route's `account.email` for this token, or None."""
    if not isinstance(token, str) or not token.strip():
        return None
    try:
        payload = (get or _claude_profile_get)(token)
    except Exception:  # noqa: BLE001 - a refused or slow answer is null
        return None
    if isinstance(payload, dict):
        account = payload.get("account")
        payload = account.get("email") if isinstance(account, dict) else None
    return clean_email(payload)


def token_fingerprint(token):
    return hashlib.sha256(str(token).encode("utf-8")).hexdigest()


def _emails(entries, *, get=None, cache=None, timeout=EMAIL_TIMEOUT):
    """Each entry's email, or None. Claude's answers are asked together, bounded by `timeout`."""
    out = {}
    pending: dict[str, tuple[str, list[str]]] = {}
    for entry in entries:
        provider, account, token = entry["provider"], entry["account"], entry.get("token") or ""
        if provider == "openai-codex":
            out[account] = codex_email(token)
        elif provider == "anthropic":
            if not token:
                out[account] = None
                continue
            fingerprint = token_fingerprint(token)
            cached = cache.get(fingerprint) if cache else None
            if cached:
                out[account] = cached
            else:
                pending.setdefault(fingerprint, (token, []))[1].append(account)
        else:
            out[account] = None
    if not pending:
        return out
    results: dict[str, str] = {}

    def ask(fingerprint, token):
        email = claude_email(token, get)
        if email:
            results[fingerprint] = email

    threads = []
    for fingerprint, (token, accounts) in pending.items():
        thread = threading.Thread(target=ask, args=(fingerprint, token), daemon=True)
        thread.start()
        threads.append((thread, fingerprint, accounts))
    deadline = time.monotonic() + max(0.0, float(timeout))
    for thread, _, _ in threads:
        thread.join(max(0.0, deadline - time.monotonic()))
    for thread, fingerprint, accounts in threads:
        email = results.get(fingerprint) if not thread.is_alive() else None
        if email and cache:
            try:
                cache.set(fingerprint, email)
            except Exception:  # noqa: BLE001 - a cache that cannot be written keeps the list drawn
                pass
        for account in accounts:
            out[account] = email
    return out


def _ownership(entries, snapshots, *, cache=None, refresh=None):
    """Whether the Engine's one provider-wide usage slot belongs to each listed account: True, False or None when the
    provider has several accounts (its model list carries per-account usage instead) or no slot has been read yet."""
    by_provider: dict[str, list[dict]] = {}
    for entry in entries:
        by_provider.setdefault(entry["provider"], []).append(entry)
    out = {}
    for provider, rows in by_provider.items():
        if len(rows) != 1:
            for row in rows:
                out[row["account"]] = None
            continue
        row = rows[0]
        account = row["account"]
        snapshot = snapshots.get(provider)
        if snapshot is None:
            out[account] = None
            if refresh:
                refresh(row)
            continue
        identity = snapshot.get("identity")
        if identity:
            own = bool(row.get("identity")) and identity == row.get("identity")
            if not own and refresh:
                refresh(row)
            out[account] = own
            continue
        # No trusted identity (Claude, or a ChatGPT token without one): the entry the slot was last seen with is the
        # only account it can be shown for. A snapshot whose fetched_at changed is a fresh read for the current account.
        stamp = snapshot.get("fetched_at") or ""
        kept = cache.get_usage(provider) if cache else None
        if kept and kept[1] == stamp:
            own = kept[0] == account
            if not own and refresh:
                refresh(row)
            out[account] = own
        else:
            if cache:
                try:
                    cache.set_usage(provider, account, stamp)
                except Exception:  # noqa: BLE001 - a cache that cannot be written never hides the list
                    pass
            out[account] = True
    return out


def answer(entries, snapshots, *, get=None, cache=None, refresh=None, timeout=EMAIL_TIMEOUT):
    """The route's answer for the listed accounts: provider, entry id, email and usage ownership, nothing else."""
    emails = _emails(entries, get=get, cache=cache, timeout=timeout)
    ownership = _ownership(entries, snapshots, cache=cache, refresh=refresh)
    return {"accounts": [
        {"provider": entry["provider"], "account": entry["account"], "email": emails.get(entry["account"]),
         "usage": ownership.get(entry["account"])}
        for entry in entries]}


@contextlib.contextmanager
def _root_scope():
    """The root profile's home and secret scope, even when this route was asked for a Company's shared space."""
    try:
        from hermes_cli.web_server_profiles import _config_profile_scope
    except Exception:  # noqa: BLE001 - a test of this module alone has no profile scope
        yield
        return
    with _config_profile_scope("default"):
        yield


class _EmailCache:
    """Claude's answers kept in the root profile's plugin data, keyed by the token's fingerprint (never the token)."""

    def _db(self):
        from plugins.plugin_storage import plugin_db
        db = plugin_db(NAME)
        db.execute("CREATE TABLE IF NOT EXISTS subscription_emails (fingerprint TEXT PRIMARY KEY, email TEXT NOT NULL, "
                   "at REAL NOT NULL)")
        return db

    def get(self, fingerprint):
        try:
            with _root_scope():
                db = self._db()
                try:
                    row = db.execute("SELECT email FROM subscription_emails WHERE fingerprint = ?", (fingerprint,)).fetchone()
                finally:
                    db.close()
            return clean_email(row[0]) if row else None
        except Exception:  # noqa: BLE001 - an unread cache is an unknown email
            return None

    def set(self, fingerprint, email):
        try:
            with _root_scope():
                db = self._db()
                try:
                    with db:
                        db.execute("INSERT OR REPLACE INTO subscription_emails (fingerprint, email, at) VALUES (?, ?, ?)",
                                   (fingerprint, email, time.time()))
                finally:
                    db.close()
        except Exception:  # noqa: BLE001 - a cache that cannot be written keeps the answer for this visit
            pass


class _UsageCache:
    """Which entry id the legacy usage slot of this profile was last seen with, in the profile's own plugin data."""

    def _db(self):
        from plugins.plugin_storage import plugin_db
        db = plugin_db(NAME)
        db.execute("CREATE TABLE IF NOT EXISTS subscription_usage (provider TEXT PRIMARY KEY, entry_id TEXT NOT NULL, "
                   "fetched_at TEXT NOT NULL)")
        return db

    def get_usage(self, provider):
        try:
            db = self._db()
            try:
                row = db.execute("SELECT entry_id, fetched_at FROM subscription_usage WHERE provider = ?", (provider,)).fetchone()
            finally:
                db.close()
            return (row[0], row[1]) if row else None
        except Exception:  # noqa: BLE001 - an unread record is no association
            return None

    def set_usage(self, provider, entry_id, fetched_at):
        try:
            db = self._db()
            try:
                with db:
                    db.execute("INSERT OR REPLACE INTO subscription_usage (provider, entry_id, fetched_at) VALUES (?, ?, ?)",
                               (provider, entry_id, fetched_at))
            finally:
                db.close()
        except Exception:  # noqa: BLE001 - a record that cannot be written is associated again next visit
            pass


def _own_subscription(entry, index):
    source = getattr(entry, "source", None)
    identifier = getattr(entry, "id", None)
    return (getattr(entry, "auth_type", None) == "oauth"
            and isinstance(source, str) and not source.startswith("env:") and source != "claude_code"
            and isinstance(identifier, str) and bool(ACCOUNT.fullmatch(identifier)) and index > 0)


def _root_entries():
    from agent.credential_pool import load_pool

    entries = []
    for provider in PROVIDERS:
        try:
            pool = load_pool(provider)
            listed = list(pool.entries())
        except Exception:  # noqa: BLE001 - an unread provider contributes no accounts
            continue
        for index, entry in enumerate(listed, start=1):
            if not _own_subscription(entry, index):
                continue
            try:
                from agent.account_usage_cache import _identity_id_for
                identity = _identity_id_for(provider, entry)
            except Exception:  # noqa: BLE001 - no identity leaves the association fallback
                identity = None
            try:
                token = str(entry.runtime_api_key or "")
            except Exception:  # noqa: BLE001
                token = str(getattr(entry, "access_token", "") or "")
            try:
                base_url = getattr(entry, "runtime_base_url", None)
            except Exception:  # noqa: BLE001
                base_url = None
            entries.append({"provider": provider, "account": entry.id, "token": token, "identity": identity,
                            "base_url": base_url})
    return entries


def _snapshot(provider):
    try:
        from agent.account_usage_cache import cached_account_usage
        snapshot = cached_account_usage(provider)
    except Exception:  # noqa: BLE001 - an unread slot is no snapshot
        return None
    if snapshot is None:
        return None
    fetched = getattr(snapshot, "fetched_at", None)
    try:
        stamp = fetched.isoformat() if hasattr(fetched, "isoformat") else str(fetched or "")
    except Exception:  # noqa: BLE001
        stamp = ""
    return {"identity": getattr(snapshot, "identity", None), "fetched_at": stamp}


def _refresh(entry):
    """Start the Engine's own read-only fetch for this account, writing the provider-wide slot the model list reads."""
    provider, identity = entry["provider"], entry.get("identity") or entry["account"]
    key = None
    release = None
    try:
        from agent.account_usage_cache import _claim_refresh, _key, _release_refresh
        key = _key(provider, identity)
        if not _claim_refresh(key, time.monotonic()):
            return
        release = _release_refresh
    except Exception:  # noqa: BLE001 - fallback throttle when the Engine's cache helpers cannot be imported
        with _LOCK:
            now = time.monotonic()
            at = _last_try.get((provider, identity))
            if at is not None and now - at < REFRESH_AFTER_S:
                return
            _last_try[(provider, identity)] = now

    def work():
        try:
            from agent.account_usage import fetch_account_usage
            base_url = entry.get("base_url")
            if provider == "openai-codex":
                try:
                    from hermes_cli.auth_codex import _codex_pool_route_base_url
                    base_url = _codex_pool_route_base_url(base_url)
                except Exception:  # noqa: BLE001 - the entry's own address stands
                    pass
            fetch_account_usage(provider, base_url=base_url, api_key=entry.get("token"), read_only=True)
        except Exception:  # noqa: BLE001 - a failed background read leaves the usage unknown
            pass
        finally:
            if release and key is not None:
                try:
                    release(key)
                except Exception:  # noqa: BLE001
                    pass

    try:
        context = contextvars.copy_context()
        threading.Thread(target=context.run, args=(work,), daemon=True, name="gtmworks-account-usage").start()
    except Exception:  # noqa: BLE001
        if release and key is not None:
            try:
                release(key)
            except Exception:  # noqa: BLE001
                pass


def accounts():
    """The root profile's listed subscription accounts, read in the current profile's cache scope for usage."""
    with _root_scope():
        entries = _root_entries()
    snapshots = {provider: _snapshot(provider) for provider in PROVIDERS}
    return answer(entries, snapshots, cache=_CombinedCache(_EmailCache(), _UsageCache()), refresh=_refresh)


class _CombinedCache:
    def __init__(self, emails, usage):
        self._emails = emails
        self._usage = usage

    def get(self, fingerprint):
        return self._emails.get(fingerprint)

    def set(self, fingerprint, email):
        return self._emails.set(fingerprint, email)

    def get_usage(self, provider):
        return self._usage.get_usage(provider)

    def set_usage(self, provider, entry_id, fetched_at):
        return self._usage.set_usage(provider, entry_id, fetched_at)
