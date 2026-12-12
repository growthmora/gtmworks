file: `company-password-link.test.mjs`
promise: `gtmworks company password-link <Company> --email <email>` asks the web container for one Administrator's password link and prints only it, needs both a Company and an email, and refuses while a restore runs; the script names the Company by its id or exact name (refusing none or two)
promise, refuses an email no Person has and a Person who is not an Administrator of that Company, sends only the secret's hash to the one server function, and prints the secret only in the link; the runtime image carries the script (#955).
promise: the runtime image's line of Company commands carries `scripts/install-owner.mjs` beside them (#2685)
runtime: 0.3 s
also guarded by: supabase/tests/password_link_command.sql
also guarded by, `install-companies` (`scripts/check-install-password-link.mjs`)
decision: new (#955)
decision, extended (#2685)
