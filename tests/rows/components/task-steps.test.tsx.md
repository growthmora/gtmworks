file: `components/task-steps.test.tsx`
promise: A Task opened over the Kanban board or Inbox is one step of the browser's history: closing goes back over every Task opened from the page, and from one a link opened to the page's own address; a Task pressed while the closing's step back is on its way is opened once the page has none, Back then closes it, and a step back the browser never says has arrived holds no press for good (#5278).
runtime: 1 s
also guarded by: kanban-archive.spec.ts (an archived Task pressed as another's window closes, in the whole app), components/card-window-work.test.tsx (the window that is leaving)
decision: new (#5278)
