file: `agent-looks.test.mjs`
promise: A read of a Company's Agents' looks that failed draws every face plain and writes one line in the server's log with the Company and the database's reason; a read that answered writes none (#5127).
runtime: 0.1 s
also guarded by: components/agent-look.test.tsx (what the Owner sees with no looks in hand)
decision: new (#5127)
