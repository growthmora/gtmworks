file: `sidebar-saved-views.spec.ts`
promise: A person saves two views of the Conversations panel, switches between them, reloads and sees both kept and applies one again from the menu (#3911).
runtime: 1 min
also guarded by: components/sidebar-saved-views.test.tsx (the same view menu, dialogs and saved arrangements in the component)
also guarded by, sidebar.test.mjs (a saved view holds and applies every choice, a gone label or person applies the rest, at most 20)
also guarded by, sidebar-view-route.test.mjs (the stored view keeps saved views per person)
decision: new (#3911)

## Cases

| `sidebar-saved-views.spec.ts` "a person saves two views, switches between them, reloads and sees them kept" | stays | New (#3911): Save view… takes a name and stores Name, None and Unread only as Waiting, then Last activity, By day and no filter as Recent; the menu lists both at top and choosing each applies its choices, kept on the server; a reload shows both and applying Waiting brings back its filtered row and checked menu choices. |
