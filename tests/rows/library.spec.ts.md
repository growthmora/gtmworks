file: `library.spec.ts`
promise: The Library: on a phone, Thursday's Facebook post is found from the sidebar in three presses, newest first beside the reader's own Conversation's file and never another person's, with its weekday, Agent, Task and Waiting on you (#2786).
promise: The filters combine and clear (#2786).
promise: A file's window has its own address, shows the words, copies them, gives the focus back to its row and opens its Task (#2786).
promise: A text file longer than the window draws is copied whole, with Download beside Copy (#2786).
promise: A Conversation's file opens its Conversation (#2786).
promise: The Library sits beside Skills in More sections (#2786).
promise: Its pictures at 390 and 1440, English and Arabic, light and dark, with a file open, come with it (#2786).
runtime: 25 s
also guarded by: library-files.test.mjs (kinds, order, filters, days)
also guarded by, library-tasks.test.mjs (which Task files a reader is given)
also guarded by, sidebar.test.mjs (its More sections entry)
decision: new (#2786)

## Cases
| `library.spec.ts` "on a phone, Thursday's Facebook post is found from the sidebar, read, copied, and its Task opened" | stays | Karim's journey joins the sidebar drawer, the server's read of the reader's Conversations and the Company's boards from the Engine, the browser's address and clipboard, and the board's Card window: only the running app shows them together. |
| `library.spec.ts` "the Conversation's file opens its Conversation, and the Library is listed in More sections beside Skills" | stays | The Conversation's file is read through the Engine's session and work folder, and its Go to link is the Conversation page: only the running app shows it. |
| `library.spec.ts` "a text file longer than its window draws is copied whole, and Download stays beside Copy" | stays | The window reads the file through its own route and copies through the browser's clipboard: only the running app shows that Copy takes the whole file. |
| `library.spec.ts` "the Library at 390 and 1440, dark whatever the device asks" | stays | The pictures of the delivery record, made by the running app, with an English name kept on the right of an Arabic row and cut at its end. Since #3700 one English, dark test (ADR 0070). |
