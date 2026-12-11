file: `settings-apps-kept.spec.ts`
promise: Settings › Apps opened a second time after a reload, with every call to the Engine held, shows the whole list the web process last read at once, whatever its age, and the new read replaces it when the Engine answers (#2498, ADR 0030 point 4)
promise; each read of the list writes a `settings_part_read` line with part `apps`, its `ms`, its `profiles` and its source: `kept` for the answer given at once and `engine` for each read of the Engine.
promise, a save written to the Company's Engine drops the kept list, so the next open draws nothing until the Engine answers
promise, and a reader who is another person, or the same one with another view of the Agents, is given no list kept for the one before.
runtime: 90 s
also guarded by: settings-part-kept.test.mjs (the memory itself)
also guarded by: components/apps-sheet.test.tsx (the browser's store)
decision: new

## Cases

| `settings-apps-kept.spec.ts` "Apps opened a second time after a reload shows the list the web process kept while the Engine's read is held, then the new read, and each read writes its line" | stays | Only the whole app with a held fake Engine shows the list drawn from the web process's memory before the Engine's read answers, the new read replacing it, and the lines the server writes. |
| `settings-apps-kept.spec.ts` "a write to the Company's Engine drops the kept list, so the next open waits for the Engine's read" | stays | A save through the real route and the web process's memory only meet in the running app. |
| `settings-apps-kept.spec.ts` "a reader is never given a list kept for another reader, nor for a view of the Agents they no longer have" | stays | What each reader is shown is decided by the server's database view of the Agents and the person's Role; only the running app joins them to the kept list. |
