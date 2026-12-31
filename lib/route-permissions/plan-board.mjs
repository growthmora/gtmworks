export const planBoard = {
  routes: {
    // The Plan board Add-on (#1366, ADR 0045, lib/plan-board-gate.mjs): its every page, API route and file is any active
    // Member's of the Company, a Viewer included, and a Guest's of it (#1371); anyone else gets the missing page. Its
    // sockets, on the web server, ask this same entry, and ask it again while they are open. What each Role, and a Guest,
    // may do on a board is the Add-on's to decide, from the Role the gate passes it.
    'app/c/[slug]/plan/addon/[[...path]]/route.ts': { GET: 'guest', HEAD: 'guest', POST: 'guest', PUT: 'guest', PATCH: 'guest', DELETE: 'guest', OPTIONS: 'guest' },
    // The three tools of an Agent mentioned on a Plan card (#1384, lib/plan-board-agent.mjs): reached from the Engine with
    // its Run's grant alone, which acts for the Member who mentioned it on that board and card while the Run lasts.
    'app/api/plan-board/agent/[...tool]/route.ts': { GET: 'runGrant', POST: 'runGrant' },
    'app/api/plan-board/member/[...tool]/route.ts': { GET: 'companyKey', POST: 'companyKey', PATCH: 'companyKey', PUT: 'companyKey', DELETE: 'companyKey' },
    // A whole screen (#5781, ADR 0115): its read decides who is answered what, as its page does.
    'app/api/screens/plan/route.ts': { GET: 'public' },
    'app/api/screens/plan-run/route.ts': { GET: 'public' },
    // A message the install received for the Plan board (#1396), from the install's mail service: no session, only the
    // install owner's receiving secret, which lib/plan-board-email.mjs checks before anything is read or passed on.
    'app/api/plan-board-email/route.ts': { POST: 'public' },
    // The Plan board's web app manifest (#1397): what a phone installs on its home screen. A browser fetches it with no
    // cookies, so it is anyone's; it reads nothing and says only the Plan board's name and the address it was asked for.
    'app/api/plan-board/manifest/route.ts': { GET: 'public' },
  },
};
