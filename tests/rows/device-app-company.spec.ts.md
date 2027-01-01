file: `device-app-company.spec.ts`
promise: In the Device app a person goes between the Agents, an Agent and its tabs, the Skills, the Library and Settings and its sections with no page asked of the server but the one that starts the app (#5793).
promise: Through both doors a file open in its window, an Agent's tab and a section of Settings keep their address over a load, Back and Forward, and a long section comes back as far down as it was left (#5793).
promise: Through both doors a change left unsaved on an Agent's page or in Settings is asked about before the person leaves it: by a link, by a tab, and by a load (#5793).
promise: With no connection the way from the Device app to a page of the server's says so, keeps what is written, and goes on once there is one (#5793).
promise: Empty, refused, not found and a failed read each say so in the Device app, at 1440 and 390 px, and Try again reads again (#5793).
promise: The Agents, an Agent's Settings, the Skills, the Library and a section of Settings look the same through both doors, pixel for pixel, at 1440 and 390 px (#5793).
runtime: 70 s
also guarded by: the screens' own specs, which run through the Device app's door too (tests/doors.ts)
decision: new (#5793)

## Cases

| `device-app-company.spec.ts` "between the Agents, an Agent, the Skills, the Library and Settings no page is asked of the server but the one that starts the app" | stays | New (#5793): Only a browser over the running app tells which documents the window asks for as a person moves. |
| `device-app-company.spec.ts` "opened, loaded again, Back and Forward keep the address, the place and what is open: server" | stays | New (#5793): The browser's own history and reload over the server's pages, which the next case is held to. |
| `device-app-company.spec.ts` "opened, loaded again, Back and Forward keep the address, the place and what is open: device" | stays | New (#5793): The same over the Device app's own router. |
| `device-app-company.spec.ts` "a change left unsaved is asked about before the person leaves it: server" | stays | New (#5793): The browser's own question at a load, and the links of the whole frame, need the whole page. |
| `device-app-company.spec.ts` "a change left unsaved is asked about before the person leaves it: device" | stays | New (#5793): The same over the Device app's own links and router. |
| `device-app-company.spec.ts` "with no connection the way to a page of the server's says so and keeps what is written, and goes on once there is one" | stays | New (#5793): Only a browser loses the page to its own error page when a load has no network. |
| `device-app-company.spec.ts` "empty, refused and failed, on a phone too, each says so in the Device app" | stays | New (#5793): What each state looks like is the whole page's, drawn from the server's own answers. |
| `device-app-company.spec.ts` "the Agents looks the same through both doors, on a computer and on a phone" | stays | New (#5793): The whole page drawn by each door, compared pixel for pixel. |
| `device-app-company.spec.ts` "an Agent's Settings looks the same through both doors, on a computer and on a phone" | stays | New (#5793): The whole page drawn by each door, compared pixel for pixel. |
| `device-app-company.spec.ts` "the Skills looks the same through both doors, on a computer and on a phone" | stays | New (#5793): The whole page drawn by each door, compared pixel for pixel. |
| `device-app-company.spec.ts` "the Library looks the same through both doors, on a computer and on a phone" | stays | New (#5793): The whole page drawn by each door, compared pixel for pixel. |
| `device-app-company.spec.ts` "a section of Settings looks the same through both doors, on a computer and on a phone" | stays | New (#5793): The whole page drawn by each door, compared pixel for pixel. |
