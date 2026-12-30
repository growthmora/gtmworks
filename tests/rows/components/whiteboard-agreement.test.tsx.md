file: `components/whiteboard-agreement.test.tsx`
promise: Whether a node is agreed to, on the page (#5241): the state in words on the card, in the panel and to a screen reader; one press that agrees to the words shown, Undo on its toast, and nothing kept when another changed them; the agreed words a press away once they changed; what needs a look counted and gone to one after another, then kept, changed or stopped; one line of why and the work still open under it; the owner and the day; and a reader who sees it all and changes none.
runtime: 10 s
also guarded by: whiteboard-agreement.test.mjs (what a state is worked out from), whiteboards-agreement.spec.ts (the server, a Viewer, three widths)
decision: new (#5241)
