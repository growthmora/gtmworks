file: `components/command-search.test.tsx`
promise: The one search box (#1476): Ctrl K and the sidebar's button open it with the focus in its combobox; typing narrows, ↑ ↓ move the active option, Enter opens what is selected (a Conversation found by its title) and Recent keeps it with its kind; Esc closes it and gives the focus back; the box is not in the page until it is opened and leaves it when it closes, so a page load hydrates without it (#2392)
promise; a Contributor is offered no Administrator setting or action and an Administrator is, while Backup is offered to the install owner alone, whatever their Role (#917)
promise; each Agent's Tools and skills is offered under Settings with its name and "Settings · Agents" line, and Enter opens the Agent's page at #set-h-tools (#2063)
promise; a Viewer no writing action and no "Ask"; with nothing found, "Ask Lead about …" starts a new Conversation and "Clear search" empties the field; a hit inside a message is listed under "In messages" in today's title, and a Conversation the names already list is not shown twice (#1551)
promise; the four shown are counted after those name matches are dropped, so four names cannot hide the only hit inside a message (#1551).
promise; a post is found by its name, and a line that begins "post" or "idea" offers to make it on its day, keep it as an idea or hand it to an Agent; a Viewer is offered none of them (lab).
runtime: —
also guarded by: command-search.test.mjs (the Role's pool and the matching rule)
also guarded by; command-search.spec.ts (the box through the server)
decision: new (#1476)
decision, extended (#3028 review): an App an Owner added is found once the box is open, the Apps read asked only then.
