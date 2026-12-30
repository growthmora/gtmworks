file: `whiteboard-came-back.test.mjs`
promise: Which Decision finished work came back to and whether it then needs a look (#5243, ADR 0096), with no page: work finished before it was last agreed to marks nothing, Keep it takes the mark away and later work brings it back; a Task out of Done, failed, blocked, archived, gone or with no known end marks nothing; the nearest Decision alone is marked, never a Strategy or a Goal; and what a Decision lists, the latest first and each once.
runtime: 0.3 s
also guarded by: whiteboard-works.test.mjs (what the work says), components/whiteboard-came-back.test.tsx (the page), whiteboards-came-back.spec.ts (the browser with the Engine's board)
decision: new (#5243)
