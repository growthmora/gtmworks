file: `tool-key-groups.test.mjs`
promise: Settings › Tools' keys groups the Engine's keys by what the Agents can do (#2518), from each key's own "Used by" tools: every key the Engine lists is under exactly one group, a key whose tools match no group (or that names none) under Other; the groups come as web search, browser, images and video, voice, memory, then Other, an empty one left out; each counts how many of its keys are set; a key whose tools span two groups is under the first of them.
runtime: 0.1 s
also guarded by: `components/settings-tool-keys.test.tsx` (the screen), `settings-tool-keys.spec.ts` (the running app)
decision: new
