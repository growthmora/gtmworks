file: `components/board-moves.test.tsx`
promise: A Task's right-click menu has Open, Select, every move the Engine's workflow lets a person make from its column and no other, Archive and Copy the id, and the selection bar's menu offers the same for the Tasks chosen (#4908).
promise: Escape clears the selection only once no menu, field or window has taken it (#4908).
promise: "T" opens New task by the key's place, and does nothing while a person types or a dialog is open, nor on any page that holds a chat, where the letter is the message's (#4908).
promise: A column says what it means and collapses to a strip with its name and count, which opens again and takes a Task carried onto it (#4908).
runtime: —
also guarded by: kanban-right-click.spec.ts (the menu in the whole app), role-check.spec.ts (a message typed in the dock)
decision: new (#4908)
