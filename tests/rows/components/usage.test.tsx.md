file: `components/usage.test.tsx`
promise: The Usage section's total, its per-day and its per-model cost are the Engine's estimate in dollars, the actual cost shows beside the total when it has one, each Agent's name opens that Agent's chat, and the line under Per model says why its sum passes the totals (#3369); the words and the tables hold at 390 and 1440 in English and Arabic with nothing scrolling sideways.
promise: A long Agent name pushes neither the Per agent figures nor a head button off the screen, and breaks no word in the column beside it.
promise: No figure of the Usage tiles or tables breaks inside its number or leaves its tile or its kind of work, up to 999,999,999,999 tokens and $1,234,567.89.
runtime: 1 s
also guarded by: settings-page.test.mjs (the totals and the day and model sums)
also guarded by, usage.spec.ts (the same through the page)
decision: new
