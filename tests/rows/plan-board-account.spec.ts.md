file: `plan-board-account.spec.ts`
promise: A person's own pages and the keyboard shortcuts dialog drawn as Trello's (#2362, spec #2350 story 20)
promise, with the Add-on on each lane's database through its own role (scripts/web.sh, scripts/local-db.sh).
promise: In the browser, at 1440 × 741, in English and in Arabic right to left, in the light and the dark theme: Your cards is drawn in Trello's settings frame: the blue home top bar, the 296 px sidebar of the person's own pages on the start or the end side, its Activity, Cards and Search links alone (the Personal Settings pages are gtmworks's Settings since #3420) with the page they are on marked, the 40 px way back, and the collapse chevron folding the sidebar to the page alone; no billing, Premium or Upgrade is said anywhere. ? opens Trello's shortcuts dialog with every shortcut's title, keys and what it does, the person's own "Shortcuts enabled" switch, and Escape closes it.
promise: Activity groups the person's acts under the day they happened; Cards keeps its table's filters; Search is drawn inside the settings frame with its box and narrow filters, and finds a card.
promise, gtmworks's profile route refuses a body past its limit (413), and /support sends the person to the project's tracker (#2582).
promise, The Plan board's old Account address opens gtmworks's own password setting, and a password saved there signs the person in from another browser, whose old Account address opens it too; Log out of all there signs that other browser out; the account routes answer a signed-out caller with 401 (#2583, #3420).
promise, Delete account, reached by the old Account address in gtmworks's Settings › Your account, refuses the person who alone administers a Company, naming the Companies, and the install's owner, changing nothing, and for a Contributor removes every membership as a Member's removal does, lets go of their username and bio, ends every session of theirs and closes their sign-in (#2583, #3420).
promise, A deleted account's own Plan board rows go in every Company they were ever in, one with no board included (saved searches, settings, views, push registrations, email settings, notifications, stars, watches, links, requests, the AI acts they asked and their sticker uploads no card holds), recorded for the Add-on by public.delete_my_account() and erased by its worker; the cards, comments and boards they wrote stay, and another person's rows stay (#2086).
promise, Delete account's refusal for the install's owner names `gtmworks install-owner --email`, the server command that hands the install on (#2685).
runtime: 45 s
also guarded by: plan-board-shortcuts.spec.ts (? and the shortcuts list)
also guarded by, plan-board-home.spec.ts (the cards and activity's behaviour)
also guarded by, design-components.spec.ts (the frame's and the dialog's values)
also guarded by, plan-board-addon.test.mjs (every old Personal Settings, Drawer and Planner address and where it leads, #3420)
decision: new (#2362)
decision, extended (#2582)
decision, extended (#2583)
decision, extended (#2086)
decision, extended (#2685)
decision, narrowed (#3420): the Personal Settings pages left the Plan board for gtmworks's Settings

## Cases
| `plan-board-account.spec.ts` "a Member's account pages and the shortcuts dialog are drawn as Trello's, in English, light (#2362)" | removed | #3700: one interface language, English, and one theme, dark (ADR 0070); `plan-board-account.spec.ts` "a Member's account pages and the shortcuts dialog are drawn as Trello's (#2362)" keeps the proof. |
| `plan-board-account.spec.ts` "a Member's account pages and the shortcuts dialog are drawn as Trello's (#2362)" | stays | The theme is gtmworks's own, read from the person's row through the gate on the real database. Since #3700 one English, dark test (ADR 0070). |
| `plan-board-account.spec.ts` "a Member's account pages and the shortcuts dialog are drawn as Trello's, in Arabic, light (#2362)" | removed | #3700: one interface language, English, and one theme, dark (ADR 0070); `plan-board-account.spec.ts` "a Member's account pages and the shortcuts dialog are drawn as Trello's (#2362)" keeps the proof. |
| `plan-board-account.spec.ts` "a Member's account pages and the shortcuts dialog are drawn as Trello's, in Arabic, dark (#2362)" | removed | #3700: one interface language, English, and one theme, dark (ADR 0070); `plan-board-account.spec.ts` "a Member's account pages and the shortcuts dialog are drawn as Trello's (#2362)" keeps the proof. |
| `plan-board-account.spec.ts` "the old Account address opens gtmworks's own password setting, and the new password signs the person in, and Log out of all signs every browser out (#2583, #3420)" | stays | The old address leaves the Add-on for gtmworks's Settings and the form there sends the password to the auth service on the real database, which only a second sign-in proves; Log out of all ends the auth service's sessions, which only a second browser shows. |
| `plan-board-account.spec.ts` "Delete account, reached by the old Account address, refuses a Company's last Administrator with the reason, and erases a Contributor as a Member's removal does (#2583, #3420)" | stays | The removal, the last-Administrator guard, the closed sign-in and the ended sessions are the database's and the auth service's together, on the real stack. |
