file: `plan-board-inbox.spec.ts`
promise: The Plan board Inbox's "More" menu and its sources (#2596, spec #2350, parent #2446, ADR 0045 item 5).
promise: At the Add-on's HTTP interface through gtmworks's gate: a person with a Drawer has one private address at the install's receiving domain, made the first time it is asked for and the same after, and a Company Viewer has none; a mail to it from the person's own email is a card at the top of their Drawer, named by its subject and described by its text, and in no one else's Drawer; a mail from anyone else is dropped (202) and nothing is written; a new address ends the old one, which answers 404 and makes nothing.
promise: A mail's subject words work as on a board, the Drawer's owner being its one person: `@` and their word is the owner and is taken out of the card's name (#2650).
promise: The Drawer's archived cards are listed to their owner alone, newest archived first, and sent back by the owner alone with the change every Plan card has; another person's change of them is refused.
promise: In the browser, in English and in Arabic right to left, light and dark: the empty Drawer draws its five sources, email and a web page opening their panel and Slack, Google Chat and the mobile app linking to Connect apps outside the frame; the More menu's Email to your Drawer shows the address left to right, renews it and is closed to the button it opened from; a web page is added as a card named by its address, or by a name the person gives it with the address in its description, and a bad address is refused in words; the archived cards panel sends a card back to the Drawer; Escape closes the menu.
promise: The empty Drawer's ring shows Email and Add a web page alone, and no tile opens Settings › Apps (#2940).
promise: The Inbox's email panel is checked once the popover has said it settled (`tests/settled.ts`, #2890).
runtime: 120 s
also guarded by: plan-board-messages.test.mjs (every new word in both catalogues)
also guarded by: plan-board-areas.test.mjs (one route, one store method each)
decision: new (#2596)
decision, extended (#2650)
decision, extended (#2890)
decision, extended (#2940)

## Cases
| `plan-board-inbox.spec.ts` "through the gate, a mail to a person's address is a card in their Drawer alone, a mail to an ended address makes nothing, and the archived cards are theirs alone (#2596)" | stays | The mail service's handover, the gate's secret check, the Add-on's transaction on a Drawer and who reads it in the real database's row-level security are each the real program's. |
| `plan-board-inbox.spec.ts` "a Member makes cards in their Drawer by email, a web page and the archive, and sees the sources of an empty Drawer, in English, light (#2596)" | stays | The Drawer's panel, its popover with its focus and keys, and the links out of the frame are the browser's. |
| `plan-board-inbox.spec.ts` "a Member makes cards in their Drawer by email, a web page and the archive, and sees the sources of an empty Drawer, in English, dark (#2596)" | stays | As above, in the dark theme. |
| `plan-board-inbox.spec.ts` "a Member makes cards in their Drawer by email, a web page and the archive, and sees the sources of an empty Drawer, in Arabic, light (#2596)" | stays | As above, right to left. |
| `plan-board-inbox.spec.ts` "a Member makes cards in their Drawer by email, a web page and the archive, and sees the sources of an empty Drawer, in Arabic, dark (#2596)" | stays | As above, right to left, in the dark theme. |
