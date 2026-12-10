file: `plan-board-positions.test.mjs`
promise: A Plan card's move keeps the cards it stood between, at either end of its list too, and undo (Z) puts it back between where they stand now, beside the one left when the other is gone, or where it recorded it when neither is left, since its own spread may have given that position to a neighbour; two neighbours large enough that their sum overflows a double still give a finite place between them (#1838).
runtime: 0.1 s
also guarded by: plan-board-shortcuts.spec.ts (a move whose spread renumbers the list, undone through the gate back into the slot it left)
decision: new (#1838)
