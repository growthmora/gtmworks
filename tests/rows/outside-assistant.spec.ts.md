file: `outside-assistant.spec.ts`
promise: An Outside assistant connects from the `/mcp` address alone: the client reads the protected-resource and authorization-server metadata and registers itself, the browser signs in and approves or denies on gtmworks's own consent screen, the account page lists it with when it was granted and last used, and Revoke refuses its next call with the OAuth error that makes a client sign in again.
runtime: 30 s
also guarded by: outside-assistant-mcp.spec.ts (the tools and the token)
also guarded by, route-permissions.test.mjs (`/mcp`'s level)
decision: new (#2134)

## Cases

| `outside-assistant.spec.ts` "a client given only the /mcp address finds the sign-in and registers itself" | stays | The discovery an MCP client does: the 401's `WWW-Authenticate` names the protected resource metadata, the SDK reads it and the authorization server's metadata, and dynamic registration returns a client id. `outside-assistant-mcp.spec.ts` uses the same registration for its token. |
| `outside-assistant.spec.ts` "sign-in, then consent names the assistant and its Role; Deny grants nothing, Approve a token, and Revoke refuses the next call" | stays | The whole browser seam: a signed-out person is sent to gtmworks's sign-in and returns to the consent screen, which names the assistant, the Role and the host it sends the sign-in back to; Deny sends `access_denied` and leaves no grant; Approve issues a token, the account page lists the assistant, one `/mcp` call marks it used, Revoke removes it, and the next call is refused with `invalid_token`. |
| `outside-assistant.spec.ts` "a person with no Company keeps Revoke on the no-company page" | stays | A grant made before the person left their Companies is still revocable: the no-company page reads the grants and the last use, shows the assistant, and its Revoke makes the next `/mcp` call 401. It reuses the same `AssistantsWithAccess` and `revokeOutsideAssistant` as the account page. |
