file: `engine-chat-socket.test.mjs`
promise: The Hermes wire fake speaks the Engine's own chat socket (`/api/ws`) as `docs/engine-probes/conversation-socket.md` recorded it (#1462): a whole Turn through gtmworks's `engineSocket` (create, send, its numbered events in order, its end, its rows stored as a Run's)
promise; each case of the probe's sections 1, 2, 4, 5, 7 and 8 (but 4.8–4.11 and 7.8)
promise, lines 6.1 and 9.1, section 16's sub-agent and changed files (16.1–16.3, 16.5 but its order, 16.6–16.7, #1488)
promise, and a branch's lines 10.2, 10.3, 10.7, 10.8 and 10.10 (#1491)
promise, and section 15 but 15.2 (a rate limit's reset: the Turn's end, the session's rows, the words sent again with the cut run once, and its refusals, #1493)
promise, and Hermes's own commands' lines 17.x (#1502: `/bg`'s background session, stored, listed and resumed, `/btw`'s answer, `/agents`' lists, `/moa`'s notice, `/pause` and `/pause off` answered on a socket, and a held Skill write listed, diffed, approved into the profile and rejected)
promise, driven as the probe drove the pinned Engine and its answer compared with the probe's own line (the token check, `client.capabilities`, the two ids, steer, stop, an approval answered once, denied, for the session and with no client to ask, the commands catalogue and completion, the whole catalogue as the pinned Engine lists it, a Skill run by `command.dispatch` and its message sent as the Turn, a built-in refused by `command.dispatch`, `/plan`'s directive from `slash.exec` and `/whoami` (5.7, 5.11–5.13, #1490), a Run on a socket session refused 409, a Run's session resumed on the socket and its Run not stopped from it, replay after a drop)
promise; an approval waiting for a socket to come back, withdrawn by a stop and timed out unanswered; a clarify asked and answered, and a three-part one locked part by part, one part skipped with null, its late lock expired, and an approval withdrawn by a stop (#1665)
promise; a send while a Turn runs queued behind it; a session from another app (#1498, section 14): a Claude Code log put on the Engine's disk through its files route, listed, previewed, imported by its handle, continued on the socket and refused a Run, imported again into the same profile as the first import and into another as a new one, and three files that are not a session refused with the Engine's reason; the attach methods (lines 18.1, 18.4, 18.5, 18.7, 18.9, 18.11, 18.13, 18.17 and 18.18, #1494)
promise; regenerate and edit (part 11's lines 19.1, 19.2 and 19.4 to 19.10, #1504: one prompt.submit cutting before the person's row, an edit of a middle and a first message with the Engine's consents, a deep cut, a row already cut 4018, no consent 4029, a cut refused while a Turn runs and after its interrupt until the stopped Turn ends, 4009, then taken)
promise; the shelf's lines 20.x (section 13, #1508: a background process listed running then exited with its code, killed and already exited, another session's refused 4044, a notify_on_complete end beginning a Turn of the Engine's own, `/goal` set with its contract, paused, resumed, waiting on a process and cleared through `session.control`, and the to-do list sent as `todo.updated` and read again in `session.resume`'s `todo_state`)
promise; and the socket holder refused by the Engine (#1687: a wrong key's 401 errs at most twice, is let go once and is tried again after the dropped socket's wait).
runtime: 1 s
also guarded by: the probe itself (`docs/engine-probes/conversation-socket/run.sh`) on the pinned Engine
decision: new (#1462)
decision; the commands' lines added (#1490)
decision; section 14 (#1498)
decision; section 15 (#1493)
decision; Hermes's own commands added (#1502)
decision; regenerate and edit (#1504)
decision; the shelf (#1508)
decision; a refused holder socket (#1687)
