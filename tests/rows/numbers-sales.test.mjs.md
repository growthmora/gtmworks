file: `numbers-sales.test.mjs`
promise: #4199: asked directly, Numbers' route gives the leads, sales and revenue to an Administrator and a Manager alone and takes a rule from an Administrator alone, refuses everyone else before the Engine is asked, asks each Company's own Engine through its own profiles alone, and turns an Engine that fails or answers otherwise into "could not be read", part by part.
runtime: 0.8 s
also guarded by: plugin-sales.test.mjs (what the plugin reads), route-permissions.test.mjs (the table)
decision: new (#4199)
