file: `webhook-box.spec.ts`
promise: In the main Agent's chat an Administrator copies a new webhook's secret from the reply once (#5330): the clipboard has it, the page read again and a second call do not, the Activity log names the Administrator, the webhook and its power and holds no secret; a Manager is refused by the route.
promise: The Agent's page says each webhook's power, its Routine, its Skills and its filters, with a name of 64 characters and Arabic words, at 390 px and 1440 px with nothing cut.
runtime: 30 s
also guarded by: components/webhook-box.test.tsx (the box's other states), plugin-webhook-tool.test.mjs (the tool itself)
decision: new (#5330)
| `webhook-box.spec.ts` "an Administrator copies a new webhook's secret from the reply once, and no chat, log line or second press has it" | stays | The whole path: the Agent's answer, the press, the clipboard, the page read again and the log. |
| `webhook-box.spec.ts` "a Manager is refused the secret, by the route too" | stays | The secret is an Administrator's of that Company alone, and the server says so. |
| `webhook-box.spec.ts` "the Agent's page says each webhook's power, its Routine and its filters, at phone width, with Arabic words in them" | stays | Only a real page shows that a long name wraps and that Arabic words keep their direction inside an English line. |
