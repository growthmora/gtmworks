---
status: accepted, item 6 decided in triage (#1402)
date: 2026-12-04
---

# The Plan board is an Add-on: a container of its own behind gtmworks's gate

Omar's decision of 2026-12-04 (vault decisions 0121, 0122 and 0123, a grill of fourteen questions). He wants a board for people, built exactly like Trello in gtmworks's identity, that a gtmworks user installs inside gtmworks: «هعمله كـplugin يقدر المستخدم ينزلها أو لأ جوه GTM Works ... فأعمل كل حاجة جوه نفس المكان الواحد». Not built yet; a spec carries it.

> Item 6 was added in triage on 2026-12-04 (#1402), not by Omar's grill: how far gtmworks trusts the Add-on's page in the browser. Open to change on Omar's word.

> Amended by Omar's decision of 2026-12-09 (vault decision 0158): the Plan board copies Trello's look exactly first, Trello's colours included, and gtmworks's own identity comes later as an improvement. "In gtmworks's identity" above now means gtmworks's name, logo and icons only. The approved look is `design-reference-plan-board/`; its values reach the Add-on through `DESIGN.md` as every value does (#808).

> Amended by #3410 (2026-12-15, Omar's word): how the Add-on's image reaches an install. On the `main` channel the Add-on follows `main` as the app does: every `main` build builds `addons/plan-board` from its own commit (both platforms, the moving tag `main` of `ghcr.io/growthmora/gtmworks-plan-board`, recording the commit and the folder's git tree), or pins the published one again when the folder is the very tree it was built from, and pins it by digest in its install files. The gate and the Add-on are then a pair by construction, so a `contract.mjs` change no longer freezes `main` (#2888). An update that pins another Add-on image runs it with no step by a person (`addons_again`), a build that changes only the Add-on is still an update for Update ready, and the version the Add-ons page shows names the build, as `0.4.0 (main a1b2c3d)`. A tagged release `vX.Y.Z` is unchanged: it pins the Add-on version of `lib/addons.mjs`, published by its `plan-board-vX.Y.Z` tag, which stays a pull request that raises the version and a tag Hermes pushes. Omar's words: «الـ plan board على gtmworks تكون بتتحدث أوتوماتيك … على السيرفر».

> Amended by #1821 (2026-12-06): item 2's tables are registered in the Add-on's own migrations, each with its reason as the table's comment (`comment on table`), which `scripts/register.mjs` reads and `tests/register.test.mjs` checks, no longer on `supabase/register.json`: a feature that makes a table edits no shared register.

> Amended by #4439 (2026-12-23): the browsers a person turned notifications on in are gtmworks's own (`public.push_subscriptions`), no longer the Add-on's: they are about the person, and an Administrator's alerts go to them in a Company, or on an install, without the Plan board. gtmworks's gate answers `sw.js` and `api/push` under the Add-on's address itself (`lib/push-devices.mjs`); the Add-on's database role reaches this table of gtmworks's as it does the few others it hands work over in: it reads its Company's browsers to send its notifications, and deletes one that is gone, and writes none.

## Context

- Two boards: the Engine's Kanban board stays the Agents' (ADR 0033 item 2); the Plan board is the people's, where they organise the content plan and their own work. On it an Agent is only mentioned, reads, and answers with comments (vault decision 0121).
- Its behaviour is specified from a reading of Trello made with REA (vault `businesses/gtmworks/research/2026-12-04-trello-rea/`). No Trello script, image, icon or name enters this repository.
- gtmworks had no place where a user installs an add-on. Its only plugin runs inside the Engine (ADR 0039), and the Engine's dashboard is already served behind gtmworks's sign-in at a sub-path (ADR 0033 item 4, #866). The web app never controls Docker; an updater on the host does what the app asks (ADR 0058).
- Omar chose a real add-on, a package with its own version that a user installs or not, over the same code shipped inside gtmworks behind a switch.

## Decision

1. **An Add-on is a container of its own.** Its image comes from gtmworks's official registry and runs beside the install's other services. People reach it only through gtmworks's web server, under the Company's address (such as `/c/<slug>/board`), behind gtmworks's sign-in, as the Engine's dashboard is reached; gtmworks passes it who the person is and their Role, and it trusts nothing else. It has its own version.
2. **Its data is a schema of its own in gtmworks's database.** The Plan board is about people (home 3 of ADR 0039): who made, moved, commented, watched. So it is backed up and restored with the install, and its tables are listed on `supabase/register.json` under the Add-on. It is not kept in the Engine, and the old board's tables (#846) are not revived.
3. **Installed by an Administrator, from the official catalogue only.** An Administrator presses Install on the Add-ons page. The first install on a server is carried out by the updater on the host, as Update now is; another Company of the same install only turns it on. No Add-on is installed from an arbitrary link. Removing an Add-on keeps its data; deleting the data is a separate, confirmed act.
4. **An Agent reaches a Plan card only by a mention.** Only the Agents picked for the Member who mentions can be mentioned. The Agent reads the card, and the rest of the board read only, through a tool of gtmworks's plugin in the Engine that calls the Add-on's routes as that Member; it answers with a comment (files included). It never moves, edits or joins a card. Inside its Run it keeps its full power (ADR 0020).
5. **Everything Trello's product does, before the first team moves.** Every feature of the reading is built, down to each option, except Trello's parts outside the product (enterprise administration, billing and plans, Atlassian accounts, Jira and the like). Trello's AI features are done by the Company's Agents; the map is OpenStreetMap; photo backgrounds, email notifications and email into a board work once the install owner sets their key and stay off until then. Built-in board features are turned on per board as in Trello, with no third-party directory. Automation is built as Trello has it, plus the action "mention an Agent". Phones use the web board, installable on the home screen; no native apps.
6. **In the browser, an official Add-on is trusted as gtmworks's own code is.** Decided in triage on 2026-12-04 (#1402), under Omar's standing rule, stated in the issue's triage brief, that a reversible choice of architecture is decided and recorded with its reason; open to change on Omar's word. The Add-on's page opens in a frame served from gtmworks's own address, with no `sandbox`, so its script runs with gtmworks's origin: it can call gtmworks's routes with the person's cookie and reach the page around it, and the frame reads the page's address to keep back, forward and reload in step. Item 1's gate strips the cookie only on the server's hop to the Add-on. Why:
   - An Add-on is official code built from this repository and installed from the official catalogue only (item 3), so its script in the browser carries the same risk as gtmworks's own.
   - A sandboxed frame without the same origin sends no cookie on the Add-on's own requests: the gate would have to carry the session another way, and the address would be kept in step by `postMessage`. That is more moving parts on the path that guards sign-in, for no gain while the code is ours.
   - It is reversible: the frame can be sandboxed later without changing the Add-on's data.

   It is reopened before any Add-on that is not built from this repository can be installed: that Add-on's frame is first isolated from gtmworks's origin.

## Considered options

- **The same code shipped in gtmworks, turned on per Company.** Simplest; refused by Omar: he wants a package installed or not, with its own version.
- **Code loaded into the running gtmworks app.** Rejected: Next.js is not built to load code at run time, the loaded code holds all of the app's rights, and a fault in it stops gtmworks.
- **A plugin of the Engine's dashboard.** Rejected: that dashboard knows no person, and the board's facts are about people.
- **Install from any link.** Rejected: gtmworks is public, and an Add-on runs with access to the database and to people's identities.
- **The Add-on's frame sandboxed without the same origin** (#1402). Not taken while every Add-on is official (item 6).

## Consequences

- The install gains a way to pull, start, update and remove a container on request, through the updater on the host; the install proof starts the Add-on and drives it.
- gtmworks's web server carries the Add-on's pages and sockets as it carries the Engine's dashboard, and closes them when a person's Role, membership or session ends.
- A new kind of person: a Guest, invited to boards only. The sign-in and invitations serve them without giving them anything else of gtmworks.
- The database gains the Add-on's schema, against the move's target of about 20 tables (vault decision 0083); vault decision 0121 makes it an exception, and each table is registered with its reason.
- Trello's Customer Agreement (section 2.2) forbids reverse engineering and building a competing product, and gtmworks is public; Omar was told before he decided (vault decision 0121).
- RS moves only when every feature is built; it is judged 30 days later: no RS activity left on Trello, about the same weekly volume on the Plan board (296 moves and 113 comments in the 30 days before 2026-12-04), and an Agent mentioned at least once a week.
