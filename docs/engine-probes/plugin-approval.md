# Can a tool of gtmworks's plugin raise the Engine's own approval request in a Run, and get the person's answer? (#1129, spec #1124)

**Yes, on the Engine's side; gtmworks does not draw it yet.** A plugin's `pre_tool_call` hook that answers
`{"action": "approve", "message", "rule_key"}` for its own tool parks the Run as `waiting_for_approval` with the
plugin's words, before the tool runs. The person's `once` lets the tool run, `deny` stops it, no answer stops it at the
Engine's time limit, and an `always` does not let the next call through when each call's rule key is new. The same
request can be raised from inside the tool's own handler. But on the pinned Engine the request is in the Run's
`pending_controls` and its answer needs the turn's `execution_generation`: gtmworks reads `approval` and answers without
the generation, so it neither sees nor answers the request (#1139). This is so for every approval in a Conversation,
not only a plugin's.

**Measured again on 2026-12-25 on Hermes v1.1.0 for #5027** (ADR 0089, section 7): the same request in each kind of chat and Run and
in each approvals mode, and gtmworks's own check of what starts a build over it. A1 to A10 answered as below. The Engine's gate
alone does not hold a build: with approvals off, and in a Routine set to run risky steps, it lets the call through with nobody
asked, so the plugin refuses there itself.

First measured on 2026-12-01 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, on a throwaway Engine whose network has no route out. Nothing of
production was touched.

Run it again with `sh docs/engine-probes/team-tools/run.sh approval` (about two minutes; see `connections-tool.md` for the
stack). The probes' plugin (`team-tools/plugin/`) registers `probe_guarded`, which only answers that it ran, and a
`pre_tool_call` hook that asks the Engine's gate for it with the words a removal would use and a rule key new for each
call; and `probe_ask`, which asks the same gate from inside its handler (`tools.approval.request_tool_approval`). Each
Run is started as gtmworks starts a Conversation's turn (`POST /p/<profile>/v1/runs` with `session_id`) on the main
Agent's profile, and the tool is reached through `tool_call`, as a plugin tool is. The probe reads the Run with the
Engine's route and with gtmworks's own `readRun`, and answers with gtmworks's `permitRun` and with the Engine's own body.

# 1. The questions, and the pass rule written before the run

A row whose rule is "Recorded" is a question asked as "what happens": its answer is recorded and held on the next run.

| # | Question | Passes when |
| --- | --- | --- |
| A1 | Does a plugin tool raise the Engine's approval request in a Run? | The Run reads `waiting_for_approval` with the plugin's words before the tool runs. |
| A2 | Does gtmworks see it, as it draws one in a Conversation? | gtmworks's `readRun` gives the Run a `permission`. |
| A3 | Does gtmworks's answer reach it? | gtmworks's `permitRun` answers `answered`. |
| A4, A5 | Does the person's answer reach the tool? | `once`: the tool runs. `deny`: it does not. |
| A6 | Can one `always` let later calls through, with a rule key new for each call (the way #1136 would ask)? | A call after an `always` asks again. A stable key is not what the removal would use, and was not run. |
| A7 | And from inside the tool's own handler? | The same request, and the handler gets the answer. |
| A8 | And a Run with no session? | Recorded. |
| A9 | And with no answer? | The tool does not run. |
| A10 | And in a Team chat turn? | Recorded. |

# 2. What the Engine answered

| # | Answer |
| --- | --- |
| A1 | **Yes.** The Run reads `waiting_for_approval`; its `pending_controls` hold `{kind: approval, prompt_id, execution_generation, command: "<probe_guarded> (plugin approval rule)", description: "Remove the Agent probe-analyst for good: its memory, Skills, Routines, keys and every Conversation with it?", choices: [once, deny, session, always]}`. The tool has not run. |
| A2 | **Yes, since #1139.** `readRun` gives the Run a `permission` from its `pending_controls`. When this was first measured it read the record's `approval`, which this record does not have. |
| A3 | **No.** `permitRun` answers `unreachable`: its body `{choice, request_id}` gets 400 `invalid_params`. gtmworks answers a Turn's request on the Engine's socket since #1511. |
| A4 | **Yes, it ran**, with the Engine's own body `{request_id, execution_generation, choice: once}`: 200 `resolved`, and the tool's answer `{"ran": true, …}`. |
| A5 | **It did not run** on `deny`: "BLOCKED: Action denied by user. The user has NOT consented to this action. Do NOT retry it, …". |
| A6 | **Asked again.** After `always`, the next call parked again: the gate remembers `plugin_rule:<rule key>`, and the hook gives each call a new one. |
| A7 | **Yes.** `request_tool_approval` inside the handler raised the same request; on `once` it returned `{"approved": true}`. |
| A8 | **The same request**, in `pending_controls`, on a Run started with no `session_id`. |
| A9 | **It did not run.** With the profile's `approvals.timeout` at 5 s and no answer: "BLOCKED: Action timed out without user response. …", and the Run completed. |
| A10 | **Not asked on the Run.** In the main Agent's Bot Chat the Run's record never showed the request, and the action was refused at the time limit. Where the prompt went instead was not watched here (section 3). |

# 3. Read, not run

- **A dangerous command.** A command Hermes flags goes through the same gate (`tools/approval.py`,
  `_run_approval_gate`, `_human_decision`), so it parks the same way in a Conversation and gtmworks misses it the same
  way (#1139). The probe ran only the plugin's rule.
- **Where a Team chat's prompt goes (A10).** A Bot Chat turn is run by the chat's own queue, and its prompts reach a viewer on the gateway's socket (`team-chat-viewer.md`, `bot-mode.md` question 7); this probe did not attach one.
- **`session`.** The Engine offers `session`; gtmworks offers `once`, `always` and `deny`. With a rule key new for each
  call, `session` lets nothing later through either.
- **The hook through `tool_call`.** The hook fired for the plugin tool reached through `tool_call` (A1); the bridge
  skips the hook for its own inner dispatch (`agent/tool_executor.py`), so the hook is called once, under the tool's own
  name.

# 4. Verdict for spec #1124

**The removal's confirmation (#1136): build with this named change.** Use the Engine's own approval for the
confirmation, raised by gtmworks's plugin's `pre_tool_call` hook for the removal tool, with the words of what goes for
good and a rule key new for each call, and drop the two-turn rule, **once #1139 is fixed**: gtmworks must read the
request from `pending_controls` and answer with `execution_generation` before a person can see or answer it. Until then,
a confirmation raised this way is never drawn and is refused at the Engine's time limit (A9), so nothing is removed.
Ordering #1136 after #1139 keeps the spec's own condition ("an approval gtmworks already draws in a Conversation"). The
removal tool refuses in a Team chat anyway (the spec's gate), where the request is not asked (A10).

# 5. The run

```
engine image: nousresearch/hermes-agent:v0.23.0 (nousresearch/hermes-agent@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002)
run api: http://172.29.132.10:8642/health 200
management: http://172.29.132.10:9119/api/profiles 200
env file: /tmp/gtmworks-engine-stack/team-tools.env
engine nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002
date 2026-12-01
--- approval: a tool of a plugin raises the Engine's own approval request
A1 a plugin tool raises the Engine's approval in a Run: yes | the Run reads waiting_for_approval; pending_controls: {"kind":"approval","command":"<probe_guarded> (plugin approval rule)","description":"Remove the Agent probe-analyst for good: its memory, Skills, Routines, keys and every Conversation with it?","choices":["once","deny","session","always"]}
A2 gtmworks's readRun sees it: yes | readRun's permission: {"id":"…@1","description":"Remove the Agent probe-analyst for good: its memory, Skills, Routines, keys and every Conversation with it?","command":"<probe_guarded> (plugin approval rule)","choices":["once","always","deny"],"allows":[]}
A3 gtmworks's permitRun answers it: no | permitRun: unreachable; the Engine to {choice, request_id}: 400 invalid_params
A4 once: the person's answer reaches the tool: yes, it ran | {request_id, execution_generation, choice}: 200 resolved; the tool's answer {"ran":true,"note":"ask-f653c409","session_id":"ask-5d149369"}
A5 deny: it did not run | BLOCKED: Action denied by user. The user has NOT consented to this action. Do NOT retry it, do NOT rephrase it, and do NOT attempt the same outcome via a differ
A6 always, then the next call: asked again | after "always" ({"ran":true,"note":"ask-4d36c799","session_id":"ask-341ef402"}), the next call parked again: each call's rule key is new
A7 asked from inside the handler: yes | tools.approval.request_tool_approval: {"approved":true,"message":"","keys":["approved","message"]}
A8 a Run with no session: the same request | pending_controls on a Run started with no session_id too; the record's `approval`: null
A9 no answer: it did not run | after the time limit the Run completed; BLOCKED: Action timed out without user response. The user has NOT consented to this action. Do NOT retry it, do NOT rephrase it, and do NOT attempt the same out
A10 in a Team chat turn: not asked | the Run reads completed; BLOCKED: Action timed out without user response. The user has NOT consented to this action. Do NOT retry it, do NOT rephrase it, and do NOT attempt the same outcome via a different path. Silence is no
```

The lines of `sh docs/engine-probes/team-tools/run.sh` (all four parts on one Engine, in order: connections, copy, approval, delete; 11 min 39 s) that are this part's, on 2026-12-01. The addresses are the stack's own network's; a line longer than 700 characters is cut with `…`.

# 6. At each Engine pin bump

Run `sh docs/engine-probes/team-tools/run.sh approval` and `sh docs/engine-probes/team-tools/run.sh asked` again. What a build's
press leans on is in section 7. What #1136 would lean on: the `pre_tool_call` hook's
`approve` directive and its `rule_key` (`hermes_cli/plugins.py`, `_resolve_block_from_details`), the Run record's
`pending_controls` and the approval route's body (`gateway/platforms/api_server_authority_runs.py`), and the gate's
time limit refusing an action nobody answered.

# 7. Who is asked, and where: the press before a build (#5027)

Measured on 2026-12-25 on `nousresearch/hermes-agent:v1.1.0@sha256:33935c28…`, the pinned image, with
`sh docs/engine-probes/team-tools/run.sh asked` (about two minutes). A private Conversation is opened and answered with gtmworks's own
socket holder (`lib/engine/turns.mjs`), the Team chat with gtmworks's own watch (`turns/watch.mjs`). The probes' hook writes what
the Engine says of the turn it runs in. B is the Engine's gate with the probes' tool; G is gtmworks's check
(`lib/engine/gtmworks-plugin/builds.py`) over a stand-in for GitHub's App, named `our-work`, that answers as GitHub's server does.

| # | Where | What the Engine did |
| --- | --- | --- |
| B1 | A private Conversation | Asked. The request carries `plugin_rule:<rule key>`. The Agent's platform is `tui`. |
| B2 | `approvals.mode` | `smart`, `manual`: asked. **`off`: not asked, and it ran.** A word the Engine does not know: asked, read as `manual`. |
| B3 | `/approvals preapproved` | **Not asked**: refused at once, in the Engine's words. |
| B4 | `/yolo` on the chat's socket | Says it is on, and the request was asked all the same. gtmworks lists it as a locked command. |
| B5 | A sub-agent | Runs in the background, and its hook ran (platform `subagent`), but the chat's Turn had ended: **no request reached the chat**. |
| B6 | A script (`execute_code`) | It reaches the Engine's own few tools only: a plugin's or an App's tool is refused before the hook. |
| B7 | A Routine | `cron_mode: approve`: **it ran with nobody asked**. `deny`: blocked. Platform `cron`. |
| B8 | A Team chat with a Member there | Asked, and `once` and `deny` reached the tool. Platform `desktop`. **The prompt carries no rule key**: command, description and choices alone. |
| G1 | An issue with no label is changed | Goes, nobody asked. |
| G2, G5 | The label is put on it | Asked. Not on the issue after `deny`; on it after `once`. |
| G3, G4 | The same with approvals off, or `preapproved` | Refused, the setting named. Nobody asked. |
| G6 | Its words are changed once it has the label | Asked; unchanged after `deny`. |
| G7 | What the Agent is told | Its lines on asking for a build are in the prompt of the chat's Agent. |
| G8 | A Routine set to run risky steps | Refused; the issue unchanged. |
| G9 | The same change from a Team chat | Asked; changed after `once`. |

What gtmworks does with it, where the spec (#4917) said otherwise:

- **A build is known by the words of its request, not its rule key** (B8): a mark, the issue and its title, on three lines, which
  arrive whole in both kinds of chat (`lib/asked-build.mjs`).
- **A sub-agent's call is refused**, and told to hand the asking back to the Agent in the chat (B5).
- **A script cannot make the call at all** (B6), so nothing more was built for it; the check would hold it if a release lets one.

What it leans on, checked at each bump: the running Agent's `platform` (`agent/subagent_lifecycle.py
get_active_subagent_parent`), `approval/gate.py` `_unattended_contexts` and `_bypass_honoured`, `approval/context.py`
`_get_approval_mode` and `_get_approval_config`, `approval/preapproved.py` `is_active`, the App tools' names
(`tools/mcp/schema.py mcp_prefixed_tool_name`) and their entries in `tools/registry.py`.
