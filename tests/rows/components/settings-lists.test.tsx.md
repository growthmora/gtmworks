file: `components/settings-lists.test.tsx`
promise: The shared search, sort and filter bar on the Agents (by name and state; main first or by name; by state), an Agent's Skills (on, off or learned; a narrowed switch keeps its label), the Skills learned (by name; one Agent's), the Routines (by name or next run within their Agent; on or off; Escape empties the search) and the Business lines (by name, description or slug; no filter), each with its count heard and "Nothing matches." with Clear (#3427); a Business line's open edit keeps its words while a search hides the line.
runtime: 1.5 s
also guarded by: settings-lists.spec.ts (Members and Apps on the app)
also guarded by, settings-list.test.mjs
decision: new (#3427)
