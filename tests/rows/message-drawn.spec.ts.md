| `message-drawn.spec.ts` | A Conversation with Lead on the lane's fake Hermes that answers a message's send late (#756; held by the test until the message is drawn, #1945): the message sent is drawn within 200 ms of the press, measured in the page. Runs in the `chat-open` job with a machine to itself, on a pull request too: on a browser shard four lanes share the runner and the same press took 204-274 ms (#1438, #1945). | 10 s | message-sending.spec.ts (what the page draws meanwhile), components/message-sending.test.tsx | moved from message-sending.spec.ts (#1945) |

## Cases

| `message-drawn.spec.ts` "a message sent while the Engine is slow to take it is drawn within 200 ms of the press" | stays | The budget of #756, measured where budgets are judged, as #69 moved the navigation budgets (#56). |
