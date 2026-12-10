| `settings-part-kept.spec.ts` | Settings › Models opened a second time after a reload, with an Engine whose every call takes three seconds, shows what it read the first time with no «Reading…» a second after the page drew and then the new read (#2477, ADR 0030 point 4); the server writes a `settings_part_read` line for the kept read (answered at once) and for each Engine read (its three seconds), and a save written to the Engine drops what the web process kept, so the next open says «Reading…» again. | 25 s | settings-part-kept.test.mjs (the memory itself) | new |

## Cases

| `settings-part-kept.spec.ts` "Models opened a second time after a reload shows what it read before, then the new read, while every Engine call takes three seconds" | stays | Only the whole app with a slow fake Engine shows a reload drawn from the web process's memory, the new read landing behind it, and the lines the server writes. |
| `settings-part-kept.spec.ts` "a save written to the Engine drops what the web process kept, so the next open waits for the Engine again" | stays | A save through the real route and the web process's memory only meet in the running app. |
