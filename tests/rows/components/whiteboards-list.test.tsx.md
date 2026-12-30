file: `components/whiteboards-list.test.tsx`
promise: The list of whiteboards and its tab (#5050): what a whiteboard is for when there is none, New whiteboard, search by name and central topic, rename, duplicate, archive with Undo, restore, and a delete that asks and is offered only where the server allows it; nothing to change for a Viewer; a read that failed asked again; the Whiteboards tab with the Plan board and without it.
runtime: 3 s
also guarded by: whiteboards.spec.ts (the same through the routes and the database), whiteboards.sql (what is refused)
decision: new (#5050)
