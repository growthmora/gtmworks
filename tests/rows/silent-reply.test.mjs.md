file: `silent-reply.test.mjs`
promise: The Engine's sign that an Agent has nothing to say, by its own interactive rule (#4679): a whole reply that is one marker, however it is dressed, is silence; a marker inside a sentence, a text past 64 characters or no words at all is not; a marker on its own last line after a real answer is dropped.
promise: A live reply is held while it could still become a marker and told whole once it cannot, so what is streamed is what its stored row says, whatever the pieces (#4679).
runtime: 0.1 s
also guarded by: silent-turn.test.mjs (what each chat draws), conversation-turns-silent.test.mjs (the live read)
decision: new (#4679)
