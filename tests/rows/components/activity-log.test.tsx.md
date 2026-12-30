file: `components/activity-log.test.tsx`
promise: The Activity log's filters and empty note: a filter that matches nothing says so in place of the rows, still holds once the page has loaded and offers everything back with the note's own link, and an empty log says it is empty; a filter whose person or Agent is no longer listed shows on its own option, and Everyone clears only it (moved from activity-log.spec.ts, #218)
promise; the day headings, a row's time and a feed's day · time the server drew in UTC, hidden, read in the reader's zone once the page hydrates in Cairo, in English and Arabic, with no hydration error, through the one reader-zone rule (#818)
promise; an Agent's own Skill and memory saves read under the Agent's name and face, the Skill named and no note, in English and Arabic (#1568)
promise; a learned or improved Skill's name is a link to its page for the Roles that read Learning, and stays plain for a Viewer, a removed Skill or a name the page would not accept, in the log, the details' log and the one-line feeds, in English and Arabic (#2066)
promise; an act an Outside assistant made says “from Claude” beside its time, in English and Arabic, and a row made in the browser says nothing of the kind (#2139)
promise; Who offers those who left the Company in a group of their own, and filters the log by them.
runtime: 0.4 s
also guarded by: activity-log.spec.ts (the filters read by the server)
also guarded by; activity-log.test.mjs (the filter rule)
decision: new
decision, extended (#2066, #2139)
