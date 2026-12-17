file: `plan-board-cut-writes.test.mjs`
promise: A Plan board write made outside the board's queue whose 2xx came and whose body the network cut is read back by its caller on the board's page and drawn as the store holds it (#3618): Copy board opens the newest board of the copy's name, never `b/undefined`, and says the board was made when it cannot be read back; the calendar link and the Email-to-board address are read again and drawn, the renewed one too; Share's Guest invitation says the link was lost and keeps the offer to invite again, showing no address; a sticker uploaded is read back with the person's stickers, never one with no file
runtime: 0.5 s
also guarded by: plan-board-cut-answers.spec.ts (Copy through the lane)
decision: new (#3618)
