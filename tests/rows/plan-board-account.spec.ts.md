file: `plan-board-account.spec.ts`
promise: A person's account pages and the keyboard shortcuts dialog drawn as Trello's (#2362, spec #2350 story 20)
promise, with the Add-on on each lane's database through its own role (scripts/web.sh, scripts/local-db.sh).
promise: In the browser, at 1440 × 741, in English and in Arabic right to left, in the light and the dark theme: the account pages are drawn in Trello's settings frame: the blue home top bar, the 296 px Personal Settings sidebar on the start or the end side, its Profile and Visibility, Activity, Cards and Settings links with the page they are on marked, the 40 px way back, and the collapse chevron folding the sidebar to the page alone; Settings keeps its Appearance, Language and Accessibility sections, the person's colour-blind friendly mode with its description, and the keyboard shortcuts button; no billing, Premium or Upgrade is said anywhere. ? opens Trello's shortcuts dialog with every shortcut's title, keys and what it does, the person's own "Shortcuts enabled" switch, and Escape closes it.
promise: Profile and Visibility shows the person's face, name and Company Role; Activity groups the person's acts under the day they happened; Cards keeps its table's filters.
runtime: 40 s
also guarded by: plan-board-shortcuts.spec.ts (? and the shortcuts list)
also guarded by, plan-board-home.spec.ts (the cards, activity and settings' behaviour)
also guarded by, design-components.spec.ts (the frame's and the dialog's values)
decision: new (#2362)

## Cases
| `plan-board-account.spec.ts` "a Member's account pages and the shortcuts dialog are drawn as Trello's, in English, light (#2362)" | stays | The settings frame's widths, the top bar's colour and the account pages' words are the Add-on's own page, read through the gate's person and Role on the real database. |
| `plan-board-account.spec.ts` "a Member's account pages and the shortcuts dialog are drawn as Trello's, in English, dark (#2362)" | stays | The theme is gtmworks's own, read from the person's row through the gate on the real database. |
| `plan-board-account.spec.ts` "a Member's account pages and the shortcuts dialog are drawn as Trello's, in Arabic, light (#2362)" | stays | The direction and the Egyptian Arabic words are the Add-on's catalogues, and the frame is mirrored, on the real database. |
| `plan-board-account.spec.ts` "a Member's account pages and the shortcuts dialog are drawn as Trello's, in Arabic, dark (#2362)" | stays | The direction, the words and the dark theme together, read from the person's row through the gate on the real database. |
