file: `plan-board-member-agents.spec.ts`
promise: A board's Admin adds Agents as members, and they work its cards as themselves (#3421)
promise, with the Add-on on each lane's database through its own role and the fake Hermes as each Agent's Engine.
promise: At gtmworks's member gate (`/api/plan-board/member/...`), with the Company's Engine key and the Agent's profile: the eight invariants of #3421 hold, each in its own case: reach ends at once with membership, the Agent's deletion or the Plan board turned off, a call already past the gate included; an Agent reaches only boards it is a member of; a description save never overwrites a newer text; an Observer Agent changes nothing and a Member Agent never reaches settings, members or rules; a rule "by anyone except" its owner keeps its owner across another Admin's edit; an act in a Run a rule's mention started sets no mention going; a make-card sent twice with one key leaves one card; a member Agent's comment and move are its own, ring the watchers' bell and are drawn under its name.
promise: In the browser, in English and in Arabic right to left: the members picker offers the Company's Agents with their face, as a Member or an Observer, and a card the Agent makes is drawn live and again after the live connection drops, without a reload.
promise: A benchmark: a member Agent's make-card to the card drawn on a person's open board of 200 cards, p95 under 2 s, with a rule's pass beside it; written as the case's annotation.
runtime: 3 min
also guarded by: plan-board-member-agents.test.mjs (the gate route's key and profile)
also guarded by, plugin-plan-member.test.mjs (the plugin's member tools)
decision: new (#3421)

## Cases
| `plan-board-member-agents.spec.ts` "Invariant 1, reach ends with membership: a removed or deleted Agent, or a Plan board turned off, writes nothing, a call already past the gate included" | stays | The gate's key and profile are read from the real database, and the fence a write past the gate meets is the Add-on's own advisory lock and `plan_board_on`. |
| `plan-board-member-agents.spec.ts` "Invariant 1, a mention's grant: an Agent mentioned on a board it is not on works for the Member only while it is the Company's" | stays | The grant is the fake Hermes's held Run, and its end is the Agent's real row going. |
| `plan-board-member-agents.spec.ts` "Invariant 2, reach is membership only: an Agent on one board reads and changes nothing on a Company or a public board it is not on" | stays | Who reads a board is the Add-on's real access over the real schema, its Company and public boards included. |
| `plan-board-member-agents.spec.ts` "Invariant 3, no unseen overwrite: a person's and an Agent's description saves, in both orders, never save over a newer text" | stays | Both saves go through the gate to one real row. |
| `plan-board-member-agents.spec.ts` "Invariant 4, role holds: an Observer Agent changes nothing, and a Member Agent never reaches the board's settings, members or rules" | stays | The routes refused are the Add-on's real ones through the member gate. |
| `plan-board-member-agents.spec.ts` "Invariant 5, the move-back rule holds and keeps its owner: an Agent's move into Review done is put back; after another Admin's edit, the owner's own move stays" | stays | The rule runs in the Add-on's own pass over real activity. |
| `plan-board-member-agents.spec.ts` "Invariant 6, no rule loop: an act in a Run a rule's mention started sets no rule's mention going, that rule's or another's" | stays | The mentions start Runs on the fake Hermes, and the loop is counted there. |
| `plan-board-member-agents.spec.ts` "Invariant 7, one card per retry: the same make-card sent again before its answer came, and after, leaves one card" | stays | The two calls race on the real database's key. |
| `plan-board-member-agents.spec.ts` "Invariant 8, the actor is right: a member Agent's comment is its own and rings the watchers' bell, and mentioned by a person its move is its own" | stays | The bell and the actor are the real notifications and activity rows. |
| `plan-board-member-agents.spec.ts` "an Admin adds an Agent from the members picker, and its card is drawn live and again after a dropped connection, in English" | stays | The picker, the live socket and its reconnect are the browser's own through the gate. |
| `plan-board-member-agents.spec.ts` "an Admin adds an Agent from the members picker, and its card is drawn live and again after a dropped connection, in Arabic" | stays | As above, right to left. |
| `plan-board-member-agents.spec.ts` "benchmark: a member Agent's make-card to the card drawn on a person's open board of 200 cards, with a rule's pass beside it" | stays | The time is the browser's drawing of the live event from the real Add-on. |
