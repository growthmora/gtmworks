file: `components/shell-bell.test.tsx`
promise: The top bar's bell (#3706) counts the person's own unread Plan board notifications, groups them by card with Mark card read on each, marks all read, and is not drawn where the Plan board does not answer.
runtime: —
also guarded by: role-check.spec.ts (no role clears another person's notification) and layout-walk.spec.ts (the bell open)
decision: new (#3706)
