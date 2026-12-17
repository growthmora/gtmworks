file: `plan-board-cut-writes.test.mjs`
promise: A Plan board write made outside the board's queue whose 2xx came and whose body the network cut is read back by its caller on the board's page and drawn as the store holds it (#3618): Copy board opens the copy its 201 named in its header, never `b/undefined` nor a board looked for by its name, and says the board was made when no board is named; the calendar link and the Email-to-board address are read again and drawn, the renewed one too; Share's Guest invitation says the link was lost and keeps the offer to invite again, showing no address; a sticker uploaded is read back with the person's stickers, never one with no file, keeping one uploaded while the read was on its way
promise; From template opens the board its 201 named, a collection made puts this board in the collection its 201 named, never `collections/undefined`, and a notification marked read reads the notifications again for their count, never undefined (CodeRabbit on #3620)
runtime: 0.7 s
also guarded by: plan-board-cut-answers.spec.ts (Copy through the lane)
decision: new (#3618)
