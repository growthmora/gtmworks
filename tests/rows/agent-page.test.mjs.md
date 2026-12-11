file: `agent-page.test.mjs`
promise: The Agent page's secret check runs after the Company permission check: a signed-in person with no Role in the Company is refused 403 before their 600,000-character About is read for secrets or anything is written, and a Manager's text with a key in it is still refused 400 before any write, their ordinary text saved (#2019).
promise: A save of the instructions or of a Skill switch whose refresh of the open Conversations could not be asked answers `openKept`, and one of a field outside the stored prompt says nothing of it, and the last refresh asked decides when one save asks twice (#2538).
runtime: 0.3 s
also guarded by: agent-settings.spec.ts (the page and the route)
decision: new
decision, extended (#2538)
