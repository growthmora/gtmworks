file: `agent-engine-tools.test.mjs`
promise: An Agent's page lists the Engine's own tools it runs with, read from the pinned Engine's `GET /api/tools/toolsets?profile=` for the Agent's own profile (#2514): On first and then Off, each group in the Engine's order, each with the Engine's label and description and nothing else, a tool no Agent gets (browser, text to speech) listed Off, and an `mcp-<server>` toolset left to the Apps group.
promise, a read writes nothing to the Engine, asks the one route for the Agent's own profile, and reads as nothing for an Agent the person does not see or an id that is no id; a read the Engine fails is its own state with no list, which leaves another Agent's read and the next read as they were.
promise, a profile the Engine lacks, a refused key, a name that is no profile and an answer that is no list are each a state and never a guess; every new word is in both catalogues and the Tools placeholder is gone from the page.
runtime: 0.4 s
also guarded by: agent-tools-overview.spec.ts (the page, in both languages and themes)
decision: new (#2514)
