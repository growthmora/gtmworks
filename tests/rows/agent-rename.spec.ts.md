file: `agent-rename.spec.ts`
promise: A Manager renames an Agent on its page in Settings and saves with the bar: the Agent's own Engine profile keeps its id and shows the new name, gtmworks's own list follows, and after a reload the page, its heading, the sidebar, the chat's title, the "+" menu and the "@" list say the new name; the Activity log has one line naming the Manager, the old name and the new one.
promise: An empty, secret-like or taken name is refused on the bar with its message, a name over 64 characters by the server, and a refused name beside a good About saves neither.
promise: A Contributor and a Viewer read Name as a row, and the server refuses their rename; so does a Manager for an Agent still on the Company's shared profile.
promise: A name saved beside an About the Engine refuses is drawn at once, and the bar says the rest was not saved.
promise: A Conversation with a reply made before the rename shows the new name on its sender line, in its message box and in All conversations (#4165).
promise: (#1569)
runtime: —
also guarded by: agent-name.test.mjs (the service)
also guarded by; plugin-agent-rename.test.mjs (the plugin's route)
also guarded by; supabase/tests/agent_rename.sql (each Role and the log row)
decision: new

## Cases

| `agent-rename.spec.ts` "a Manager renames the Agent with the bar: the Engine profile keeps its id, and the page, the sidebar, the chat and the log say the new name" | stays | A real rename through the page, the route and the plugin's route onto the Agent's Engine profile (#1569): the handle under the field follows the draft, the profile's name to show changes and its id stays, gtmworks's own name and one log row follow, and after a reload every place gtmworks shows the Agent, the "+" menu and the "@" list included, says the new name. |
| `agent-rename.spec.ts` "an empty, too long, secret-like or taken name is refused with its message, and nothing changes" | stays | Each refusal reaches the person in words (#1569): an empty name, another Agent's name and a name like a password are refused on the save bar with their own message, a name over 64 characters sent past the field is refused by the server, and a refused name beside a good About saves neither; the Engine, gtmworks's name and the log are as they were. |
| `agent-rename.spec.ts` "a Contributor reads Name as a row, and the server refuses their rename" | stays | Permissions through the page and the server (#1569): a Contributor shown the Agent reads its name and handle as a row with no field, and their rename is refused before the Engine is written; `supabase/tests/agent_rename.sql` checks the Roles in the database. |
| `agent-rename.spec.ts` "a Viewer reads Name as a row, and the server refuses their rename" | stays | The same for a Viewer shown the Agent (#1569): the row with no field, and the rename refused before the Engine is written. |
| `agent-rename.spec.ts` "a Manager reads Name as a row for an Agent still on the Company's shared profile, whose rename the server refuses" | stays | The field follows the Agent's own profile, as About does (#1569, Claude review round 2): once About's read says the profile is the Company's shared one, a Manager reads Name as a row with no field, and a rename sent all the same is refused, gtmworks's name unchanged. |
| `agent-rename.spec.ts` "a name saved beside an About the Engine refuses is drawn at once, and the bar says the rest was not saved" | stays | A partial save (#1569, CodeRabbit on #2024): Name and About saved together while the Engine refuses the About write; the name is written in the Engine and gtmworks, the page's heading and the sidebar draw it at once, and the bar stays with About and its own line saying the name was saved and the rest was not. |
| `agent-rename.spec.ts` "after a move inside Settings, a saved name is drawn in the sidebar at once, beside the line for what was not saved" | stays | A partial save after a move inside Settings opened at their own address (#3139): only the page is read again there, so the sidebar draws the saved name from this tab's renames (`app/agent-renames.ts`) and the bar's line, kept with the draft, stays while the page under it is drawn again. |
| `agent-rename.spec.ts` "a Conversation with a reply made before the rename shows the new name on its sender line, in its message box and in All conversations" | stays | After a rename, a Conversation made before it reads its Agent's new name in its reply sender line, message box and head, and All conversations names it and offers it in the Agent filter (#4165). |
