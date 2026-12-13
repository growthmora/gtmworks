file: `conversation-turns-team-files.test.mjs`
promise: A Team chat message's files (#2084, docs/engine-probes/team-chat-file.md) are written with the Engine's `file.attach` on a socket session that resumed the Agent's Bot Chat, in the Agent's own attachments folder, a taken name numbered and a name with a space quoted; the Run whose words open with their `@file:` lines is read with the files and the chat keeps the lines.
promise: Each file is also copied byte for byte into the Agent's own `attachments/` folder of the work folder through the plugin's Library upload, a binary file and a name with brackets or in Arabic included, under the name the Engine kept, a name already there numbered and never written over; a copy that fails fails the send, and the name is held to the Library's rule for a name (#3255).
promise: A staging tried again, after it was lost or failed on a later file, finds the copy already in the work folder that holds the same bytes, under the Member's name, a numbered one or the Engine's, before any copy is made, and gives its path; no second copy is written, a file of that name with other bytes is kept, and with no match the copy is made under the Engine's name, numbered past 20 as the Engine numbered it (#3269).
promise: No files asks the Engine nothing, a Bot Chat the Engine cannot resume writes nothing and is refused, and an Engine out of reach is told unreachable.
runtime: 0.3 s
also guarded by: team-chat.spec.ts (a Member attaches, pastes or drops a file on the Team chat page)
decision: new (#2084)
decision, extended (#3255)
decision, extended (#3269)
