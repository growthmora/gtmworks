file: `install-outside-assistant.test.mjs`
promise: The install check of an Outside assistant's first connection passes a stand-in install that answers as a well-configured one, from /mcp's 401 through discovery, registration, the real consent page, Approve, Deny, Revoke and an earlier session, with no token, code or client id in its output (#3065).
promise: It fails, printing no secret, an install whose Auth metadata has a blank issuer and relative endpoints (the reported fault), another issuer, a trailing slash, no consent page, a code on Deny, or a revoke that leaves the assistant in (#3065), and one that answers a client's `openid` with a 500, signs its ID token with a key it does not publish, or refuses the anon key (#4456).
promise: A new install and an update of an older one give Auth an ES256 key of the install's own with the secret still verifying, Auth alone holds the private key, and an update changes no key it finds (#4456).
promise: The install sets Auth's issuer from its own public origin, never blank, and the install proof runs the check on the proxy area's fresh install and after the release-update area's update, with a session kept before it in a file no one else reads (#3065).
runtime: 1.7 s
also guarded by: install job
decision: new (#3065)
