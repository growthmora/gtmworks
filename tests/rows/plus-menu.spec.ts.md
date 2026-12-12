file: `plus-menu.spec.ts`
promise: The composer's "+" menu through the server: in a Conversation it calls exactly the Agents this Member sees (Faye, Reach and Sage are this file's rows; #159; Nudge and Wren, a long and a middle name, #1603)
promise, and a team's Owner gets no New channel (#922)
promise; sent as the page sends it on the lane's fake Hermes, a new chat's first message that calls an Agent the sender sees starts the Conversation with it, a hidden one changes nothing, and an open Conversation keeps its Agent, each message on the Conversation's session as typed (#153; on the Engine since #883, a Turn on its socket since #1511).
promise: In a Conversation its Commands are `/agent` alone, after "/" too, since no Agent has a ready-made role (#1097)
promise, and a command typed in an Agent's own Conversation runs there as typed.
promise: (#159)
promise: An Agent with a long or a middle name (Nudge, Wren) has a one-line row as tall as Faye's at 390 and 1440, its name wider than its @handle, which gives way first (#1603).
promise: In a Company of 15 Agents, "Attach a file" is the "+" menu's first item and in view when it opens at 390 and 1440 (#1608).
runtime: —
also guarded by: components/plus-menu.test.tsx (the menu itself)
also guarded by; mentioned-agent.test.mjs (how a call is read)
also guarded by; job-commands.test.mjs (the list)
decision: new
decision, extended (#159)
decision; the job commands left with an Agent's template (#1097)
decision; a long name on one line (#1603)
decision; Attach a file first in a 15-Agent menu (#1608)

## Cases

| `plus-menu.spec.ts` "integration: on the Engine a first message from Faye's empty chat that calls @Reach starts the Conversation with Reach" | stays | A run through the server and the database (#153): posted to the conversation route as the page posts it, on the lane's fake Hermes, a new chat's first message goes to the Agent it calls: the row is Reach's, and its session holds the words as typed (`lib/conversation-start.mjs` `mentionedAgent`, #883). Changed (#1511): the words are read on the session the Turn wrote, not a Run's input. |
| `plus-menu.spec.ts` "integration: on the Engine a call of an Agent hidden from the Contributor changes nothing: the Conversation is Faye's" | stays | Permissions (#153): the Contributor's own session lists only the Agents they see, so a call of a hidden one starts the Conversation with the open chat's Agent. On the Engine since #883. |
| `plus-menu.spec.ts` "integration: on the Engine an open Conversation keeps its Agent: a message that calls @Reach goes, as typed, to Faye" | stays | A run through the server and the database (#153): a Conversation keeps its Agent, and the message is a Turn on its own Engine session as typed (#883). Changed (#1511): read on the session, not a Run's input. |
| `plus-menu.spec.ts` "in a Conversation the Contributor's "Call an agent" lists exactly the Agents they see, each with its face, name and @name, and not Reach" | stays | Permissions through the server (#153): the "+" menu's Agents are the ones the server lists for this Member, in an empty chat and in an open Conversation; the menu's own behaviour is in `components/plus-menu.test.tsx`. The Contributor cannot see Reach or Sage, and has no Commands (#1202). Changed (#1511); was the open Conversation's menu without "Add a link": every private Conversation's box takes any file and links on the Engine's socket (#1494), so its menu has "Add a link" after "Attach a file". Changed (#3057): "Connect apps" is among the product's own rows before "Call an agent", where #2707 draws it. |
| `plus-menu.spec.ts` "in the general channel "Call someone in the channel" lists the other Members before "Call an agent" lists the channel's Agents" | removed | Channels are switched off (#922): no channel page draws a composer. Replaced by the case below. |
| `plus-menu.spec.ts` "in a Company worked as a team the Owner's "+" menu has no New channel: Channels are switched off (#922)" | stays | Through the server (#922): in RS Learning, worked as a team, the Owner's menu holds "Call an agent" and "Commands" and no New channel item. |
| `plus-menu.spec.ts` "in a Conversation the Commands name the Agent each role was given, after "/" and in the "+" menu" | removed | The job commands named an Agent made from a ready-made role, held in its template, which is switched off with its readers (#1097). Replaced by the case below. |
| `plus-menu.spec.ts` "in a Conversation the Commands are /agent alone, after "/" and in the "+" menu" | removed | Renamed for #1202, which leaves the Commands to an Administrator: the case below. |
| `plus-menu.spec.ts` "in a Conversation the Administrator's Commands are /agent alone, after "/" and in the "+" menu" | stays | The Commands through the server (#1097): in a Conversation the Administrator's "+" menu and "/" list offer `/agent` "Make a new agent" alone, since no Agent has a ready-made role, and a Contributor has none (#1202); the menu's own drawing is in `components/plus-menu-items.test.tsx`. Changed (#3057): "Connect apps" is no longer after `/agent` but after "Attach a file", before the Agents (#2707). |
| `plus-menu.spec.ts` "integration: on the Engine a command typed in an Agent's own Conversation runs there, as typed, with no handoff" | stays | Item 4 (#159) through the server and the Engine: a `/campaign` message in Faye's Conversation is Faye's one Turn on its session with the words as typed (#1511), and hands nothing to the Agent the command would name elsewhere (#883). |
| `plus-menu.spec.ts` "in the "+" menu at 390 and 1440 an Agent with a long name has a row as tall as Faye's, its name and @handle each on one line, the name wider, and what is cut ends with an ellipsis" | stays | The drawing through the server (#1603): Nudge's name, "Follow-up Nudge 📌 متابعة العملاء", and Wren's, "Wednesday Reminder", each sit on one line in a row as tall as Faye's at both widths, the name's box wider than the @handle's; Nudge's handle is cut at both widths and its name at 390, Wren's name stays whole once its handle has given way, and what is cut ends with an ellipsis. |
| `plus-menu.spec.ts` "with 15 Agents "Attach a file" is the "+" menu's first item and in view when the menu opens, at 390 and 1440" | stays | The order through the server (#1608): with the Company's 15 Agents in the menu, "Attach a file" is its first item and focused, in view with the menu unscrolled at 390 and 1440; the menu's own order and keys are in `components/plus-menu.test.tsx` and `components/plus-menu-items.test.tsx`. |
