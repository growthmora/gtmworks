file: `components/agents-older.test.tsx`
promise: The one line for what needs a newer version of the Company's Agents (#4491, `app/agents-older.tsx`): it is a status and never an alert, one ask serves every line of a page, it stays while the Agents run the same version, and it goes with no reload once they run another; a list they cannot read yet offers nothing to press and is then read by itself, and a refused write keeps the person's words.
runtime: 1 s
also guarded by: older-agents.spec.ts (the line on the real app)
decision: new (#4491)
