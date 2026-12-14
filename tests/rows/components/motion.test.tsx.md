file: `components/motion.test.tsx`
promise: With reduced motion on, the motion helper says so, the board's pager jumps to the next columns (`auto`) and a wait lasts at most 120ms; with it off, the pager glides (`smooth`) and the wait keeps its length.
promise: Every part in `motion-table.mjs`, drawn from its row's markup inside the app's own stylesheets (`app/globals.css` through Tailwind, `app/tokens.css`, `app/shell.css` and the part's file)
promise, moves at some width (a transition whose property is not `none` or an animation whose name is not `none`, longer than 1ms)
promise; with reduced motion nothing under `.gw` moves for more than 1ms, repeats or scrolls smoothly, in English and Arabic at 1440 and 390 wide.
promise: (new, #127; no longer compared with the design reference, #271)
promise: Every row with a held scale, pressed and held at its centre with its transitions run to their end, is at that scale (96%, 98.5% or 94%)
promise, or does not move when disabled, "Soon" or a plain row.
promise: (#128)
promise: A row may name a part's `::before` or `::after`, whose motion is read on the pseudo-element (the one switch's thumb, #129, #3160).
promise: The page's fadeIn (and on a chat page the chat's, the details panel left out) and the current row and the current tile are rows too (#135).
runtime: 5.6 s
also guarded by: frame.spec.ts (the shell's buttons in the whole app)
decision: new
decision; extended (#128)
decision; extended (#3160, the one switch's two rows)
