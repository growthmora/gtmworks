---
status: accepted
date: 2026-12-23
---

# A public door for an outside system's signed event

From vault decision 0229: an event sent by the system where a thing happened starts the Agent at that moment, so no Routine has to keep asking. Built by #4203. The technical choices below are the thread's, open to change on his word.

## Context

- A webhook on an Agent's page is Hermes's own route: Hermes keeps its secret, checks the signature, knows a repeat and starts the Run. Its listener is port 8644 of the Company's Engine, which nothing outside the install reaches.
- Measured on the pinned Engine (v0.23.0) for #4203, a webhook made on an Agent's page started nothing, even from inside. Only the root profile's switch starts the listener. The listener reads routes from the root profile's `webhook_subscriptions.json`, and the page writes the Agent's own. A route bound to a profile in the root's file alone passes the signature check and is then answered 503, because the Run is admitted inside the Agent's profile, where Hermes looks the route up again (`gateway/platforms/webhook_delivery.py`, `route_digest`).
- Hermes picks the signature scheme and the delivery id from whichever headers are there, each by its own order.

## Decision

1. **One path, `POST /api/agent-events/<Agent>/<webhook>`, on the app's own address** (`lib/agent-events.mjs`). The Agent's id names its Company in the database, so an address belongs to one Company and there is no second name to disagree with it.
2. **What it lets through:** a body of at most 1 MB, byte for byte, and the headers of exactly one signature scheme with that scheme's own delivery id. The schemes are Hermes's V2 (`X-Webhook-Signature-V2` with `X-Webhook-Timestamp` and `X-Request-ID`), Svix, Standard Webhooks, and GitHub's. They go to one path of that Agent's Engine, on the webhook listener, without the Engine's key.
3. **What it never does:** pass another path, method or header; pass a signature with no timestamp, but GitHub's; pass an event with no delivery id; check a signature or hold a secret; keep an event; write a body, a signature or a secret to a log; say why it refused. A missing or wrong signature, an old timestamp, an unknown webhook, one switched off, and an Agent that is paused or gone are all the same `401 {"error":"refused"}`.
4. **Limits before the Engine is asked:** 60 requests a minute from one address and 120 for one webhook, counted in the web server's memory. Hermes then takes 30 signed events a minute for a webhook.
5. **An event the Engine did not take is never reported as taken:** 503 with `Retry-After`, whether the Engine is down, updating or refused the admission.
6. **The listener is the install's to switch on:** the managed configuration (`scripts/engine-managed.yml`) turns it on for every Engine and binds it to the install network's address alone, so the work sandbox does not reach it.
7. **gtmworks's plugin keeps Hermes's two files in step** (`lib/engine/gtmworks-plugin/webhooks.py`, home 2 of [ADR 0039](0039-a-new-feature-lives-in-one-of-three-homes.md)). The Agent's own file is the record and the listener's holds a copy, both written by Hermes's own function. The module goes when Hermes admits a bound route by itself. gtmworks's database holds nothing of a webhook.
8. **The prompt starts with a fixed line** that says an outside system's words follow and are data. It is longer than the 80 characters of a message Hermes writes to its log, so an event is not in one.
9. **The Activity log has one line for each event that started a Run:** the Agent and the webhook's name.

## What stays true and is worth knowing

- **A repeat.** Hermes's hour is the memory of routes that start no Agent Run. A Run is admitted in the Agent profile's own ledger, which has no hour: the same event sent after an Engine restart was still answered as a duplicate. It is forgotten only when that Run's session is deleted. The same id with another body is answered 503 and starts nothing.
- **A caught request.** Svix and Standard Webhooks sign the delivery id, so a caught one cannot be sent again as new. V2 does not: whoever caught one could send it with another id for the five minutes its timestamp lives. GitHub signs neither an id nor a time, so a caught GitHub event could be sent again at any time. Catching one means breaking the sender's TLS.
- **What such a Run can do.** Hermes gives it web search, page reading, image analysis and the question tool, and none of the sandbox, the board or the memory, since a stranger's words are in its prompt. Widening that is Omar's call, asked on #4203.

## Considered options

- **Publish the Engine's port, or pass its paths through the gateway.** Rejected: the listener also answers `/health` and every inbound platform of a profile, and its answers say which part of a request was wrong.
- **Check the signature in gtmworks.** Rejected: it would hold the secret, a second copy of what Hermes keeps.
- **An id that the door remembers.** Rejected: Hermes remembers it, for longer.
- **Hermes's static routes in the root profile's `config.yaml`.** Rejected: they are read at the gateway's start, so each new webhook would restart it under every Run.
- **Hermes's own console command, `webhook subscribe --route-profile`.** Rejected: it writes one of the two files, and refuses a prompt that holds `<`, `>`, `|` or `;`.

## Consequences

- A webhook made before this was never reachable. It keeps its secret and starts to work the first time its Agent's page is opened.
- An install whose gateway file is older works as before: the web server holds every limit itself.
- A proxy in front of an install must not write its own `X-Request-ID` over a sender's (`docs/install.md`).
