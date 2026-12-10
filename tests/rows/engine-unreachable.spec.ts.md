file: `engine-unreachable.spec.ts`
promise: A Company whose Engine is not running says so once in Settings with no sign-in action that would fail, and a message in a Conversation stays in the box, not sent, with Try again, starting no Turn (#877, on the Engine since #883, a Turn on its chat socket since #1511; formerly stored as "Not sent", #764)
promise; Try again sends it, with no reload, once the Engine answers (#387).
runtime: 8 s
also guarded by: engine-unreachable.test.mjs (the same state and refusal, without a browser)
decision: new

## Cases

| `engine-unreachable.spec.ts` "an Engine that is not running says so once in Settings, keeps a message in the box not sent without starting a Turn, and Try again sends it when it answers" | stays | Changed (#1511); was "an Engine that is not running says so once in Settings, keeps a message in the box not sent without starting a Run, and Try again sends it when it answers": the Engine's chat socket is refused with it, and no Turn starts until it answers. #387: the Company's own Engine does not answer (a fake at its lane address), so Settings shows the one noEngine notice and no Connect, Disconnect or Claude command; a message keeps its text, shows the one plain error and records neither a message nor a Turn; with the Engine answering again the same box sends without a reload. On the Engine since #883: the words stay in the box. |
