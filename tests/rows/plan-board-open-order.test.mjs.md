file: `plan-board-open-order.test.mjs`
promise: A Plan board's own read is the first request its page sends (#3492)
promise, the board's page in node with its areas started: a board opened cold sends its own read and nothing else until it is back; then its rules (one read for its buttons and the card's Automation popover) and the person's acts once each, with no Agents and no notifications; the Agents a comment box offers are read when a card's comment box first opens, once.
runtime: 1 s
also guarded by: plan-board-speed.spec.ts (the board's open in a browser), scripts/plan-board-open-measure.mjs (the cold open's requests)
decision: new (#3492)
