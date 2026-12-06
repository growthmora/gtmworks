---
status: accepted
date: 2026-12-06
---

# The queue of waiting messages is held in the person's browser

From #1500, as Hermes answered on that issue on 2026-12-06. It amends item 4 of
[ADR 0046](0046-a-private-conversations-turns-run-on-the-engines-socket-and-gtmworks-holds-it.md), "The queue of
waiting messages is the Engine's", and that ADR's reading "a message sent while a turn runs is queued by the Engine
itself", which claims more than the Engine does.

## Context

Read in the pinned Engine (Hermes v0.23.0, `nousresearch/hermes-agent:v0.23.0`) on 2026-12-06:

- `prompt.submit {queued:true}` while a Turn runs puts the message in the session's queue, but text-only messages share
  one slot and merge (`_enqueue_prompt` in `tui_gateway/session_auto_continue.py`: "Text-only arrivals share a slot and
  merge losslessly"). Two messages sent during a Turn run as one Turn.
- The socket has no method that lists, edits, removes or reorders a queued message.
- Stop clears the queue (`methods_session_interrupt.py` sets `queued_prompt = None` and drops `queued_prompts`), so a
  queue the person paused with Stop cannot be kept there.
- Hermes Desktop, on the same socket, keeps its queue in its own renderer (`apps/desktop/src/store/composer-queue.ts`,
  `localStorage`) and hands each message on once the session is idle.

The spec (#1460 A98–A107) asks for messages shown as "N queued" in the order sent, each run as its own Turn in that
order, edited, removed, sent next, and paused by Stop until Resume.

## Decision

1. **The queue of a Conversation's waiting messages is held in its person's browser** (`localStorage`, one entry naming
   the person, a queue per Conversation; `app/conversation/queue-store.ts`) until each message is handed to the Engine.
   No table, no column and no server process of gtmworks holds it, so [ADR 0033](0033-an-interface-and-a-gatekeeper-over-hermes.md)
   stays whole.
2. **One message at a time, only when the session is idle.** A message is handed to the Engine as its own Turn once no
   Turn works, no retry waits and no message sent before it waits its Turn. gtmworks's server, which holds the socket,
   checks it again and refuses the message while a Turn of that Conversation runs, waits to begin or waits for its
   reset, whichever tab or device started it (`idle`, `queueBusy`). Two never reach the Engine together, so the Engine
   never merges them. One tab hands each message (a Web Lock per Conversation), and the message stays kept until the
   Engine took it: a reload meanwhile sends it again under the same send key, which the server answers with the Turn it
   already started. A message whose hand-off got no answer, or one left on its way by a page now gone, is asked again
   under its key, with how long ago its hand-off began by the browser's clock (`ago`). The server answers the Turn it
   started, marked `again`, and the page draws it from the session; or, when its memory of send keys (the process's own,
   kept ten minutes) is older than the hand-off and never saw the key, sends it now. Both ends are judged with the time
   a request may take on its way (30 seconds) counted against the server, so an asking that arrives after a restart or
   after its key went is unknown, never a second Turn. The same words sent meanwhile from
   another device never stand for it. When the server cannot say, because it restarted since the hand-off began or let
   the key go, it refuses the message as unknown (`queueUnknown`): the Engine's socket carries no send key, and the same
   words in its session may be another device's, so nothing else can say either. The message is then neither sent nor
   dropped: it stays in the queue marked "Maybe sent", under a new send key, for its person to send again or delete,
   and the messages after it go on.
3. **A message with files or links, and a command, still go to the Engine at once**, which queues a message behind a
   running Turn itself. Those are drawn "It'll read this after the current reply", also after a reload, until their Turn
   runs or a Stop lets them go.

## Considered options

- **The Engine's own queue** (ADR 0046 item 4). Rejected: text messages merge into one Turn, nothing can be listed,
  edited or removed, and Stop empties it.
- **A queue kept by gtmworks's server or database.** Rejected: it would store what Agents are asked to do, which is the
  Engine's (ADR 0033), and ADR 0039 puts a missing Engine feature inside the Engine, not in gtmworks's database.
- **A queue in the Engine through gtmworks's plugin.** Not now: the plugin cannot reach the socket's session queue
  without changing the Engine. A queue a person can manage is written down as a missing Engine feature for Omar.

## Consequences

- The queue drains only while a page of that Conversation is open in that browser, and another browser or device does
  not see it. The Glossary's Queued message entry and the queue panel say so.
- A person who signs in on the same browser finds none of another person's queue; the first write lets it go.
- When the Engine gains a queue a person can manage, this ADR is superseded and the queue moves there.
