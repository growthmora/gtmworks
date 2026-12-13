file: `app-history.test.mjs`
promise: An App's page reads who added it and who last signed it in from the Activity log's own rows (#2519): the App's first app_connected row is its adder and date, its latest row the Apps screen wrote is its signer and date, an App with no row reads as unknown, a give the main Agent made as an Agent was made says so and is never read as a sign-in, a person no longer named is not made up, a log that cannot be read is not called unknown, and only who and when leave the read.
promise: An App whose first app_connected row was written later for an Add whose own line was lost reads as added by someone unknown, and a later such row after the first changes nothing; such a row is never the latest connect (#3111).
runtime: 0.1 s
also guarded by: `app-history.spec.ts` (the page, and the Activity log's policy on the running app)
decision: new
decision, extended (#3111)
