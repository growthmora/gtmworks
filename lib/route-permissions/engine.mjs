export const engine = {
  routes: {
    // The Company's own Hermes dashboard (#869, lib/engine-dashboard.mjs): its every page, API route and code file is the
    // install owner's alone, in a Company they are an active Administrator of (#915, decision 0081); anyone else, another
    // Administrator included, gets the missing page. Its sockets, on the web server, ask this same entry, and ask it again
    // while they are open (#870).
    'app/c/[slug]/hermes/[[...path]]/route.ts': { GET: 'installOwner', HEAD: 'installOwner', POST: 'installOwner', PUT: 'installOwner', PATCH: 'installOwner', DELETE: 'installOwner', OPTIONS: 'installOwner' },
    // Settings › Engine logs and system (#3707): the install owner's reads of the Engine's logs, system stats and hooks,
    // and its own doctor, security audit and prompt-size actions. Only an Administrator who is the install owner.
    'app/api/engine-ops/route.ts': { GET: 'installOwner', POST: 'installOwner' },
    // Settings › Providers' sub-agent routing list (#3707): the Engine's own delegation backends for the Company's main
    // Agent profile, read-only for any Member who reaches Settings.
    'app/api/subagent-routing/route.ts': { GET: 'viewer' },
    // Whether the Company's Agents still run an earlier version than the app (#4491), for the line that says so: any Member.
    'app/api/agents-older/route.ts': { GET: 'viewer' },
    // The code the Hermes dashboard's lazily loaded pages ask for at the root, for the install owner whose page asked for it.
    'app/assets/[...path]/route.ts': { GET: 'installOwner', HEAD: 'installOwner' },
    // The Engine settings gtmworks lists (#125): any Member reads them; only an Owner writes one, which
    // lib/engine-settings.mjs and log_engine_setting check again. The same write changes a setting of an Agent's Advanced
    // settings (#1212), so a Member who is not an Administrator changes none of them.
    'app/api/agent-settings/route.ts': { GET: 'viewer', POST: 'owner' },
  },
};
