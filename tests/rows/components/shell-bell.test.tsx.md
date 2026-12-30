file: `components/shell-bell.test.tsx`
promise: The top bar's bell (#3706) counts the person's own unread Plan board notifications, groups them by card with Mark card read on each, marks all read, and is not drawn where the Plan board does not answer.
promise: Mark board read marks every notification of the board itself in one write, those the panel has not read included.
promise: A count of more than ninety-nine stays on its bell, off the button beside it and inside a phone's screen.
runtime: —
also guarded by: role-check.spec.ts (no role clears another person's notification) and layout-walk.spec.ts (the bell open)
decision: new (#3706)
