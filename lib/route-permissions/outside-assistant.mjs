export const outsideAssistant = {
  routes: {
    // An Outside assistant (ADR 0051, #2134): the MCP server a client reaches with its own OAuth token. The route proves the
    // token is an OAuth client's live session, then each tool asks the same Role rules as the browser route it mirrors.
    'app/mcp/route.ts': { GET: 'outsideAssistant', POST: 'outsideAssistant', DELETE: 'outsideAssistant' },
    // The OAuth protected resource metadata a client reads from the /mcp address alone (#2134, ADR 0051), at the
    // /.well-known path the proxy rewrites here (a folder cannot start with a dot).
    'app/well-known/oauth-protected-resource/[[...path]]/route.ts': { GET: 'public' },
    // The Plan board's Applications page (#2584): a signed-in person reads their own Outside assistants (ADR 0051) and revokes
    // one of theirs, as their account page does; Supabase Auth's own calls keep both to the signed-in person's own grants.
    'app/api/account/assistants/route.ts': { GET: 'signedIn' },
    'app/api/account/assistants/[client]/route.ts': { DELETE: 'signedIn' },
  },
  actions: {
    // An Outside assistant's consent decision (#2134, ADR 0051): the signed-in person approves or denies the request
    // Supabase Auth sent them to, and the auth server checks the request belongs to them.
    decideOutsideAssistant: 'signedIn',
    // Revoking an Outside assistant (#2134): the signed-in person revokes their own grant, which the auth server keeps to
    // them; the next /mcp call is refused.
    revokeOutsideAssistant: 'signedIn',
    // An Administrator ending one Member's Outside assistant (#2140, ADR 0051): only an Administrator of the Company,
    // which revoke_company_outside_assistant checks again; the next /mcp call is refused.
    revokeCompanyOutsideAssistant: 'owner',
  },
};
