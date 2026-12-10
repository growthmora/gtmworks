file: `password-link.test.mjs`
promise: A password link's secret sits after `#` and the page sends it in a body, only the hash reaches the database from the action and the route (claimed before the password is set)
promise, and the sign-in screens send no reset email (#954).
runtime: 0.1 s
also guarded by: password-link.spec.ts
also guarded by, supabase/tests/password_links.sql
decision: new (#954)
