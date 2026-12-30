---
status: accepted
date: 2026-12-11
---

# One Conversation store orders every read, and an older answer never replaces a newer one

Numbering: written as ADR 0055, a number [the merge queue runs a fast gate](0055-the-merge-queue-runs-a-fast-gate-and-the-whole-suite-runs-after-the-merge.md) also held; renumbered 0063 by #3043. A mention of "ADR 0055" about the Conversation store or the order of reads, outside this repository, means this record.

From spec #2749 (flaky tests closed at their source), tickets #2754 and #2755, and Omar's word of 2026-12-11 to close each
shape of flaky fault where it is made. It respects
[ADR 0046](0046-a-private-conversations-turns-run-on-the-engines-socket-and-gtmworks-holds-it.md) (Turns run on the
Engine's socket, held by gtmworks's server; the page reads them from gtmworks) and
[ADR 0049](0049-the-queue-of-waiting-messages-is-held-in-the-persons-browser.md) (the queue of waiting messages is
the person's browser's, and is not a row of the Conversation).

> Amended on 2026-12-24 (#4455): the rule of point 5 is every screen's. A read of a screen's state is asked through `ask` or
> `take` of `lib/read-order.ts`, which numbers it, gives its answer to the screen only while no newer one is drawn, and drops
> it after a change; `useReads` (`app/settled.tsx`) also holds the region round it busy while a read is out, so the part that
> orders its reads says when it settled. `scripts/ordered-reads.mjs` (`./ci.sh tree`) names a read that reaches a screen any
> other way. The Conversation's store and the apps' list keep rules of their own over the same numbers. The Team chat, which
> the consequences below left where it was, reads through it too.

## Context

A Conversation page asks for the same Conversation's state in several reads that the Engine and the network may answer
in any order: the newest page, an older page a scroll asks for, the catch-up read a Turn's end or a returning tab asks
for, the live Steps, and the title the sidebar's poll reads. Before this decision each hook and component that received
an answer decided for itself whether it replaced what was drawn, and the last answer to land won. That is the shape
behind about 27 of the 76 flaky issues the spec counted (#2211, #2208, #1228, #1699 and the Settings › Apps read of
#2634), each fixed one test at a time, and each fix a rule of its own inside one hook.

## Decision

1. **One Conversation store holds what a Conversation's reads give.** The page makes one store per Conversation
   (`app/conversation/conversation-store.ts`); its view is the page's rows, whether they were read, whether a refresh
   failed, whether an older page is out, and the title. A hook or component reads that view and asks the store to take an
   answer. None merges a Conversation's rows itself, and none keeps a second copy of them.
2. **Read order, not wall clock.** Each read takes the next number from the store when it is asked for, never when it
   lands, and its answer carries it. The store gives the answers these rules, whatever order they land in:
   - The newest page replaces only what an older read drew. An answer from a read older than the newest page already
     drawn never replaces its rows. It is compared with them, and when the Engine holds something the page lacks, the
     read is asked again, so a late answer is the newer snapshot only if a newer read says so.
   - An older page (the page before the oldest drawn) adds only the rows the window drawn does not hold, and never
     removes one. A newest page that lands after an older page keeps the older rows, and a question a person scrolled
     back to stays (#2211).
   - While an older page is out, a newest page that cannot be joined to the window drawn does not take the window; the
     read is asked again once the scroll's read has landed (#2208).
   - A cut (`/undo`, a retry, an edit) fences every read numbered before it: their answers are dropped, whichever
     lands, and the cut owes the next newest read, which is the whole of what is drawn.
   - The title is the newest answer that holds one. An answer that does not hold the session yet, as the sidebar's list
     does not for a chat just started, never replaces a title the store already holds (#1228).
   - A read the page does not start itself, the sidebar's list that carries the title, takes its number as its answer arrives,
     since the poll that asked for it is not the Conversation's: it is the newest by arrival, and the rule above for a list
     that does not hold the session still keeps the title.
   - A failed read says nothing of the session: it never replaces rows and is never the read a live view waits for.
3. **Live frames apply on top of the newest page and a page read never removes them.** A Turn's live view is not a row
   of the session. It is let go only once the read the Turn's end asked for, which takes its number from the store,
   has been drawn (`useEngineRun`'s `ended`), so the reply is neither drawn twice nor lost.
4. **A Turn is named before its send leaves the page (#2755).** The page already makes a key for each send. The server keeps it
   beside the Turn it starts on the socket (`chat.keys`, `lib/engine/turns/send.mjs`), puts it on every event of that Turn
   and so on every line the live read relays for it (`lib/conversation-live.mjs`), and lets it go with the Turn's end. It is
   never shown and never sent to the Engine, whose socket carries no key. The key map is let go with the Turn's end; the key
   stays on the Turn's events for as long as the holder keeps them for readers who come back (the last two Turns), and nowhere
   else. A Regenerate or edit and a command's Turn carry it as a message's does. The store files a Turn's frames by that key
   (`lib/turn-filing.ts`): the Steps, the end and the Engine's row join the send in whatever order they and the send's
   answer arrive, so an end that comes before its send's answer waits for the send instead of being dropped (the shape of
   #1759 and #1795). A frame that names no key is filed under its Turn's name and joins the send once the answer names the
   Turn. The queue of ADR 0049 and its "Maybe sent" keep their own use of the same key.
5. **The same rule for any read the page does not own.** Settings › Apps (`app/company-apps-read.ts`) reads a Company's
   apps through the same primitive, `lib/read-order.ts`: one read of the list per open, shared by every part of the
   page that shows the apps (the Shell's button, the sheet, Settings), and an app's test answer replaces the app's state
   only when no test asked after it has already answered (closes #2634). The Kanban board's orchestration settings
   (`app/board-orchestration.tsx`) and its archived list (`app/board-archive.tsx` `ArchivedList`) follow it too (#2984): a
   read takes its number when it is asked for, a change of a setting is a cut (`fence`) that drops every read asked before
   it, and the archived list's "Show more" never puts an older list back over the list read again after a restore.
6. **The store keeps nothing Hermes keeps.** It is in the person's browser's memory, and the last read of each of the
   ten last Conversations stays in the tab's `sessionStorage` as before. It stores nothing in gtmworks's database (ADR
   0033), and the queue of ADR 0049 is not in it.

## Considered options

- **A wall-clock stamp on each answer.** Rejected: two clocks (the browser's and the server's) need not agree, and a
  read asked later can still be answered first by an Engine that is slow for one session; the number of the asking is
  the order the page intended.
- **Cancel every read but the newest.** Rejected: an older page and the catch-up read are different questions, not
  the same one asked twice, and aborting a read the Engine has already begun spends its work for nothing.
- **Keep the rules in each hook and test them in the browser spec.** The status quo, which fixed one flaky test at a
  time and let the next screen make the same fault.

## Consequences

- A new read of a Conversation takes a number from the store and hands its answer to it, so it cannot race the others
  by construction; a rule about which answer wins is written once and tested through the store's interface, answers fed
  out of order.
- `docs/conversation-code.md` names the store and its rows file; the browser specs stay the highest seam.
- The Team chat and the Plan board's own state are not moved by this (spec #2749's Out of Scope).
