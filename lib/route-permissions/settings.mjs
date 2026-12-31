export const settings = {
  routes: {
    // A whole screen (#5781, ADR 0115): its read decides who is answered what, as its page does.
    'app/api/screens/settings/route.ts': { GET: 'public' },
    'app/api/screens/settings-section/route.ts': { GET: 'public' },
    // Settings' Engine-backed parts (#791, #898), each read on its own by the browser; the route holds each part to the
    // Roles its section opens for.
    'app/api/settings-parts/route.ts': { GET: 'viewer' },
  },
};
