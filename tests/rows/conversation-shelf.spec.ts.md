file: `conversation-shelf.spec.ts`
promise: The shelf above the box (#1508; spec #1460 A133, A134, A138, B11, B12): "Ads's work" shows the Agent's background processes, its goal and its to-do list, read from the Conversation's session through gtmworks's server and never stored.
promise: A process reads running, then its exit code; Stop ends it on the Engine; Dismiss removes an ended one's row, kept on a reload; "Will resume" shows while a process the Agent asked to be told of runs between Turns.
promise: A goal set with `/goal` shows its state, turns and criteria, and Pause, Resume and Clear (asked once, in place) act on the Engine's own goal.
promise: The to-do list updates while the Agent works; hiding the shelf is remembered in the person's browser across a reload; the Conversation's sidebar row says "Tasks completed" once the Agent finished the list while it was unread, and its time again once opened.
promise: While sub-agents work (#5412), each has a row above the box with its goal, running time, Steps and newest Step, kept by a reload; Stop ends that one alone, each says how it ended, and a phone's folded line counts them.
runtime: —
also guarded by: conversation-turns-shelf.test.mjs (the holder alone)
decision: new (#1508)
decision, extended (#3028 review): a tab from before the release is paced by the route, and an idle second tab reads its shelf again, so a pause made in another tab reaches it.

## Cases

| `conversation-shelf.spec.ts` "on a phone the shelf is one 44 px row that opens on tap; a computer shows it open" | stays | New (#3706, CRITIQUE Fix 6 and 9): on a phone "Lead's work" is one 44 px row that opens on tap, a computer shows it open, and the floating box floats the box alone, the shelf staying where it was. |
| `conversation-shelf.spec.ts` "a background process the Agent started reads running, then its exit code; Stop ends one; Dismiss removes an ended one's row, also after a reload" | stays | New (#1508): two processes running, "Will resume" for the one that asked to be told, its row's command, its failed exit code once the test ends it, Stop's "Stopped by you" with the Engine's process killed, Dismiss kept on a reload, and the shelf gone once nothing is left. |
| `conversation-shelf.spec.ts` "a goal set with /goal shows its state, turns and criteria; Pause, Resume and Clear act on the Engine's own goal" | stays | New (#1508): the title, "Turn 0 of 250", Active, its criteria opened; Pause and Resume on the Engine's goal; Clear's question kept with Keep it, then Clear goal leaving no goal on the Engine and no shelf. |
| `conversation-shelf.spec.ts` "the to-do list updates while the Agent works; hiding the shelf is remembered; the row says "Tasks completed" once the list is done while unread" | stays | New (#1508): the list shown while a Turn holds, its count and rows; Hide leaving one pill, also after a reload, and Show; the list finished in a Turn released while the person is in another Conversation, and the row's "Tasks completed" until it is opened. |
| `conversation-shelf.spec.ts` "a Turn hands out tasks and ends: each sub-agent has a row above the box whose Steps go up, kept by a reload, stopped alone, and saying how it ended; the phone's folded line counts them" | stays | New (#5412): the Turn over and three still working, their Steps arriving with no reload, a reload, the Stop on the Engine, the ends and the phone's height. |
