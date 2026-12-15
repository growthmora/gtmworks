file: `install-owner.test.mjs`
promise: `gtmworks install-owner --email <email>` asks the web container to hand the install's ownership to one Administrator, needs an email, and refuses while a restore runs; the script refuses an email no Person has and a Person who is no Administrator, says who owns the install either way, the runtime image carries it, and Settings › Your account's refusal names the command in English and Arabic (#2685, #3420).
promise, A done handover is reported with the email the write named, even when reading the owner back afterwards fails (#2992).
runtime: 0.4 s
also guarded by: supabase/tests/install_owner_handover.sql
also guarded by, `install-companies` (`scripts/ci-install-check.sh`)
decision: new (#2685)
decision, extended (#2992)
decision, extended (#3420): the refusal moved from the Plan board's Account page to Settings › Your account
