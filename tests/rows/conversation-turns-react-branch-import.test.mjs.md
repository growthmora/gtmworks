file: `conversation-turns-react-branch-import.test.mjs`
promise: The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake, what a person does to a Conversation's session besides a message (split from conversation-turns.test.mjs, #1753): a reaction on a reply is kept on its row of the session, replaced by another, taken off, and starts no Turn, one on a row that is not the Conversation's session is refused and one on a Conversation not open is not sent, and a session opened only to react that the Engine does not hold is missing, with none made for it (#1492)
promise; a branch (#1491) is a new session with the messages up to the reply, its own Turn leaves the original as it was, and the same branch asked again is the same; the same branch id asked of another Conversation, or by another person, is a branch of its own (the key is made of all three, #1678)
promise; a branch of a Conversation not open, or with nothing to carry, makes nothing; a Claude Code or Codex log is imported by the Engine into the Agent's profile, its uploaded copy removed, and the imported session takes the Conversation's next Turn; the same foreign session imported again is the profile's first import; an import whose answer comes back unreadable is unknown, not unreachable, and the same log again is given the import it made; a file that is not a session is refused as such (#1498).
runtime: 60 s
also guarded by: conversation-reactions.spec.ts
also guarded by, conversation-branch.spec.ts
also guarded by, conversation-import.spec.ts (each on a person's page)
decision: new (#1491)
decision, reactions (#1492)
decision, import (#1498)
decision; split by concern (#1753)
