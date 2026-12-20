file: `engine-settings.test.mjs`
promise: A Settings write naming the terminal or the approvals is refused before the Engine is asked (#393)
promise, so no Settings change moves where an Agent's commands run.
promise: An Agent's approval policy and safety (#3707) are the only approval and security keys written: its approval mode, the commands it never runs, what a Routine does with a risky step, the refusal breaker, hiding secrets and the sites it never opens, a list written whole and checked item by item; whether a Run needs a person, the guardian's words, private addresses and the blocklist's files stay refused.
promise: An Agent's personality, compression and when it starts, prompt caching, how much tool output it reads and whether a tool loop stops it (#3707, the Models slice) are written only within the choices and limits the Engine reads.
promise: The one list of Engine settings gtmworks reads and writes (#125)
promise, pinned to the Engine release: every listed setting is in its schema with that type and default, or names the source line the schema lacks and pins its choices to those constants; no listed key is one gtmworks owns.
promise: A profile reads each setting with its type, choices, default, value, limits and place, marks an install-wide one, and returns no api_key value.
promise: A write checks type, choices and limits before the Engine, sends only its own keys, refuses an unlisted, owned or install key without a call, and counts only a matching read-back; a Company-wide write reaches each Agent profile and the shared space, names each Agent, writes no other Company's profile and logs one row per Agent changed.
promise: Every label is in both catalogues without the Engine's name or a config key; a Company-wide write sends every Agent profile's and the shared space's write at once, never one after another (#417).
runtime: 0.5 s
also guarded by: supabase/tests/engine_settings.sql (the Owner check and the log row per Role)
also guarded by, install job (the live schema of the pinned Engine)
also guarded by, activity-log.test.mjs (the log line)
decision: new, extended (#3707)
