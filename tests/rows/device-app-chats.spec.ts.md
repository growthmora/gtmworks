file: `device-app-chats.spec.ts`
promise: In the Device app a person goes between the Team chat, a new chat, a Conversation and All conversations with no page asked of the server but the one that starts the app (#5791).
promise: Through both doors a long Conversation keeps its address, its open panel and the place it was read to over a load, Back and Forward (#5791).
promise: Through both doors a reply that is running goes on while the person goes to another screen and back, and is there whole and once (#5791).
promise: In the Device app a new chat becomes its Conversation without loading the page again and without losing the reply (#5791).
promise: A new chat and a long Team chat keep the same address, place and panel through both doors over a load, Back and Forward (#5791).
promise: Words asked for on a page the server draws are in the message box of the chat that opens in the Device app (#5791).
promise: Empty, refused, not found, a failed read and messages that could not be read each say so in the Device app, at 1440 and 390 px, and Try again reads again (#5791).
promise: A Conversation, a new chat and the Team chat look the same through both doors, pixel for pixel, at 1440 and 390 px (#5791).
runtime: 90 s
also guarded by: the screens' own specs, which run through the Device app's door too (tests/doors.ts)
decision: new (#5791)

## Cases

| `device-app-chats.spec.ts` "between the Team chat, a new chat and a Conversation no page is asked of the server but the one that starts the app" | stays | New (#5791): Only a browser over the running app tells which documents the window asks for as a person moves. |
| `device-app-chats.spec.ts` "opened, loaded again, Back and Forward keep the address, the place in a long chat and the open panel: server" | stays | New (#5791): The browser's own history and reload over a scrolled chat, through each door. |
| `device-app-chats.spec.ts` "opened, loaded again, Back and Forward keep the address, the place in a long chat and the open panel: device" | stays | New (#5791): The browser's own history and reload over a scrolled chat, through each door. |
| `device-app-chats.spec.ts` "a reply that is running goes on, whole and once, while the person goes to another screen and back: server" | stays | New (#5791): The Engine's Turn, the socket and the page left and opened again meet only in the whole app. |
| `device-app-chats.spec.ts` "a reply that is running goes on, whole and once, while the person goes to another screen and back: device" | stays | New (#5791): The Engine's Turn, the socket and the page left and opened again meet only in the whole app. |
| `device-app-chats.spec.ts` "a new chat becomes its Conversation without loading the page again and without losing the reply" | stays | New (#5791): Only a browser tells a page kept from a page loaded, with a reply on its way. |
| `device-app-chats.spec.ts` "a new chat and a long Team chat, opened, loaded again, Back and Forward, keep the same address, place and panel through both doors" | stays | New (#5791): what each door shows of the address, the place and the panel is held beside the other's, over the browser's own history. |
| `device-app-chats.spec.ts` "words asked for on a page that has not moved are in the box of the chat that opens in the Device app" | stays | New (#5791): Two documents of one tab, one from each door, meet only in the whole app. |
| `device-app-chats.spec.ts` "Screen notes open on a phone go over to a page that has not moved, and are seen there with Back already theirs" | stays | New (#5791): Two documents of one tab, one from each door, and the browser's own history between them. |
| `device-app-chats.spec.ts` "empty, refused and failed, on a phone too, each says so in the Device app" | stays | New (#5791): What each state looks like is the whole page's, drawn from the server's own answers. |
| `device-app-chats.spec.ts` "a Conversation looks the same through both doors, on a computer and on a phone" | stays | New (#5791): The whole page drawn by each door, compared pixel for pixel. |
| `device-app-chats.spec.ts` "a new chat looks the same through both doors, on a computer and on a phone" | stays | New (#5791): The whole page drawn by each door, compared pixel for pixel. |
| `device-app-chats.spec.ts` "the Team chat looks the same through both doors, on a computer and on a phone" | stays | New (#5791): The whole page drawn by each door, compared pixel for pixel. |
