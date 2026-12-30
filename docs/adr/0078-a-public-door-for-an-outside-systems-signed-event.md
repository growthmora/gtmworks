---
status: accepted
date: 2026-12-23
---

# A public door for an outside system's signed event

Items 9 and 10 were amended on 2026-12-26 (#5330): a webhook's power is chosen for that webhook.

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
9. **Each webhook has one of two powers, chosen when it is made by the Administrator who asks for it** (#5330).
   - **Read and answer:** web search, page reading, image analysis and the question tool, pinned for every Agent in the managed configuration. It is what a webhook has when none is recorded: every one made before #5330, and every one made on the Agent's page.
   - **Full:** what a Routine of that Agent has, its Apps included. It is written as Hermes's own `toolsets` on that one route, which replaces the managed list for that route alone. It names no App, so an App connected later is there too.
   - **Why the default differs by who wrote the event.** An event our own systems write (a payment, a deployment) holds words we chose, so [ADR 0020](0020-full-power-first-limits-only-after-a-real-problem.md) holds and the main Agent proposes full. An event that carries a customer's or a stranger's words puts them in the prompt, so it proposes read and answer; an Administrator may still open it to full by asking. The main Agent must say which power when it makes one: a call that names none is refused.
   - **An event never carries a person's request.** In a full Run the team's tools still refuse, as they do in any turn an Administrator's own message did not start ([ADR 0085](0085-the-right-to-the-team-tools-is-the-messages-never-the-chats.md)), and the rule on publishing and spending holds. A second fixed line of the prompt says so.
10. **A webhook starts a Run itself, or hands its events to a Routine of the same Agent** (`cron_job` on the route).
   - `batch` is always set with a Routine, so events that come while it runs wait for its next run and none is dropped. Hermes answers those `queued`, which the door reports as handed to a Routine.
   - The Routine's own tools hold, so handing events to one that exists needs full power.
   - A result for the Agent's Team chat takes this path always: Hermes skips a direct route whose `deliver` is `bot-chat` (measured, W6 of `docs/engine-probes/webhook-power.md`). The plugin then makes a Routine for that webhook alone, which only its events start and which goes with it. The same is done for more than one Skill, since a direct Run loads one.
   - A result in the Team chat starts a turn there, which the Agent answers with all a chat has, and its words come from the event. So that turn keeps the webhook's power (`lib/engine/gtmworks-plugin/webhook_turns.py`): after one that only reads, the web, images and an answer; after a full one, all but planning work and writing to people elsewhere. Without this an event could have a read-only webhook's Agent use the terminal (measured, C13 of `docs/engine-probes/webhook-chat.md`).
11. **The main Agent manages webhooks from the chat** (`lib/engine/gtmworks-plugin/webhook_tool.py`): make, list, change, switch off and on, test, delete, for itself or any Agent of the team, by the right of ADR 0085. A change keeps the address and the secret. A test sends a signed event through the listener and does the real work. A deletion happens only in a later turn, after the same Administrator's yes.
12. **The secret never enters the chat.** The tool answers the address and an id. The control under the reply gives an Administrator of that Company the secret once, within the hour (`webhook_secrets.py`, `/api/webhook-secret`). The plugin keeps a digest beside the id, never the secret, and each copy is in the Activity log.
   - **It may go into a Vercel project instead** (#5331, `lib/engine/gtmworks-plugin/vercel_env.py`), when an Administrator asks and names the project, the variable and the environment. The plugin reads it inside the Engine and sends it through the Vercel App the main Agent has connected, to Vercel's own address alone. Production, and a variable that is there already, wait for the same Administrator's yes in a later turn. The Agent is told how it ended in gtmworks's words, never Vercel's, which may repeat the value.
   - The Engine's log can hold what a call of an App sends (measured, `docs/engine-probes/secret-argument.md`), so the plugin sends it only behind a guard (`secret_call.py`), and does not send what the guard cannot hold back.
13. **The Activity log has one line for each event taken:** the Agent, the webhook's name, and whether a Run started or a Routine was handed the event.

## What stays true and is worth knowing

- **A repeat.** A Run is admitted in the Agent profile's own ledger, which has no hour: the same event sent after an Engine restart was still answered as a duplicate. It is forgotten only when that Run's session is deleted. Since Hermes v1.1.0 (#4864) what is signed makes an event the same one (`gateway/platforms/webhook.py`, `_SIGNED_DELIVERY_IDS`): the delivery id of Svix and Standard Webhooks, the time and the body of V2, and the body alone of GitHub. So a V2 sender that tries again with a new time starts a second Run, whatever its `X-Request-ID` says: it must send the same request again, within the five minutes its time lives. Hermes's hour is the memory of a webhook that hands its events to a Routine, kept on the disk since v1.1.0: after an hour a repeat fires the Routine again.
- **Events that wait for a Routine.** With `batch` (item 10), three events within two seconds are all told to its run. They wait in the Engine's memory. When the Engine stops by itself, as in an update, the waiting events' run is started as it stops. When it is killed, they are lost, though their senders were answered 202; a sender that sends the same event again has it taken (W14 and W15).
- **An event that holds words Hermes's scanner reads as an order** stops the whole batch it came in: that run is refused and the Routine shows the error (W13). The next event starts a new one.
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
