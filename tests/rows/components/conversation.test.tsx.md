file: `components/conversation.test.tsx`
promise: A reply whose Run made a Card with the Engine's own Kanban tool shows one row under it naming the Card's Agent and title, or none when the Card went to no Agent of the Company, with a link that opens the Card over the board, and no Handover row, in English and Arabic (spec #831, #844).
promise: A Routine the main Agent put on another Agent (`gtmworks_add_routine`) names that Agent, the Routine and its schedule, with a link to Settings › Recurring tasks and no "See it in details", in English and Arabic (#1885).
promise: A link an Agent says in its reply is drawn as an anchor that opens in a new tab, its words unchanged — a markdown link keeps its own words and a sentence's punctuation stays out of the address — so an App's sign-in link is one the person can open (#1133).
promise: A Conversation whose first read of its Engine session fails says it could not be read, with Try again, which reads it again and draws the messages, in English and Arabic (#768, #875)
promise; a message waiting behind the current reply says so and one about to start is an ordinary message (#764).
promise: While the Agent works the transcript says so until the reply is in the record; a message whose run the engine lost is marked Lost; a waiting message the Engine refused for its model shows the model line under the composer with the message back in the box, in English and Arabic, while one refused otherwise keeps its own line and a later message takes the model line away (#158)
promise, also on the same open composer, keeping the box's text and any other line (#330)
promise; the person's turn sits on the end side and the Agent's on the start side in English and Arabic, and a message and the title keep their own direction.
promise: (moved from conversations.spec.ts, #218)
promise: Lead's sentence to try in a new workspace keeps the text already typed.
promise: (#170)
promise: A reply that is only a card shows the card and no failure line, and the same turn recorded failed shows the line, in English and Arabic.
promise: (#227)
promise: A reply that failed for want of a model says the Company has none connected, with no retry: the Owner gets the link to Subscription and models, a Member is told to ask the Owner, in English and Arabic.
promise: (#422)
promise: A model error a retry cannot fix names its cause (no credit, a refused key or sign-in, a missing model)
promise, with no retry: the Owner gets the link to the Agent's model in Subscription and models, a Member is told to ask the Owner, in English and Arabic.
promise: (#457)
promise: A job command's target out of credit is the Agent the line names.
promise: (#530)
promise: A sent message's images sit under its bubble as thumbnails from the Engine's session, and images alone draw no bubble (#155, #880).
promise: What arrives while the Conversation is open rises once, what it opened with stays still, and the working line's words breathe and are still with reduced motion (#132)
promise; a message's time drawn in UTC on the server shows in the reader's zone once hydrated (#520).
promise: A Conversation whose Agent was removed shows the look it had in its head and on its replies, or its name's first letter when it names no Agent (#702).
promise: A turn its person stopped keeps its name, its steps, the words it had written and the stop note, in English and Arabic, and while its Run's live line would say the same the turn's own note is the one note, with Try again; a Card the stopped turn made keeps its row (#1330).
promise: A turn cut off before it replied keeps its steps and the Routine it made with the "Cut off" note, in English and Arabic; Try again under it is the last turn's alone, and while the live line would say the Run did not finish the cut turn's note is the one note (#1408).
promise: Up in the empty box walks back through the messages the person sent in the Conversation, newest first, never the Agent's, and Down walks back to the empty box.
promise: (#1468)
promise: A command picked from "/" or the quick help asks for what can follow it; a read of arguments still on its way when "+" opens is dropped, never drawn over the menu; and a typed /retry while a Turn works but its live stream is not followed yet waits for it.
promise: (#1918)
promise: A Conversation whose session read its input from the cache shows the Engine's full total and its hover names the cached part (#2143).
promise: (#2737) A sign-in line for an App taken from the Agent since the reply offers no sign-in and says a new connection would be the person's own, in both languages.
promise: (#4487) A sign-in line for an App another Agent has on connects with no vendor window; one only the waiting Agent has on opens it at the press.
runtime: 0.5 s
also guarded by: conversations.spec.ts (a reply arriving in the Owner's journey)
also guarded by; conversation-engine-files.spec.ts (images on the Engine)
also guarded by; usage.spec.ts (a lost run recorded)
also guarded by; job-commands.test.mjs (the command that hands the job over)
decision: new
decision; extended (#218, #170, #422, #457, #1468)
decision, extended (#2908)
