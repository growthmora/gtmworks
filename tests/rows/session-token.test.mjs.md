file: `session-token.test.mjs`
promise: A page's sign-in check reads who the session's access token names and refuses at once a token that could never pass: past its expiry, for another audience or role, from another issuer, or naming no person or session (#3672, ADR 0069); the signature is the database's API's to check.
runtime: 0.1 s
also guarded by: page-sign-in-check.spec.ts (each refusal through the real stack), member-page-reads.spec.ts (the check asked beside the page's first reads)
decision: new (#3672)
