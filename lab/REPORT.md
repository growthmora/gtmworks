# What the changes of 20 to 24 December did to each other

Asked by Omar on 24 December 2026: 462 changes went into `main` in five days, each passing its own tests. This is what they
broke, slowed or undid between them, and what was done about it. It is kept current while the work goes on.

**Compared:** `main` of 19 December (`b5d2d3d5`) and of 24 December (`f115fec6`, then `bbfc36b7`, then `ec408e20`), as
production builds with the same demo Company, the same people and an Engine that takes 350 ms an answer.

**State:** in progress, 24 December, 06:25 UTC. Every fault below is reproduced; the ones marked "ready" have a fix with a
test that fails without it, and wait for a place, since three pull requests are open at most.

## Faults, by what they cost a team

| # | What a person met | Brought by | State |
|---|---|---|---|
| 1 | An Administrator wrote in a Member's Conversation with the main Agent while a reply ran, and the Member's reply went on with the Administrator's right to make Agents. The other way round, an Administrator's reply lost its right half way. | #3940 (an Administrator writes in any Conversation) on the mark that belongs to the session, not the reply | Fixed: #4678 |
| 2 | "Always allow", pressed by an Administrator in another person's Conversation, held the Agent's permissions for a minute: the next request could not be answered. | #3940 on the lock that is let go by the Conversation's owner | Fixed: #4692 |
| 3 | "Link a conversation" offered other people's Conversations as the reader's own, and the message was then refused. | #3943 (an Administrator's list holds everyone's) on the picker that reads the same list | Fixed: #4700 |
| 4 | An install with one Settings › Members page left open never updated itself, and that page said "Something went wrong" every five seconds while the network was away or after an update. | #4001 (asks who joined every five seconds, as a person's press) on #2889 (an update waits for an hour with no press) | Fixed: #4680 |
| 5 | A Guest of a board could no longer stop its notification emails: the choice moved to a Settings page a Guest has not. | #4151 | Fixed: #4693 |
| 6 | A Routine that a person stopped was told to the team as failed, after its next quiet look. | #4204 (looks) on the alerts | Fixed: #4694 |
| 7 | A copied Agent brought the other Company's choice of when to archive idle Conversations. | #4038 (the choice) on the Agent file that carries it | Fixed: #4697 |
| 8 | An install on Docker 24 or older, which updated on 19 December, now stops at its first container with Docker Compose's own words. | #4071 (a health check setting Docker has from 25) | Ready |
| 9 | Another board chosen with a Task open kept the Task, and said it is not on the board. | #3821 (a Task opens beside the board) on the board switcher | #4703 |
| 10 | Settings › Routines showed the earlier choice of "only when something is new". | #4279 (written through the Engine's other door) on the kept Settings reads | Ready |
| 11 | Settings › Tools' keys said it could not read what Agents make videos with, when nothing was picked; with one key saved, its backend could not be picked. | #3778 | #4711 |
| 12 | An Agent's screen said "Nothing is running" for up to half a second before it was read, beside every chat. | #4337 (the card moved beside every chat) | #4713 |
| 13 | A Guest who adds someone by email read "No one in this Company matches that" while typing it. | #4471 (the search answers a Guest nothing) on the Share dialog | Ready |
| 14 | A message shown over a window (a refusal, an Undo) was drawn in the Task open under it, dimmed and out of reach. | #3821 on the toast, and on the notes of #4113 | Ready |
| 15 | Connect in an Agent's Tools list opened an empty window for a sign-in another Agent has. | #4513 (no page reads the Apps by itself) on #4487 and #4517 | Ready |
| 16 | The Skills page showed its first Skill 0.7 s later: it asked for each Agent's Skills twice. | No single change: the bundle now runs one module more than once, and one half of it kept its store privately | Fixed: #4688 |
| 17 | A part of a page that left and came back at once was told its read failed; an answer holding a pasted line separator was read twice. | #4510 and #4646 (reads sent as one) | Ready |
| 18 | Each Plan board page counted the notifications twice as it opened. | #4151 | Ready |

Left, each in another session's part, filed complete:

- An App that finishes connecting while a queued message is being edited replaces that message's words (#4561): on #4650.
- A Turn stopped by a rate limit and handed to the new pages runs again without checking that its provider is still switched
  on (#4494): on #4544.
- After an update of the pages, a tab opened before it cannot do what goes through a page's own action or a part not yet
  loaded: "Something went wrong. Check your connection…" at each reply that lands, "Couldn't save the note", and New task
  turns the whole page into "Could not load this page". It is as it was on 19 December, but updates now come while people
  work, so it is met more. #4495 already asks for it ("A tab from before the switch goes on working, its writes included").

## The shapes, and the check for each

| Shape | Seen in | The check |
|---|---|---|
| A right or a lock kept on something two people share | 1, 2 | `tests/conversation-admin-marks.test.mjs`: two people write at one time (added, #4678) |
| A list that now holds everyone's, read by a part that took it for the reader's own | 3 | `tests/components/linked-chat-row.test.tsx` (added, #4700) |
| A page that asks by itself, in the way a person's press asks | 4 | `tests/person-use.test.mjs`: no page calls a server action on a timer (added, #4680) |
| A choice moved to a place one Role cannot reach | 5, 13 | The Role that has no Settings is a case of its own in the test of the moved part (added, #4693) |
| A store private to a module that the bundle copies | 16 | `tests/plugin-profile-reads.test.mjs`: no such store in `lib/` (added, #4688) |
| A window that no longer covers the page, and parts that ask "is a window open" | 9, 14 | One place answers which window is on top, `lib/top-modal.ts` (ready) |
| "Not read yet" or "nothing picked" drawn as an answer | 11, 12 | A component test that looks at the part before its first answer (added with each) |

## A day of work on today's `main`

Three people and five Agents in one Company, on last night's pages first, then the pages updated to today's under them, then the
Engine restarted. The same script ran against 19 December where it can.

- Three replies running, a permission request waiting, two queued messages, three people writing in the Team chat at once, a
  draft in a box and a phone with no network, through the update of the pages: every message reached the Agent once, every reply
  is drawn once in both tabs, the permission request was answered from the old tab, the draft stayed.
- A message sent while the pages were away said it may be in the chat already; sent again, it went once.
- The Engine away for six seconds with the same work running: replies, the request and the queue went on, nothing twice.
- A phone back after an hour: the reply finished meanwhile, the Team chat and the board are read again, the typed words are there.
- A private Conversation's address opened by a Manager and by another Member: not found, on both.
- A Task made and moved by one person is seen by the two others in about a second, on both.
- A Conversation put away in one tab and written in from another comes back, on both.

## Compared and found equal or better

- **Every screen** (45 of them, 1440 and 390 pixels, as Administrator, Manager, Member and Viewer): fewer requests from the page
  on every screen, no new page error, nothing new in the server's log.
- **Every promise a test held on 19 December and none holds by that name today** (229): each is renamed, moved, or was taken out by a
  pull request that says so.

## Questions for Omar

1. The Conversation says "This chat is just between you and {Agent}" and "Only you and {Agent} read this". Since #3919 every
   Administrator may read it (ADR 0072). Should these lines say so?
2. An Administrator who presses Regenerate or Try again in another person's Conversation sends that person's words again, and
   the message then shows the Administrator as its writer (#3940, #4543). Should it keep the first writer's name?

## What could not be judged here

Short steps for Hermes on the live install:

1. `docker version --format '{{.Server.Version}}'` on each server that runs gtmworks: 25 or newer, else fault 8 is met at the
   next update.
2. With a real model: start a long reply in a private chat, let the pages update, and see that the reply ends whole, once.
3. A real rate limit at a subscription, with the pages updated before its reset: see which provider the retry runs on.
