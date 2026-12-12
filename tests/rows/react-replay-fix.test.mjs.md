file: `react-replay-fix.test.mjs`
promise: every React build Next 15 bundles for the browser gets React's own fix for an element replayed while the page hydrates (scripts/react-replay-fix-loader.mjs, #2813): the production build exactly as react-dom 19.3 fixed it, a build that already has it left as it is, and a React with neither text stops the build, so an update of Next is looked at.
runtime: 0.2 s
also guarded by: conversation-socket.spec.ts and frame.spec.ts (the Activity log loaded in a browser reports no page error)
decision: new (#2813)
