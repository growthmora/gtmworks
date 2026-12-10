file: `plugin-agent-rename.test.mjs`
promise: #1569: the plugin's rename calls Hermes's own `set_profile_display_name` once, on the Agent's own profile, with the trimmed name, and keeps every profile's id; the name it has already is no second write, and the main Agent's profile is named too.
promise: A name another profile shows is written (it may be another Company's Agent's; the database checks this Company's).
promise: An empty, too long or secret-like name, a profile the Engine lacks and one that is not an Agent's are refused with their codes and write nothing; the route answers each with its status.
promise: The plugin's module is imported with a stand-in `hermes_cli.profiles`, so no Engine is needed.
runtime: 0.1 s
also guarded by: agent-name.test.mjs (gtmworks's side)
decision: new
