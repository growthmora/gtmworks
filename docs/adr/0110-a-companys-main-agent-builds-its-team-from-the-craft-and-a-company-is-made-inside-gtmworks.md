---
status: accepted
date: 2026-12-30
---

# A Company's main Agent builds its team from the craft, and the install owner makes a Company inside gtmworks

A team of Agents that has learned to market one Company cannot be given to another today: what exists copies one Agent. The plan was
a team file, taken out of one Company and brought into the next. This records why there is none, and how a Company gets its team
(Omar, 2026-12-30, #5537).

**Decided, not built yet.** It stands on the craft
([ADR 0108](0108-the-craft-is-private-to-an-install-and-its-owner-picks-the-companies-that-take-it.md)) and on the main Agent's right
over its team
([ADR 0104](0104-the-main-agent-manages-its-team-by-itself-and-a-person-who-asks-it-has-their-own-roles-right.md)), and neither is built.

## Context

- Nothing carries a whole team (#5529). gtmworks copies one Agent as a file, and Hermes exports one profile. The Routines with their
  order, the Apps each Agent needs, the approval rules and the work folder's files are carried by nothing.
- In a team that runs, about a quarter of what the Agents' instructions say is about their own Company: its people, folders, addresses
  and exceptions. Its Routines hold the other Agents' addresses and its targets, its approval rules name one account, and about half
  of its Apps are that Company's own systems. The words change within a day.
- The main Agent already has a tool for nearly every step (`lib/engine/gtmworks-plugin`): it reads the team, makes an Agent with its
  instructions, sets its model, gives it Apps, adds Routines and their order, shapes a Plan board and makes a whiteboard.
- A Company is made by a command on the server (`gtmworks company add`) that takes no team. The web app reaches no Docker: for an
  update and for an Add-on it writes a request, and the updater on the host carries it out
  ([ADR 0058](0058-update-now-through-an-updater-on-the-host.md),
  [ADR 0045](0045-the-plan-board-is-an-add-on-a-container-behind-gtmworkss-gate.md)).

## Decision

1. **A team is written in the craft, and there is no team file.** The Team recipe says which Agents a Company's marketing needs and when
   each is worth having; what each reads, decides and hands over, and to whom; its Routines, with their words and their order; the
   Apps it needs; the approval rules; and the lists and files a start needs. Beside it, each Agent's job has a page that says how the
   job is done. They are craft Skills, so ADR 0108 holds for them whole: they carry no fact of a Company, a value is a blank with a
   name, the install owner reads the text before any Company takes it, and in a Company they stand locked.
2. **The Company's main Agent builds the team from them.** It makes the Agents this Company needs and not all of them, uses an Agent
   that already does a job, and removes none while it builds. It fills the blanks from the Company's own pages. What only a person
   gives, such as a sign-in, a target or an account for the models, it asks for in its chat and in the Inbox. A Routine is switched on
   once the Apps it reads work.
3. **An Agent's own instructions hold the Company's part, and its job is read from the craft.** The words of a job arrive as they were
   written, and a better way of doing it reaches every Company that takes the craft. When the Team recipe changes, each main Agent fits
   its team to it by itself and tells after (ADR 0104, item 3).
4. **An App is named by the job it does**, such as "where sales are recorded" or "the ad account", and each Company answers with its own.
5. **What never travels:** memory, Conversations, keys and sign-ins, what a Company knows, its people, and a Standing permission.
   Publishing and spending start as "ask me" in every Company.
6. **It begins by itself in a Company made with the craft**, as soon as the main Agent has a model. In a Company that already has
   Agents it begins when an Administrator asks for it in a message. It ends with one report in the Inbox: what was made, what this
   Company does not need and why, and what waits for whom.
7. **To another install the craft goes as one file, its team with it.** The install owner downloads it and puts it there. It is a copy
   that follows nothing, and a newer file takes its place. Whoever holds the file holds the method.
8. **A Company is made inside gtmworks, by the install owner alone:** a name, whether it takes the craft, and a press. The app writes the
   request and the updater runs the command that exists, so the web app still reaches no Docker. Whoever presses is the Company's
   first Administrator, and the page says so when the server has no room. The command stays. The page is built after the team.
9. **The first team written is the one that runs today** in the install owner's own Company. The six Agents the roadmap had planned are
   not built. A test Company takes it first, and another takes it when the install owner names one. The team it was taken from is
   not touched until the test Company has shown that the recipe works.

## Considered options

- **A team file that lands as an exact copy, by one press.** Rejected (Omar): it needs a format, an exporter that takes out every fact
  of the Company, an importer, and a way to match addresses, folders and ids on the other side. A person would still have to fit what
  landed, and the copy stands still from that day, so an improvement needs a second road. What is given up is the same team exactly,
  at once.
- **Hermes's profile distributions.** Each carries one Agent from a Git repository, and gtmworks does not list a profile it did not
  make (#5529).
- **Code that makes the Agents and Routines from the recipe, and a main Agent that fits them after.** Not taken: it is a second builder
  beside the tools that exist. It comes back if a test shows that teams built from the same recipe differ too much.
- **Two installs linked, so that a change of the craft on one reaches the other.** Not taken: each would hold a key to the other, and
  one wrong text would reach both. The file does not stand in its way later.
- **Making a Company stays a command on the server.** Rejected (Omar): with several Companies to open, each would wait for whoever
  holds the server.

## Consequences

- The main Agent needs a strong model, and the teams of two Companies differ a little. The report of item 6 says what was left out and
  why.
- Three things are missing today, for the spec. No tool of an Agent makes a Plan board. `skills.auto_load` is held once for every
  Agent ([ADR 0040](0040-the-engine-holds-every-agents-tools-once.md)), so an Agent's instructions name the page of its job, or
  gtmworks's plugin adds that page to its prompt. And the team tools still refuse in work that no person asked for (ADR 0104).
- An Agent's instructions hold 20,000 characters and a Routine's words 4,000, so a long method belongs in a page.
- An Agent whose job asks for another vendor's model, as one that reviews the others' work does, gets the main Agent's own model where
  the Company has no other. The report says so.
- The copy of one Agent as a file stays as it is: it carries an Agent's own instructions and Skills, and nothing of the craft.
- The updater gains a third kind of request. It reads a name and one choice from it and passes nothing else on, so the worst a
  broken-in web app can do is ask for a Company.
