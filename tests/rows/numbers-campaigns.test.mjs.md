file: `numbers-campaigns.test.mjs`
promise: #4200: asked directly, Numbers' routes give the campaigns and a campaign's ads to an Administrator and a Manager alone, refuse everyone else before the Engine is asked, ask each Company's own Engine through its own profiles alone, and turn an answer that is not whole into "could not be read", one app's leaving the other's figures.
runtime: 4 s
also guarded by: plugin-campaigns.test.mjs (what the plugin reads), route-permissions.test.mjs (the table)
decision: new (#4200)
