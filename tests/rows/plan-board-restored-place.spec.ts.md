file: `plan-board-restored-place.spec.ts`
promise: A Plan card sent back from the archive stands apart from a card added since, in one order for everyone who has the board open (#4263)
promise, with two people signed in: a list's last card archived, another added, and the first sent back, by itself and from the board's archive: the store has each card at a place of its own, the page open all along shows the store's order, and a card put between the two stays there.
runtime: 12 s
also guarded by: plan-board-board.spec.ts (cards spread out again after a move)
decision: new (#4263)

## Cases
| `plan-board-restored-place.spec.ts` "a card sent back ${way} stands apart from one added since, in one order for everyone (#4263)" | stays | New (#4263): the places are the database's, and the order they are told in is read off a page that was open before the restore. |
