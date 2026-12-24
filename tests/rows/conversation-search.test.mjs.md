file: `conversation-search.test.mjs`
promise: The one search box's "In messages" (#1551): the Engine's own full-text search is read with its snippet and the marks taken out, the query sent as typed (Arabic too)
promise, and cut to the person's own Conversations — another person's Conversation on the same Agent is never listed, an archived one is left out, one hit for each Conversation by its lineage root, two groups' worth at most (the four names can hide and four still show) — and every profile that did not answer is said, before or after the answer is full.
promise; on an Agent many people talk to, a person's own Conversation is found past the hundred best of everyone's, and an earlier plugin leaves the Engine's hundred best.
promise; a match inside a tool's output is read with its role and never listed, a match in what was said still is (#2943).
promise; a match inside an assistant's tool call is never listed by the call's own shape in its snippet, an assistant's or a person's words still are (#3285).
promise; the snippet is cut from the column the Engine picks, so a message matched in its words and its call is kept or left out as the Engine would, and the shape's two limits are pinned (#3289).
runtime: 0.2 s
also guarded by: command-search.spec.ts (the box through the server and the page)
also guarded by, components/command-search.test.tsx (the cap after the names are dropped)
decision: new (#1551)
decision, extended (#2943): each hit carries the Engine's role, and a tool's output is left out.
decision, extended (#3285): an assistant's tool call, which the Engine indexes too, is left out by its shape.
decision, extended (#3289): the fake cuts its snippet from the column holding more of the query's words, as FTS5 does in the tested cases, and the shape's limits are pinned.
