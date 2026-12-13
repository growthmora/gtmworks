file: `shared-skills.test.mjs`
promise: Each Company's shared space is made once, also by two calls at once, with no bundled Skills and no Run API key, so the Engine refuses a Run on it, and with its Company knowledge "company-knowledge" made empty and locked there (#122, #344, #1027)
promise; a space whose lock the Engine refuses is not provided.
promise: A profile made reading the shared folder (#1057) holds the one line that reads it and its own lock on the Company knowledge, lists it as shared and locked, and is written its key, its settings and its lock once, with nothing read back; a profile is not made reading a space whose Skill the Engine lost, and a later make finds the space again.
promise: Knowledge people saved is kept when the space is made again, the driver asks the Engine about reserved names only, and a shared Skill the Engine refuses for its size answers tooLong while any other 400 stays failed (#1925).
promise: A head upgrade for an existing shared Skill is written from the text read at the write, never an older body, and a head the Engine refuses for one Skill keeps the Skills the same pass gave in `given` (#2060).
promise: Every Agent loads the rule that a draft has one copy, its Task's description: the Skill "task-drafts" is one of the locked shared Skills, and its text says to write the draft there, read it again before working on it, keep no copy in a work-folder file, and name the Task in a conversation rather than paste the draft again (#2959); a draft asked for in a conversation with no Task stays there, and a task-drafts Skill the space held before the name was reserved keeps its text.
promise: A profile's or a space's own lock record, read through the plugin, says which locks landed: a person's unlock is kept, a lock never placed is placed, and a space the Engine does not have is missing (#2983).
promise: A task-drafts Skill the space held before the name was reserved is renamed to task-drafts-own with its text kept, unlocked and no longer the hub's, and the space is given the rule locked; gtmworks's rule is told by its front matter, so an Administrator's edit of it stays under its name, unrenamed and unlocked; a second start renames nothing; an Administrator's unlock of the name in the space is kept for the rule written there; a Skill the plugin could not move leaves the name unfinished, its text in place, until a later start renames it (#2983, vault decision 0192).
promise: The space's rename is answered at each start until the Activity log has it and never after, and a rename an earlier start stopped part way in the space is finished first, before a Skill is written on its name (#3126).
promise: A rename in the space that still cannot be finished leaves its name unwritten and the space unfinished, and a space whose rename record the Engine does not answer is left to a later start (#3126).
promise: More renames than the Engine takes in one call are told in parts, each taken off its record (#3126).
runtime: 0.5 s
also guarded by: supabase/tests/shared_skills.sql (the readiness in the database)
also guarded by, install job (the made Agent's shared Skills on the pinned Engine)
decision: keep
decision, changed by #1057
decision, extended (#2959)
decision, extended (#2983)
decision, extended (#3126)
