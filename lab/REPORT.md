# A Company a year old: what stops being true, and what was done

First version, 24 December 2026. The work goes on and this page is kept current.

A Company of 60 people, 30 who left, 40 Agents, 3,000 chats, 25 boards with 4,000 cards, 300 Routines with a year of runs and 40,000 Activity log rows was built on the local app (`lab/year/`: start `hermes.mjs` in place of the fake Engine, then run `seed.mjs`; it may be run again). What the database's REST layer cuts at 1,000 rows, what the Engine's endpoints cut, and the places in the code that cut a list were read one by one beside it.

## Seen so far, each to be fixed or listed

| What a person meets | State |
|---|---|
| **Archived chats come back as current.** Of 300 archived chats, All conversations said "Archived · 187": once an Agent has more than 1,000 sessions (its Routines' runs count), the older chats lose their title and their archived mark. | Being fixed |
| **Settings › Members says a person sees 1 of 40 Agents** when they see all 40, and draws the switches off. | Being fixed |
| Read in the code, still to be reproduced: archiving more than 500 chats at once, "Archive all" on a Kanban column of more than 200 Tasks, Usage of an Agent with more than 2,000 sessions, a Routine's failed run older than ten runs, a chat of more than 1,000 messages that cannot be branched, the Plan board's JSON export without its older history, and others. | Next |
