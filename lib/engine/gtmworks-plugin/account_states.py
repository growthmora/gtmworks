"""What each AI account a profile runs on can do now, for the alert that the Agents stopped (#4438).

Read from the profile's own credential pool, which lists the root's subscription accounts where the profile holds none of
its own, so it is what a Run of that profile would find. The Engine's pool route (GET /api/credentials/pool) gives an
entry's last mark alone, which does not say enough to tell a person:

- a mark `exhausted` stays after its time, until the next Run clears it. An account is out only while the Engine itself
  would not use it (`_exhausted_until`: the reset its provider named, else a short bench for a passing throttle), but for a
  balance that is spent with no reset named: the Engine only tries that one again to see, so it is out until a Run clears it;
- `exhausted` covers a used-up quota and a refused key or sign-in (401) alike: they are told apart here;
- the first ChatGPT account signed in is taken out of the pool the moment its sign-in is refused for good
  (agent/credential_pool.py `_quarantine_sources`), so it never reads as dead: the provider's own state keeps
  `last_auth_error` with no token left, which is answered here as an account with no id, `signed_out`.

Only a provider, an entry id, the kind, one of STATES and the models an entry is cooled for leave this module: never a
label, a token, a preview or an error's text."""
from __future__ import annotations

import time

# `unknown`: the provider's pool could not be read, which is not the same as a provider with no account.
WORKING, QUOTA, SIGNED_OUT, KEY_REFUSED, UNKNOWN = STATES = ("working", "quota", "signed_out", "key_refused", "unknown")
# The subscriptions gtmworks lists (lib/subscription-providers.mjs), read even when the profile's store names none.
SUBSCRIPTIONS = ("openai-codex", "anthropic")
# A model bench this long is not a quota: the plan lacks the model (credential_pool_model_cooldowns.py
# MODEL_ENTITLEMENT_BENCH_SECONDS, a year; its limit_state leaves out the same).
ENTITLEMENT = 365 * 24 * 60 * 60 / 2


def state_of(entry, now, until, sole):
    """One pool entry's state. `until` is the Engine's own reading of when an exhausted entry may be used again, in epoch
    seconds or None; `sole`: the provider has no other entry, which the Engine benches for a shorter time."""
    status = getattr(entry, "last_status", None)
    refused = KEY_REFUSED if getattr(entry, "auth_type", None) == "api_key" else SIGNED_OUT
    if status == "dead":
        return refused
    if status != "exhausted":
        return WORKING
    if getattr(entry, "last_error_code", None) == 401:
        return refused
    spent = getattr(entry, "last_error_code", None) == 402 or getattr(entry, "failure_reason", None) == "billing"
    if spent and not getattr(entry, "last_error_reset_at", None):
        return QUOTA
    back = until(entry, sole_credential=sole)
    return QUOTA if back is not None and now < back else WORKING


def cooled_of(entry, now):
    """The models this entry may not serve until a cooldown of their own ends."""
    held = getattr(entry, "model_cooldowns", None) or {}
    return sorted(model for model, until in held.items()
                  if isinstance(until, (int, float)) and now < until < now + ENTITLEMENT)


def lost_sign_in(state):
    """Whether a provider's kept state says its sign-in was refused for good and none took its place."""
    if not isinstance(state, dict):
        return False
    error, tokens = state.get("last_auth_error"), state.get("tokens")
    held = tokens if isinstance(tokens, dict) else state
    return (isinstance(error, dict) and error.get("relogin_required") is True
            and not held.get("access_token") and not held.get("refresh_token"))


def answer(pools, lost, until, now=None):
    """The route's answer: every entry of `pools` (provider to its entries in the pool's order, or None for a pool that
    could not be read) and each provider of `lost`."""
    now = time.time() if now is None else now
    rows = [{"provider": provider, "account": entry.id, "kind": "key" if entry.auth_type == "api_key" else "subscription",
             "state": state_of(entry, now, until, len(entries) == 1), "cooled": cooled_of(entry, now)}
            for provider, entries in pools.items() for entry in entries or []]
    rows += [{"provider": provider, "account": None, "kind": "subscription", "state": state, "cooled": []}
             for state, providers in ((SIGNED_OUT, lost), (UNKNOWN, [name for name, entries in pools.items() if entries is None]))
             for provider in providers]
    return {"accounts": rows}


def read(profile):
    """The states of `profile`'s accounts, read under the Engine's own scope for it."""
    from agent.credential_pool import _exhausted_until, load_pool
    from hermes_cli.auth import _load_auth_store, _load_provider_state, read_credential_pool
    from hermes_cli.web_server_profiles import _config_profile_scope

    def entries_of(provider):
        try:
            return load_pool(provider).entries()
        except Exception:  # noqa: BLE001 - one provider's pool that cannot be loaded leaves the others answered
            return None

    with _config_profile_scope(profile):
        pools = {provider: entries_of(provider) for provider in sorted({*read_credential_pool(), *SUBSCRIPTIONS})}
        store = _load_auth_store()
        lost = [provider for provider in SUBSCRIPTIONS if lost_sign_in(_load_provider_state(store, provider))]
    return answer(pools, lost, _exhausted_until)
