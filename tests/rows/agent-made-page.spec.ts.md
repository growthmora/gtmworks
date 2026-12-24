file: `agent-made-page.spec.ts`
promise: A page in a reply is live, at 1440 x 900 and 390 x 844, in English and in Arabic: as tall as its content, a press on its button is one message of the person who pressed, with the page's name under it, and starts the Agent's Turn; one pressed while the Agent works waits its Turn.
promise: A spot marked beside the chat, by the keyboard or by a finger, is quoted in the message box and goes with what the person writes.
promise: In a Team chat a press is under the name of the Member who pressed, and a Viewer's says why it sent nothing.
promise: A press in an archived chat, or in one deleted elsewhere, says so and sends nothing (#4565).
runtime: 30 s
also guarded by: components/agent-made-page.test.tsx (what a page tries with no press)
decision: new
| `agent-made-page.spec.ts` "beside a private chat a press is one message of the person's and starts the Agent's Turn, and a marked spot goes with what they write" | stays | New (#4565): the whole way from a real press in the frame to the Engine's own message and the Turn it starts, and a spot marked by the keyboard into the real message box. |
| `agent-made-page.spec.ts` "on a phone, in Arabic, a press while the Agent works waits its Turn, and a spot is marked by a finger" | stays | New (#4565): a finger, the phone's own pane and the queue above the box, on a page in Arabic. |
| `agent-made-page.spec.ts` "in a Team chat a press is written under the person who pressed, and a Viewer's sends nothing" | stays | New (#4565): the Team chat sends on its own path, and a second person's Role decides. |
| `agent-made-page.spec.ts` "a press on an old page in an archived chat, or in one deleted elsewhere, says so and sends nothing" | stays | New (#4565): two tabs of one person, the server's own refusal, and no Conversation made again. |
