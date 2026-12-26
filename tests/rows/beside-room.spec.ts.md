file: `beside-room.spec.ts`
promise: Each of five kinds of page, in either side, at 1440px, 1920px and the least share, cuts nothing and lays nothing over anything, and its menu is whole (#5172).
promise: The Agents' strip steps aside for two pages and comes back after them; with no room the page opens in a tab and says why; a window made narrower shows the side used last and the other keeps its words; Lead's dock takes no side's place (#5172).
promise: Two pages open, change places, take their share and close by the keyboard alone, each side is a region by its page's name, the edge says its share, and a screen reader is told where a page opened (#5172).
promise: The search box keeps ten pairs, opens both with their share, removes one, and opens the page that is left of a pair (#5172).
promise: A page that is gone or could not be loaded says so in its side while the other goes on; a phone has one page, and a finger still scrolls the list on a touch screen (#5172).
runtime: 1 min
also guarded by: beside.test.mjs (the room, the share and the pairs), layout-walk.spec.ts (each page alone)
decision: new (#5172)

## Cases

| `beside-room.spec.ts` "each kind of page, in either side, at 1440px, 1920px and the least share of each, cuts nothing and lays nothing over anything, and its menu is whole" | stays | New (#5172): the layout walk's measures over two real pages. |
| `beside-room.spec.ts` "the Agents' strip steps aside until there is one page again, a window with no room opens a tab and says why, and one made narrower shows the side used last" | stays | New (#5172): the shell and the two pages share one window's width. |
| `beside-room.spec.ts` "Lead's dock opens over the end of the right side and takes no side's place" | stays | New (#5172): the dock is a third page in a frame. |
| `beside-room.spec.ts` "by the keyboard alone: a tab's menu, Alt+Enter, the edge and each side's head; each side is a region by its page's name and a screen reader is told" | stays | New (#5172): real focus between a window and a frame. |
| `beside-room.spec.ts` "the search box keeps a pair, lists it by its two pages, opens both with their share, removes it, holds ten, and opens the one that is left of a pair whose other page is gone" | stays | New (#5172): the names come from two databases and the Engine. |
| `beside-room.spec.ts` "a side whose page is gone says so, one that could not be loaded offers to try again, and the other goes on working" | stays | New (#5172): a refused load of a real frame. |
| `beside-room.spec.ts` "a phone has one page, no strip and no "Open beside"; on a touch screen with the room the menu opens beside, and a finger scrolls the list" | stays | New (#5172): real touches. |
