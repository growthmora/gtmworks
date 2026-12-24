file: `components/linked-chat-row.test.tsx`
promise: A row of the person's list, built by the React Compiler as the app is, follows the link store on every draw: it becomes draggable once a box that takes a link opens after it was drawn, is faded while it is the row dragged, and is not once the drag ends (#2827).
promise: "Link a conversation" finds any of the reader's Conversations by its title, says how many there are, and links one the sidebar does not list.
runtime: 3 s
also guarded by: conversation-link.spec.ts (the drag onto the box in the whole app)
decision: new (#2827)
