file: `components/sidebar-view-provider.test.tsx`
promise: After the Shell failed to read a person's sidebar view, a change is made again on the kept view before it is saved: an Agent ticked in the filter is added to the Agents kept there, which stay; with the view read, a change is saved at once with no read first; a read whose body cannot be read saves nothing and the next change reads again; a section that works while hidden (the Add-ons) is the same part when shown again, and keeps what it held (#3426).
runtime: —
also guarded by: sidebar-view-route.test.mjs (the route that reads and keeps the view)
also guarded by, sidebar-view.spec.ts (the view kept across a reload and a second browser)
decision: new (#3426)
