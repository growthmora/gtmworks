export const apps = {
  routes: {
    // The vendor's way back after an app sign-in (#30): the Company is known only from the person's own open sign-in, which
    // row-level security shows to that Company's Owners alone, and finish_app_sign_in checks the Owner again.
    'app/api/apps/callback/[app]/route.ts': { GET: 'signedIn' },
    // Any Member reads the Company's apps and their states (#201); only an Owner connects or disconnects one.
    'app/api/company-apps/route.ts': { GET: 'viewer', POST: 'owner' },
    // The Owner's own MCP server (#458): adding, testing and removing one is the Owner's alone, checked again in
    // lib/company-servers.mjs.
    'app/api/company-servers/route.ts': { POST: 'owner' },
    // The keys the Company's tools use (#1132): an Administrator alone enters, replaces
    // or removes one, which lib/tool-keys.mjs checks again with is_company_owner; no other Role is offered the screen.
    'app/api/tool-keys/route.ts': { POST: 'owner' },
    // The Company's saved sign-ins (#5403, ADR 0098): an Administrator alone adds, changes or removes one, which
    // lib/saved-sign-ins.mjs checks again with is_company_owner; no other Role is offered the screen or reads the list.
    'app/api/saved-sign-ins/route.ts': { POST: 'owner' },
  },
};
