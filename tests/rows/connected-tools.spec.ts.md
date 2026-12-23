file: `connected-tools.spec.ts`
promise: An Agent's "Connected tools" (#204): each Agent lists its own profile's apps with their states; the Owner disconnects one for that Agent only, with its toast and log row, and Lead's app configuration is unchanged; a Manager and a Viewer read the rows with no button and the route refuses them; an Engine that does not answer gives the apps' line.
promise: Connect on an app another Agent is signed in to connects it at once and opens no window (#4487).
runtime: —
also guarded by: components/connected-tools.test.tsx
also guarded by; company-apps.test.mjs
decision: new (#204, case by case above)

## Cases

| `connected-tools.spec.ts` "each Agent lists its own profile's apps with their states" | stays | What the server reads from the Engine (#204, #1058): each Agent's rows are its own profile's apps on the fake Engine, with their states; an app the Agent was once asked for but its profile lacks is not listed from a copy. `components/connected-tools.test.tsx` draws the rows from given states. |
| `connected-tools.spec.ts` "the Owner's Manage turns rows into Disconnect; Disconnect removes the app from this Agent only, with the toast, the focus on the heading's button and a log row; Done restores the states" | stays | A real save through the server (#204): Disconnect through the apps route removes the app from that Agent's profile only, with the toast, the focus and one log row, and leaves Lead's app configuration byte for byte. `components/connected-tools.test.tsx` guards Manage and Done on their own. |
| `connected-tools.spec.ts` "Connect on an app another Agent is signed in to connects it at once and opens no window" | stays | #4487: through the server and the fake Engine's shared sign-in, Connect for Writer on an app Lead is signed in to connects it, and the browser never opens a window. `components/app-sign-in.test.tsx` guards the order of the ask and the window on its own. |
| `connected-tools.spec.ts` "a Manager reads the rows with no Manage and no Connect, and the route refuses them" | stays | What a Role may do through the server (#204): a Manager reads the rows with no button, and the route refuses both actions. `route-permissions.test.mjs` guards the route per Role. |
| `connected-tools.spec.ts` "a Viewer reads the rows with no Manage and no Connect, and the route refuses them" | stays | What a Role may do through the server (#204): a Viewer reads the rows with no button, and the route refuses both actions. `route-permissions.test.mjs` guards the route per Role. |
| `connected-tools.spec.ts` "an Engine that does not answer keeps the last good list, with no can't-be-read line" | stays | #770: the web process keeps the last good list for a minute, so an Engine that does not answer after a good read shows that list and no can't-be-read line; the line with no good read yet is `components/connected-tools.test.tsx`. |
