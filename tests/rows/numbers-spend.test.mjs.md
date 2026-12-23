file: `numbers-spend.test.mjs`
promise: #4198: asked directly, Numbers' routes give the ad spend to an Administrator and a Manager alone and the ad accounts to an Administrator alone, refuse everyone else before the Engine is asked, ask each Company's own Engine through its own profiles alone, and turn an Engine that fails or answers otherwise into "could not be read".
runtime: 0.8 s
also guarded by: plugin-ad-spend.test.mjs (what the plugin reads), route-permissions.test.mjs (the table)
decision: new (#4198)
