file: `settings-redraw.spec.ts`
promise: A change made inside Settings at their own address, after a move inside them, is drawn again in place with no reload of the page: an Invite link joins Members, a Company's new name shows in Settings at once and in the sidebar once they close, and an Agent removed leaves the Agents list it moves to and the sidebar; a section the router kept from before a change is read afresh when reached again; an Agent the Owner sees joining meanwhile reloads nothing and joins the sidebar once Settings close; in Settings opened over a page the sidebar shows a new name at once (#3035).
promise; an Invite link made in Settings loaded at their address, before any move inside, stays shown as the table is read again (#3144).
promise: A save at Settings' own address keeps the dialog, the section's form and the focus the person holds, before a move inside and after one (#3160).
runtime: —
also guarded by: components/settings-redraw.test.tsx (which redraw is used where)
also guarded by, settings-apps.spec.ts (the Apps drawn again with no reload, #2897)
decision: new (#3035)
decision, extended (#3144)

## Cases

| `settings-redraw.spec.ts` "a save at Settings' address moves nothing of the person's: the dialog, the section's form and the focus stay, before a move inside and after" | stays | The marks on the dialog, the section and the field name this drawing's elements: only Next's router in a real browser can show that a redraw keeps them (and the focus) instead of mounting the section anew (#3160). |
| `settings-redraw.spec.ts` "an Invite link made in Members at Settings' address joins the pending list, with no reload" | stays | Only Next's router in a real browser reloads the page at Settings' own address after a move inside them; the case fails on `router.refresh()` (#3035). |
| `settings-redraw.spec.ts` "an Invite link made in Members loaded at Settings' address, before any move, stays shown and joins the pending list, with no reload" | stays | Only Next's router in a real browser draws the whole overlay anew when an address read before any move inside is drawn by the page over the frame; the case fails on a fresh read there, which lost the link made (#3144). |
| `settings-redraw.spec.ts` "the Company renamed at Settings' address shows its new name in Settings at once and in the sidebar once they close, with no reload" | stays | A change the sidebar shows, read there once Settings close, with no reload at either step (#3035). |
| `settings-redraw.spec.ts` "a section seen before a change at Settings' address is read afresh when reached again, with no reload" | stays | A fresh read refreshes only its own address: the copy Next's router kept of a section seen before (5 minutes, next.config.ts staleTimes) showed the Company's old name until the moves after a change were read afresh (#3035 review). |
| `settings-redraw.spec.ts` "an Agent removed at Settings' address leaves the Agents list it moves to, with no reload" | stays | A change that moves to another section while drawing the page again (#3035). |
| `settings-redraw.spec.ts` "an Agent the Owner sees joining while Settings at their address are open after a move reloads nothing, and the sidebar lists it once they close" | stays | The sidebar's poll called router.refresh() when the Agents changed, which loads the whole page at Settings' own address after a move; it fails on that (#3035 review). |
| `settings-redraw.spec.ts` "the Company renamed in Settings opened over a page shows its new name in the sidebar at once, with no reload" | stays | Over a page `router.refresh()` is kept, which reads the sidebar at once: the guard that the own-address fix does not take it away (#3035). |
