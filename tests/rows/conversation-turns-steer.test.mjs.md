file: `conversation-turns-steer.test.mjs`
promise: The socket holder (lib/engine/turns.mjs) on the Hermes wire fake, Steer (#1499, the probe's section 2): a steer during a Turn that calls a tool lands after the current Step and the Turn ends answering it, the Engine keeping it as the person's own row there; a steer during a Turn with no tool call is the next Turn, named by the steer, or behind a message queued meanwhile part of that message's Turn; Steer is refused when no Turn runs or the Turn named is not the running one; a steer not landed when its Turn is stopped is let go with it; a steer an Outside assistant sends heads the Engine's text with its mark and keeps the words beside it, so the readers' lines carry the words, landed after a Step or as the next Turn (#2136).
runtime: 0.3 s
also guarded by: conversation-steer-turn.spec.ts (the same steer on a person's page)
decision: new (#1499)
decision, the assistant's mark (#2136)
