file: `conversation-steer-turn.spec.ts`
promise: Steer on a private Conversation whose Turns run on the Engine's socket (#1499): words sent with Steer while a Turn runs wait faded at the end of the Turn, land after the Step the Agent was on, and the reply answers them; the thread shows them as the person's own message there, marked Steer, after a reload too, where the fake Engine keeps them as the person's row after the tool's answer; a steer sent with Ctrl+Enter into a Turn with no tool call is answered as the next Turn; Steer is not offered when no Turn runs, and a steer naming no running Turn is refused; another Member is not found and a Viewer is refused; a Turn's reply is waited for as the session's reply row and the live row's leaving, each on its own, since a disorderly Engine may draw the reply a moment before the end takes the live row away (#3153).
runtime: 25 s
also guarded by: conversation-turns-steer.test.mjs (the holder's `session.steer`)
decision: new (#1499)
decision, extended (#3153)

## Cases

| `conversation-steer-turn.spec.ts` "a steer during a Turn that calls a tool lands after the current Step, the reply answers it, and it stays there after a reload" | stays | New (#1499): Steer appears once the box has words while the Turn runs, the steer waits marked "Steering · lands after this step", lands between the Step and the reply, and keeps that place after a reload. |
| `conversation-steer-turn.spec.ts` "a steer during a Turn with no tool call, sent with Ctrl+Enter, is answered as the next Turn" | stays | New (#1499): with no Step left to follow, the steer is the next Turn, drawn as the person's message after the first reply, after a reload too. |
| `conversation-steer-turn.spec.ts` "Steer is not offered when no Turn runs, and a steer naming no running Turn is refused" | stays | New (#1499): with no Turn running the box offers Send only, and the route answers 409 `steerNotRunning`. |
| `conversation-steer-turn.spec.ts` "a Member who may not write in the Conversation is refused a steer" | stays | New (#1499): another Member is not found (404), a Viewer is refused (403), a wrong Turn is refused (409), and the Engine keeps none of their words. |
| `conversation-steer-turn.spec.ts` "a steer that has not landed when the person stops the Turn goes back into the box (#1837)" | stays | New (#1837, CodeRabbit on #1835): the Engine's stop clears the steer, and its words reach the box once Stop is done, though the box was busy when they were let go. |
| `conversation-steer-turn.spec.ts` "a steer stopped from another tab before its answer came goes back into the box that sent it (#1847)" | stays | New (#1847, CodeRabbit on #1842): a Stop from another tab lets the steer go before the sending page hears its name; once the answer comes that page gets its words back, and the other tab does not. |
| `conversation-steer-turn.spec.ts` "a steer the Engine refuses after its Turn carried it on leaves no message and no failure (#1847)" | stays | New (#1847, CodeRabbit on #1849): the steer drawn as the next Turn goes when the Engine refuses it, after a reload too, with no failure note, and its words stay in the box. |
