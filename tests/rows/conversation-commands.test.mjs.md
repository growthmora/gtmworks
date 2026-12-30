file: `conversation-commands.test.mjs`
promise: A command run kept by its send key (lib/conversation-commands.mjs, #1502): a `/bg` whose Conversation row is not written, its task already running, writes that row again when the same send is asked again, once for two asks at once, with the same Conversation id and the same task, and never starts a second task; once written, the same send answers that Conversation.
promise: The Turn a command starts is sent with the read of the switched-on Providers, as a message is, so its rate limit's retry can tell its model is still offered (#4544).
promise: An open list gets a Skill the Engine's first answer lacked, with no second opening (#5068).
promise: The Turn a command starts answers the words the session will hold, `/moa`'s without the command, `/plan`'s, `/learn`'s, `/blueprint`'s and a Skill's as typed, and the live line another page draws holds the same (#5571).
promise: `/moa` sent while the Agent works, or a message waits for its limit's reset, answers `busy`, nothing reaches the Engine and the waiting retry stays; its message carries the board beside the chat and the files its words name with "@"; a long `/goal` the last message already said is sent and drawn in its own words, never the Engine's instruction (#5574).
promise: The message `/goal <words>` or `/blueprint <name>` writes carries the board beside the chat and the files and images its words name with "@", the goal the Engine keeps holding the words as typed; a board or a file that is not there sets no goal, and `/goal pause` names no board (#5585).
runtime: 0.1 s
also guarded by: conversation-commands.spec.ts (the commands on a person's page)
decision: new (#1502)
