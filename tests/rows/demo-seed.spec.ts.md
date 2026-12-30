file: `demo-seed.spec.ts`
promise: `npm run demo:seed` fills a fresh local app with one believable marketing team, with no model call and no provider key (#3921): a Company, its people and their Roles in gtmworks, and four or five Agents with profiles, Abouts and looks, a Team chat, three private Conversations with back-and-forth and two Arabic messages from people, a Plan board and a Kanban board with a Task in every Engine column, four Routines and finished work for Numbers; a second run leaves one copy, and Lead's imported Bot Chat is found by gtmworks and accepts a team-chat send.
runtime: 10 s
decision: new (#3921)

## Cases

| `demo-seed.spec.ts` "one command fills one believable marketing team, and every Agent-side record is in the Engine with no model call" | stays | Added with #3921: the whole seeded state read from the database and the fake Engine, including counts, roles, examples of every board and the absence of API Runs or model calls. |
| `demo-seed.spec.ts` "running it twice leaves one copy, and Lead's imported Bot Chat is found and accepts a team-chat send" | stays | Added with #3921: a second seed compared record by record and message by message, then the Team chat read and one POST accepted on the imported Bot Chat session, without waiting for a reply. |
