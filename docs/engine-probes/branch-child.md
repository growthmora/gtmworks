# How a branch's Engine copy is told from another child session (#1694)

**Yes: the Engine marks a branch where it copies it.** The pinned Engine writes the parent's stored id into the child's
`model_config` as `_branched_from` when it branches (`tui_gateway/methods_session_branch.py` `_branch_live` calls
`_persist_branch`, and `tui_gateway/methods_session.py` `_persist_branch` inserts the row with
`model_config={"_branched_from": parent_key}`). The row reader lifts the marker out of `model_config`
(`hermes_state.py` `_session_row_dict`), and the Engine's own rule for a user-facing branch is that marker
(`hermes_state_sessions.py` `_is_explicit_branch_session`). A compression continuation carries no such marker: its
`model_config` is built from the agent's fresh `_session_init_model_config` and the yolo flag
(`agent/conversation_compression.py` `_publish_rotated_compaction` → `hermes_state_compression.py`
`publish_compression_child`), never from the parent's marker. A sub-agent's child row gets `_delegate_from` instead
(`tools/delegate_tool.py`), and a `/new` reset gets `_reset_from`, so neither is taken for a branch.

The profile's session list is the read gtmworks makes (`lib/engine/sessions.mjs` `readSessionList`). It lists a profile's
roots and its user-facing children, a branch's and a compression continuation's alike (line 2 is one the list holds);
among them, only `_branched_from` names a branch: `_reset_from` names a reset, and `_delegate_from` a sub-agent's run.

Measured on 2026-12-08 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, with the fake model of `engine-stack/`. It ran on a throwaway
Engine with this release's managed configuration (`scripts/engine-managed.yml`, its `.env` and the file-sync hook) and
gtmworks's plugin, where the template mounts them. The branch was made over the management listener's socket as section
11 of `conversation-socket.md` makes it. The pinned Engine compresses in place by default, so the probe makes its
compression child with the Engine's own `SessionDB.publish_compression_child`, the function
`agent/conversation_compression.py` `_publish_rotated_compaction` calls on the rotating path, on the same profile's store.
The probe reads both rows with gtmworks's own reads: `GET /api/sessions/<id>?profile=` and
`GET /api/sessions?profile=&order=recent&limit=100`.

| # | What was read | Answer |
| --- | --- | --- |
| 1 | a branch child's stored row | `parent_session_id` is the parent's: true; `_branched_from` is the parent's: true; the profile's list row's `_branched_from` is the parent's: true |
| 2 | a compression continuation's stored row | `parent_session_id` is the parent's: true; `_branched_from`: none; the profile's list holds it: true |

Line 1 is the rule: the branch row carries the parent's id in `_branched_from`, on its detail and on the list row, and its
`parent_session_id` names the same parent. Line 2 is the exclusion: a compression continuation names the same parent and
has no `_branched_from`, so the slow check (`lib/conversation-branch-adoption.mjs`) leaves it alone. A branch is adopted
only when `branchedFrom === parent` and the parent is a session a Conversation row holds; a reset child (`_reset_from`),
a sub-agent child (`_delegate_from`) and a session with no parent fail the same check.

Run it again with `sh docs/engine-probes/branch-child/run.sh` (about a minute). On a rootless Docker run it as
`STACK_PUBLISH=1 STACK_INTERNAL=0 sh docs/engine-probes/branch-child/run.sh`,
and give `STACK_SUBNET`, `STACK_MODEL_PORT`, `STACK_RUN_PORT` and `STACK_MANAGE_PORT` free values if another stack holds
the defaults. The probe exits non-zero when a step fails, not when an answer differs from this record: compare the two
lines by hand at a pin bump.
