# Can an Agent offer a Skill of the hub in the chat, with the same turn carrying on? (#4563, ADR 0083)

**Yes, in both kinds of chat, on Hermes's own card. Hermes's own request for it, `manage_catalog`, never reaches gtmworks, so
gtmworks's plugin gives the Agent the tool.** Measured on 2026-12-24 on
`nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`, the image
`scripts/engine-template.yml` pins, with gtmworks's plugin mounted as an install mounts it and the fake model of
`engine-stack/`.

Run it again with `sh docs/engine-probes/skill-box/run.sh` (about three minutes). An answer other than the recorded one
exits non-zero. The stack has no route out: Skills written into the Engine's own catalogue stand for the hub's.

## 1. The answers

K1 to K8 were asked twice, in a private Conversation and in a Team chat. K3 installed for the Agent in the first and for the
Company in the second.

| | Question | Answer |
| --- | --- | --- |
| K1 | Does Hermes's own request reach gtmworks? | No: its toolset `catalog` is off (`agent.disabled_toolsets`, `scripts/engine-managed.yml`), so in both chats the tool does not exist by its name, and through Hermes's bridge it answers that it "needs a desktop-app session" and "This session has none". No card, and nothing is installed. Off is what keeps it so in a Team chat since v1.1.0 (section 2). |
| K2 | What does the plugin's tool do? | It opens one card and the turn waits. The card has the Skill's name, what it does, its source and the check's result; nothing is installed. A source, a version or a place written beside the id changes nothing. |
| K3 | And once the Skill is installed from gtmworks? | The card closes by itself (`all_resolved`), and the same turn's next call reads the Skill. |
| K4 | A Skill that is installed already? | It answers `connected`, with no card. |
| K5 | "Not now", and the same Skill offered again? | The turn goes on without it, told that this was the person's answer. The second offer opens no card, also after the Engine started again. |
| K6 | A Skill in which the check found something? | The card says what, with the file and the line. |
| K7 | A Skill with a shared Skill's name? | It settles at once as `failed`, with why, and no card. |
| K8 | A web address in place of an id? | Refused. No card. |
| K9 | A Skill of a community source that the check blocks? | The Engine's own scan and policy say so, and the tool then answers as K7 does. |
| K11 | Nobody presses? | The card closes by its time (`deadline`) after a minute and a half, not the Engine's ten minutes, and the turn goes on, told the box stays (#4665). |
| K10 | A run nobody watches (the Run API)? | No card and no wait. |

## 2. Why Hermes's own tool is not used

- `manage_catalog` is in the toolset `catalog`, one a client adds to its own sessions and never the configuration
  (`toolsets.py` `CLIENT_SURFACE_TOOLSETS`). The gateway adds it to a session of Hermes's Desktop alone
  (`tui_gateway/agent_factory.py` `_gui_surface_toolsets`).
- Its executor asks for that Desktop again (`agent/inline_tool_executors.py`, `card_surface`: the session's platform is
  `desktop`). A private Conversation is `tui`. A Team chat was `cli`, and is `desktop` itself since v1.1.0: asked with the toolset
  turned on there (2026-12-24, #4864), the tool opened a card of its own, past the plugin's checks of the Skill's id and place.
- A session that said it was a Desktop's would also be given its panes, its themes and its projects, which gtmworks does not draw.

## 3. What the plugin leans on

Check these at each bump of the Engine pin; the probe asks each of them.

- The card: `tools/connectors/run.py` `run_operation` and `Kind`, `operation.py` `Target`, and `contract.py`'s rows of kind `skill`.
- Who draws it: `agent/subagent_lifecycle.py` `get_active_subagent_parent`, the Agent the turn runs, and its
  `connection_callback`.
- The hub: `hermes_cli/skills_hub.py` `_resolve_identifier` and `_sources`, `tools/skills_hub_search.py` `unified_search`,
  `tools/skills_hub.py` `HubLockFile` and `installed_entry`, `tools/skills_hub_install.py` `quarantine_bundle`, and
  `tools/skills_guard.py` `scan_skill` and `should_allow_install`.
- The chat's record: the Agent's `_session_db`, `get_messages`.
