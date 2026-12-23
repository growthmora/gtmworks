file: `command-search.spec.ts`
promise: The one search box through the server (#1476): Ctrl K opens it on any page, a Contributor's own Conversation is found by words that start the words of its title and Enter opens it; the Administrator's settings (Backup, Tool keys) are never offered to a Contributor; an Agent's Tools and skills is found by "skills" and "tools" and opens that Agent's page scrolled to the group, in English and Arabic (#2063)
promise; a Viewer, who opens it from the sidebar's button, is offered no writing action and no "Ask", and still finds the views; a word inside one of their messages, not its title, is found under "In messages" with the Engine's snippet and opens the Conversation, Arabic too (#1551)
promise; an Engine that does not answer leaves names and views found, with the note that messages could not be searched (#1551).
promise; a word found only inside a tool's output lists nothing under "In messages" and draws no raw JSON (#2943).
promise; a word found only inside an assistant's tool call lists nothing under "In messages" and draws none of the call (#3285).
promise; a Member is found by their name and opens at their own row of Settings › Members, which takes the focus (#3701).
runtime: —
also guarded by: command-search.test.mjs (the Role's pool, the matching rule)
also guarded by, conversation-search.test.mjs (the Engine's answer cut to the person's own)
also guarded by, components/command-search.test.tsx (the keys, the focus, Recent)
decision: added (#1476)
decision, extended (#2943): a tool's output found by the Engine is left out of "In messages".
decision, extended (#3285): an assistant's tool call found by the Engine is left out of "In messages".

## Cases

| `command-search.spec.ts` "Ctrl K finds a Contributor's Conversation by its title and opens it, and offers them no Administrator setting" | stays | The whole path a person takes, which only the running app shows: the key on a real page, the Conversation's name read from the Engine through the server action as that person, and the page it opens. |
| `command-search.spec.ts` "typing "skills" offers an Agent's Tools and skills and opens its Tools tab at that part" | stays | The one path only the running app shows (#2063, #4130): the word typed in the real box as the Administrator, the Agent's Tools tab the server draws, and the browser's own scroll and focus at the `set-h-tools` heading. |
| `command-search.spec.ts` "in Arabic the box finds an Agent's Tools and skills and opens its group" | removed | #3700: the Arabic interface, right-to-left layout and light theme are gone (ADR 0070), so there is nothing of its own left to prove. |
| `command-search.spec.ts` "a Viewer is offered no writing action" | stays | A Viewer's Role as the server reads it (conversation_can_write and the Role), reaching the box from the sidebar. |
| `command-search.spec.ts` "a word inside a message is found under "In messages" and opens the Conversation" | stays | The whole path a person takes, which only the running app shows: the Engine's own full-text search reached through the server action as that person, its snippet drawn under "In messages" (Arabic too), and the Conversation it opens. |
| `command-search.spec.ts` "when the Engine does not answer, names and views still show and the box says messages could not be searched" | stays | A profile's Engine refusing the search, as a person meets it: the note, and every other group still working. |
| `command-search.spec.ts` "a word found only inside a tool's output shows no raw JSON under "In messages"" | stays | The Engine's real answer through the server action, a match whose role is `tool`, as the person meets it: nothing found, and no raw output drawn (#2943). |
| `command-search.spec.ts` "a word found only inside an assistant's tool call shows no raw JSON under "In messages"" | stays | The Engine's real answer through the server action, a match in an assistant's `tool_calls` whose role is `assistant`, as the person meets it: nothing found, and none of the call drawn (#3285). |
| `command-search.spec.ts` "Ctrl K finds a Member by their name and opens their row in Settings › Members" | stays | New (#3701): the box finds the Company's people through the server action as the Administrator, and the person's row of Settings › Members, drawn by the server, takes the focus at its fragment. |
