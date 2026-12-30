file: `plugin-whiteboards.test.mjs`
promise: The four whiteboard tools of gtmworks's plugin, run in Python as the Engine runs them against gtmworks's own route (#5051, ADR 0092): a board drawn, read and changed once for one key; a node a person is writing in left alone; an image by a file of the work folder; in a Team chat the writer's right whatever the words claim, and in a Run nobody's message started shared boards alone; never shared, made private or deleted; and at most 4,000 characters of descriptions together.
runtime: 4 s
also guarded by: whiteboards-agent.spec.ts (the page while an Agent works), docs/engine-probes/whiteboards.md (the pinned Engine), scripts/check-install-whiteboards.mjs (an install)
decision: new (#5051)
