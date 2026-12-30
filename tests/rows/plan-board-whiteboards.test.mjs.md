file: `plan-board-whiteboards.test.mjs`
promise: The Plan board's routes a whiteboard asks (#5053, ADR 0092): a Member asks where a card may go, for a card once by a key, and how many cards are going in one request; a Guest, a visitor and an Agent are asked for nothing.
runtime: 0.3 s
also guarded by: whiteboards-work.spec.ts (with its database, a closed board's card among them)
decision: new (#5053)
