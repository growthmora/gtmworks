file: `addons.test.mjs`
promise: gtmworks's official catalogue of Add-ons (#1367, ADR 0045): it lists the Plan board alone, at the version of the Add-on's own package, named and described in both languages, and nothing outside it is ever found; the database and the compose file know the same Add-ons, and the compose service starts only in its own profile; the Add-ons page's reading of a row (on only once the install has it running, waiting, working)
promise; only an install from source files, which has no updater, is told to run the installer to carry a request out; and the Activity log's lines for an install, a removal and a data deletion, by the Add-on's name, in both languages.
runtime: 0.1 s
also guarded by: addons.spec.ts (the whole page in a browser)
also guarded by, supabase/tests/addons.sql
decision: new (#1367)
