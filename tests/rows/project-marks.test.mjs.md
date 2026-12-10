file: `project-marks.test.mjs`
promise: A project another Member makes or changes reaches this person's sidebar without a reload (#1692): against the fake Engine with each `projects.*` call counted, nothing of the projects is asked until a poll asks for a read; a poll's read asks each Engine profile for `projects.list` once (two Agents on one profile share it) and never `projects.tree`, holding one mark per Agent and telling only the Agents named; however many polls ask within 15 seconds the Engine is asked once per profile, and again 15 seconds after the last read; making, renaming, colouring, hiding, showing, setting active and deleting a project each change its Agent's mark, which is always the mark of what the sidebar's own read draws, and leave another Agent's mark; the next read is 15 seconds after the last one began, however long it took; a read of the Company's Agents that fails keeps every mark (the socket flag's read went with the switch, #1511).
runtime: 0.3 s
also guarded by: components/projects-live.test.tsx (the page reads the projects again only when a mark changed)
also guarded by, projects.spec.ts (two Members' sidebars in the browser)
decision: new (#1692)
