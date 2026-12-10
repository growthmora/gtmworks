file: `no-model.spec.ts`
promise: On the app (#422): a Company with no provider key and no subscription shows the no-model notice above the empty chat's composer, with the link to Subscription and models for the Owner and "ask the Owner" for a Member; a reply the Engine fails for no_provider_configured ends its Turn on the Engine's socket with that cause (#1511, a Run until then, #883) and shows the same line in the chat with no retry, for both roles; once the Company holds a key the notice is gone.
promise: (#422)
promise: A reply the Engine fails for no credit, a refused key or sign-in, or a missing model is read as `no_credit`, `key_refused` or `model_missing` from its Turn's end (#1511) and shows its own line, with the Owner's link to the Agent's model and no retry.
promise: (#457)
promise: A channel's two cases left with Channels (#922)
promise; a Card note's Run left with the old board (#846).
runtime: —
also guarded by: company-has-model.test.mjs (the read)
also guarded by, hermes-runs.test.mjs (the Engine's causes on a Run)
also guarded by, conversation-turns-model-cause.test.mjs (on a Turn)
also guarded by, components/conversation.test.tsx (the line per reason, role and language)
decision: new (#422)
decision, extended (#457, #428, #530)

## Cases

| `no-model.spec.ts` "the Owner sees the notice before writing, and the failed reply links to Subscription and models" | stays | A journey across the Engine and the database: only the whole app reads the Company's keys and sign-ins from the Engine, ends the failed Turn as no_model and draws the Owner's line. Changed (#1511); was read from a failed Run. |
| `no-model.spec.ts` "a Member sees the same notice and line, telling them to ask the Owner, with no link" | stays | A Role's path through the server: the database decides who is the Owner, and a Member's page carries no link. |
| `no-model.spec.ts` "a failed Turn's message stays in the chat, a later send is drawn beside it, and both survive a reload" | stays | Changed (#1511); was "a failed Run's message stays in the chat, a later send is drawn beside it, and both survive a reload": a journey across the Engine and the browser: the Turn's cause is on its end through the server, the person's message stays and a later send is drawn beside it (#1101). A failed Run stored no row and the tab kept the words; a failed Turn's person's row is stored with the failed-turn boundary, which the test now asserts, and the session-read failure it set (a management read) no longer applies. |
| `no-model.spec.ts` "a kept message with the same words as an older stored one stays after a reload" | stays | A journey across the Engine and the browser: a message whose Turn failed stays beside an older one of the same words, both drawn after a reload (#1101). Changed (#1511); was matched by its Run, the failed Turn's row is now the session's own. |
| `no-model.spec.ts` "a first message with an image keeps its words and its image after the failed Turn" | stays | Changed (#1511); was "a first message with an image keeps its words and file name after the failed Run": a journey across the Engine and the browser: the first send's words and its image are drawn and still drawn after a reload when its Turn fails (#1101); the Engine keeps the person's row with the image it staged under its own file name, so the image is drawn from the session, its name no longer the person's. |
| `no-model.spec.ts` "a channel Run the Engine fails for want of a model says so in the channel, with the way to Subscription and models" | removed | Channels are switched off (#922): no channel Run is started. |
| `no-model.spec.ts` "a reply the Engine fails for no credit, a refused key or sign-in, or a missing model says why" | stays | A journey across the Engine and the database: the Turn's end names each model cause as its own outcome, and the page draws the line and the Owner's link. Read from the Turn's end since #1511 (the Engine Run's since #883), nothing stored. |
| `no-model.spec.ts` "a channel Run the Engine fails for no credit records why, and says so in the channel" | removed | Channels are switched off (#922): no channel Run is started. |
| `no-model.spec.ts` "a Card note whose Run the Engine fails for want of a model, or for a refused key, says why under the note" | removed | The old board is switched off (#846), and with it a Card note's Run: a Card is worked by the Engine's own dispatcher, whose Runs the Card window lists (kanban-card.spec.ts "a done Card shows its summary above the tabs, and its comments, activity and Runs from the Engine"). |
| `no-model.spec.ts` "once the Company holds a key, the empty chat shows no notice" | stays | The notice follows the Engine's state, read on each open. |
