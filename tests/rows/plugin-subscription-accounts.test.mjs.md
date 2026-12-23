file: `plugin-subscription-accounts.test.mjs`
promise: #4163: the plugin's route answers each listed subscription account's entry id, email and whether the one provider-wide usage slot belongs to it, never a token, a preview or any other claim; ChatGPT's email comes from its token claims, Claude's is asked once per token owner from Anthropic's profile route with refused or slow answers null and asked again on a later visit; a slot read for another account is not shown and starts the current account's own read, and Claude's association follows the entry id until a fresh snapshot lands.
runtime: 1 s
also guarded by: provider-usage.test.mjs (the driver reads it), company-profiles.test.mjs (the driver and the part per Role)
decision: new (#4163)
