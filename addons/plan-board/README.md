# The Plan board Add-on

The people's board (ADR 0045, spec #1365), a program of its own behind gtmworks's gate. Its code is a file per area of
the board (#1701), so two tickets that change two areas never edit one file. Before you change the Add-on, find your
area below and edit its files; a file that would pass 600 lines holds more than one area, and is split
(`tests/plan-board-shape.test.mjs` fails it).

## Adding an area

A new area of the board is new files alone (#1821, #1829): its routes, store, words, page module, look and tables are
found by their folders (`areas.mjs`, `messages.mjs`, `pages.mjs`), and a visitor is passed its page's files by the rule
they are served by (`contract.mjs`'s `visitorPath`), so its pull request edits no file another area's also edits, and
one's merge leaves the others without a conflict. Each file is named for the area, `<area>` in letters and hyphens, so
an area is found by its name in every folder and this file gains no line for it. Helpers the server itself calls
(`fileAnswer`, `cardExport`, the calendar link) stay imported by `app.mjs` by name.

- **Its API:** `routes/<area>.mjs` exports `<area>Routes`, a list of routes (`routes/requests.mjs`, `Route`); `app.mjs`
  answers every `…Routes` list of `routes/`. A route's path is its own words and ids, and no path is answered by two
  routes (`tests/plan-board-areas.test.mjs`), so the order areas are found in changes nothing.
- **Its store:** `store/<area>.mjs` exports `<area>Store`, which takes the store's frame (`store/frame.mjs`) and gives
  its methods; `db.mjs` puts every `…Store` of `store/` together. No two areas name one method.
- **Its words:** `messages/<area>.en.json`, in English only (ADR 0070). A word is said once in the whole Add-on; the
  Add-on does not start otherwise (`tests/plan-board-messages.test.mjs`).
- **Its page:** `public/page/<area>.js`, served as it is added. A board's page area says when it starts, on a line of
  its own: `export const starts = { when: '<moment>', after: ['<area>'] };`, the moment one of `areas.mjs`'s
  `startMoments` (the board's own parts, a board-menu panel before the menu is first drawn, the menu, what comes once
  the menu is there, last), `after` only when it must follow another area of its moment. The Add-on serves
  `page/areas.js`, which imports the areas in that order (`areas.mjs` `pageAreasModule`), and `page/start.js` starts
  each (`start`) in it (`tests/plan-board-areas.test.mjs`). Its look, when it has its own, is `public/<area>.css`, joined into the page's one
  stylesheet after `tokens.css` and the board's own look in `public/styles/` (`assets.mjs` `sheetsOf`, #2801). A visitor to a public board is passed every `[a-z-]+.css`, `.js` and `.mjs`
  of `public/`, every `styles/<area>.css`, every `page/<area>.js` and the page's bundled scripts and chunks under `built/`, and
  nothing deeper, so a file of the page's holds no data.
- **Its tables:** a migration of its own, `migrations/<NNNN>_<area>.sql`, that gives each table it makes its reason
  with `comment on table` (`scripts/register.mjs`, `tests/register.test.mjs`). When the version before runs on what it
  does (it only adds; nothing that version reads or writes is dropped, renamed or made stricter), it says so with a line that starts `-- staged`. An
  install whose pages move while people work applies it then; one that does not say so waits for a quiet hour (ADR 0088).
- **Its `ROADMAP.md` line** is not marked: its pull request names the line in its body (`docs/agents/pull-requests.md`).

## Where each area lives

An area's files are named for it (above): `store/<area>.mjs`, `routes/<area>.mjs`, `public/page/<area>.js`,
`messages/<area>.*.json`, `public/<area>.css`, so `find . -name '<area>*'` finds them, and each file's head says what
it does. The board's own look is split by area under `public/styles/` (#2402), in the order `app.css` held it:
`base.css`, `board.css`, `card.css`, `share.css`, `attachments.css`, `guests.css`, `board-menu.css`, `aging.css`,
`checklists.css`, `card-actions.css`, `comments.css` and `templates.css` (`assets.mjs` `styleParts` joins them in that order into the page's one stylesheet). The table maps the areas the Add-on had when the rule came (#1829), and the parts of an area named otherwise; a
new area named by the rule adds no row.

| Area | The store (`store/`) | The API (`routes/`) | The page (`public/page/`) |
| --- | --- | --- | --- |
| The Company's boards, opening and making one, a person's own settings | `boards.mjs` | `boards.mjs` | `board.js` (the board read and written) |
| A board drawn: its lists, their heads and each Plan card's front (its labels, complete box, badges and faces); it opens again where it was left (`../board-place.mjs`, which gtmworks's Kanban board asks too) | | | `lists.js`, `../fronts.css` |
| Separator and link cards, by their name | `rows.mjs` (`linked`, a linked board's name) | | `../card-role.mjs` (read by the store too), `lists.js` |
| The quick editor over a card's front | | | `quick-editor.js` |
| Plan cards selected and changed together | `bulk.mjs` | `bulk.mjs` | `bulk.js` |
| The board's filter: which cards a board shows, kept in its address and, for the board opened again in the same browser tab, in the tab's own storage (`../board-place.mjs`, #5420) (`../card-filter.mjs`, text folded by `../folded.mjs`, and read on the other keyboard, Arabic or Latin, where it finds nothing by `../meant.mjs`) | | | `filter.js` (its look `../filter.css`); `lists.js`, `card-keys.js` and `drag.js` ask `shown` |
| Everyone's changes, as they happen | `frame.mjs` (sent once committed), `boards.mjs` (`watch`) | `../live.mjs` (the socket) | `changes.js`, `live.js`; `upgraded.js` (a page drawn by another Add-on than its hello names offers a non-blocking Refresh choice while later and withdraws it on rollback, #3074, #3505) |
| A board's lists and their menu, and the composer that adds a card (the people and labels its title names: `card-words.js`, by the rule an emailed card's subject is read by, `../card-words.mjs`; an answer pasted as a title and a description, `../titled.mjs`) | `lists.mjs` | `lists.mjs` | `list-menu.js`, `card-words.js` |
| A Plan card: adding and changing it, its members | `cards.mjs` | `cards.mjs` | `card.js`, `card-keys.js`; `card-size.js` (the side peek or open full, kept per browser), `card-beside.js` (what of the board stays in use beside the open card) and `card-drop.js` (files dropped or pasted on it); its new look `../work-card.css` |
| The open card's actions: copy, mirror, merge, votes, delete, export, share | `card-actions.mjs` | `card-actions.mjs` | `card-popovers.js` |
| Labels | `labels.mjs` | `labels.mjs` | `labels.js` |
| A card's description and its images | `description-files.mjs` | `description-files.mjs` | `description.js` |
| Attachments and covers | `attachments.mjs` | `attachments.mjs` | `attachments.js`; a cover's library photos `photo-library.js` |
| Stickers | `stickers.mjs` | `stickers.mjs` | `attachments.js` |
| Checklists and their items | `checklists.mjs` | `checklists.mjs` | `checklists.js` |
| Dates and reminders | `cards.mjs` (dates), `reminders.mjs` | `cards.mjs` | `card-dates.js` (the Dates popover and its calendar) |
| Comments, a card's history, watching a card | `comments.mjs` | `comments.mjs` | `comments.js`; `comment-editor.js` (the box, its @ suggestions with @card and @board), `reaction-picker.js` (the quick reactions and every emoji by name) |
| An Agent mentioned on a Plan card, and its three tools (#1384) | `agent.mjs` | `agent.mjs` | `comments.js` |
| The AI acts on a Plan card, done by the main Agent and offered as suggestions, and its tools (#1385) | `acts.mjs` | `acts.mjs` | `acts.js` (its look `../acts.css`) |
| Dragging a list or a card, and moving through a wide board | | | `drag.js` |
| Who is on a board: members, roles, the invite link, requests to join | `members.mjs`, `invites.mjs` | `members.mjs` | `sharing.js`, `who.js` |
| Guests from outside the Company | `guests.mjs` | `guests.mjs` | `sharing.js`; their page is `../../pages.mjs` |
| The board menu: name, description, visibility, settings, star, watch, copy, close, delete, archived items | `board-menu.mjs` | `board-menu.mjs` | `board-menu.js`; the name at the board's head, which opens the switcher, and its edit in place are `board-name.js`; the star and the Switch boards popover are `board-switcher.js` |
| Making a board: the one Create board form, on Home and over a board | `boards.mjs` | (`../app.mjs`, `POST /api/boards`) | `create-board.js`; the form is `../../create-board.mjs`, asked for at `/create-board` |
| The board Work opens: the one a person viewed last | `home.mjs` (`lastBoard`) | `home.mjs` (`/api/me/last-board`) | (the gate's `lib/plan-board-gate.mjs` `planBoardLast`) |
| The names of the boards a person has open as tabs in gtmworks | `home.mjs` (`boardNames`) | `home.mjs` (`/api/me/board-names`) | (`lib/tab-boards.mjs`, for the side panel's poll) |
| A board's activity | `activity.mjs` | `activity.mjs` | `activity.js` |
| The board's keyboard shortcuts, and undo, redo and repeat read from the activity | `undo.mjs` | `undo.mjs` | `shortcuts.js` (the keys of a card and of the board; `card-keys.js` keeps the arrows, Space, E and `;`) |
| A board's background, and its photo library (the gate's `lib/plan-board-photos.mjs`), shared with a card's cover | `backgrounds.mjs` | `backgrounds.mjs` | `board-background.js`, `photo-library.js` |
| A board's Timeline (bars by scale and group, dragged to move dates, Add) and Dashboard (its tiles, their counts), two of its views (`views.js`) | `dashboard.mjs` (the tiles; their words `../public/tiles.mjs`, read by the page too) | `dashboard.mjs` | `timeline.js` (its reckoning `../timeline.mjs`), `dashboard.js`; their look `../views.css` |
| A board's print, JSON and CSV export, and its link's QR code | (the board's read; `../export.mjs`) | `board-export.mjs` | `board-export.js` |
| Board templates and the gallery (the boards page lists them, `../../pages.mjs`) | `templates.mjs` | `templates.mjs` | `templates.js` |
| Board collections (the boards page's filter and list, `../../pages.mjs`) | `collections.mjs` | `collections.mjs` | `collections.js` |
| A board's views: the switcher, the Table and the Calendar view, and the view each person last left a board in (`board_views.view`); a card added on a day carries its due date (`cards.mjs`) | `views.mjs` | `views.mjs` | `views.js`, `table-view.js`, `table-cells.js` (a row's cells open the open card's own popovers), `calendar-view.js` (their look `../views.css`); moving a card is `drag.js`'s `moveCardTo` |
| A person's calendar link to a board, and the feed it opens | `calendar.mjs` | `calendar.mjs` | `calendar.js` |
| Automation: a board's rules, made by its Admins from the board's head, its menu or a list's menu, run on the Add-on's clock as their maker (`../rules.mjs` what a rule may be, `../dates.mjs` `nextRun`), and their log; the panel over the board with its side menu, the editor and the report templates (`../automation.css`) | `automation.mjs`, `rule-runs.mjs` (`automate`, from `../server.mjs`), `rule-content.mjs` (the actions that make a card, a checklist, a Custom Field value or a checklist item's change); a rule on the reviewer's answer asks `content.mjs` whether it still stands | `automation.mjs` | `automation.js`, `rule-kinds.js` (the list trigger and the new actions), `reports.js`, `list-menu.js` (the list's own) |
| Buttons: card buttons, on every card or in the lists they name, and board buttons, rules a press sets going (`../button-icons.mjs` their icons) | `buttons.mjs` | `buttons.mjs` | `buttons.js` (`../buttons.css`), `card.js` |
| Reports: the action "make a report" (`../reports.mjs` what each says) | `report-cards.mjs` | | `reports.js` |
| A board's Power-Ups: Custom Fields, Voting, Card aging, Calendar sync and the Map, each on or off from the board's plug or its menu (an area that is off asks `featureOn`), in the directory over the board (`../power-ups.css`) | `features.mjs` | `features.mjs` | `features.js` |
| Custom Fields: a board's fields and a dropdown's options, a card's value of each, and its badge on the card's front (`../fields.css`) | `custom-fields.mjs` | `custom-fields.mjs` | `custom-fields.js` |
| Notifications: who is told of what, the notification socket, desktop notifications by the browser's push | `notifications.mjs` (made from `activity.mjs` and `reminders.mjs`) | `notifications.mjs`; the push sent by `../push-out.mjs`, `../push.mjs`, to the browsers gtmworks keeps (`lib/push-devices.mjs`, #4439); the notifications' socket `../live.mjs` | `notes-live.js`, `push-client.js`, `note-words.js`; `../sw.js` shows them |
| Email: a person's email notifications, sent by the install's sending service; Email-to-board and each person's card address, messages taken in | `email.mjs` (the notifications to send are marked by `notifications.mjs`) | `email.mjs`; a message received at `../app.mjs` (`emailInPath`, read by `../mail-in.mjs`); sent by `../mail-out.mjs` over `../smtp.mjs`; the gate's side `lib/plan-board-email.mjs` | `board-email.js` |
| Search across the boards a person reads: what was typed read into terms (`../search-query.mjs`), the box at the top of a person's pages and the search page with its operators' help, drawn in the account frame (#2582) | `search.mjs` | `search.mjs` | `search.js` (its look `../search.css`, in the frame `../account.css`); the page is `../../account-pages.mjs` |
| A person's own pages: Home's recently viewed and starred boards (Home is `../../pages.mjs`), their cards and their activity, and the keyboard shortcuts dialog they open; their profile and their settings are gtmworks's Settings, which the old addresses lead to (`../../contract.mjs` `goneAddresses`, #3420), and their choices are read and written there through `boards.mjs`'s `me/settings` and `email.mjs` | `home.mjs` (the boards list itself is `boards.mjs`) | `home.mjs` | `me.js` (its look `../home.css`, the frame `../account.css`); the pages are `../../account-pages.mjs`, the shortcuts list `../../shortcuts.mjs` and its look `../shortcuts.css` |
| An activity entry told as a sentence, a label's chip and a card's dates, read by a board and by a person's own pages | | | `activity-words.js`, `front-parts.js` |
| Erasing a Company's boards | `erase.mjs` | | |

## What every area shares

- **The store** (`db.mjs`, the one entry `app.mjs`, `server.mjs` and the tests import): `store/frame.mjs` is the
  transaction that names the Company and sends each change once it has committed; `store/access.mjs` who may read and
  change a board, and the board, list or card a write locks; `store/positions.mjs` where lists, cards, checklists and
  items stand; `store/rows.mjs` how rows are read for the page; `store/activity.mjs` the activity every write records;
  `store/copies.mjs` a card's parts as they are copied or moved; `store/migrations.mjs` the migrations under
  `migrations/`.
- **The server** (`app.mjs`): the gate's headers (`contract.mjs`, its hash in `contract-hash.mjs`, written by
  `node scripts/plan-board-contract-hash.mjs write` and said to the gate at `/contract`, #3429), the page routes and the routing of the API;
  `pages.mjs` the HTML pages; `assets.mjs` the page's own files and the name a page links them under, kept by the
  browser (#1887), and the page's modules bundled with `rolldown` as the Add-on starts (#3452, ADR 0056): one script a
  kind of page, `built/<kind>.js`, running its modules in their order, their code in the `common` and `board` chunks; `routes/requests.mjs` what a route reads a request by; `live.mjs` the board's socket; `disorder.mjs`
  the test stack's seeded disorder (`PLAN_BOARD_DISORDER`, #3082): its API's answers held a moment, the page that wrote
  told to read its board again, its delays counted again with each spec file (`PLAN_BOARD_DISORDER_SPEC`, scripts/web.sh).
- **The page** (`public/app.js`, native ES modules, written and kept one file a part and bundled only as the Add-on
  starts, `assets.mjs`): a board's page reads `page/start.js`, which reads
  every area through `page/areas.js` and sets each one's listeners going in their order (`starts`). An area with a panel of the board menu adds it to
  `morePanels` (`page/board-menu.js`), and one that draws beside the board's head adds to `heads`. `page/shared.js` holds the words, the API and `el`;
  `page/state.js` what more than one area changes (`held.<name>`, each set where its area declares it); `page/settled.js`
  how a region that reads says it settled (`aria-busy`, #2890, `DESIGN.md`'s Settled Rule), a write's regions held until its
  answer is drawn (`write` in `page/board.js`, #3068); `page/read-order.js` the one order of every read that can be asked
  again while one is open, and `current`/`currentList` in `page/board.js` the card or list the board holds now, by id
  (#2546, #3082, ADR 0064).

Its words are in `messages/`, a catalogue per area in English (`messages.mjs`, #1821; ADR 0070: one language, dark and left to right); its look is one part per area under
`public/styles/` (#2402) (a board's background and its printing in `public/backgrounds.css`, #1382), gtmworks's values in `public/tokens.css` (`scripts/plan-board-tokens.mjs`, written from the shared `DESIGN.md` and this folder's own `DESIGN.md` and `design/`, the Plan board's parts of the design system, ADR 0054).
