file: `conversation-commands.test.mjs`
promise: A command run kept by its send key (lib/conversation-commands.mjs, #1502): a `/bg` whose Conversation row is not written, its task already running, writes that row again when the same send is asked again, once for two asks at once, with the same Conversation id and the same task, and never starts a second task; once written, the same send answers that Conversation.
runtime: 0.1 s
also guarded by: conversation-commands.spec.ts (the commands on a person's page)
decision: new (#1502)
