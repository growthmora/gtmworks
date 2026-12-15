file: `sidebar-view.spec.ts`
promise: The Conversations' view options sort, group and filter the list as named, as radio and checkbox items of a named menu, with Pinned on top; a filter that hides rows says so in the head with one press to clear it, and the unread count still counts every unread Conversation (#3426).
promise: Projects sort by name and by hand, by the keyboard from a project's ⋯ and by dragging, and filter by Agent (#3426).
promise: A section is hidden, the sections reordered by the keyboard and by dragging, and a folded section stays folded; a reload and a second browser show the same view, and Reset view puts the default back; hidden Conversations still count what is unread, and Customize gives the focus back to what opened it (#3426).
runtime: 1 min
also guarded by: sidebar.test.mjs (every sort, group and filter, Pinned on top in each)
also guarded by, sidebar-view-route.test.mjs (the view kept per person)
decision: new (#3426)

## Cases

| `sidebar-view.spec.ts` "Sort, Group and Filter change the Conversations as named, Pinned stays on top, and a filter says so in the head" | stays | New (#3426): Name with no groups, By Agent under Lead and Mira, Unread only with "Filtered · 3 hidden" and the count at 2, one press clearing it, one Agent, and Created, Pinned first throughout; the menu opens inside the sidebar. |
| `sidebar-view.spec.ts` "Projects sort by name and by hand, by the keyboard and by dragging, and filter by Agent" | stays | New (#3426): Name orders brief before launch; the menu opens inside the sidebar; by hand, launch's ⋯ opened by Enter, Move up reached by the arrows and pressed by Enter, says its new place, and a drag puts brief back first; a filter to Lead hides both and is cleared from the head. |
| `sidebar-view.spec.ts` "sections are hidden, reordered by the keyboard and by dragging, and folded; a reload and a second browser show the same view; Reset view brings back the default" | stays | New (#3426): Agents and More hidden (Conversations then held shown), Conversations moved up twice by Enter and Space and Add-ons dragged above Projects, Done giving the focus back to the menu's button, Projects folded; the server holds it, a reload and a second browser draw the same, and Reset view restores the default and keeps nothing; from More, Conversations hidden still count the unread in the page's title (after a reload too), and Escape gives the focus back to More. |
