file: `silent-turn.test.mjs`
promise: A Turn the Agent ended with a reaction alone is drawn, in a private Conversation and in a Team chat, as the reaction on the person's message, answered, with no reply; whatever else the Turn did keeps its Steps, with nothing to read aloud (#4679).
promise: A Turn with no words and no marker is still one that was cut or left with no reply, and a Team chat message left unanswered by its Run is still told (#4679).
runtime: 0.5 s
also guarded by: conversation-voice-and-reactions.spec.ts (both chats in a browser)
decision: new (#4679)
