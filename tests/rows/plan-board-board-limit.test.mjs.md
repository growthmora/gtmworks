file: `plan-board-board-limit.test.mjs`
promise: A read of a Plan board not answered whole within the page's limit on it (`readLimit` in shared.js, #5166), or whose body the network cut, is a failed one: the page keeps the board it read last, says it is behind and reads it again by itself, and that answer is drawn with the board, the open card and the Dashboard no longer busy; so is a board answered 404 whose checks that it is still the person's are never answered; a dropped socket of the board or of the notifications is opened again when the checks before it are never answered; a refusal (404) whose body is cut or never ends is still that refusal, and the board is taken off the page
runtime: 0.1 s
also guarded by: —
decision: new (#5166)
