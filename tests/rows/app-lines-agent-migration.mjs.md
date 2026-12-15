file: `app-lines-agent-migration.mjs`
promise: replays #3402's update on an install holding App and Skill-hub lines that named their Agent only in details: each old line takes the Agent of its audit row, a new line about one Agent names it in agent_id and a Company-wide one names none, and a Contributor or a Viewer reads no line, old or new, about an Agent hidden from them, while an Administrator reads them all (tests/db.sh)
runtime: —
also guarded by: —
decision: new
