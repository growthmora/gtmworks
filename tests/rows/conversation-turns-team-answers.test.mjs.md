file: `conversation-turns-team-answers.test.mjs`
promise: A question or Permission request a watched Team chat Turn waits on (#2083) is told to the chat's readers as a card on the Hermes wire fake, from the stream or from the attach when the stream no longer holds the Turn's start, with the Permission choices the reader may send and never Always allow.
promise: An answer is the watch's `clarify` or `approve` on the plugin's route with the prompt's id and generation; the first answer counts and names the Member who sent it, a second answer at once or a later one is told taken with that name, and one the Engine answered as already resolved elsewhere is told taken and closes the card; an answer the Engine took is settled before who answered is kept, so a Turn ending meanwhile leaves it answered, and the server reads who answered without answering again.
promise: A choice the request did not offer, a question's answer sent to a Permission request, an answer for no prompt waiting, or one with no watch attached reaches nothing on the Engine and is told gone or unreachable.
promise: An answer to a prompt the old chat asked, after the Agent moved to another profile, is told gone and reaches nothing, also once the live route's check moved the watch first and it is still attaching; moved back, the prompt is read again there and answered (#2844).
promise: An answer on its way when the Agent moves is told answered from the old chat's reply, with who answered kept, the old connection let go once it came (#2957).
promise: Who answered is kept with the Bot Chat session the Engine took the answer in, the old chat's when the Agent moved while it was on its way (#3122).
promise: A question is one card of the Turn that asked it, told to that Turn's reader, whether its prompt frame comes before or after the Turn's start, after a stopped Turn, and after a Turn whose end the watch never read, which the next generation's frames tell ended; an older Turn's prompt or end is read into no open Turn (#3244).
runtime: 1 s
also guarded by: plugin-team-watch.test.mjs (the Engine's route itself)
also guarded by, supabase/tests/team_chat_answers.sql (who answered, first answer kept)
also guarded by, team-chat.spec.ts (the same cards on a Member's page)
decision: new (#2083)
decision, extended (#2844)
decision, extended (#2957)
decision, extended (#3122)
decision, extended (#3244)
