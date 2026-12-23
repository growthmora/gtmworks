file: `gateway-outside-assistant.test.mjs`
promise: The install's own gateway image, given the file it serves (`scripts/install-nginx.conf`), passes an Outside assistant's token to Auth for the three reads its connection needs and refuses it for every other request to Auth and to Storage, wherever the claim that names its client starts in the token, whether the token is signed with the secret or the install's own key, and the same for the ID token beside it (#4456); a person's own sign-in and a request with none pass as before (#2134, ADR 0051 item 1).
runtime: 10 s
also guarded by: outside-assistant.spec.ts (a real assistant's token at every door)
also guarded by, supabase/tests/outside_assistant_door.sql (the database's API)
decision: new
