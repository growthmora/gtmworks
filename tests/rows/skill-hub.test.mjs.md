file: `skill-hub.test.mjs`
promise: The skills hub (#1259) over the fake Engine: the driver searches the hub and the Engine's own catalogue (found also when the online sources do not answer)
promise, reads a Skill's text, files and install check before anything is installed, installs it (a second install changes nothing, one the check blocks is refused)
promise, reads its update, updates it, and removes only a hub Skill, each read back from the profile's own hub record; an update keeps a Skill changed where it is installed unless forced.
promise: The service installs a Skill for one Agent (in that Agent's Skills and no other's) or for the Company (in every Agent's, one made afterwards too)
promise, lists each place with its updates (an Agent sharing a profile with another is not a place of its own)
promise, updates and removes it, and logs each change once; a Member who is not an Administrator is refused before the Engine is asked, a refusal logs nothing, and a log not taken leaves the change made.
promise: The plugin's Python checks a profile's hub Skills inside its scope and spawns the update of one named hub Skill, forced only when asked.
promise: A search the hub has more matches for than one answer holds says so.
runtime: 1 s
also guarded by: `supabase/tests/skill_hub.sql` (who may log a change, and its row)
also guarded by; `skill-hub.spec.ts` (the screen)
also guarded by; `docs/engine-probes/skills-hub/probe.mjs` (the pinned Engine)
decision: new
