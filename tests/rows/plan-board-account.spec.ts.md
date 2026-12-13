file: `plan-board-account.spec.ts`
promise: A person's account pages and the keyboard shortcuts dialog drawn as Trello's (#2362, spec #2350 story 20)
promise, with the Add-on on each lane's database through its own role (scripts/web.sh, scripts/local-db.sh).
promise: In the browser, at 1440 × 741, in English and in Arabic right to left, in the light and the dark theme: the account pages are drawn in Trello's settings frame: the blue home top bar, the 296 px Personal Settings sidebar on the start or the end side, its Profile and Visibility, Activity, Cards and Settings links with the page they are on marked, the 40 px way back, and the collapse chevron folding the sidebar to the page alone; Settings keeps its Appearance, Language and Accessibility sections, the person's colour-blind friendly mode with its description, and the keyboard shortcuts button; no billing, Premium or Upgrade is said anywhere. ? opens Trello's shortcuts dialog with every shortcut's title, keys and what it does, the person's own "Shortcuts enabled" switch, and Escape closes it.
promise: Profile and Visibility shows the person's face, name and Company Role; Activity groups the person's acts under the day they happened; Cards keeps its table's filters.
promise: The Personal Settings sidebar also lists Search, Help and Privacy (#2582).
promise: The sidebar also lists Account and Switch accounts (#2583), each drawn in both languages and both themes: Account shows the person's face and name, their email read from gtmworks's account route, Change password as a link into gtmworks's own Settings (its password setting) and a red Delete account that asks first in a dialog; Switch accounts shows who is signed in, every Company the person belongs to with the one they are on ticked, Add another account and Log out of all accounts.
promise, Profile and Visibility's About form refuses a save with no username ("Username is required") and one with a capital, space or dash ("Use lowercase letters, numbers and underscores only").
promise, The About form saves a username and bio on public.people through gtmworks's account route and shows them again after a reload, refuses a username another person holds and a body past the route's limit (413), and keeps neither column in the plan_board schema.
promise, The About form says "profile not saved" above Save, keeping what was typed, when the route fails.
promise, Privacy shows the reference's two paragraphs and its way back to Profile and Visibility.
promise, Help shows the reference's three rows: the getting-started guide (Continue goes to the boards), the keyboard shortcuts (their button opens the dialog) and Contact support, whose button opens gtmworks's own place to ask in a new tab.
promise, Search is drawn inside the settings frame with its box and narrow filters, and finds a card.
promise, Change password opens gtmworks's own password setting, and a password saved there signs the person in from another browser (#2583).
promise, Switching Company opens that Company's Plan board, Add another account signs this browser out alone and opens gtmworks's sign-in, and Log out of all accounts signs a second browser of the same person out on its next request (#2583).
promise, Delete account refuses the person who alone administers a Company, naming the Companies, and the install's owner, changing nothing, and for a Contributor removes every membership as a Member's removal does, lets go of their username and bio, ends every session of theirs and closes their sign-in (#2583).
promise, A deleted account's own Plan board rows go in every Company they were ever in, one with no board included (saved searches, settings, views, focus blocks, push registrations, email settings, notifications, stars, watches, links, requests, the AI acts they asked, their sticker uploads no card holds, and their Drawer), recorded for the Add-on by public.delete_my_account() and erased by its worker; the cards, comments and boards they wrote stay, and another person's rows stay (#2086).
promise, Delete account's refusal for the install's owner names `gtmworks install-owner --email`, the server command that hands the install on (#2685).
runtime: 60 s
also guarded by: plan-board-shortcuts.spec.ts (? and the shortcuts list)
also guarded by, plan-board-home.spec.ts (the cards, activity and settings' behaviour)
also guarded by, design-components.spec.ts (the frame's and the dialog's values)
decision: new (#2362)
decision, extended (#2582)
decision, extended (#2583)
decision, extended (#2086)
decision, extended (#2685)

## Cases
| `plan-board-account.spec.ts` "a Member's account pages and the shortcuts dialog are drawn as Trello's, in English, light (#2362)" | stays | The settings frame's widths, the top bar's colour and the account pages' words are the Add-on's own page, read through the gate's person and Role on the real database. |
| `plan-board-account.spec.ts` "a Member's account pages and the shortcuts dialog are drawn as Trello's, in English, dark (#2362)" | stays | The theme is gtmworks's own, read from the person's row through the gate on the real database. |
| `plan-board-account.spec.ts` "a Member's account pages and the shortcuts dialog are drawn as Trello's, in Arabic, light (#2362)" | stays | The direction and the Egyptian Arabic words are the Add-on's catalogues, and the frame is mirrored, on the real database. |
| `plan-board-account.spec.ts` "a Member's account pages and the shortcuts dialog are drawn as Trello's, in Arabic, dark (#2362)" | stays | The direction, the words and the dark theme together, read from the person's row through the gate on the real database. |
| `plan-board-account.spec.ts` "Change password opens gtmworks's own password setting, and the new password signs the person in (#2583)" | stays | The link leaves the Add-on for gtmworks's Settings and the form there sends the password to the auth service on the real database, which only a second sign-in proves. |
| `plan-board-account.spec.ts` "Switch accounts opens the Company picked, Add another account signs this browser out alone, and Log out of all accounts signs a second browser out (#2583)" | stays | Two browsers' sessions are the auth service's own; only a second real browser shows the other one signed out on its next request. |
| `plan-board-account.spec.ts` "Delete account refuses a Company's last Administrator with the reason, and erases a Contributor as a Member's removal does (#2583)" | stays | The removal, the last-Administrator guard, the closed sign-in and the ended sessions are the database's and the auth service's together, on the real stack. |
