file: `plugin-team-watch.test.mjs`
promise: #2081, ADR 0041: gtmworks's plugin route that watches an Agent's Team chat as the Engine's own viewer, with its gateway client stood in for: it attaches with `session.resume` to the one Bot Chat of the profile the Engine names and sends what the chat holds (running or idle, the Engine's earlier frames replayed when the Turn runs and the stream is not trimmed), then the live frames of that session alone, and a beat on a quiet stream.
promise: It refuses a profile the Engine does not hold, a profile with no Bot Chat and a name that is no profile id, each before any attach; it answers any method a caller sends with the refusal `method_not_named` and never uses a session a caller names.
promise: The route names one method, the Stop (#2082): `interrupt` runs the Engine's `session.interrupt` on the route's own chat with the execution generation the caller names, answers the Engine's own refusal of a stale one by its code, and refuses a generation that is no number before the Engine is asked; every other method is still refused.
promise: Two methods answer what a Turn waits on (#2083): `clarify` runs the Engine's `clarify.respond` and `approve` its `approval.respond` on the route's own chat with the prompt id, generation and answer or choice the caller names, and refuse a prompt id, generation, answer or choice that is not well formed before the Engine is asked; Always allow is no choice the route sends, whoever calls it, and the longest answer a card sends, as one escaped JSON list, reaches the Engine.
promise: A frame of another session is ignored, a gateway that drops ends the watch, and the route checks the Engine's key before it accepts the socket.
promise: The attach's state names the chat's session, so who stops or answers through the watch is kept against it (#3122).
runtime: 1 s
also guarded by: conversation-turns-team-watch.test.mjs (what the holder does with the route's frames)
also guarded by; docs/engine-probes/team-chat-viewer.md (the route on the pinned image)
decision: new (#2081)
decision, extended (#2082)
decision, extended (#2083)
decision, extended (#3122)
