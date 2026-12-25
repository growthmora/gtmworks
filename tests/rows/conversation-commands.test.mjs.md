file: `conversation-commands.test.mjs`
promise: A command run kept by its send key (lib/conversation-commands.mjs, #1502): a `/bg` whose Conversation row is not written, its task already running, writes that row again when the same send is asked again, once for two asks at once, with the same Conversation id and the same task, and never starts a second task; once written, the same send answers that Conversation.
promise: The Turn a command starts is sent with the read of the switched-on Providers, as a message is, so its rate limit's retry can tell its model is still offered (#4544).
promise: An open list gets a Skill the Engine's first answer lacked, with no second opening (#5068).
runtime: 0.1 s
also guarded by: conversation-commands.spec.ts (the commands on a person's page)
decision: new (#1502)
