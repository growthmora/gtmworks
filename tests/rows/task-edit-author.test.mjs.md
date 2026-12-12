file: `task-edit-author.test.mjs`
promise: #2977 (wish #2788, decision 0179): the Card window's Activity names who edited a Task's title or description.
promise: Over the Hermes wire fake through gtmworks's plugin route: a person's rename, description edit and to-do tick each read in the Activity with their name and the field it changed, none through the Engine's own PATCH, and a stale save records nothing
promise; an Agent's edit (the Engine's edit_task: field names, no author) reads with the Agent whose Run was open then, and one with no Run open or from the Engine's own dashboard (no payload) names no one
promise; gtmworks writes nothing of an edit, and the Engine's event holds the field names and the person only, never the text.
promise: Over the plugin's own Python with a stand-in Kanban store: the field and the event naming the person are one write, the text kept nowhere else, a stale save, an unknown Card, an empty title, both or neither field and no person refused.
runtime: 0.3 s
also guarded by: kanban-card-edit.spec.ts (the Activity in the Task window in English and Egyptian Arabic)
decision: new
