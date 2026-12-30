"""Which side jobs' chosen models their Providers refuse, while another model does the work (#5481), so Settings can say so.

A side job (`auxiliary.<job>`: summing up a long Conversation, naming one, reading a picture) whose Provider refuses it is
handed by the pinned Engine to its fallback, and nobody is told: its usage rows name the model that answered and never the one
asked. It does tell its plugins of every attempt (`post_auxiliary_call`, agent/auxiliary_hooks.py), with the reason its own
classifier gives a failure. So the plugin keeps, for each side job of a profile, the choice that was refused and the model that
did the work instead, until the chosen model works or another one is chosen.

Only a refusal is kept: a Provider that is slow, busy or out of quota for now is not one. No word of the error, the request or
the answer is kept."""
from __future__ import annotations

import time

# The Engine's own reasons (agent/error_classifier.py FailoverReason) that say the Provider will not serve this model here.
REFUSED = frozenset({"auth", "auth_permanent", "billing", "region_blocked", "upstream_blocked", "model_not_found",
                     "model_entitlement", "provider_policy_blocked"})


def _db():
    from . import store
    db = store.opened()
    db.execute("CREATE TABLE IF NOT EXISTS side_job_refusals (job TEXT PRIMARY KEY, provider TEXT NOT NULL, model TEXT NOT NULL, "
               "sent_to TEXT NOT NULL, refused REAL NOT NULL, served TEXT)")
    return db


def _chosen(job: str) -> tuple[str, str]:
    """The provider and model the profile's config names for a side job; both empty when the Engine chooses."""
    from hermes_cli.config import load_config_readonly
    jobs = (load_config_readonly() or {}).get("auxiliary")
    block = jobs.get(job) if isinstance(jobs, dict) else None
    if not isinstance(block, dict):
        return "", ""
    provider, model = (str(block.get(key) or "").strip() for key in ("provider", "model"))
    return ("" if provider.lower() == "auto" else provider), ("" if model.lower() == "auto" else model)


def _same(one: str, other: str) -> bool:
    """Whether two names are one model: the Engine sends some without their maker, or with dashes for dots."""
    return one.rsplit("/", 1)[-1].replace(".", "-").lower() == other.rsplit("/", 1)[-1].replace(".", "-").lower()


def attempted(aux_task="", provider="", model="", outcome="", error_class="", retry_count=0, **_kwargs) -> None:
    """The Engine asked a Provider for a side job, and this is how it went."""
    job, model = str(aux_task or ""), str(model or "")
    refused = outcome == "failed" and error_class in REFUSED
    if not job or not model or not (refused or outcome == "success"):
        return
    chosen = _chosen(job)
    if not any(chosen):
        return
    provider = str(provider or "").lower()
    own = not chosen[1] or _same(model, chosen[1])
    if refused:
        # A fallback that is refused too is no choice of the Company's. The first attempt is the chosen Provider's, under
        # whatever name the Engine gives it (`openai` goes out as `custom`).
        if not own or (retry_count and provider != chosen[0].lower()):
            return
        changes = [("INSERT INTO side_job_refusals VALUES (?, ?, ?, ?, ?, NULL) ON CONFLICT (job) DO UPDATE SET "
                    "served = CASE WHEN provider = excluded.provider AND model = excluded.model THEN served END, "
                    "provider = excluded.provider, model = excluded.model, sent_to = excluded.sent_to, refused = excluded.refused",
                    (job, *chosen, provider, time.time()))]
    else:
        changes = [("UPDATE side_job_refusals SET served = ? WHERE job = ? AND provider = ? AND model = ?", (model, job, *chosen))]
        if own:
            # The Provider that refused takes it now, or another of its accounts did. The same model of another one is no such thing.
            changes.append(("DELETE FROM side_job_refusals WHERE job = ? AND sent_to = ?", (job, provider)))
    db = _db()
    try:
        with db:
            for change in changes:
                db.execute(*change)
    finally:
        db.close()


def now() -> list[dict]:
    """The refused choices of the profile whose scope is entered that it still holds, each with the model that did the work."""
    db = _db()
    try:
        rows = db.execute("SELECT job, provider, model, served FROM side_job_refusals WHERE served IS NOT NULL ORDER BY job").fetchall()
    finally:
        db.close()
    return [{"job": str(job), "provider": str(provider), "model": str(model), "served": str(served)}
            for job, provider, model, served in rows if _chosen(str(job)) == (provider, model)]


def register(ctx) -> None:
    ctx.register_hook("post_auxiliary_call", attempted)
