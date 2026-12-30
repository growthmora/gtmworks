file: `plugin-surface.test.mjs`
promise: An Agent is told the truth of the place it is read in, never that it is in a terminal: the managed configuration's `platform_hints` say the plugin's own words, and a chat, a Card, a Routine and the Run API are each told what is drawn there; a sub-agent is told its work folder only, and an outside event nothing.
promise: A chat is told to report a fault of gtmworks on its own repository, named from `lib/repository.mjs` (#4561).
promise: The file line and the named page the Agent is told to write are read back by the chat's own readers (`replyFileTags`, `ownReplyFile`, `splitReply`).
promise: ADR 0082: `message_agent` to the Engine's own profile (`hermes`, `default`, in any case, alone or in a list) is refused with what to do instead; to any other profile, or a cancel, it is not.
promise: gtmworks's prompt texts changed since a profile last loaded them record one refresh of its open sessions; unchanged ones none; a store that fails is asked again at the next load; a profile with no session yet, or no Agent's, asks nothing.
runtime: 0.4 s
also guarded by: docs/engine-probes/chat-surface/probe.mjs (the same on the pinned Engine, in chats already open, a Card, a Routine and the Run API, and every path that runs `message_agent`)
decision: new
