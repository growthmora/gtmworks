file: `plan-board-own-settings.spec.ts`
promise: In the browser, colour-blind friendly mode and keyboard shortcuts switched in gtmworks's Settings › Your account, opened over an open board, reach that board at once, without a reload: a label bar on a card's front shows its pattern (#3462).
promise, A choice switched while the board's page is still loading, before its script listens, reaches the page once it has loaded (#3462).
promise, A Settings left open after someone else signed in on the browser names the earlier person: its change is refused and said as such, and the choice of whoever is signed in now is kept (#3462).
runtime: 40 s
also guarded by: plan-board-own-settings.test.mjs (the route's 409 and the row unchanged)
decision: new (#3462)

## Cases
| `plan-board-own-settings.spec.ts` "colour-blind mode and shortcuts switched in Settings reach the open board at once (#3462)" | stays | The choice crosses from gtmworks's Settings into the board's frame as a browser event. |
| `plan-board-own-settings.spec.ts` "a Settings left open after someone else signed in refuses its change and keeps theirs (#3462)" | stays | Another sign-in on the same browser, and the refusal said in Settings, are the browser's own. |
| `plan-board-own-settings.spec.ts` "a choice switched in Settings while the board's script is still loading reaches the board once it has loaded (#3462)" | stays | Only a browser holding the frame's script on its way shows a choice saved before the page listens. |
