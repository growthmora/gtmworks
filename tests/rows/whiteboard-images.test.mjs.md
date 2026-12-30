file: `whiteboard-images.test.mjs`
promise: The images on whiteboards (#5052, ADR 0092): put by whoever may change the board and read by whoever may read it, asked as a person without the right and refused; what an image is, read from its bytes; copied to another board only for a person who reads the one and changes the other; and gone from the store after its board is deleted for good.
runtime: 0.4 s
also guarded by: whiteboards-things.spec.ts (one pasted, dropped and read back), whiteboard_agents.sql (who may)
decision: new (#5052)
