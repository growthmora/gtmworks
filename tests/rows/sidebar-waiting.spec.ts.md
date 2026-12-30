file: `sidebar-waiting.spec.ts`
promise: The side panel opens on who waits: a Conversation whose Agent ended with a question, in English or Arabic, stands in Waiting on you above Pinned, with a small pin when pinned, and also when it is in a project (#4434).
promise: Opening it leaves it there; answering, Done or Snooze takes it out (#4434).
promise: The other groups stand in their order with their counts, Snoozed last; Recent shows five and ten more a press, Older and Snoozed start folded, and a fold stays after a reload (#4434).
promise: The rows keep their places while the pointer is on the list and settle when it leaves (#4434).
promise: What a Conversation ended with is asked only for the reader's own current ones, and not while nothing was written; a failed read loses no row (#4434).
promise: An opened question is found however many are newer, and neither an archived one nor another person's old one is listed (#4434).
promise: A chat whose answer failed while its person was elsewhere says No reply on its row and its tab, under Waiting on you, until it is opened (#5385).
promise: Under Everyone another person's says whom it waits on in the quiet colour (#4434).
promise: A phone's closed menu button says how many wait, else a dot for what finished (#4434).
runtime: 1.5 min
also guarded by: plugin-session-reads.test.mjs (what counts as a question, on the store itself)
also guarded by; session-word-reads.test.mjs (when it is asked)
also guarded by; sidebar.test.mjs (the groups and the held places)
also guarded by; docs/engine-probes/session-read.md (the same read on the pinned Engine)
decision: new (#4434)

## Cases

| `sidebar-waiting.spec.ts` "who waits comes first, a question in English or Arabic included, then Pinned, Finished, Recent and Older, each with its count and fold" | stays | New (#4434): The groups by status over the seeded Engine: three that wait (English in bold, Arabic, a pinned one with its small pin), Pinned, Finished, Recent's five then two more by the keyboard, Older folded; a fold stays after a reload. Changed (#4679): a question closed by the marker still waits, and one answered, whose Agent only reacted, does not. |
| `sidebar-waiting.spec.ts` "opening one that waits leaves it there; answering, Done and Snooze take it out" | stays | New (#4434): Opening it and a reload leave it; an answer moves it to Working then Recent, a reply that asks again brings it back, Done archives and Snooze puts it under Snoozed at once. |
| `sidebar-waiting.spec.ts` "the rows keep their places while the pointer is on the list, and settle when it leaves" | stays | New (#4434): A Conversation that asks while the pointer is on the list says so where it stands, and moves when the pointer leaves. |
| `sidebar-waiting.spec.ts` "what a Conversation ended with is asked only for the reader's own, never while nothing was written, and a failed read loses no row" | stays | New (#4434): The asks name only the reader's own sessions; the page's polls over a list gone stale twice, with nothing written, bring none; with the read failing after a write every row and what was known stay. |
| `sidebar-waiting.spec.ts` "one in a project also stands in Waiting on you while it waits" | stays | New (#4434): One whose session works in a project's folder is under the project and in Waiting on you. |
| `sidebar-waiting.spec.ts` "under Everyone another person's waiting Conversation stands in Recent and says whom it waits on, in the quiet colour" | stays | New (#4434): Another person's question under Everyone: Recent, `Waiting on Mona`, the quiet colour, and not in the reader's count. |
| `sidebar-waiting.spec.ts` "on a phone the closed menu's button says how many wait, a dot when something only finished, and nothing after" | stays | New (#4434): 390 x 844: the count and its name, the 56 px row with its standing in sight, then the dot for one finished, then neither. |
| `sidebar-waiting.spec.ts` "an answer that failed while its person was on another page says No reply on its row and its tab, not Finished, until it is opened" | stays | New (#5385): a Turn ended on a refused model call while another chat is open: the row under Waiting on you, the tab's mark, then Recent with no mark once opened. |
| `sidebar-waiting.spec.ts` "an opened question is found however many are newer, and neither an archived one nor another person's old one is listed" | stays | New (#4434): 21 newer ones, a question of 20 days read long ago, one archived and one of another person's, none asked of before. |
