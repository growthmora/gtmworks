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
4. **Limits before the Engine is asked:** 60 requests a minute from one address and 600 for one webhook, counted in the web server's memory. Hermes then takes 30 signed events a minute for a webhook.
5. **An event the Engine did not take is never reported as taken:** 503 with `Retry-After`, whether the Engine is down, updating or refused the admission.
6. **The listener is the install's to switch on:** the managed configuration (`scripts/engine-managed.yml`) turns it on for every Engine and binds it to the install network's address alone, so the work sandbox does not reach it.
7. **gtmworks's plugin keeps Hermes's two files in step** (`lib/engine/gtmworks-plugin/webhooks.py`, home 2 of [ADR 0039](0039-a-new-feature-lives-in-one-of-three-homes.md)). The Agent's own file is the record and the listener's holds a copy of the whole route, both written by Hermes's own function. The copy carries a mark, and a route in the listener's file without it, such as one Hermes's own command made, is never changed or taken out. Since v1.1.0 Hermes holds each new route to one kind of sender, its own signature with Standard Webhooks', and GitHub's is refused; the module takes that default off (#4864), so every scheme of item 2 is taken as on older routes, and a kind a person named with Hermes's own command stays. The module goes when Hermes admits a bound route by itself. gtmworks's database holds nothing of a webhook.
8. **The prompt starts with a fixed line** that says an outside system's words follow and are data. It is longer than the 80 characters of a message Hermes writes to its log, so an event is not in one.
   Hermes writes the event under it cut at 4,000 characters, with each letter that is not English as six, and says neither, so
   the plugin puts the event in whole and in its own letters (`webhooks.py` `whole`, Hermes's `pre_gateway_dispatch` hook), up to
   50,000 characters, and says so when it is cut there. An event handed to a Routine (item 10) does not pass that hook: its
   prompt says that it is cut.
9. **A Run started by an event reads and answers, and no more:** web search, page reading, image analysis and the question tool, pinned for every Agent in the managed configuration. A stranger's words are in its prompt. This is a limit set before a problem, which [ADR 0020](0020-full-power-first-limits-only-after-a-real-problem.md) avoids: Hermes ships its own default narrow, and Hermes's answer on #4203 settled it that way, with item 10 as the way to full tools. Left unnamed, Hermes would add every App of the Agent's and this plugin's toolset.
10. **Work that needs Apps or the board goes to a Routine:** a webhook made with Hermes's own `hermes -p <profile> webhook subscribe <name> --cron-job <Routine>` hands its event to that Routine, which has a Routine's tools. The door passes it as any other. Whoever makes it chooses those tools for that one webhook; the page cannot, since Hermes's management route has no such field.
11. **The Activity log has one line for each event taken:** the Agent, the webhook's name, and whether a Run started or a Routine was handed the event.

## What stays true and is worth knowing

- **A repeat.** A Run is admitted in the Agent profile's own ledger, which has no hour: the same event sent after an Engine restart was still answered as a duplicate. It is forgotten only when that Run's session is deleted. Since Hermes v1.1.0 (#4864) what is signed makes an event the same one (`gateway/platforms/webhook.py`, `_SIGNED_DELIVERY_IDS`): the delivery id of Svix and Standard Webhooks, the time and the body of V2, and the body alone of GitHub. So a V2 sender that tries again with a new time starts a second Run, whatever its `X-Request-ID` says: it must send the same request again, within the five minutes its time lives. Hermes's hour is the memory of a webhook that hands its events to a Routine, kept on the disk since v1.1.0: after an hour a repeat fires the Routine again.
- **An event for a Routine that is already running is lost.** Hermes answers 202 before the Routine runs, and when the last event's run has not ended it logs "already being fired" and drops the new one (`tools/cronjob_tools.py`, `execute_job_for_event`). Seen on the pinned Engine with two events two seconds apart. The door cannot see it, so the Activity log says such an event was passed on, never that a Run started. A webhook whose every event counts must not use this until that changes.
- **A caught request.** Svix and Standard Webhooks sign the delivery id, so a caught one cannot be sent again as new. V2 and GitHub do not, and since Hermes v1.1.0 another id on a caught one changes nothing: it is the same event by its time and body, or by its body.
- **What is logged.** Hermes logs an event's name (its `type` field or GitHub's header) and its delivery id, with the webhook's name. Nothing else of it.

## Considered options

- **Publish the Engine's port, or pass its paths through the gateway.** Rejected: the listener also answers `/health` and every inbound platform of a profile, and its answers say which part of a request was wrong.
- **Check the signature in gtmworks.** Rejected: it would hold the secret, a second copy of what Hermes keeps.
- **An id that the door remembers.** Rejected: Hermes remembers it, for longer.
- **Hermes's static routes in the root profile's `config.yaml`.** Rejected: they are read at the gateway's start, so each new webhook would restart it under every Run.
- **Hermes's own console command, `webhook subscribe --route-profile`.** Rejected: it writes one of the two files, and refuses a prompt that holds `<`, `>`, `|` or `;`.

## Consequences

- A webhook made before this was never reachable. It keeps its secret and starts to work the first time its Agent's page is opened.
- A change made with Hermes's own command reaches the listener when the Agent's Tools page is next opened. Until then a webhook deleted that way still answers. After that first opening, the command knows the webhook by its full name, `<profile>-<name>`.
- An install whose gateway file is older works as before: the web server holds every limit itself.
- A proxy in front of an install must not write its own `X-Request-ID` over a sender's (`docs/install.md`).
