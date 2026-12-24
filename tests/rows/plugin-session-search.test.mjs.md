file: `plugin-session-search.test.mjs`
promise: gtmworks's plugin searches the sessions it is named and no other (session_search.py), over the plugin's own Python on a stand-in of the Engine's store: a hit is found however many of other sessions rank before it, the walk ends once enough sessions are found or after so many hits, and a hit in an earlier part of a compressed session is told by the name it was asked by.
runtime: 0.1 s
also guarded by: scripts/plugin-walk.mjs (the same route on the pinned Engine), tests/conversation-search.test.mjs (the search as gtmworks makes it)
decision: new
