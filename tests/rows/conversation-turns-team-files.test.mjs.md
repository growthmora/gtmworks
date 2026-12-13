file: `conversation-turns-team-files.test.mjs`
promise: A Team chat message's files (#2084, docs/engine-probes/team-chat-file.md) are written with the Engine's `file.attach` on a socket session that resumed the Agent's Bot Chat, in the Agent's own attachments folder, a taken name numbered and a name with a space quoted; the Run whose words open with their `@file:` lines is read with the files and the chat keeps the lines.
promise: Each file is also copied byte for byte into the Agent's own `attachments/` folder of the work folder through the plugin's Library upload (#3255, docs/engine-probes/team-chat-file-read.md), a binary file and a name with brackets or in Arabic included, under the name the Engine kept, a name already there numbered and never written over; a copy that fails (a stopped sandbox, an `attachments` entry that is no folder) fails the send, and the name is held to the Library's rule for a name.
promise: No files asks the Engine nothing, a Bot Chat the Engine cannot resume writes nothing and is refused, and an Engine out of reach is told unreachable.
runtime: 0.3 s
also guarded by: team-chat.spec.ts (a Member attaches, pastes or drops a file on the Team chat page)
decision: new (#2084); the work folder copy added (#3255)
