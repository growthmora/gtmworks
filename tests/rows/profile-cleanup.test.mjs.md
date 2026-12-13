file: `profile-cleanup.test.mjs`
promise: #1056, the first start after the update, once: the section gtmworks kept in every Agent's instructions is taken out and the rest of the text is kept byte for byte, including a person's text after it; the main Agent's own copy of the plugin and its line in the profile's settings are removed so that only the install's mounted copy loads, and the rest of its settings stays; the lock on the team's lessons is let go once on every profile that held it, its Company knowledge lock and the lessons' text kept (#929, #1057)
promise; a profile found clean is not written again, and a profile the Engine no longer holds is left for the next start.
promise: A shared space made before the shared Skills' new head gets it at the first start, once, with every part and line kept byte for byte and no edit logged as a person's (#2060).
promise: A Company made before the drafts rule gets the Skill "task-drafts" once, at the first start after the update, in its shared space and locked on every profile that reads it, the other shared Skills kept as they were (#2959).
promise: An Agent's profile that shows no Engine name gets the name gtmworks keeps for its Agent, once, and a name a person gave is never written over (#2391).
promise: A shared Skill's lock that stopped part way is finished by a later start: a Skill written to the space whose space lock was refused, and profiles whose own lock failed past the start's wait, are locked then, while a lock an Administrator took off (recorded unlocked in the Engine's own lock record) stays off, and an unreadable record locks nothing (#2983).
promise: A Skill on a name gtmworks reserves for a shared Skill (an Agent's own, a hub Skill on the main Agent's profile, an Administrator's hub Skill in the shared space) is renamed to `<name>-own` at the first start, text kept and nothing written over, with one Activity log line each; the shared Skill is then locked on each profile unless an Administrator took that lock off, and a second start renames, gives, locks and logs nothing (#2983, vault decision 0192). A Skill the plugin could not move leaves its profile pending, nothing logged, and the next start renames it once; an Agent's lock record that cannot be read writes no lock or unlock there while the space's lock is finished.
promise: A reserved-name rename whose answer was lost, whose log call failed, or whose acknowledgement failed is answered again by the Engine's record and logged by a later start exactly once; one in the shared space is read from the space's record and logged once (#3126).
runtime: 0.2 s
also guarded by: scripts/check-install-update-first-start.mjs (the same on the pinned Engine, in the install proof's update area; it does not check Agent display names)
also guarded by, tests/plugin-agent-rename.test.mjs (the conditional name write on its own route, which keeps a name a person gave)
decision: new
decision, extended (#2959)
decision, extended (#2983)
decision, extended (#3126)
