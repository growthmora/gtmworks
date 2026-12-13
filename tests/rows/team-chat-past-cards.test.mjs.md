file: `team-chat-past-cards.test.mjs`
promise: A Team chat's past question and Permission request (#2834, ADR 0041 items 6 and 7) are drawn from the Bot Chat's session as settled cards where they were asked once the Turn moved on: a question answered with its answer, a request allowed (the Engine keeps no choice) or denied, and one nobody answered closed; a question still waiting is the live read's alone.
promise: Who answered each is read once from the rows gtmworks keeps since the first card's ask, and joined to the card by the moment: an answer inside a card's wait, or within a minute and a half of it, nearest first, each answer to one card; a card no row names, or a read that failed, draws no name, never a neighbour's.
promise: A card nobody answered takes part in the join and names nobody, so an answer nearest it never names the card beside it.
promise: A page with earlier or later messages unread names no answer near its edge, and an answer equally near two cards names neither.
promise: Who answered is read for the session the page draws only, so an answer another session of the Agent took names no card here (#3122).
runtime: 0.3 s
decision: new (#2834)
decision, extended (#3122)
