file: `plan-board-lost-write.test.mjs`
promise: A Plan board write the API never answers counts as lost at the page's own limit (`writeLimit` in shared.js, #3166): the write queued behind it is sent, the board is read again as after a refusal since a lost write may have been saved, and the regions the writes held stop being busy; a write answered inside the limit is saved as it was, with nothing read after it
runtime: 0.1 s
also guarded by: —
decision: new (#3166)
