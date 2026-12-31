export const whiteboards = {
  routes: {
    // A standing permission for a whiteboard (#5427): whoever sees the Agent reads it, an Administrator alone gives, allows again or takes back;
    // check_permission_giver checks that again, and that a person signed in to gtmworks asks.
    'app/api/agent-permissions/whiteboard/route.ts': { GET: 'viewer', POST: 'owner' },
    // A whole screen (#5781, ADR 0115): its read decides who is answered what, as its page does.
    'app/api/screens/whiteboard/route.ts': { GET: 'public' },
    'app/api/screens/whiteboards/route.ts': { GET: 'public' },
    // Whiteboards (#5050, ADR 0091): any Member reads their own and the shared ones, who may make a Task makes and changes
    // them; which board a person may see, share or delete is the database's to say (public.whiteboard_...).
    'app/api/whiteboards/route.ts': { GET: 'viewer', POST: 'contributor' },
    'app/api/whiteboards/[board]/route.ts': { GET: 'viewer', PATCH: 'contributor', POST: 'contributor', DELETE: 'contributor' },
    // Its images (#5052), and how the work its nodes are joined to is going (#5053): each Task and Plan card as the person may read it.
    'app/api/whiteboards/[board]/images/route.ts': { POST: 'contributor' },
    'app/api/whiteboards/[board]/images/[image]/route.ts': { GET: 'viewer' },
    // A node made into a Task that waits for others' (#5149), for who may make one by its own form.
    'app/api/whiteboards/[board]/tasks/route.ts': { POST: 'contributor' },
    // What an Agent did in its last turn on one, taken back by who may change it (#5051).
    'app/api/whiteboards/[board]/turn/route.ts': { GET: 'contributor', POST: 'contributor' },
    // Agreeing to a node, keeping it, stopping it, taking one back, and its owner and day (#5241): a person's alone, by the board's rule.
    'app/api/whiteboards/[board]/marks/route.ts': { GET: 'contributor', POST: 'contributor' },
    // The whiteboard tools of an Agent, for the person whose message it answers (#5051, lib/whiteboards/agent.mjs).
    'app/api/agent-whiteboards/route.ts': { POST: 'companyKey' },
    'app/api/whiteboards/works/route.ts': { POST: 'viewer' },
    // What a board open beside a chat is to it, and whether one a sent message carried is still there (#5173): read as the person who
    // asks, a Viewer who reads the chat too.
    'app/api/carried-board/route.ts': { GET: 'viewer' },
  },
};
