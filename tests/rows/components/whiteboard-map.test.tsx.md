file: `components/whiteboard-map.test.tsx`
promise: An open whiteboard on its canvas (#5050): a new one opens ready to write in; Tab, Enter, typing, F2, arrows, Delete, Space and Escape do what they say, on an Arabic keyboard too, and Tab passes the map by with no node chosen; every act has its button; a note and a link; undo and redo take back this person's acts alone; a pasted list; the three ways the map grows; the node being written in stays where it is while the others slide, and nothing slides with reduced motion; saving, offline and saved again; the socket held only in sight; a reader who changes nothing; zoom, fit and the overview map.
runtime: 10 s
also guarded by: components/whiteboard-menu.test.tsx (the same acts from the right-click menu), whiteboards.spec.ts (two people and the database for real), whiteboard-map.test.mjs (the map's own rules)
decision: new (#5050)
