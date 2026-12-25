file: `whiteboard-map.test.mjs`
promise: The mind map of a whiteboard, worked out with no page (#5050, ADR 0090): where a node is added and in what order, moving a branch under another and never under itself, one put by hand staying put until Tidy up, the three ways the map grows and the side an Arabic topic starts on, the two sides of a map that grows both ways nearly as tall, no two nodes over one another, a colour per main branch, a list pasted with its levels, a link made safe, and undo that takes back a person's own acts and leaves another person's.
runtime: 0.3 s
also guarded by: components/whiteboard-map.test.tsx (the same acts by key and button), whiteboards.sql (the database playing them)
decision: new (#5050)
