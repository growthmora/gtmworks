# A Conversation's session resumed where its next Turn belongs, after a sub-agent's row lost its mark (#3558)

> **Since Hermes v1.1.0 (#4864) the Engine's own resume lands right with no help**, on the same cases, and the plugin marks
> nothing: the Engine knows a sub-agent's row by the fact kept as it was made (`created_source`), and gives older rows their
> marks back as it migrates the store. `POST /session-marks` stays, and says where the resume lands, which gtmworks holds it to.
> The words and the table below are what v0.23.0 did; the output at the end is v1.1.0's.

**The pinned Engine's `session.resume` lands in a sub-agent's session whose row lost its `_delegate_from` mark; once
gtmworks's plugin gives the row its mark back, the same resume lands on the Conversation's own session.** The resume
follows the same walk as the Engine's read of a session's messages (`tui_gateway/methods_session.py` `_resume_follow_tip`
calls `hermes_state_messages.py` `resolve_resume_session_id`, measured in `session-read.md`): it passes over a sub-agent's
child only by its mark. A Conversation whose Agent ran a sub-agent whose row was seen without it (#3400) then resumed into
the sub-agent's session, and gtmworks refuses to open a session that is not the Conversation's
(`lib/engine/turns/open.mjs`), so the Conversation could not take a new message. The Engine writes the mark on every
sub-agent's row it makes (`gateway/session_worker_child.py`: `model_config={'_delegate_from': <parent>}`), and its own
schema migration v16 (`hermes_state_schema.py`) writes it on rows that predate it, naming the row's parent. gtmworks's
plugin does the same for the rows on a Conversation's walk that lack it (`POST /api/plugins/gtmworks/session-marks`,
`lib/engine/gtmworks-plugin/session_reads.py` `restore_marks`), with the Engine's own `SessionDB.patch_session_model_config`
on the store the Engine's registry shares with its gateway (`hermes_state_registry.acquire`): the dashboard's own write
(`_with_db(..., read_only=False)`) answered 409 "Exclusive maintenance refused: Gateway runtime already owns profile" on
the first run of this probe. gtmworks asks for it before every resume of a stored session (`open.mjs`); the guards after
the resume (#3400, #3534) stay its last line.

Measured on 2026-12-16 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, with this release's managed configuration and gtmworks's plugin
where the template mounts them. Each case's sessions are written with the Engine's own store (`SessionDB` on the
profile's `state.db`: `create_session`, `append_message`), as `session-read/probe.mjs` writes them; each session is
resumed on the management listener's socket (`/api/ws`, `session.resume {session_id, profile}`) as gtmworks resumes one,
the plugin's route is asked, and the session is resumed again on a new socket.

| Case | The sessions | Resume before | The plugin marks | Resume after |
| --- | --- | --- | --- | --- |
| unmarked | a session, and a sub-agent child with rows, no mark | **the sub-agent's** | the child | the session |
| nested | session → continuation (`api_server`) → unmarked sub-agent with rows | **the sub-agent's** | the child | the continuation |
| sibling | session → continuation, and a newer empty unmarked sub-agent of the session | **the session** (short of the continuation) | the child | the continuation |
| marked | the sub-agent child with its mark | the session | nothing | the session |

Each mark names the row's own parent, as the Engine's are; a session the store does not hold is the route's 404
`{"detail":"Session not found"}`.

What the plugin leans on, each checked by this probe at a pin bump: everything `session-read.md` lists, and
`SessionDB.patch_session_model_config` (the merge that keeps a row's other `model_config` keys), `hermes_state_registry`'s
`acquire` and `release`, and `hermes_cli.profiles.list_profiles`. What the probe does not see: a sub-agent that is still
running when its row is marked (the Engine merges its own later writes of `model_config` through the same call, which
keeps the mark), and a Turn written after the resume (the resume's landing is what decides where it is written).

Run it again with `sh docs/engine-probes/session-resume/run.sh` (about a minute). On a rootless Docker run it as
`STACK_PUBLISH=1 STACK_INTERNAL=0 sh docs/engine-probes/session-resume/run.sh`.

```
1 unmarked: the Engine's session.resume before lands on: the asked session
1.1 unmarked: the plugin marks: nothing
1.2 unmarked: the plugin says the resume lands on: the asked session
1.3 unmarked: the Engine's session.resume after lands on: the asked session
1.4 unmarked: each sub-agent row's _delegate_from now names: c none
2 nested: the Engine's session.resume before lands on: k
2.1 nested: the plugin marks: nothing
2.2 nested: the plugin says the resume lands on: k
2.3 nested: the Engine's session.resume after lands on: k
2.4 nested: each sub-agent row's _delegate_from now names: c none
3 sibling: the Engine's session.resume before lands on: k
3.1 sibling: the plugin marks: nothing
3.2 sibling: the plugin says the resume lands on: k
3.3 sibling: the Engine's session.resume after lands on: k
3.4 sibling: each sub-agent row's _delegate_from now names: c none
4 marked: the Engine's session.resume before lands on: the asked session
4.1 marked: the plugin marks: nothing
4.2 marked: the plugin says the resume lands on: the asked session
4.3 marked: the Engine's session.resume after lands on: the asked session
4.4 marked: each sub-agent row's _delegate_from now names: c the asked session
5 a session the store does not hold, on the plugin's route: 404 {"detail":"Session not found"}
```
