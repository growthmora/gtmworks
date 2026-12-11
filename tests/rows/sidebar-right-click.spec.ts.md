file: `sidebar-right-click.spec.ts`
promise: A right-click on a Conversation or a Project in the sidebar opens that row's own ⋯ menu at the pointer, kept inside the window, with exactly the ⋯ menu's items (#2532, ADR 0053).
promise: Escape and a press outside close it and give the focus back to the row, a second right-click moves it so only one menu is open, and an act chosen from it (Archive with its Undo, Rename) is the ⋯ item's own (#2532).
promise: Shift+F10 and the menu key open it on the focused row with the focus on the first item, and the arrows, Home, End and Tab work as in ⋯ (#2532).
promise: The browser's own menu stays on selected text, in a text field, with Shift held, and on an empty spot (#2532).
promise: A Viewer's right-click list equals the Viewer's ⋯ list (#2532).
promise: A Conversation's menus both offer "Open in a new tab" and "Copy link", in English and Arabic, which open its address and copy it (#2532).
promise: In Arabic the menu is right to left and ends at the pointer (#2532).
promise: On a phone a long press opens it and a scroll does not (#2532).
runtime: 2 min
also guarded by: none
decision: new (#2532)

## Cases

| `sidebar-right-click.spec.ts` "a right-click on a Conversation or a Project opens its own ⋯ menu at the pointer, with the ⋯ menu's items" | stays | New (#2532): for a sidebar Conversation and a Project, the right-click menu's items equal the ⋯ menu's, it sits at the pointer inside the window with the focus on its first item, and Escape gives the focus back to the row. |
| `sidebar-right-click.spec.ts` "a second right-click moves the menu, a press outside closes it, and an act chosen from it is the ⋯ item's own" | stays | New (#2532): the row's ⋯ button moves a menu opened at the pointer under itself, one menu at a time across a Conversation and a Project row, a press outside closes it and gives the row its focus, Archive from right-click asks and is undone as from ⋯, and Rename opens the same dialog. |
| `sidebar-right-click.spec.ts` "Shift+F10 and the menu key open it on the focused row with the focus on the first item, and the arrows, Home, End and Tab work as in ⋯" | stays | New (#2532): both keys open the menu on the focused row, the arrows wrap, Home and End go to the ends, Escape gives the row its focus back and Tab closes it. |
| `sidebar-right-click.spec.ts` "the browser's own menu stays on selected text, in a text field, with Shift held, and on an empty spot" | stays | New (#2532): in each of the four places the page does not take the contextmenu event over and no menu opens; a plain right-click on the row still does. |
| `sidebar-right-click.spec.ts` "a menu at the window's edge stays inside it" | stays | New (#2532): in a window 460 px high, a menu opened low on the page is wholly inside the window, and in one made smaller after it opened. |
| `sidebar-right-click.spec.ts` "a Viewer's right-click menu holds what the Viewer's ⋯ menu holds" | stays | New (#2532): a Viewer's right-click item list equals their ⋯ list, and both carry "Open in a new tab" and "Copy link". |
| `sidebar-right-click.spec.ts` ""Copy link" copies the Conversation's address and "Open in a new tab" opens it" | stays | New (#2532): the copied text is the Conversation's address and the new tab opens on it. |
| `sidebar-right-click.spec.ts` "in Arabic the menu is laid out right to left and opens toward the inside of the window" | stays | New (#2532): in Arabic the menu's direction is right to left, its items equal the ⋯ menu's, and it ends at the pointer inside the window. |
| `sidebar-right-click.spec.ts` "on a phone › a finger that moves is a scroll and opens nothing" | stays | New (#2532): at a phone's size a finger that moves, held past half a second on the page's own clock, opens no menu. |
| `sidebar-right-click.spec.ts` "on a phone › a finger that rests for half a second opens the row's menu" | stays | New (#2532): nothing is open at 0.4 s, and at 0.6 s the row's menu is open with the ⋯ menu's items, without following the link. |
