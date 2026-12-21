file: `member-load.spec.ts`
promise: Simultaneous Members opening Conversations and starting Agent Turns on the lane's fake Engine (#3080; tests/member-load/workload.ts): one Member, then three at once, each in a browser of their own, open the busy Team chat and their own private Conversation with one of two Agents, read its earlier messages, send a message carrying a marker as soon as Send can be pressed, and see the Engine begin the Turn, the model answer and the reply drawn
promise, every message and reply drawn exactly once, to its readers only (no Member but an Administrator sees another's private Conversation, which the Owner reads whole (#3902, #3935), nothing of it in the Team chat) and in order, in the pages and the stored session alike, a live read held back three seconds recovered, and every Turn begun and ended
promise, every required view and Engine read had so the delivery is verified, and the page ready to send no later than the scripted press (#3104)
promise, a Turn end held 1.5 s failing Turn end to reply drawn, a Turn start removed failing Send to actual Turn start as missing, never 0, and a messages read held 1.5 s failing first visible real messages: a time at least the delay put in, never a time under a limit, so nothing in it is a timing gate.
promise: (#3028) A private Conversation's first messages come with its page, read on the server, so the held messages read holds that page too, and a cold open still draws them at least the delay late.
promise: The measured run with 20 samples per level, on the pinned Engine too, is `node scripts/member-load.mjs`, which runs this file's first test with its MEMBER_LOAD_ variables (docs/measurements/member-load.md).
promise: `--replay` judges a written report again and runs nothing (#3104).
runtime: 130 s
also guarded by: member-load.test.mjs (the report's rules)
decision: new (#3080)
decision, in `functional` beside other specs: its limits (15 s for an open, 60 s for a Turn) tell a missing open or Turn from a present one and judge no time, so a busy shard slows it without failing it
decision, extended (#3104)

## Cases

| `member-load.spec.ts` "Members at once: every message and reply drawn once, to its readers, in order, and the report written" | stays | New (#3080): the workload's deterministic coverage on the fake Engine, its report written as `playwright-report/member-load/member-load-fake.md`. |
| `member-load.spec.ts` "a deliberately delayed or missing event fails the right measure" | stays | New (#3080): the workload's own check that a fault fails the stage it belongs to. |
