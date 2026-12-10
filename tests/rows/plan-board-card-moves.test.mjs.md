file: `plan-board-card-moves.test.mjs`
promise: A Plan card's move naming a board (#1769)
promise, the store without its database: when someone else moves the card to another board between the first read of its board and the lock, the move is refused 409 changed and writes nothing, whether it names the board first read or another board, and the board the card went to is not locked for it.
runtime: 0.1 s
also guarded by: plan-board.spec.ts (moves within a board and to another board, through the gate and its database)
decision: new (#1769)
