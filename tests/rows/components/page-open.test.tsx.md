file: `components/page-open.test.tsx`
promise: A page told that a newer build serves loads itself at its first quiet moment (#5814): in sight once nobody touched it for a minute, out of sight without being shown, spread over a minute, and once for a version.
promise: What makes a moment not quiet holds it until it ends: a busy part, a write on its way, what the browser would ask about, words typed in a window or in a field nothing keeps, a file the browser refused to keep, and any of these in a page in its frame.
runtime: 9 s
also guarded by: `page-loads-itself.spec.ts` (the running app), `page-open.test.mjs` (when a page is told)
also guarded by: `agent-screen.spec.ts`, `conversation-live-voice.spec.ts`, `conversation-read-aloud.spec.ts`, `conversation-wake-word.spec.ts`, `dictation.spec.ts`, `plan-board-dictation.spec.ts`, `plan-board-leaving.spec.ts` (each real part says that it is busy)
decision: new (#5814)
