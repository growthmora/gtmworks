file: `components/screen-notes-kept.test.tsx`
promise: What a person writes in Screen notes stays theirs until they save, send or cancel it: Back, a slow or lost answer, a second press, a list drawn again, a spoken note and a microphone that goes away take no word, and a note is saved once; and the browser is asked to hold the page back only while words are not saved (#4580).
runtime: 3 s
also guarded by: plan-board-leaving.spec.ts (the Plan board's page listens for its end only while something is unsaved)
decision: new (Omar's fault hunt of 2026-12-23)
