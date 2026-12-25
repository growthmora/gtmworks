file: `chat-tabs.spec.ts`
promise: At 1440 px a chat opens in a tab, closes from its x, a middle press and the keyboard, reopens where it was, is reordered by the mouse and the keyboard, and the tabs come back in their order after a reload and a visit to another page; another person on the same browser sees none of them (#5035).
promise: Ten tabs open, each with a Turn open, ask the server for the same open streams and the same repeated requests as one tab (#5035).
promise: At 390 px no strip shows and the list stays the way between chats (#5035).
runtime: 1.5 min
also guarded by: components/chat-tabs.test.tsx (keys, marks, two windows)
also guarded by, layout-walk.spec.ts (the strip at 900 and 1440 px)
decision: new (#5035)

## Cases

| `chat-tabs.spec.ts` "at 1440 px a chat opens in a tab, closes, reopens and moves, and the tabs come back after a reload, for their own person alone" | stays | New (#5035): over the real app and a fake Engine with 24 chats, one of them outside the list's twenty newest and with a long Arabic title; a rename, an archive and a delete reach the tabs. |
| `chat-tabs.spec.ts` "ten tabs open ask the server for no more than one does: the same open streams and the same repeated requests" | stays | New (#5035): every request and open stream of the page over three of the side panel's polls, with ten chats whose Turns are open, compared with the same page and one tab. |
| `chat-tabs.spec.ts` "at 390 px no strip shows, and the list stays the way between chats" | stays | New (#5035): on a phone the drawer's list opens another chat, no strip is drawn and nothing is kept. |
