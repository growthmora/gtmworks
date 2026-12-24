file: `sidebar.test.mjs`
promise: The Inbox entry stays named at zero; the account menu offers Light, Dark and Device; an Agent Lead made is new only for its requester until opened, never the main Agent.
promise: Just before local midnight in the runner's zone, today starts at the last local midnight and a second earlier is yesterday (#266).
promise: A pinned Conversation sits in Pinned above the days and returns to its day unpinned; a Conversation is unread while its last activity is newer than its person's read time, or once marked unread, and never while archived; the sidebar keeps the twenty newest and every pinned or unread one besides (#1479).
promise: A sidebar filtered to an Agent or a label lists the twenty newest Conversations of it, however old.
runtime: 0.5 s
also guarded by: theme.spec.ts
also guarded by, time-zones.yml (the same case under Cairo and Sao Paulo)
decision: keep
decision; extended (#266, #1479)
