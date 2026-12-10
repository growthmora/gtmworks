file: `provider-names.test.mjs`
promise: The name the Administrator gives each Provider (#618)
promise, kept in the Provider's one row beside its place and its switch (#940): a name is trimmed and sent to `name_provider` by the provider and the Engine's id for its account (or `key`)
promise, an empty one gives back the kind's own name; a name past 60 characters, a control character, or a provider or account that is not the Engine's is refused before the database; the database's refusal reaches the route as a code, never its text; the names read by Provider from `provider_order`, a row with no name read as none.
runtime: 0.1 s
also guarded by: supabase/tests/provider_names.sql (the Administrator alone writes, every Member reads, no other Company reads or changes them, a removed Provider's name goes with its row)
decision: new
