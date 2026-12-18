file: `settings-tool-keys.spec.ts`
promise: Settings › Tools' keys on the running app (#2518), at 390 and 1440, in English and Arabic: the keys the Engine lists are grouped by what the Agents can do, each group counting its keys set, a keyless tier said in its key's row in the Engine's words, a speech key left to Settings › Voice, with no sideways scroll; an Administrator sets a key and clears it as before, the Engine holds it and its group counts it, and the page never draws its value.
runtime: 40 s
also guarded by: `tool-key-groups.test.mjs` (the grouping), `components/settings-tool-keys.test.tsx` (the screen), `tool-keys.test.mjs` (the server)
decision: new

## Cases

| `settings-tool-keys.spec.ts` "at 390, the keys are grouped by what the Agents can do" | stays | The groups are drawn from the keys list a fake Engine serves through the real route, for an Administrator alone (permissions), in each language the person's own setting picks, at a phone's width. Since #3700 one English, dark test (ADR 0070). |
| `settings-tool-keys.spec.ts` "at 1440, the keys are grouped by what the Agents can do" | stays | The same journey at a desk's width: the route, the Administrator's section (permissions) and the person's language only meet in the running app. Since #3700 one English, dark test (ADR 0070). |
| `settings-tool-keys.spec.ts` "setting a key and clearing it work as before, and its group counts it" | stays | A key goes through the real route to the Company's space on the Engine and its value never reaches the page; only the running app joins the write, the read again and the group's count. |
