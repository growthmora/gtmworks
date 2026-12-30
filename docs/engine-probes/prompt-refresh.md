# Does a Company knowledge save, or a Business line change, reach the Conversations already open? (#1923, #1960)

**Not by itself: an open Conversation replays the prompt it stored at its first turn. With gtmworks's plugin asked,
from each open Conversation's next turn, on every Agent of the Company.** Measured on 2026-12-07, and again on
2026-12-09 for the Business lines, on
`nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`, the image
`scripts/engine-template.yml` pins, unmodified, with this release's managed configuration (`skills.auto_load`) and
gtmworks's plugin mounted as an install holds them, and the fake model of `engine-stack/`.

Run it again with `sh docs/engine-probes/prompt-refresh/run.sh` (about three minutes): it stands up the throwaway Engine
of `docs/engine-probes/engine-stack/`, runs `prompt-refresh/probe.mjs`, prints the lines below and removes everything it
made. An answer other than the recorded one exits non-zero. The space, both profiles, the Skills' text and the refresh
are made by gtmworks's own code; the probe reads each session's stored system prompt read-only from its profile's
`state.db` (`sessions.system_prompt_hash` → `system_prompts.prompt`), and counts what the fake model was sent.

# 1. What the Engine answered

The main Agent `co-111…` and an Agent `ag-aaa…`, each reading the Company's shared space `cs-111…`; the audience part of
`company-knowledge` written as V1, V2 and V3 (`writeSharedSkill`, the write `saveKnowledge` makes), then the
`business-lines` Skill written as a line is added and edited, and without it as the line is removed.

| Step | Answer |
| --- | --- |
| A Conversation opened on each Agent | each stores V1 in its prompt |
| V2 saved, no refresh asked; the next turn of each | **both still store V1**, and the model is sent V2 in none of their requests; a new Conversation stores V2 (the finding of #1923) |
| V3 saved, then `POST /api/plugins/gtmworks/prompt-refreshes?profile=co-111… {}` (`refreshPrompts`) | 200 `{ok: true, profiles: [each with its epoch, one more than before]}`; each Agent profile's `state.db` holds one `prompt_refresh.epoch` row, no session's; the shared space is not touched |
| The next turn of each Conversation opened before the save | **both store V3**; the model is sent V3 in both requests |
| A later turn with no new save | V3 kept: one rebuild per refresh |
| The route with a body naming a session, a list, a GET, a wrong key | 422, 422, 404, 401; nothing more recorded |
| A Business line added to `business-lines` and refreshed; the next turn of each open Conversation | **both store the new line**, `LINE-ONE` (#1960) |
| The line edited to `LINE-TWO` and refreshed; the next turn of each | **both store `LINE-TWO`**, not `LINE-ONE` |
| The line's own Skill deleted, `business-lines` written without it, and refreshed; the next turn of each | **both store no line**: the Skill's "The company has no business lines yet." |

# 2. Why, and what the plugin does

- **The replay.** A continuing session restores its stored system prompt verbatim every turn, so the provider's prefix
  cache stays warm (`agent/prompt_refresh.py` header; `agent/system_prompt.py`): `skills.auto_load` is rendered into it
  once, at the session's first turn.
- **The Engine's own refresh.** `hermes sessions refresh-prompts` records a refresh epoch in the profile's own
  `state.db` (`hermes_state_prompt_refresh.py`, `request_prompt_refresh(None)`, key `prompt_refresh.epoch`), writable
  while the gateway runs. A session whose prompt predates it rebuilds once at its next turn, auto-loaded Skills re-read
  (`agent/prompt_refresh.py`, `rebuild_for_refresh`; `refresh_warm_prompt` for an agent the gateway keeps warm), and
  stores the new prompt. No management route reaches it.
- **The plugin's route** (`lib/engine/gtmworks-plugin/prompts.py`). It records that profile-wide epoch, through the
  Engine's own shared store of each `state.db` (`hermes_state_registry.acquire`/`release`), in every Agent profile the
  Engine lists (`hermes_cli.profiles.list_profiles`): `co-…` and `ag-…` only, and only one that has a `state.db`. It
  takes no session and nothing else. `saveKnowledge` (`lib/company-knowledge-skill.mjs`) asks it once the Skill holds
  the text and the edit is logged.
- **Business lines (#1960).** `makeBusinessLine`, `editBusinessLine` and `removeBusinessLine` (`lib/business-lines.mjs`)
  write `business-lines` whole, and the line's own `line-<slug>` beside it, then log the change and ask the same route:
  each open Conversation rebuilds its prompt, the new lines in it, on its next turn. An unchanged edit, a refused write
  and a failed write ask nothing. When the route cannot record the refresh, the line's change stands and the person is
  told that the Conversations already open keep the old lines until a new chat.
- **What it leans on.** `request_prompt_refresh`, `hermes_state_registry` and `list_profiles` are Engine internals, so
  each bump of the Engine pin runs this probe again.
