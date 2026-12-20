file: `plan-board-own-settings.spec.ts`
promise: In the browser, colour-blind friendly mode and keyboard shortcuts switched in gtmworks's Settings › Your account, opened from a board, are drawn on the board gone back to: a label bar on a card's front shows its pattern (#3462, #3812).
promise, A Settings left open after someone else signed in on the browser names the earlier person: its change is refused and said as such, and the choice of whoever is signed in now is kept (#3462).
runtime: 40 s
also guarded by: plan-board-own-settings.test.mjs (the route's 409 and the row unchanged)
decision: new (#3462)
decision; 1 removed with the Settings overlay (#3812, case by case above)

## Cases
| `plan-board-own-settings.spec.ts` "colour-blind mode and shortcuts switched in Settings are drawn on the board gone back to (#3462, #3812)" | stays | The choice saved in gtmworks's Settings page is read by the board's own frame when the browser goes back to it. |
| `plan-board-own-settings.spec.ts` "a Settings left open after someone else signed in refuses its change and keeps theirs (#3462)" | stays | Another sign-in on the same browser, and the refusal said in Settings, are the browser's own. |
| `plan-board-own-settings.spec.ts` "a choice switched in Settings while the board's script is still loading reaches the board once it has loaded (#3462)" | removed | #3812: Settings are a page of the frame, so no board is loading beside them; a board opened after reads the saved choice ("colour-blind mode and shortcuts switched in Settings are drawn on the board gone back to (#3462, #3812)"). |
