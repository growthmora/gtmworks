file: `agent-removed-for-good-migration.mjs`
promise: replays #1099's cutover on an install that kept the profiles of Agents removed earlier: the update names the kept profile of a removed Agent with its Company once in its output, and not one whose Agent exists, deletes no kept profile and changes no row, drops the trigger, and a Provider key then reaches no removed Agent's profile; an Agent removed after it adds nothing to the record (tests/db.sh)
runtime: —
also guarded by: —
decision: helper
decision, new
