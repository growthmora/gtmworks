file: `components/sidebar-acts.test.tsx`
promise: Done and Snooze (and Unsnooze) each offer Undo, which puts the row back as it was, also when the list was read again meanwhile; an Undo that could not pin again says so (#4435).
promise: An act whose answer was lost says it is not clear and offers no Undo; one the server refused says so (#4435).
promise: A row's card opens after 400 ms, at once for the next row and by the keyboard, and closes on leaving, a press, Escape and scrolling; a screen reader is given its words once (#4435).
promise: By the keyboard the focus goes on to the next row after Done and back to the row after Undo; another person's row has no Done (#4435).
runtime: —
also guarded by: sidebar-acts.spec.ts (the same through the whole app)
decision: new (#4435)
