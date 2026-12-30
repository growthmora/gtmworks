file: `hermes-session-list.test.mjs`
promise: A profile's sessions listed on the fake Engine server (#881): one read per profile, newest activity first, archived ones beside the rest, each by its title or its preview with its last activity, how many messages it holds (#1028) and the tokens the Engine counted on it, its own input and output, or none when it counts neither (#1495)
promise; a deleted profile lists missing (its sessions went with it)
promise, a busy Engine unreachable and a wrong key refused; a session is renamed and archived on the Engine with that field alone sent, and a title another session holds, or an empty one, is refused.
promise, the newest sessions of a profile come in one answer, then as unchanged until something is written to it, and page by page from a plugin without the route (#4302).
promise: A session is read by its id with its title and archived mark however many are newer, and the Bot Chat comes with every list.
promise: A preview holds the person's words alone, never gtmworks's own block of the files' copies, whole or cut short.
promise: A session that opened with a command or a Skill is previewed by it ("/plan"), never by the prompt it wrote for the Agent (#5068).
runtime: 0.2 s
also guarded by: conversation-list.spec.ts (the same list in the sidebar and All conversations)
decision: new (#881)
decision, extended (#4302)
