file: `fake-hermes-socket.mjs`
promise: helper: the chat half of the fake Engine's `/api/ws` (#1462)
promise, written from `docs/engine-probes/conversation-socket.md`, put together from its parts under `fake-hermes-socket/` (a file per family of the Engine's methods since #1753): each part made from the socket's parts before it, each method answered by one part (two parts answering one name throw at once)
promise, `labelsOf` as before; a socket opened with the Engine key answers no request until it says so, keeps its sessions running when it closes, and a client's answer to one of the Engine's requests settles it; the sessions it makes refuse a Run (`fake-hermes.mjs`)
runtime: —
also guarded by: `engine-chat-socket.test.mjs`
decision: helper
decision, new
decision; split (#1753)
