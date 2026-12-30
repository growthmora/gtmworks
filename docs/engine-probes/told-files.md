# Can an Agent open the files Hermes tells it to open? (2026-12-24)

**As the Engine and an install's work sandbox were, no: no Skill with a script could be used, and the rest of a long answer
could not be read. With `lib/engine/gtmworks-plugin/told_files.py`, yes, at the path Hermes gives.** Measured on
`nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`, the image
`scripts/engine-template.yml` pins, started from that template with its work sandbox and gtmworks's plugin.

Run the Skill's part again, on any Engine that is up and holds an Agent:

```sh
docker exec -i -u hermes <engine container> sh -c 'cd /opt/hermes && exec .venv/bin/python -' < scripts/check-engine-commands.py
```

# 1. What the Engine answered

| Hermes says | The Agent then | Before | Now |
| --- | --- | --- | --- |
| `skill_view`: `"skill_dir": "/opt/data/profiles/<profile>/skills/data/sheet-cleaner"`, and `${HERMES_SKILL_DIR}` in the Skill's text is that path | runs `python3 <skill_dir>/scripts/clean.py` | `can't open file … No such file or directory` | runs |
| the same Skill's `references/rules.md` | `read_file` | `File not found` | its text |
| a command of 100,000 lines: `"truncation_note": "… Full output saved to /opt/data/profiles/<profile>/cache/terminal-output/out-….log — search it with search_files or page it with read_file instead of re-running the command"` | `read_file` at line 50,000, `search_files`, `wc -l` | `File not found`, `Path not found`, `No such file or directory` | line 50,000, the match, the count |
| a long page or a sub-agent's long answer: `Full text saved to: ~/.hermes/cache/web/….md` | `read_file` | not there | its text |

The page of the last row was a file put in `cache/web` by hand, as no page was fetched. A `cat` of the profile's `MEMORY.md`, `config.yaml` and `.env` at their Engine paths answered `No such file or directory`
before and after.

# 2. Why

Hermes counts on the `ssh` backend's file sync for all of these (`tools/credential_files.py`, `_CACHE_DIRS` and
`iter_skills_files`), and an install keeps it off, as it also carries a profile's sign-ins into the sandbox and an Agent's
edits back onto the Engine ([work-sandbox-ssh.md](work-sandbox-ssh.md), section 9). Only a result Hermes itself shortens for
its size (`tools/tool_result_storage.py`) is written into the sandbox when it cannot be seen there.

The plugin's `pre_tool_call` hook sees every call before it runs, whichever way the Agent learned the path: a tool's answer,
a Skill a person called by its name (`agent/skill_commands.py` writes the same folder), or a line from earlier in the chat.
It copies what the call names and nothing else, so nothing in Hermes's words has to be changed. A call that names a Skill the
Engine no longer holds takes its copy away, so a deleted Skill's script is as gone as on stock Hermes.

# 3. What it leans on

`agent.skill_utils.get_external_skills_dirs`; a plugin's Skill lying in `<profile>/plugins/<name>/` (only the folder with its
`SKILL.md` is copied, never the plugin's other files); the profile's ssh workspace, as the Library's writes do
([library-writes.md](library-writes.md)); and the folder names of `CACHES` there. `HERMES_SKILL_DIR`'s and the notes'
wording is not read.
