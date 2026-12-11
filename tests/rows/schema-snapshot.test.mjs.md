file: `schema-snapshot.test.mjs`
promise: The generated file of the database's shape (`supabase/schema.sql`) drops the lines that differ between two dumps of one schema, says it is generated, holds tables, functions, policies and grants, and is checked by the database job.
promise: (#780)
runtime: 0.1 s
also guarded by: `ci.sh database` (`node scripts/schema-snapshot.mjs check`: the committed file against the migrations)
decision: new
