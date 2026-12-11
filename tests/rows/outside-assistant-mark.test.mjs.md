file: `outside-assistant-mark.test.mjs`
promise: The marker a Turn sent through an Outside assistant starts with (#2135): one line naming the assistant, read off a stored Turn with its words whole after it, a Conversation named by its words without it, refused at the head of a browser send once the line break /mcp writes follows it (a one-line `[from Sara] …` stays words)
promise, and a name that cannot end its own line early.
promise: A Team chat's head names the Member and then the assistant, told apart by a carriage return that no earlier head could hold, so it reads back as both, a head from before (a Member named "Sara, from Acme") reads with no assistant, and neither a Member nor an assistant can forge a mark by its name, a colon or a line break (#2137).
promise: A name over 100 characters is cut and then trimmed, so the cut leaves no space at its end and no half of an emoji, which the Activity log would refuse (#2138).
runtime: 0.1 s
also guarded by: —
decision: new
decision, extended (#2138)
