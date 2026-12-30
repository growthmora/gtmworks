file: `team-chat-shelf.test.mjs`
promise: Whoever may write in a Team chat pauses its goal or its loop, clears the goal and stops the loop; each is resumed only by a Role that may start it, and a Viewer does nothing (#5069, ADR 0097).
promise: The route takes an Agent and one of six acts, refuses a session, a method or any other act, reads the Role again at each, and says why an act did not go.
promise: The live read says the shelf as it begins and at each change. The message the Engine begins a goal's or a loop's Turn with is one short line with none of its words, and a Member who writes its first line keeps their message.
runtime: 1 s
also guarded by: conversation-turns-team-shelf.test.mjs (the way to the Engine), team-chat-search.test.mjs (the search)
decision: new (#5069)
