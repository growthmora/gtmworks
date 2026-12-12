file: `install-outside-assistant.test.mjs`
promise: The install check of an Outside assistant's first connection (#3065) passes a stand-in install that answers as a well-configured one, from /mcp's 401 through discovery, registration, the real consent page, Approve, Deny and Revoke, and an earlier session, with no token, code or client id in its output; it fails an install whose Auth metadata has a blank issuer and relative endpoints (the reported fault), another issuer, a trailing slash, no consent page, or a revoke that leaves the assistant in; the install sets Auth's issuer from its own public origin, and the install proof runs the check on the proxy area's fresh install and after the release-update area's update, with a session made before it.
runtime: 1.5 s
also guarded by: install job
decision: new (#3065)
