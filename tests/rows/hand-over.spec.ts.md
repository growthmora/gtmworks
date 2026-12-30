file: `hand-over.spec.ts`
promise: A whiteboard's node, a Task, a Plan card and an Agent's reply are handed to an Agent from their own menu in two presses, by each of the Engine's commands that place offers, as the fake Engine got them (#5150): nothing sent and no chat made before the press, the person left on their page, a side question that stops nothing and leaves no row, a Team chat's reply taken to a private chat, and one send whatever became of the answer.
runtime: 90 s
also guarded by: hand-over.test.mjs, components/hand-over.test.tsx
decision: new (#5150)

## Cases

| `hand-over.spec.ts` "a reply in a private chat: a side question stops nothing and leaves no row, and each other way goes to that chat" | stays | New (#5150): a running Turn goes on through a side question, whose answer shows in the window alone; the goal and the Skill are that chat's own Turns, and background work a new chat; the reply is quoted with its file reference shut. |
| `hand-over.spec.ts` "a Task, from its right-click menu and its window: each way starts a private chat of the person's own, and the person stays" | stays | New (#5150): from the board's right-click menu each way is two presses, the Agent gets the title, description and address, one new private Conversation is made and listed, and the board stays; the Task window's More opens the same. |
| `hand-over.spec.ts` "a Plan card, from its menu and its quick editor, goes to the Agent picked" | stays | New (#5150): from the open card's menu inside the Plan page each way does the same, words that give orders stay quoted, and from the quick editor another Agent is picked and its chat opened. |
| `hand-over.spec.ts` "a whiteboard's node: each way from its menu, then with Arabic words by the keyboard alone" | stays | New (#5150): from the right-click menu each way does the same; by the keyboard alone the menu, the words and the way are reached and the Arabic words read right to left. |
| `hand-over.spec.ts` "on a phone each thing's visible menu opens the window, whole on the screen" | stays | New (#5150): at 390 px the node's tools, the Task window's More, the open card's menu and the reply's menu each open the window, inside the screen, with 44 px buttons. |
| `hand-over.spec.ts` "a Team chat's reply goes to a private chat of the person's own, and the window says so" | stays | New (#5150): no side question is offered, the window says the reply goes to a chat of the person's own, and each way makes one. |
| `hand-over.spec.ts` "an Engine that is gone and an answer that is lost leave the words, and a second press sends once; a Viewer is offered nothing" | stays | New (#5150): with the Engine gone, then with the answer lost, the words stay, and the press after runs the command once in all; a Viewer of the same board sees no such act. |
