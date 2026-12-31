export const conversation = {
  routes: {
    // A Conversation's own options and context gauge (#3707 closing slice): any Member reads their Conversation; a writer
    // changes whether its reasoning shows, on the Engine's session alone. Its model, thinking level and fast mode are its own
    // person's from Manager up, to read and to change (#5604), which the route asks of the Role itself (lib/conversation-choice.ts).
    'app/api/conversation-options/route.ts': { GET: 'viewer', POST: 'contributor' },
    // Which past sessions an Agent may recall in the chat it is in (ADR 0072, lib/agent-recall.mjs): the Company's Engine key.
    'app/api/agent-recall/route.ts': { POST: 'companyKey' },
    // A whole screen (#5781, ADR 0115): its read decides who is answered what, as its page does.
    'app/api/screens/conversation/route.ts': { GET: 'public' },
    'app/api/screens/new-chat/route.ts': { GET: 'public' },
    // A link card's words in a reply (#1489): any signed-in person, once they agreed to load from the link's site; the
    // server reads that public page alone (lib/link-card.mjs), and nothing is kept.
    'app/api/link-card/route.ts': { GET: 'signedIn' },
    // That a chat with an Agent is on the person's own screen now (#5081): said by its page, kept for them alone and for a minute.
    'app/api/looking/route.ts': { POST: 'signedIn' },
    // Reading needs a place in the Company (the conversation itself stays its person's, by RLS); sending, stopping,
    // answering the Agent's question and deciding a request to act need a Member who may write (each is narrowed again to
    // the Conversation's own person by start_engine_conversation and lib/conversation-steer.ts, which also keeps Always
    // allow with Owners and Managers).
    'app/api/conversations/route.ts': { GET: 'viewer', POST: 'contributor' },
    // Continue from another app (#1498): any Member who may write brings a Claude Code or Codex session into their own
    // Conversation; import_engine_conversation checks that again, and that they see the Agent.
    'app/api/conversation-import/route.ts': { POST: 'contributor' },
    // A Conversation exported as the Engine exports its session (#1261): any Member downloads their own; the row is read as
    // them, so another's, and a Team chat, is not found.
    'app/c/[slug]/conversations/[id]/export/route.ts': { GET: 'viewer' },
    // A Conversation's open Run on the Engine, its reply as written and its steps (#876): its own person only, read there.
    'app/api/conversation-live/route.ts': { GET: 'viewer' },
    // "/" in a private Conversation (#1490): the commands and Skills a Member who may write runs there, and one run. Which
    // command each Role runs is the written Roles of lib/engine-commands.mjs, checked again on every run.
    'app/api/conversation-commands/route.ts': { GET: 'contributor', POST: 'contributor' },
    // The shelf above a private Conversation's box (#1508): any Member reads their own Conversation's background processes,
    // goal and to-do list; one who may write stops a process and pauses, resumes or clears the goal. The row is read as them.
    'app/api/conversation-shelf/route.ts': { GET: 'viewer', POST: 'contributor' },
    // "@" in a private Conversation (#1501): a Member who may write lists their own Conversation's Agent's work folder and tools.
    'app/api/conversation-references/route.ts': { GET: 'contributor' },
    // Read aloud on a reply (#1482): a Member who may write hears their own Conversation's replies; a Viewer has no box and
    // no voice. The row is read as them, so another person's Conversation is not found.
    'app/api/conversation-speak/route.ts': { POST: 'contributor' },
    // A Step opened to its arguments, answer and output (#1475): a reader of the Conversation, as its Steps are read; the row
    // is read as them, so another person's Conversation is not found.
    'app/api/conversation-step/route.ts': { GET: 'viewer' },
    // What a Turn changed in one file (#5485): read as its Steps are.
    'app/api/conversation-change/route.ts': { GET: 'viewer' },
    // A live voice conversation (#1496): a Member who may write talks with the Agent of their own Conversation. The read is
    // the voice options it runs with; the write opens GPT-Live's session, only where an Administrator turned it on.
    'app/api/live-voice/route.ts': { GET: 'contributor', POST: 'contributor' },
    // The box for a sign-in or a one-time code (#5402): read by whoever reads the chat, so a Viewer sees what the Agent waits for. A
    // Member who may write lets the Turn go on without it; who may type is read again by Role at the press (lib/sign-in-box.ts).
    'app/api/sign-in-box/route.ts': { GET: 'viewer', POST: 'contributor' },
    // Voice dictation (#160): any Member reads the language the Agent's profile listens in; a Member who may write has
    // their recording transcribed for an Agent they see. A Viewer has no composer, and the route refuses its POST too.
    'app/api/dictation/route.ts': { GET: 'viewer', POST: 'contributor' },
    // A file of the reader's own Conversation on the Engine (#880), read from the Engine: the row is read as theirs alone.
    'app/c/[slug]/files/conversation/[id]/[file]/route.ts': { GET: 'viewer', HEAD: 'viewer' },
    // The list of those files, for the Conversation's Files tab (#1331): the row is read as theirs alone too.
    'app/c/[slug]/files/conversation/[id]/route.ts': { GET: 'viewer' },
  },
};
