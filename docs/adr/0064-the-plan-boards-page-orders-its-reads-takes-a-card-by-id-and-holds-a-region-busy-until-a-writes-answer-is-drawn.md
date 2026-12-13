---
status: accepted
date: 2026-12-13
---

# The Plan board's page orders its reads, takes a card by its id, and holds a region busy until a write's answer is drawn

From ticket #3082 (the flaky shape "several reads", spec #2749) and #3068 (the "test wait" source, closed as a duplicate
of it). It extends [ADR 0063](0063-one-conversation-store-orders-every-read-and-an-older-answer-never-replaces-a-newer-one.md),
which ordered the Conversation's reads and left the Plan board out by its spec's own words, to the Plan board Add-on's
page (`addons/plan-board/public/page/`). It respects [ADR 0045](0045-the-plan-board-is-an-add-on-a-container-behind-gtmworkss-gate.md)
(the Add-on is its own program behind gtmworks's gate) and keeps the Settled Rule of `DESIGN.md` (#2890).

## Context

Three flaky issues of one shape closed within 14 days (#2124, #2412, #2474). On the Plan board each was fixed in one
place: #2412 for `saveCard` alone (#2546), with a rule no other code followed. The page asks for the same state in
several reads that the network may answer in any order (the board, the open card's history, the Dashboard, the Inbox,
the Planner, search, the bell, the person's cards and activity), and each owner kept a counter of its own, or none (the
Inbox's renewed address was replaced by a read asked before it). A read of the board puts new card and list objects in
the board's place, and code that kept an object across a write or a redraw wrote on the copy the page had dropped: the
due tick, an archive, a merge (which then removed the list's last card), a write's answer. And the page's settled signal
(`aria-busy`, #2890) counted reads only, while a write's answer redraws the board, the open card and the Dashboard, so
#1911 and #3088 were each waited for by a rule of their own in one spec.

## Decision

1. **One read order.** `page/read-order.js` is the port of `lib/read-order.ts`. Every read that can be asked again while
   one is open takes its number when it is asked (`next`), and its answer is drawn only when no newer one is drawn
   (`draw`); a new question (another day, filter, query, card or opening) fences every read asked before it (`anew`);
   a write whose answer is the state is drawn as the newest at its landing (`drawNewest`), so a read asked during it
   and answered before it is not drawn over it. The owners are the board (`board.js`), the open card's history
   (`comments.js`), the Dashboard, the Inbox, the Planner, search and its suggestions, the bell and the person's cards
   and activity (`me.js`). None keeps a counter of its own.
2. **One owner holds the board, and a card or list is taken by its id at use.** `held.board` holds the lists and cards.
   Code that writes or draws a card or a list after an `await`, a write's answer or a redraw takes it from the board at
   that moment, by its id (`current` and `currentList` in `board.js`); one the board no longer holds is the one kept.
   #2546's lookup in `saveCard` is this rule, made general. A write's answer is the place it matters most: a read of
   the board asked for while writes wait starts once the last of them is answered, and lands while a later write may be
   on its way, so that write's answer meets the new objects.
3. **A write holds the regions its answer redraws.** `write` (`board.js`) holds the board, the open card and the
   Dashboard busy from its send until its answer is drawn (a task after its callers drew it), as a read of the board
   does. The Dashboard's own hold of #3088 is this one. A test waits for a region to settle (`tests/settled.ts`), never
   for a saved id or a response.
4. **The test stack can be disorderly.** `PLAN_BOARD_DISORDER=<seed>` (`addons/plan-board/disorder.mjs`, the test stack
   alone) holds each answer of the API a moment from the seed and has the page that wrote read its board again once the
   writes it is waiting on are answered, while their regions are still busy. It asks for that read; it does not make
   one land between two writes queued together. The nightly disorder run (`.github/workflows/disorder.yml`) takes the Plan board's specs of
   a card's writes and reads under five seeds; a failure is a finding with the seed that replays it.

## Considered options

- **Concurrent reads of the board, ordered.** Rejected for now: the board's read is handed over one at a time and waits
  for the writes on their way (`load`), which the changes on the socket rely on; its reads are numbered and drawn
  through the order all the same, and leaving the board fences them.
- **Key a card's pending state by its object.** Kept where it is (`moveOf` in `shared.js`): a pending card's id changes
  when it is saved, and no read lands while its add is on its way.
- **Keep each fix in its place.** The status quo, which fixed one flaky test at a time.

## Consequences

- A new read on the Plan board takes a number from a `readOrder()` of its owner; a new control that writes after a
  redraw takes its card with `current`. Node tests drive the page's own modules on its own HTML with answers out of
  order (`tests/plan-board-page.mjs`).
- The specs wait for `settled(...)` after a write, as they do after a read.
- Nothing new is stored: the order is in the person's browser's memory, and Hermes is unchanged.
