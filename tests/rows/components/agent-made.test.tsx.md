file: `components/agent-made.test.tsx`
promise: An Agent made at the Owner's request is told once: an answer that says the toast is due raises it even when it arrives after the effect was cleaned up (React's development double effect asks twice and cleans the first)
promise, and a later ask answered false raises no second toast.
promise: (#169)
promise: The line that says when an Agent was made says its year once that year is over (#5880).
runtime: 1 s
also guarded by: engine-conversation.spec.ts (the toast on the app, through the server)
decision: new
