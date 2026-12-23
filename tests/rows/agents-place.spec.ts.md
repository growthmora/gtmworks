file: `agents-place.spec.ts`
promise: The rail's Agents lists the Agents a person works with, and each opens its page with nine tabs at their own addresses, moved between with the keys; a changed Name shows the save bar (#3707).
promise: A Viewer sees only the Agents they work with, on the Agents place, Numbers and the Activity log, and is offered nothing that changes an Agent (#3707).
promise: Every tile of the Agents list shares one ask of the server and one read of the Engine (#4320).
runtime: 90 s
also guarded by: agent-page-address.test.mjs (the tabs and their addresses, no browser)
decision: new (#3707)
decision, extended (#4320)

## Cases

| `agents-place.spec.ts` "the rail's Agents lists the Agents; a tile opens the Agent's page, whose nine tabs each have their address and the keys move between them" | stays | Added with #3707. Only a browser shows the rail opening the place, a tile opening the page, the tablist's arrow keys, Home and End each loading the tab's address with the focus kept on the tab, the save bar appearing on a Name change and leaving after Save through the Engine, and a bad tab or Agent answering 404. |
| `agents-place.spec.ts` "a Viewer sees only the Agents they work with, reads their pages, and is offered nothing that changes them" | stays | Added with #3707. The list, the page and its 404 are read with the Viewer's own session (row-level security on the Agents), and the page draws no control that changes an Agent: no Talk, no field, no Every Engine setting link, no Add in Files. |
| `agents-place.spec.ts` "Numbers and the Activity log show a Viewer only the Agents they work with" | stays | Added with #3707. Both pages read the Company's log with the Viewer's session: a line of an Agent kept from them is neither drawn nor offered in Who. |
| `agents-place.spec.ts` "the Agents list asks once for what every tile shows, and reads the Engine for it once" | stays | Added with #4320. How many requests a page of tiles sends is only seen in the running page: the tiles hydrate apart and share their read in the browser. |
