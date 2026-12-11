file: `components/board-live.test.tsx`
promise: The board's live changes in the browser (#840): one socket to gtmworks's own `/api/board/events` for the Company's chosen board, its slug in the address, shared by the board and an open Card and closed with the last of them (#2162)
promise; an open Card is read again when the stream opens and when the Engine reports a change of that Card, never for another Card; a socket that drops says the stream is down and opens again after a pause, and one closed for a person no longer a Member reads once more and does not open again
runtime: 0.2 s
also guarded by: board-live.spec.ts (the live board through the app)
also guarded by, board-stream.test.mjs (the relay)
decision: new
