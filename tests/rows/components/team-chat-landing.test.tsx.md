file: `components/team-chat-landing.test.tsx`
promise: A Team chat reply read word by word is drawn as it stands when its Turn ends: its stored copy takes the live words' place with no entrance (`msg-in`), also when the next Turn's first lines come with its end, and it stays still as the next reply lands; a reply no live words stood for rises in as it lands, and so does a Routine's result stored just after a reply that stays still (#4775).
runtime: 0.5 s
also guarded by: components/live-steps.test.tsx (a private Conversation, by the same hook)
decision: new (#4775)
