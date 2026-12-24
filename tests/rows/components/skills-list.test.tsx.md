file: `components/skills-list.test.tsx`
promise: The Skills page's list: the Agent chips, the search and the four groups with their counts, each Skill by its plain name and never its raw name (#2039).
promise: One Agent picked, its switch saves at once through the save an Agent's Skills tab makes (POST /api/agent-page, `skill:<name>`) with Saved, a toast and Undo, which saves it back (#2039).
promise: A switch saved while open Conversations kept their skills says so in its toast, Saved and Undo kept (#2039).
promise: Undo pressed again while it saves is one save (#2039).
promise: A switch the Engine did not save goes back and says so (#2039).
promise: All agents, each Skill some Agent lacks says who has it ("Off for everyone", "On n of m") and opens to its description and one switch per Agent (#2039).
promise: A search finds a Skill by plain name, description and raw name ("Also called"), hides groups with no hit, and the empty state's Clear search empties it and puts the focus back (#2039).
promise: A shared-folder Skill shows its state and why, with no switch, and a Role that may not change Skills reads no switch (#2039).
promise: Karim's case, humanizer off for Lead in at most 3 presses at 390 (#2039).
promise: The list in Arabic (#2039).
runtime: 13 s
also guarded by: skills-page.test.mjs (the model)
also guarded by, skills.spec.ts (the page on the local stack)
decision: new (#2039)
