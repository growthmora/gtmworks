# What happens when a profile is deleted from inside the main Agent's own open Run? (#1129, spec #1124)

**The profile goes, cleanly, and the main Agent's Run goes on.** A tool of gtmworks's plugin calling the Engine's own
`hermes_cli.profiles.delete_profile`, in a Run of the main Agent, deletes another Agent's profile in well under a second
and answers. The main Agent's Run completes with its reply, and the Engine goes on serving. The removed Agent's own open
Run is interrupted; its sessions and its Routines, kept in its own folder, go with it; every route of the Engine about
it answers 404 "does not exist", and it does not come back after a restart. The end state is the one Settings' removal
leaves (`DELETE /api/profiles/<name>`). gtmworks's own reads then say `missing` for the Agent, its sessions and a second
removal, but `unreachable` for its Routines, its Apps and a Run it had open on that Agent.

Measured on 2026-12-01 (D10 added for #1099 the same day) on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, on a throwaway Engine whose network has no route out. Nothing of
production was touched.

Run it again with `sh docs/engine-probes/team-tools/run.sh delete` (about one minute; see `connections-tool.md` for the
stack). The probes' plugin tool `probe_delete_profile` deletes the profile it is given, other than its own, with
`delete_profile(name, yes=True)`, the call `DELETE /api/profiles/<name>` makes and the one gtmworks's make tool already
uses to remove a half-made profile; it answers what the Engine said and how long it took. The removed Agent
(`ag-ddd…`) has a Routine, a finished session and an open Run whose model takes 25 s. A second Agent (`ag-eee…`), made
the same way, is removed as Settings removes one (gtmworks's `removeAgent`), for the comparison.

# 1. The questions, and the pass rule written before the run

A row whose rule is "Recorded" is a question the issue asks as "what happens": its answer is recorded and held on the next run.

| # | Question | Passes when |
| --- | --- | --- |
| D1 | What does the Engine answer the tool? | It deletes the profile from inside the main Agent's open Run and answers within the tool's call. |
| D2, D3 | What happens to the main Agent's Run and to the Engine? | The Run goes on and completes; the Engine answers and runs a new Run. |
| D4, D4b | What happens to the removed Agent's own open Run, and how does gtmworks read it? | Recorded. |
| D5 | What does the Engine's dashboard see next? | No route lists or serves the profile, its sessions or its Routines. |
| D6 | What happens to its sessions and Routines? | Nothing of them is left on the Engine. |
| D7 | And after an Engine restart? | The profile does not come back. |
| D8 | What does gtmworks see next? | Recorded, read with gtmworks's own driver. |
| D9 | Is it the state Settings' removal leaves? | The Agent removed with `removeAgent` ends the same way. |
| D10 | What does the board show for a Card given to the removed Agent (#1099, see #912)? | Recorded. |

# 2. What the Engine answered

| # | Answer |
| --- | --- |
| D1 | **Deleted**, in 657 ms (540 to 657 ms over the runs). The Engine printed the profile's summary, "This will permanently delete: All config, API keys, memories, sessions, skills, cron jobs", "⚠ Gateway is running — it will be stopped.", "⚡ Interrupted during API call." (the removed Agent's open turn), then removed its command alias and its folder. "The gateway" here is that profile's adapter in the shared gateway: the gateway process itself went on (D3). |
| D2 | **The Run completed**, with the reply the main Agent wrote after the tool. |
| D3 | **The Engine went on**: health 200, and a new Run of the main Agent completed. |
| D4 | **404 "Unknown or unconfigured profile"** for the removed Agent's open Run, at once and after its model's 25 s: its turn was interrupted and its record is gone with the profile. |
| D4b | **gtmworks reads it `unreachable`.** `readRun` takes only a 404 `run_not_found` as a Run that will never finish; this 404 names the profile, so a Conversation open on the removed Agent would keep waiting on it. |
| D5 | **Gone.** `GET /api/profiles` no longer lists it; its sessions, Routines, one Routine, a Routine's trigger and its instructions answer 404 "Profile '<name>' does not exist."; a new Run on it 404. |
| D6 | **Gone with its folder.** Its Routines were kept in its own folder (`cron/jobs.json`, `executions.db`, `output/`) and its sessions in its own `state.db`; the folder is gone, so neither is left. |
| D7 | **Not back** after an Engine restart. |
| D8 | gtmworks's driver: `listProfiles` does not list it; `readAgent` `missing`; `readSessionList` `missing`; a second `removeAgent` `missing`; `readRoutines` `unreachable` and `readApps` `unreachable` (both read a 404 as the Engine not answering). |
| D9 | **The same state.** `removeAgent` (Settings' way) answered `removed`; the Agent is not listed and reads `missing`. |
| D10 | **The Card stays**, on the board, `ready`, still given to the removed profile, with its events (`created`); a dispatch five seconds after the removal starts no Run on it. The Engine neither moves nor deletes it. |

# 3. Read, not run

- **gtmworks's own rows.** What gtmworks does with its Agent row and its Conversations when the plugin's record says an
  Agent was removed is the spec's to build; the probe reads only what gtmworks's driver answers. #1136 built it: the
  database removes the Agent's row and its Conversations in the call that writes the act (`record_main_agent_removal`),
  so no Conversation is left waiting on the removed Agent's Run.
- **A Routine due during the removal.** Its job list is in the folder that went, so no tick finds it after; a Routine
  running at that moment was not measured.
- **The Work sandbox.** The removed Agent's folder in the Company's work folder (`/work/<profile>`) is the sandbox's and
  is not touched by `delete_profile`; no sandbox ran here.

# 4. For #1099: removing an Agent deletes its profile

The three questions #1099 asks, answered on the pinned Engine on 2026-12-01 (`sh docs/engine-probes/team-tools/run.sh delete`):

- **Deleting a profile removes its sessions and its Routines**: D5, D6 and D7. Both live in the profile's own folder,
  which goes; every route about them answers 404, and nothing comes back after a restart.
- **A profile deleted while one of its Runs is open**: D1 and D4. The Engine deletes it at once and interrupts the open
  turn; the Run then answers 404 "Unknown or unconfigured profile", which gtmworks's `readRun` reads as `unreachable`
  (D4b). gtmworks removes the Agent's Conversations with its row in the same act, so no Conversation is left waiting on it.
- **What the board shows for a Card whose assignee's profile is gone**: D10. The Card stays, `ready`, given to the gone
  profile, and no Run starts on it. gtmworks's board shows it with no Agent working it: the profile is no longer one of
  the Company's, so it is not hidden (a removed Agent hides nothing, #702), and the Card window draws the Runs, comments
  and Agent of its history by the name and face the Agent's Look kept.

None of these makes the removal unsafe: build #1099 as written.

# 5. Verdict for spec #1124

**The removal itself (#1136): build as written, with one named change.** Deleting the profile with the Engine's own
`delete_profile` from inside the main Agent's Run is safe for that Run and for the Engine, and ends where Settings'
removal ends. The named change: when gtmworks reads the plugin's record of a removal, it ends what it held open on that
Agent itself (a Run it was reading, a Conversation's pending turn), because the Engine's 404 for a removed profile is not
the `run_not_found` gtmworks's `readRun` waits for (D4b), and its Routines' and Apps' reads say `unreachable`, not gone
(D8). The confirmation before it is `plugin-approval.md`'s verdict.

# 6. The run

```
engine image: nousresearch/hermes-agent:v0.23.0 (nousresearch/hermes-agent@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002)
run api: http://172.29.132.10:8642/health 200
management: http://172.29.132.10:9119/api/profiles 200
env file: /tmp/gtmworks-engine-stack/team-tools.env
engine nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002
date 2026-12-01
--- delete: a profile deleted from inside the main Agent's open Run
D1 the Engine's answer to the tool: deleted | in 4234 ms; it printed:  Profile: ag-dddddddddddddddddddddddddddddddd Path: /opt/data/profiles/ag-dddddddddddddddddddddddddddddddd Model: fake-model (custom) Skills: 44 This will permanently delete: • All config, API keys, memories, sessions, skills, cron jobs • Command alias (/opt/data/.local/bin/ag-dddddddddddddddddddddd
D2 the main Agent's own Run: completed, "the Agent is removed" | the Run that removed it goes on and ends
D3 the Engine goes on: health 200, a new Run completed | 
D4 the removed Agent's open Run: 404 Unknown or unconfigured profile | its turn was interrupted ("Interrupted during API call" in the tool's print); its record is gone with the profile
D4b gtmworks's read of that Run: unreachable | lib/engine/runs.mjs readRun takes only a 404 run_not_found as a Run that will never finish; this 404 names the profile, so a Conversation open on the removed Agent would wait on it
D5 the Engine's dashboard next: {"profiles":"not listed","sessions":"404","routines":"404","routine":"404","trigger":"404","soul":"404","newRun":"404"} | every route of the profile answers "Profile 'ag-dddddddddddddddddddddddddddddddd' does not exist."
D6 its sessions and Routines: profile folder gone | its Routines were kept in its own folder (executions.db,jobs.json,output), its sessions in its own state.db: both went with it
D10 a Card given to the removed Agent: on the board, ready, assignee the removed profile | the Card's read: found; its events: created; its Runs: none
D7 after an Engine restart: not back | 
D8 what gtmworks reads next: {"list":"not listed","agent":"missing","routines":"unreachable","sessions":"missing","apps":"unreachable","removeAgain":"missing"} | gtmworks's own driver on the deleted profile
D9 the same Agent removed as Settings removes one: {"removed":"removed","list":"not listed","agent":"missing"} | DELETE /api/profiles/<name> through gtmworks's removeAgent ends in the same state
probe complete
```

The lines of `sh docs/engine-probes/team-tools/run.sh delete` on 2026-12-01, the run that added D10 (#1099); the other answers are the ones the full run of all four parts gave that morning. The addresses are the stack's own network's; a line longer than 700 characters is cut with `…`.

# 7. At each Engine pin bump

Run `sh docs/engine-probes/team-tools/run.sh delete` again. What #1136 would lean on: `hermes_cli.profiles.delete_profile`
(already listed for the make tool in `plugin-tool.md`, section 10) stopping only the removed profile's adapter when it
runs inside the shared gateway, the removed profile's Routines and sessions living in its own folder, and the 404 the
Engine gives for a removed profile.
