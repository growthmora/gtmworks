file: `components/recent-chats-projects.test.tsx`
promise: While the projects are read again, the sidebar's Conversations list leaves out the ones the last read in this browser placed under a project, for that reader only, and lists them again once a read fails (#3972).
runtime: —
also guarded by: projects.spec.ts (the sidebar through the server, a reload with the projects read held and failed)
decision: new
