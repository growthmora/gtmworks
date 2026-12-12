file: `first-run.spec.ts`
promise: An empty install creates its first Owner and Company only through the setup link; wrong codes, short passwords and races create nothing; no password reaches a log; the chosen workspace says it is ready in a toast on the page it lands on, once (#169)
promise; a team answers "Who’s on your team?", two named rows make two Invite links with their Roles, shown once to copy with two log rows and no email, and "Back" and Escape save nothing while "Skip" saves team with no link (#186, #953).
promise: A saved answer leaves the question with the dialog's exit before Lead's composer takes the keyboard, at once with reduced motion, a failed save keeps it with its error, and its parts rise at 0, 40 and 80ms (#130).
promise: (first-run project, last).
promise: The first-run form keeps its text at 4.5:1 in the dark theme, in Arabic and English at 1440 and 390 (the visual lane's `first-run` screen until #805).
runtime: 24 s
also guarded by: setup-code.test.mjs
also guarded by, first-run.test.mjs (route logic without a browser)
also guarded by, components/first-run-choice.test.tsx (the step's own states)
decision: keep (decision #50)
decision, extended (#2833: its database reads take a tenth of a second each, so the two-row test runs in seconds, not near its timeout)
