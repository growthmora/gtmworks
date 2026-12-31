file: `components/new-chat-key.test.tsx`
promise: "N" pressed by its place on an Arabic layout (the key types alef maksura) opens the new chat, whose composer takes the focus; already on the new chat it only focuses the composer, and on a phone pressed in the open drawer there it closes the drawer first; from Lead's chat opened for a new Agent (`?new=agent`) the focus goes to the plain new chat's composer, not the one it leaves; it does nothing typed in a field, a text area or a select, with Ctrl, Alt or Command held, or while a sheet, the settings overlay or a dialog is open.
promise: (#173)
runtime: —
also guarded by: frame.spec.ts (the key on four pages and for a Viewer, through the server)
decision: new
