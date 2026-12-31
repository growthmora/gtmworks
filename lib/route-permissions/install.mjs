export const install = {
  routes: {
    'app/api/client-errors/route.ts': { POST: 'public' },
    'app/api/health/route.ts': { GET: 'public' },
    // Update now (#443, #917): an install-wide request, so no Company names it; install_update and
    // request_install_update_receipt answer the install owner alone and refuse everyone else, in the database, and this
    // table asks before they are called.
    'app/api/install-update/route.ts': { GET: 'installOwner', POST: 'installOwner' },
    // A page followed inside the app (#2889): it answers anyone alike, and only a signed-in member's marks the install used.
    'app/api/install-use/route.ts': { POST: 'public' },
    // What's new as this build ships it, for the Plan board's What's new menu (#2451): any signed-in person reads it, as
    // Settings › About is everyone's; the update itself stays the install owner's.
    'app/api/whats-new/route.ts': { GET: 'signedIn' },
    // What a person waited for in a Conversation, as their browser measured it (#762): ids and milliseconds only,
    // rate-limited as a client error is.
    'app/api/waits/route.ts': { POST: 'public' },
    // The Turns the owner holds open, read by a page process of this install (#3532): no session, only the key this
    // install's web processes derive from the service key, which lib/open-turns-read.mjs checks before anything is read.
    'app/api/open-turns/route.ts': { GET: 'public' },
    // How long the web process's event loop kept requests waiting (#3755), read by the pair handoff proof: no session, only
    // the same install key, which lib/event-loop-read.mjs checks before it answers.
    'app/api/event-loop/route.ts': { GET: 'public' },
    // Update ready (#442): the install owner alone is told a newer gtmworks exists and the command that installs it (#917).
    'app/api/update/route.ts': { GET: 'installOwner' },
    // The licenses Settings › About opens (#616): gtmworks's own and the third-party notices, as public as the repository.
    'app/licenses/[name]/route.ts': { GET: 'public' },
    // Contact support on the Plan board's Help page (#2582): a redirect to the project's own place to ask, as public as it.
    'app/support/route.ts': { GET: 'public' },
  },
};
