file: `fallback-model.test.mjs`
promise: The Fallback model (#622)
promise, read from each Agent's profile since #937, and a Run it answered instead of the model the Run was to run on (the one it named, or the Agent's own read from its profile) logged once by the database, nothing logged when that model answered, the profile holds None, its chain cannot be read, another provider or another model of the Fallback model's provider answered, the profile's own model cannot be read or the Run failed, and a database refusal leaving the close as it is (#644): a choice is one provider/model as the pickers take it, None an empty chain and a chain reads as its entries; the worker starts with no Fallback model loop and keeps the Provider accounts loop; the driver reads both of the Engine's chain keys and replaces the chain whole, a stale Engine is a mismatch, and a profile's chain reads as text, None or unread; a Run that ran out of every account ends as `no_access`.
runtime: 0.3 s
also guarded by: company-apply.test.mjs (the apply to every Agent)
also guarded by; supabase/tests/fallback_model_moves.sql (the move's entry)
also guarded by; provider-fallback.spec.ts (None, the fallback and an exhausted fallback on the app)
also guarded by; hermes-runs.test.mjs (the Engine's exhausted copy read as `access`)
decision: new
