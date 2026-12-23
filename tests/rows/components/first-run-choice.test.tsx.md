file: `components/first-run-choice.test.tsx`
promise: First run's second step (#186, #953): "With a team" and Continue open "Who’s on your team?" with the focus in the first name field, while "Alone" and Continue open the workspace in one step; Back and Escape return to the question with the team chosen and nothing made, and Back's chevron points right in Arabic and left in English, as the reference draws it; "Add member" adds a focused row that starts as Contributor, and a row is removable only while there is more than one; only named rows are sent, trimmed with their Roles, an empty row is ignored, and with no name at all there is no link to make, only Skip; the Invite links the action made are shown once, in full, each with a copy button, and the question stays until "Done" is pressed; a save that fails after they were made keeps them on screen and the next press only saves the answer; in English and Arabic.
promise: Enter in a name field opens the links, never Skip.
promise: An answer whose save draws the layout again without the question still plays its exit, opens the Conversation and then frees the workspace (#789).
runtime: 4 s
also guarded by: first-run.spec.ts (the links and the mailbox through the server)
also guarded by; supabase/tests/work_mode.sql and invite_links.sql (who may answer and make a link)
decision: new
