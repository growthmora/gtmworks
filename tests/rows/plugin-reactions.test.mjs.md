file: `plugin-reactions.test.mjs`
promise: An Agent reacts to a person's message of the chat it is in with one of the six the page draws, one for each message; another replaces it, the same one asked for twice stays, and an empty one takes it back (#4567).
promise: Never another Agent's message, a Routine's, one of the Engine's own, another session's or one that is not there; any other emoji is refused, and nothing is written (#4567).
promise: After a compaction the reaction is on the person's own message, the one the Engine folded its summary into included, never on the request the Engine wrote again (#4567, #4624).
promise: The tool tells the model to end its turn with the marker alone when the reaction is its whole answer, never when it was asked for something (#4679).
runtime: 0.2 s
also guarded by: docs/engine-probes/voice-and-reactions/probe.mjs (the same on the pinned Engine)
decision: new (#4567)
