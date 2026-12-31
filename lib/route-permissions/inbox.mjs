export const inbox = {
  routes: {
    // A whole screen (#5781, ADR 0115): its read decides who is answered what, as its page does.
    'app/api/screens/inbox/route.ts': { GET: 'public' },
  },
};
