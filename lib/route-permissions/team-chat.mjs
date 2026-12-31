export const teamChat = {
  routes: {
    // A whole screen (#5781, ADR 0115): its read decides who is answered what, as its page does.
    'app/api/screens/team-chat/route.ts': { GET: 'public' },
    // An Agent's team chat (#1027): any Member who sees the Agent reads it, and a Member who is not a Viewer writes there;
    // conversation_can_write checks the writer again before the Run is started.
    'app/api/team-chat/route.ts': { GET: 'viewer', POST: 'contributor' },
    // An Agent's Team chat watched live (#2081): any Member who sees the Agent reads the open Turn's Steps, a Viewer too; the
    // route writes nothing and carries no act.
    'app/api/team-chat-live/route.ts': { GET: 'viewer' },
    // A Step of a Team chat's reply opened (#4530): any Member who sees the Agent, a Viewer too, as they read it live.
    'app/api/team-chat-step/route.ts': { GET: 'viewer' },
    // A Team chat's Turn stopped (#2082, ADR 0041 items 5 and 7): any Member who may write stops it; a Viewer has no Stop, and
    // stopTeamChat checks conversation_can_write again before the Engine is asked.
    'app/api/team-chat-stop/route.ts': { POST: 'contributor' },
    // "/" in a Team chat (#4476, ADR 0090): a Member who may write lists and runs the Agent's Skills and the commands that fit it.
    // Which command each Role runs is lib/engine-commands.mjs's, checked again on every run; a Viewer has no box and no list.
    'app/api/team-chat-commands/route.ts': { GET: 'contributor', POST: 'contributor' },
    // The goal and the loop of a Team chat paused, resumed or ended (#5069, ADR 0097): any Member who may write, whoever set them.
    // Resume needs the Role that may start one, read again for the act (lib/team-chat-shelf.ts); a Viewer has no button.
    'app/api/team-chat-shelf/route.ts': { POST: 'contributor' },
    // #2083: a Member who may write answers a Team chat Turn's question or Permission request; a Viewer reads the card only.
    'app/api/team-chat-answer/route.ts': { POST: 'contributor' },
    // A Member's reaction on a Team chat's message (#5083): as writing there, never a Viewer's.
    'app/api/team-chat-react/route.ts': { POST: 'contributor' },
    // The Members a Team chat's message may mention (#5084), for one who may write there; a Viewer has no box and no list.
    'app/api/team-chat-readers/route.ts': { GET: 'contributor' },
    // A Member's own mentions in the Company's Team chats (#5084), read and marked read by them alone, a Viewer too.
    'app/api/team-chat-mentions/route.ts': { GET: 'viewer', POST: 'viewer' },
    // A file an Agent handed over in its Team chat (#4445): whoever may read the chat, a Viewer included, opens it.
    'app/c/[slug]/files/team/[agent]/[file]/route.ts': { GET: 'viewer', HEAD: 'viewer' },
  },
};
