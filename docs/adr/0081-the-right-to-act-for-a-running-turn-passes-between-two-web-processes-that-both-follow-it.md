---
status: accepted
date: 2026-12-23
---

# The right to act for a running Turn passes between two web processes that both follow it

Issue #4494 (spec #4489). The pages of an install are to be replaced while Agents work, so a new web process has to take over what the old one holds: the Turns on the Engines' sockets, the requests they wait on, and people's live connections. This record says how. The Updater uses it since #4495 ([ADR 0088](0088-the-pages-move-to-a-new-release-beside-the-ones-that-serve.md)).

## Context

- One web process holds one socket for each Engine and acts on it ([ADR 0046](0046-a-private-conversations-turns-run-on-the-engines-socket-and-gtmworks-holds-it.md)). A page process (`GTMWORKS_WEB_ROLE=page`) held none, and nothing moved the holding.
- What the pinned Engine does was run, not read ([conversation-socket](../engine-probes/conversation-socket.md), part 23): two sockets can be attached to one session and both get every event with the same number; a permission request that is open stays open when a second socket attaches and when the first one closes, is in the second's `open_requests`, and is resolved by one answer only. The Engine settles nothing about which of the two should act.
- The Engine keeps a session's last 512 events, so a long Turn's start cannot be read from it.
- What a process adds to a Turn is in its memory and nowhere else: the name its page follows it by, the send key that keeps a message sent again from running twice, when each Step began, who wrote a queued message, a retry scheduled for a rate limit's reset.

## Decision

1. **Following and acting are two things** (`lib/holding.mjs`). Any number of processes may follow a session; one acts: it sends, steers, stops, answers, sends a due retry, and declines what gtmworks does not take. A socket call that is not on the short list of reads is refused in a process that does not hold (`lib/engine/turns/socket.mjs`), so a method added later is an act until someone says otherwise.
2. **The new process asks, in three steps** (`lib/takeover.mjs`). It attaches its own sockets to the running sessions while the old one goes on (`warm`). It asks for the record (`give`): the old one lets nothing new begin, waits for the writes under way, stops acting and answers with what it holds in memory. It lays that down, asks the Engine what each session sent since, and says it has it (`took`). It acts only once the old one answered yes.
3. **The old one's yes is what moves the right to act.** It says yes only within 900 ms of giving; not told by then, it holds again and says no from then on. So a new process that dies before it is told changes nothing, and one that is late does not act.
4. **The old one goes on following.** It passes each request and socket on to the one that holds (`lib/holding-door.mjs`), whichever of the two the gateway reached, so a takeover and the gateway's routing need not happen at one moment. It takes back what it gave when nothing listens at the new one's address any more. One that is slow to answer may still be acting, so it is never taken for dead. A new process told to stop gives back first. Only the process that gave last may take back: before a third takes over, the first is told to stop waiting for that, or two would hold once the third is gone.
5. **The record passes once, between the two, and is stored nowhere** ([ADR 0033](0033-an-interface-and-a-gatekeeper-over-hermes.md)). It holds no key and no address of an Engine. A process given a record of another shape takes nothing, and the takeover is refused.
6. **A page is told, and connects again by itself.** Its live read ends with `{moved:true}` and its sockets close with 1012; it opens the next one at once and keeps what it has drawn until that one has caught up. Control of a Screen stays the person's: the Engine keeps the lease, and the new process keeps the place for them for 5 seconds.

## Considered options

- **Rebuild everything from the Engine**, as gtmworks does when it starts again. Rejected: a Turn past 512 events loses its first words, every Turn changes its name under the page that follows it, and a message sent again after a lost answer runs twice.
- **The old process closes its sockets first.** Rejected: nobody follows the Turns in between, and a new process that fails leaves nothing to go back to.
- **Who holds is a row in the database.** Rejected for now: it would settle the one case below, but each act would then depend on a second service's answer, or on a lease that can run out under a slow act.
- **The page asks again when it is refused.** Rejected: every place that writes would need its own retry, and a page opened before this change has none.

## Consequences

- A write waits while who holds is settled: at most 1.7 seconds, and 44 to 608 ms in the proofs (`tests/takeover.test.mjs`, `tests/takeover.spec.ts`). When a write takes longer than 800 ms, the takeover steps back and tries again.
- After a new process died, a retry it had scheduled is not sent: it may have been cancelled there. The page shows the limit with Try again, as after a restart.
- A holder that dies after the Engine took a message and before the page was answered is what it was with one process: the send's key went with it, and the page says the message was not sent. The person sees it in the Conversation before sending again.
- **Settled by #4495** (`lib/web-place.mjs`, `startsAs`: each process keeps what it is in a file of its container): a process that gave and is then started again by Docker starts as the holder, as its setting says, beside the one that took. The Updater must start it as a page process, or not at all.
