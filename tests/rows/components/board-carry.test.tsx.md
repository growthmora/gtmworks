file: `components/board-carry.test.tsx`
promise: Picking a Task up, carrying it over others and letting it go draws only the Tasks and columns whose mark changes, and the copy in the hand is moved and leaned by one transform of its own, with one reading of what is under the pointer a frame and nothing written while the hand rests (#5415).
promise: A column scrolls by itself while a Task is held at its top or bottom edge, and the board at its sides, at a speed set by the time that passed, only once the hand has moved that way; the line and the drop follow the Tasks that scroll under a resting hand (#5415).
promise: The Tasks chosen with a carried one are dimmed with it, and a Task let go over the message box beside the board goes into the message and moves nothing (#5415).
promise: A mouse carries after 5px with its main button, a finger after resting 250ms within 8px; a plain press still opens the Task and the release after a carry does not, however late the page hears it; Escape, a cancelled touch and a resized or hidden window give the Task back; a screen reader is told each step, and a person who wants less motion gets no lean and no flight (#5415).
runtime: 3 s
also guarded by: board-moves.test.tsx (the board's floor, the menu), board-place.test.tsx, kanban.spec.ts, kanban-look.spec.ts (a finger's carry), kanban-bulk.spec.ts, kanban-delete.spec.ts
decision: new (#5415)
