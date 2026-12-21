file: `conversation-snooze.spec.ts`
promise: A person snoozes a Conversation from the row's menu or right-click menu, sees it in the Snoozed fold, Unsnoozes it, and the server returns it at the top unread when the test moves the clock past its time (#3909).
runtime: 1 min
also guarded by: components/sidebar-snooze.test.tsx (the same row menu, dialogue and fold in the component)
also guarded by, sidebar.test.mjs (hidden before the time, back and unread after it, back early after a Turn)
also guarded by, conversation-snooze-route.test.mjs (the route keeps each person's own snooze)
decision: new (#3909)

## Cases

| `conversation-snooze.spec.ts` "a person snoozes a Conversation from the row menu, sees it under Snoozed and Unsnoozes it; it returns at the top unread when the clock passes the picked time" | stays | New (#3909): Later today from the ⋯ menu hides it in Snoozed · 1 and Unsnooze restores it; a picked time from the right-click menu returns at the top marked unread once the server clock moves past it, with no waiting. |
