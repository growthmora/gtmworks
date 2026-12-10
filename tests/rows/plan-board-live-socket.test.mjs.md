file: `plan-board-live-socket.test.mjs`
promise: The board's live socket (`addons/plan-board/live.mjs`) when a change is large (#1664)
promise, the Add-on running with a store held in the test: a change whose frame is over 1 MiB, sent to a socket with nothing queued, reaches the page whole and the socket stays open, the next change reaching it too; a page that stops reading is closed once a later change would leave more than 1 MiB waiting for it, and its board is watched no more.
runtime: 0.2 s
also guarded by: plan-board-addon.test.mjs (the socket's hello, changes in order and its gate)
decision: new (#1664)
