file: `agent-stop.test.mjs`
promise: An Agent's page Stop stops every open Turn of that Agent with the Engine's own stop, private or Team, leaves another Agent's Turns alone, answers no Conversation id, and is reached by a Manager or an Owner alone (#3997).
runtime: 0.1 s
also guarded by: route-permissions.test.mjs (the route's table entry and its check)
decision: new (#3997)
