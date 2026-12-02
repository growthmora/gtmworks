# How does the pinned Engine delete and export a session? (#1261)

**It has both, as its own routes.** Run on 2026-12-02 on
`nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`, the image
`scripts/engine-template.yml` pins, unmodified, with the fake model of `engine-stack/`.

Run it again with `sh docs/engine-probes/session-delete/run.sh` (about three minutes): it stands up the throwaway Engine
of `docs/engine-probes/engine-stack/`, runs `session-delete/probe.mjs`, prints the answers below and removes everything it
made. Every answer stated here is checked there; one the Engine gives otherwise exits non-zero with the Engine's answer.
The probe's session is made as a Conversation's is: a Run on `gtmworks-<uuid>` whose message carries an image, calls a
tool (`skills_list`) and replies.

## The routes and what each answers

| Act | Route | Answers |
| --- | --- | --- |
| Delete | Run API: `DELETE /p/<profile>/api/sessions/<id>`, the profile's key (`gateway/platforms/api_server.py`, `_handle_delete_session`) | `200 {"object":"hermes.session.deleted","deleted":true}`; a session it does not hold `404 session_not_found`; a profile it does not know `404 "Unknown or unconfigured profile"`; a key it does not take `401`; a Run still open in the session `409 session_active_turn` |
| Export | Management listener: `GET /api/sessions/<id>/export?profile=<profile>` (`hermes_cli/web_routers/sessions.py`, `export_session_endpoint`) | `200` with one JSON document, streamed; a session it does not hold `404`. The Run API has no export route (`404`) |

gtmworks's driver takes both (`lib/engine/sessions.mjs`, `deleteSession` and `exportSession`): a delete is `deleted`
for 200 and for either 404 (a session already gone, or its whole profile gone, has nothing left to remove), `busy` for
409 `session_active_turn`, `refused` for the key and `unreachable` for anything else.

## What an export holds

One JSON object: every field of the session (its `id`, `title`, `model`, `system_prompt`, token counts, cost, its
`archived`/`pinned`/`hidden` marks, `started_at`, `last_activity_at` and the rest), and `messages`, every stored row in
order, compacted ones included:

- the person's message (`role: user`) with its words;
- the Agent's tool call (`role: assistant`, `tool_calls` with the tool's name and arguments);
- the tool's answer (`role: tool`, `tool_name`, its content);
- the Agent's reply (`role: assistant`, its words);
- the Engine's own `session_meta` row.

**Files are not in it.** An image the person sent is a line in their message naming where the Engine keeps it
(`[Image attached at: /opt/data/profiles/<profile>/cache/documents/native-inputs/…png]`), not its bytes. gtmworks adds no
format of its own: the person gets the Engine's document as it wrote it.

## What a delete does to a Run still open

**The Engine refuses it** (`409 session_active_turn`: "has an active turn lease or compression lock") and keeps the
session whole: it is still held and still listed. Once the Run is stopped and its end seen, the same delete is taken.
So gtmworks deletes no Conversation with a Run open: the person is told an Agent is still working in it, to stop it
first, and nothing of it changes.

## Can a deleted session come back?

**No.** After `deleted: true` the session is not held (`404`), is in none of the Engine's lists, its export is `404` and
its archived mark is `missing`; it is still gone after the Engine restarts. A Run started on the deleted id is refused
(`409 not_found`), so a later message cannot bring it back under the same id. The Engine also removes the session's
files on disk (`session_<id>.json`, its request dumps) and the images nothing else holds.

## Verdict

Delete and export are built on the Engine's own routes (#1261): delete on the Run API, the route the archived mark
takes; export on the management listener, the person given the Engine's own file.
