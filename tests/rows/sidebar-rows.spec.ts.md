file: `sidebar-rows.spec.ts`
promise: The Conversations panel shows the Engine session list's preview under a row's title with Rows › Two lines and not with One line, the choice is kept on the server, and the second line shows in both compact and comfortable densities (#3906).
runtime: 1 min
also guarded by: sidebar.test.mjs (the view accepts Rows one or two, one line by default)
also guarded by, sidebar-view-route.test.mjs (the stored view keeps Rows two lines)
also guarded by; components/sidebar-rows.test.tsx (the menu and second line)
decision: new (#3906)

## Cases

| `sidebar-rows.spec.ts` "a row says who it is under its title in both densities, One line does not, and the choice stays on the server" | stays | New (#3906), changed (#4434): Two lines is the default and shows the Agent's name under the title, 44 px high; One line removes it, is kept on the server and after a reload; Comfortable in Settings › Your account shows both the same way; screenshots of compact two/one and comfortable one/two. |
