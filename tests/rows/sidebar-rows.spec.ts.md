file: `sidebar-rows.spec.ts`
promise: The Conversations panel shows the Engine session list's preview under a row's title with Rows › Two lines and not with One line, the choice is kept on the server, and the second line shows in both compact and comfortable densities (#3906).
runtime: 1 min
also guarded by: sidebar.test.mjs (the view accepts Rows one or two, one line by default)
also guarded by, sidebar-view-route.test.mjs (the stored view keeps Rows two lines)
also guarded by; components/sidebar-rows.test.tsx (the menu and second line)
decision: new (#3906)

## Cases

| `sidebar-rows.spec.ts` "Two lines shows the Engine preview under the title in both densities, One line does not, and the choice stays on the server" | stays | New (#3906): One line by default has no second line; Two lines shows the Engine session list's preview under the title with its own direction, kept on the server and after a reload; Comfortable in Settings › Your account shows it too, and One line removes it; screenshots of compact one/two and comfortable two/one. |
