file: `fake-hermes-watch.test.mjs`
promise: The fake Engine plays the watch of a Bot Chat as `docs/engine-probes/team-chat-viewer.md` recorded it (#2079): a viewer attached with `session.resume` is sent a turn's frames in the order the record lists for question 1, each with the turn's execution generation, admission and sequence, while the Run carries only its end
promise; a viewer that attaches mid-turn reads `running: true` and is sent the rest and none of what came before; `session.interrupt` with the turn's generation ends it, the Run reads cancelled and the chat holds the Engine's own line while a stale generation is refused; a question and a Permission request wait on the session until a viewer answers and the first answer settles each; a Run's own stop ends only the Run while the turn finishes with its whole reply; a viewer's `always` keeps the command in the profile's allowlist and `once` keeps nothing; a Run in a Bot Chat reads running with no pending controls while a prompt waits and its events stream carries only its end; a turn with nobody attached runs and its reply is in the session
runtime: 1 s
also guarded by: —
decision: new (#2079)
