export const frame = {
  routes: {
    // Several of the app's reads in one request (#4510): each is answered by its own route, with the check it has in this table.
    'app/api/reads/route.ts': { GET: 'signedIn' },
    // A whole screen (#5781, ADR 0115): its read decides who is answered what, as its page does.
    'app/api/screens/frame/route.ts': { GET: 'public' },
    'app/api/screens/section/route.ts': { GET: 'public' },
  },
};
