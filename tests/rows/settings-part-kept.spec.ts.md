file: `settings-part-kept.spec.ts`
promise: Settings › Models opened a second time after a reload, with an Engine whose every call takes three seconds, shows what it read the first time with no «Reading…» a second after the page drew and then the new read (#2477, ADR 0030 point 4)
promise; the kept read comes with the page, drawn in its first bytes, with no second request for it; the server writes a `settings_part_read` line for the kept read (answered at once) and for each Engine read (its three seconds)
promise, and a save written to the Engine drops what the web process kept, so the next open says «Reading…» again.
runtime: 50 s
also guarded by: settings-part-kept.test.mjs (the memory itself)
decision: new

## Cases

| `settings-part-kept.spec.ts` "Models opened a second time after a reload shows what it read before, then the new read, while every Engine call takes three seconds" | stays | Only the whole app with a slow fake Engine shows a reload drawn from the web process's memory, the new read landing behind it, and the lines the server writes. |
| `settings-part-kept.spec.ts` "a save written to the Engine drops what the web process kept, so the next open waits for the Engine again" | stays | A save through the real route and the web process's memory only meet in the running app. |
| `settings-part-kept.spec.ts` "Models opened after the Owner sent a message still shows what it read before, with every Engine call held" | stays | A chat's own writes to the Engine and the kept reads of Settings only meet in the running app (#4248). |
