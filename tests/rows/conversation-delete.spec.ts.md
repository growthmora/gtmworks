file: `conversation-delete.spec.ts`
promise: Deleting and exporting a person's own Conversation as a person does it (#1261): from the chat's head, Export downloads the Engine's own export of the session (the person's message, the tool call, the tool's answer and the reply)
promise, named by the title, and leaves no Activity log row; Delete asks first that it cannot be undone, Cancel deletes nothing, a Run still open in it and an Engine that does not answer delete nothing anywhere and say so, and once deleted the Engine holds no session, gtmworks no row and nothing waits on it in Waiting on you, the chat leaves for All conversations and no list shows it, and the Activity log names who deleted it and its title.
promise: From All conversations a row's menu exports and deletes it; another person's Conversation is not found for export to a Member below Administrator and is never deleted, while an Administrator reads its export (#3902) and still deletes only their own.
runtime: —
also guarded by: supabase/tests/conversation_delete.sql (whose may be deleted, what the old record keeps, what goes with it, the log row)
also guarded by; hermes-session-delete.test.mjs (the Engine's delete and export)
decision: new

## Cases

| `conversation-delete.spec.ts` "A person exports their Conversation from its head and gets the Engine's own file, and deletes it after confirming: a Run still open or an Engine that does not answer deletes nothing and says so, and once deleted the Engine has no session, gtmworks no row, nothing waits on it and the Activity log names who and its title" | stays | Added by #1261. The whole path only the running app shows: the head's menu, the download through the export route, the confirmation, the Engine first and gtmworks after it, and each refusal told. |
| `conversation-delete.spec.ts` "A person exports and deletes a Conversation from its row in All conversations, and neither act reaches another person's Conversation" | stays | Added by #1261. The row's menu and the list it leaves; another person's Conversation stays whole on the Engine and in gtmworks. |
