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

Measured again on Hermes v1.1.0 on 2026-12-24 (#5168, `docs/engine-probes/conversation-socket.md` section 24):

- The Engine writes a message it queues in the session at once, as a row marked `_queued_prompt` that stands before the
  running Turn's later rows and holds the words alone. When its Turn begins, an unmarked row at the end takes its place.
- Text messages that wait together are one row and one Turn, as read in the code above.
- Stop empties the queue and leaves the marked row in the session, marked for good.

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
   under its key (`again`). The server answers the Turn it started, marked `again`, and the page draws it from the
   session. A key it does not know it never sends: the first asking may still be on its way, or have been taken before a
   restart or before its memory of send keys (the process's own, kept ten minutes) let the key go, and no delay on the
   way can be ruled out. It refuses the message as unknown (`queueUnknown`): the Engine's socket carries no send key, and
   the same words in its session may be another device's, so nothing else can say either. The message is then neither sent nor
   dropped: it stays in the queue marked "Maybe sent", under a new send key, for its person to send again or delete,
   and the messages after it go on.
3. **A message with files or links, and a command, still go to the Engine at once**, which queues a message behind a
   running Turn itself. Those are drawn "It'll read this after the current reply", also after a reload and on every other
   page of the Conversation, until their Turn runs or a Stop lets them go. They are read from the Engine's own marked row
   (below), so gtmworks's server keeps nothing of them. The Engine holds that queue in memory: when it restarts they are
   lost and their rows retired, so the page that sent one keeps it, drawn as not sent, with Send again. The browser that
   sent one with files or links keeps its words and links and the names of its files, not their bytes, until it reads the
   row that took its place, a Stop or Delete (`app/conversation/waiting-kept.ts`), so one lost while no page was open is
   drawn as not sent when the Conversation is opened again; another device, or a browser whose storage was cleared, says
   nothing of it.
4. **Images and files can go into the running Turn with Steer** (#5168), so a correction with a picture does not have to
   wait as the messages of item 3 do. A link, a reference or a linked Conversation still goes as a message.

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
