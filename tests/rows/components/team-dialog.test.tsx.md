file: `components/team-dialog.test.tsx`
promise: The Team dialog closes on its own surface only for a press that starts and ends there, so a selection dragged out of the panel leaves the dialog open, while a press on the surface closes it; a Company worked alone lists its pending Invite link and cancels it, and reads the table again after a press on a link already used; a saved Role change reads the table again, and closes the dialog when it is the reader's own or the table cannot be read again.
promise: (#187, #951, #1351, #3401)
runtime: 1 s
also guarded by: team-dialog.spec.ts (the dialog on the app)
decision: new
