file: `components/conversation-store.test.tsx`
promise: The Conversation store (ADR 0055) gives the page one view of a Conversation's reads, fed answers out of order through its interface, and an answer from an older read never replaces rows a newer read drew (#2754).
promise; an older read that holds what the page lacks, or no longer holds a drawn message, asks for a read again and changes nothing itself, and a failed older read replaces nothing (#2754).
promise; a newest page after an older page keeps the older rows and the question a person scrolled back to (#2211).
promise; a newest catch-up read during a scroll back does not take the window, and draws the newest page once the scroll's read has landed (#2208).
promise; a cut drops every read asked before it, whichever lands, and its own read is the whole history, and an older page asked before a cut is dropped (#2754).
promise; a read that fails after a good one is told while the good rows stay, and one that fails first is unread (#2754).
promise; a title a list held is kept when a later list does not hold the session yet, and an older title never replaces a newer (#1228).
promise; the view changes only when something it holds changed, and each listener is told once (#2754).
promise; a send's Turn is filed by the send's key whatever order its frames come in: an end before the send's answer, a stop before the message's row is known and Steps before the answer each draw the finished Turn (#2755, #1759, #1795).
promise; a Turn's end is answered by the first read asked after it that lands with the session, so a slow read asked earlier, or the end's own read landing late, never leaves the live Turn beside the stored reply (#2857).
promise; a read asked after a Turn's end that lands with nothing new, changing no view, still tells the end's wait (`onDrawn`) (#2857).
runtime: 0.3 s
also guarded by: conversation-refresh-order.test.tsx (the same rules through the hook, over fetch)
also guarded by; conversation-read.spec.ts (the older page read on a scroll to the top)
decision: new (#2754)
decision, extended (#2857): the store tells whether a numbered read was drawn, so a Turn's end waits for a read asked after it.
