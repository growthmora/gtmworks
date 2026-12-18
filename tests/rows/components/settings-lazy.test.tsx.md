file: `components/settings-lazy.test.tsx`
promise: A settings part loaded on demand whose code arrives after the page was drawn again hydrates with the Agents' looks and the parts' kept reads the server drew it with, then takes the new ones, with no mismatch reported (React #418, #3002, #3035).
runtime: 1 s
also guarded by: every spec that opens a Settings section held behind its own code
decision: new
decision, extended (#3035)
decision, changed (#3700): the interface-language case went with the language switch (ADR 0070)
