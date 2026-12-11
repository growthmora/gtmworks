file: `components/settings-tool-keys.test.tsx`
promise: Settings → Tools' keys (#1132): each key reads as the Engine lists it, its tools, where to get it and whether it is set, and a key a change missed names its Agent; an Administrator enters a key, the field is emptied as it is sent and the value is never drawn back, and the row reads as set; a removal that missed an Agent names it, and a refusal says why; the screen's words are Arabic in Arabic while the Engine's stay as it writes them; an Engine that cannot be read says so; the keys are grouped by what the Agents can do (#2518), each group counting its keys set, each key read by the Engine's words for it (a keyless tier included) with its name under it, the groups named in Arabic in Arabic.
runtime: 6 s
also guarded by: `tool-keys.test.mjs` (the read and the change on the server)
decision: new
