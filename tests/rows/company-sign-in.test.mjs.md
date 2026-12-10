file: `company-sign-in.test.mjs`
promise: A Company signs in once on its own Engine (#384): the one-Company-or-several sign-in, the shared sign-in state and the shared Engine warning are gone from the sources, the screens, both catalogues and the tests; the sign-in page says "One account serves one Company." in both languages; Settings shows the `gtmworks sign-in claude --company` command; and the migration that replaces the sign-in target drops the install's Company count and the shared Engine question.
runtime: 0.4 s
also guarded by: company-sign-in.spec.ts (the page)
also guarded by, company-profiles.test.mjs (the Engine's sign-in)
also guarded by, get.test.mjs (the command)
decision: new
