file: `engine-message-reactions.test.mjs`
promise: The fake Engine's `message.react` answers as the pinned Engine did on the throwaway Engine (#1492, docs/engine-probes/message-reactions.md lines 1.1 to 1.8, 2.1 and 2.2): a reaction kept on the row's `display_metadata.reactions`, one per author, another replacing it, the same again or none taking it off, the Agent's beside the person's, a row of another session `4040`, an empty emoji `4024`, and the stored messages route giving it back after the socket closed.
runtime: 0.3 s
also guarded by: conversation-reactions.spec.ts (the same on the page)
decision: new (#1492)
