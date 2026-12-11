file: `conversation-import.spec.ts`
promise: A person brings a Claude Code or Codex session into a private Conversation with the Agent they chose (#1498, spec #1460 story 86): the new chat's "Continue from Claude Code or Codex" uploads the session file, the Engine imports it from its own disk and gtmworks opens it as the person's own Conversation with that Agent, its history readable and kept after a reload, and a message sent there goes on as a Turn on the socket with no Run; a Codex log is taken as Codex's by its name; a file that is not a session, no file, and a Codex log sent as Claude Code's are refused with the reason and make nothing; the same session again by its owner opens the same Conversation, and another person bringing it to that Agent is refused; a Viewer is offered nothing.
promise: The uploaded file never stays on the Engine's disk.
promise: A log's user turn ending in another Conversation's `@image:` line is words in the imported thread, and an image a later message of it attaches still draws after a reload (#2009).
runtime: 30 s
also guarded by: conversation-turns-react-branch-import.test.mjs (the holder's import without a browser)
also guarded by, engine-chat-socket.test.mjs (the fake against the probe's section 10)
also guarded by, supabase/tests/conversation_import.sql (the function)
decision: new (#1498)
decision, imported markers' images (#2009)

## Cases

| `conversation-import.spec.ts` "a Claude Code session becomes the person's own Conversation with the Agent they chose, its history readable, and it goes on" | stays | New (#1498): the row names the person and the Agent, the Engine's session is the imported one (source claude-code), nothing is left on its disk, a message sent gets the socket's reply with no Run, and the history stays after a reload. |
| `conversation-import.spec.ts` "a Codex log is taken as Codex's by its name, and imported" | stays | New (#1498): a file named `rollout-…` picks Codex, and its messages show. |
| `conversation-import.spec.ts` "a file that is not a session is refused with the reason, and nothing is made" | stays | New (#1498): the Engine's refusal shows as the catalogue's reason, no file chosen asks for one, and no Conversation row is made or file left. |
| `conversation-import.spec.ts` "an answer lost on its way back says the outcome is unknown, and the same file again imports it once" | stays | New (#1498, CodeRabbit): with the server's answer lost, the dialog says the outcome is unknown and a retry is safe, and the same file again opens the Conversation the lost answer made, not a second one. |
| `conversation-import.spec.ts` "a session another person already brought to the Agent is refused to the next, and stays the first person's" | stays | New (#1498): the Engine keeps one import per profile, so gtmworks gives it again only to its first person and refuses it to another. |
| `conversation-import.spec.ts` "nothing is offered to a Viewer" | stays | Changed (#1511); was "nothing is offered where the Company's Conversations do not run on the socket, nor to a Viewer" (#1498), whose switched-off half left with the switch: a Viewer sees no link. |
| `conversation-import.spec.ts` "a log whose turn ends in another Conversation's @image: line shows it as words, and a later image still draws" | stays | New (#2009): the Engine staged that image for another Conversation, so the imported row draws no image and keeps the line as the person's words, the Engine's row is untouched, and an image a later Turn of the same Conversation stages still draws after a reload. |
