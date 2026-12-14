file: `plan-board-lost-write.test.mjs`
promise: A Plan board write of the page's queue the API never answers counts as lost at the page's own limit (`writeLimit` in shared.js, #3166): the write queued behind it is sent, the board is read again as after a refusal since a lost write may have been saved, and the regions the writes held stop being busy; a lost write's change coming back on the socket as this page's reads the board again rather than being taken as one already drawn, a write whose headers came and whose body the limit cut is lost too, a write answered inside the limit is saved as it was with nothing read after it, and a write made for the person alone (an import) holds no queue and is not cut
runtime: 0.1 s
also guarded by: —
decision: new (#3166)
