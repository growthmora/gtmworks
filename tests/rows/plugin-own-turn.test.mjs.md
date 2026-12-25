file: `plugin-own-turn.test.mjs`
promise: In a private Conversation the main Agent's team tools act only in a Turn a person's own message started, known by the Engine's own record of it: a Turn the Engine starts by itself, whatever started it and whatever its words, is refused by every one of them, and the refusal has the Agent say what it was about to do and ask for a new message (#5086, ADR 0085).
promise: The person's next message has the right again, and a removal asked for before is carried out by their own answer alone.
runtime: 0.4 s
also guarded by: docs/engine-probes/own-turn/probe.mjs (the same on the pinned Engine)
also guarded by, plugin-page-press.test.mjs (a press)
decision: new
