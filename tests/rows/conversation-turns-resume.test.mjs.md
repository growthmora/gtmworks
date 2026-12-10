file: `conversation-turns-resume.test.mjs`
promise: The sweep as gtmworks's web server starts again (lib/conversation-turns-resume.mjs, #1486) on the Hermes wire fake and a small database: the Engine names the stored sessions that run a Turn, only those Conversations are looked up, the one running is followed again from its start with no page open, and the one with no Turn is not resumed; the Conversation recovered shows on its Agent's face; a Company whose Engine is not known yet counts as unread, so the sweep tries again.
runtime: 0.3 s
also guarded by: conversation-turns-restart.test.mjs (the holder's resume itself)
decision: new (#1486)
