file: `install-quiet.spec.ts`
promise: A person's use of the app moves the install's last-use time the updater reads (#2889): a page opened, a link followed inside the app and a request that writes move it; an open tab that only polls and a signed-out visit do not.
runtime: 15 s
also guarded by: person-use.test.mjs (the proxy's rule), supabase/tests/install_updates.sql (who may move the time), get-updater.test.mjs and get-quiet-hour.test.mjs (the updater's quiet hour)
decision: new

## Cases

| `install-quiet.spec.ts` "a page opened, a link followed and a request that writes mark the install used; a tab that only polls does not" | stays | #2889: the install owner signs in and Settings opens, which marks the install used; with the time cleared, five in-page reads on a timer leave it empty; following Settings' Backup link inside the app, a reload and a POST each mark it again; signed out, opening the sign-in page marks nothing. |
