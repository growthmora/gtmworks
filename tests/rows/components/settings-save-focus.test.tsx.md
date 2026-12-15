file: `components/settings-save-focus.test.tsx`
promise: In every Settings section the control pressed to save keeps the keyboard focus while its save runs, says it waits (aria-disabled, never disabled) and a second press sends nothing: Your account's Plan board switch and Log out of all, Outside assistants' Revoke, Members' Password link, a Routine's team chat switch and its schedule's Save, an Add-on's Install, a Business line's edit Save and Add a line, the Company name's Save, an Agent's Delete for good, Save profile, an Agent's save bar and a Tools' key's Save key (#3518).
promise; a Routine's Run now, which Running takes the place of at once, gives the focus to the row's Last result (#3518).
promise; once the save ends the focus stays on the control, or goes where the redraw leaves it a place: the row's Change, Remove, Edit or Give a key, the name field, or an Agent's first field (#3518).
runtime: 3 s
also guarded by: `team-table.test.tsx` (the Members table's own controls, #3485)
decision: new
