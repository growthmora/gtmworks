file: `beside-load.spec.ts`
promise: With two pages open what is about the window is asked once and each page adds only what it follows; a closed side gives its streams back (#5172).
promise: Opened and closed twenty times, a side leaves nothing behind in the window's memory (#5172).
promise: The page beside is ready about as soon as the same page alone, and a node of a board of 200 is dragged smoothly while an answer is written beside it (#5172).
runtime: 1.9 min
also guarded by: chat-tabs.spec.ts (a tab that is not on screen asks for nothing)
decision: new (#5172)

## Cases

| `beside-load.spec.ts` "with two pages what is about the window is asked once and each adds only what it follows, and a closed side gives its streams back" | stays | New (#5172): the requests and sockets of a real window and its frame. |
| `beside-load.spec.ts` "opened and closed twenty times, the window holds no more than it did" | stays | New (#5172): Chromium kept a window whose own frame went with it. |
| `beside-load.spec.ts` "the page beside is ready about as soon as the same page alone" | stays | New (#5172): three real pages by their own clock. |
| `beside-load.spec.ts` "a node of a board of 200 is dragged smoothly while an answer is written beside it" | stays | New (#5172): the browser's own frames. |
