file: `live-runs.test.mjs`
promise: #3194: the open chat's Run (lib/live-runs.ts) reads waiting on a usage limit while the Engine's wait line says "rate limited", after a step too; any other wait, or none, is thinking before the first step and working after it; a closed Run ended well, or any other way, and one waiting on its person has ended for the face; the face shows the limit over the server's working, and waiting on the person still comes first.
runtime: 0.1 s
also guarded by: tests/components/rate-limit-lines.test.tsx (the chat's Run sets the live faces), tests/components/agent-activity.test.tsx (the details' row and the sidebar tile's name)
decision: new (#3194)
