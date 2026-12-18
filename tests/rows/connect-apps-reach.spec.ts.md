file: `connect-apps-reach.spec.ts`
promise: A Connect apps search that finds no App lists the Skills the Company's Agents have whose name or description holds it, each with the Agents that have it linked to their Skills, read from the Engine, and always offers "Your own tool (MCP)" (an Administrator's to add) (#2515).
promise: A search no App and no Skill answers says nothing in gtmworks reaches it today.
promise: It reads the same in Egyptian Arabic, in light and dark.
promise: A Viewer is never shown a Skill of an Agent they do not see, and the search makes no request but a read, so gtmworks stores nothing.
runtime: —
also guarded by: components/settings-apps.test.tsx (the empty state alone)
also guarded by: app-skills.test.mjs (the read and the match)
decision: new (#2515)

## Cases

| `connect-apps-reach.spec.ts` "a search no App answers lists the Skills that reach it with their Agents" | stays | The Skills are read from the Engine's profiles (the fake, as the pinned release answers) through the route, the Skill and Agent links leave the sheet for the Agent's page, and the search makes no write; both themes are attached to the run (#2515). Since #3700 one English, dark test (ADR 0070). |
| `connect-apps-reach.spec.ts` "a search no App and no Skill answers says nothing reaches it today, and Your own tool (MCP) opens from every empty search" | stays | The empty answer and an Administrator's way on, through the sheet's own navigation to the own-tool page (#2515). |
| `connect-apps-reach.spec.ts` "the same in Egyptian Arabic, in both themes" | removed | #3700: the Arabic interface, right-to-left layout and light theme are gone (ADR 0070), so there is nothing of its own left to prove. |
| `connect-apps-reach.spec.ts` "a Viewer is never shown a Skill of an Agent they do not see, and has no button to add a tool" | stays | Permissions: the database says which Agents a Viewer sees, and the Skills read follows it, so the Writer's Skill is never sent to them (#2515). |
